//! Local, opt-in music index. The only filesystem root we scan is chosen in a
//! native Windows folder picker or restored from our app-owned index file.
//! We never run a shell, follow symlinks, or scan the whole disk implicitly.
use std::{collections::HashMap, fs, path::{Path, PathBuf}, time::UNIX_EPOCH};
use lofty::{file::{AudioFile, TaggedFileExt}, prelude::Accessor, tag::ItemKey};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use walkdir::WalkDir;

const MAX_TRACKS: usize = 100_000;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub path: String,
    pub file_name: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub label: String,
    pub duration: u64,
    pub size: u64,
    pub modified: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub root: String,
    pub tracks: Vec<Track>,
    pub skipped: u64,
    pub truncated: bool,
}

fn index_location(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("music-index.json"))
}
fn read_index(app: &AppHandle) -> Result<Library, String> {
    let path = index_location(app)?;
    if !path.exists() { return Ok(Library::default()); }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| format!("Indice non valido: {e}"))
}
fn save_index(app: &AppHandle, index: &Library) -> Result<(), String> {
    let content = serde_json::to_vec(index).map_err(|e| e.to_string())?;
    fs::write(index_location(app)?, content).map_err(|e| e.to_string())
}
fn is_audio(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str())
        .map(|e| matches!(e.to_ascii_lowercase().as_str(), "mp3"|"m4a"|"mp4"|"aac"|"flac"|"wav"|"wave"|"ogg"|"opus"|"webm"))
        .unwrap_or(false)
}
fn modified_ms(info: &fs::Metadata) -> u64 {
    info.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64).unwrap_or_default()
}
fn make_track(path: &Path, info: &fs::Metadata) -> Track {
    let file_name = path.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = path.file_stem().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    let fallback_album = path.parent().and_then(|d| d.file_name()).map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    let mut track = Track {
        path: path.to_string_lossy().into_owned(), file_name,
        title: stem.clone(), artist: String::new(), album: fallback_album,
        label: String::new(), duration: 0, size: info.len(), modified: modified_ms(info),
    };
    if let Ok(tagged) = lofty::read_from_path(path) {
        track.duration = tagged.properties().duration().as_secs();
        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(title) = tag.title().filter(|v| !v.trim().is_empty()) { track.title = title.into_owned(); }
            if let Some(artist) = tag.artist().filter(|v| !v.trim().is_empty()) { track.artist = artist.into_owned(); }
            if let Some(album) = tag.album().filter(|v| !v.trim().is_empty()) { track.album = album.into_owned(); }
            track.label = tag.get_string(ItemKey::Label)
                .or_else(|| tag.get_string(ItemKey::Publisher)).unwrap_or_default().to_string();
        }
    }
    if track.artist.is_empty() {
        if let Some((a,t)) = stem.split_once(" - ") {
            track.artist = a.trim().to_string();
            if track.title == stem { track.title = t.trim().to_string(); }
        }
    }
    track
}
fn allow_root(app: &AppHandle, root: &str) -> Result<(), String> {
    // Dynamically grant only the user-approved library tree, not $HOME/**.
    if !root.is_empty() {
        let canonical = dunce::canonicalize(root).map_err(|e| format!("Cartella non disponibile: {e}"))?;
        if !canonical.is_dir() { return Err("La libreria non è più una cartella".into()); }
        app.asset_protocol_scope().allow_directory(canonical, true).map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn scan(app: AppHandle, root: PathBuf) -> Result<Library, String> {
    let root = dunce::canonicalize(root).map_err(|e| e.to_string())?;
    if !root.is_dir() { return Err("Seleziona una cartella valida".into()); }
    let last = read_index(&app).unwrap_or_default();
    let unchanged: HashMap<String, Track> = if last.root == root.to_string_lossy() {
        last.tracks.into_iter().map(|t| (t.path.clone(),t)).collect()
    } else { HashMap::new() };
    let mut library = Library { root: root.to_string_lossy().into_owned(), ..Library::default() };
    for entry in WalkDir::new(&root).follow_links(false).into_iter() {
        let entry = match entry { Ok(e)=>e, Err(_)=>{library.skipped += 1; continue;} };
        if !entry.file_type().is_file() || !is_audio(entry.path()) { continue; }
        if library.tracks.len() >= MAX_TRACKS { library.truncated = true; break; }
        let info = match entry.metadata() { Ok(m)=>m,Err(_)=>{library.skipped+=1;continue;} };
        let key = entry.path().to_string_lossy().into_owned();
        let track = match unchanged.get(&key) {
            Some(old) if old.size == info.len() && old.modified == modified_ms(&info) => old.clone(),
            _ => make_track(entry.path(), &info)
        };
        library.tracks.push(track);
        if library.tracks.len() % 250 == 0 {
            let _ = app.emit("library-progress", library.tracks.len());
        }
    }
    library.tracks.sort_unstable_by(|a,b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    save_index(&app, &library)?;
    allow_root(&app, &library.root)?;
    Ok(library)
}

#[tauri::command]
pub async fn choose_library(app: AppHandle) -> Result<Option<Library>, String> {
    let selected = tauri::async_runtime::spawn_blocking(||
        rfd::FileDialog::new().set_title("Seleziona la cartella con le tune").pick_folder()
    ).await.map_err(|e| e.to_string())?;
    match selected {
        None => Ok(None),
        Some(root) => tauri::async_runtime::spawn_blocking(move || scan(app,root))
            .await.map_err(|e| e.to_string())?.map(Some),
    }
}
#[tauri::command]
pub fn load_library(app: AppHandle) -> Result<Library, String> {
    let library = read_index(&app)?;
    if !library.root.is_empty() {
        // Keep cached results visible when the drive is unplugged. Playback will
        // fail cleanly until the drive comes back.
        let _ = allow_root(&app, &library.root);
    }
    Ok(library)
}
#[tauri::command]
pub async fn rescan_library(app: AppHandle) -> Result<Library, String> {
    let previous = read_index(&app)?;
    if previous.root.is_empty() { return Err("Scegli prima una cartella".into()); }
    tauri::async_runtime::spawn_blocking(move || scan(app, PathBuf::from(previous.root)))
        .await.map_err(|e| e.to_string())?
}
