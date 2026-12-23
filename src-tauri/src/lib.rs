mod library;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            library::choose_library,
            library::load_library,
            library::rescan_library
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Garrard Cyberwave");
}
