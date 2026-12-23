import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
const read=(p)=>fs.readFileSync(path.join(root,p),'utf8');
const context={window:{}};
vm.runInNewContext(read('public/search.js'),context);
const {search,prep,normalize,editDistanceAtMostTwo}=context.window.CyberwaveSearch;
const songs=[
  prep({title:'King Tubby Meets Rockers Uptown',artist:'Augustus Pablo',album:'Rockers Uptown',label:'Yard Music',fileName:'01.mp3',path:'C:/MUSIC/Dub/01.mp3'}),
  prep({title:'Satta Massagana',artist:'The Abyssinians',album:'Forward on to Zion',label:'Clinch Records',fileName:'02.flac',path:'C:/MUSIC/Roots/02.flac'}),
  prep({title:'Africa Must Be Free',artist:'Hugh Mundell',album:'Africa Must Be Free By 1983',label:'Message',fileName:'03.ogg',path:'C:/MUSIC/Roots/03.ogg'})
];
test('JavaScript source parses',()=>{
  for(const p of ['public/app.js','public/search.js','src/desktop.js','vite.config.js'])execFileSync(process.execPath,['--check',path.join(root,p)]);
});
test('fuzzy rank title, artist, album and label as independent tokens',()=>{
  assert.equal(search(songs,'tubby pablo')[0].title,'King Tubby Meets Rockers Uptown');
  assert.equal(search(songs,'clinch satta')[0].title,'Satta Massagana');
  assert.equal(search(songs,'africa message')[0].title,'Africa Must Be Free');
  assert.equal(search(songs,'messge mundel')[0].title,'Africa Must Be Free');
  assert.equal(search(songs,'rocker uptwn')[0].title,'King Tubby Meets Rockers Uptown');
  assert.equal(search(songs,'dub tubby')[0].title,'King Tubby Meets Rockers Uptown');
  assert.equal(search(songs,'totally unrelated').length,0);
});
test('normalization and typo budget are bounded',()=>{
  assert.equal(normalize('  ÉTÉ / DUB---  '),'ete dub');
  assert.equal(editDistanceAtMostTwo('pablo','pablos'),1);
  assert.equal(editDistanceAtMostTwo('pablo','marconi'),3);
});
test('Tauri paths and scope are opt-in',()=>{
  const cfg=JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.equal(cfg.app.windows[0].transparent,true);
  assert.equal(cfg.app.windows[0].alwaysOnTop,true);
  assert.equal(cfg.app.windows[0].minWidth,360);
  assert.equal(cfg.app.windows[0].minHeight,276);
  assert.equal(cfg.app.security.assetProtocol.enable,true);
  assert.deepEqual(cfg.app.security.assetProtocol.scope,[]);
  const rust=read('src-tauri/src/library.rs');
  assert.ok(rust.includes('pick_folder()'));
  assert.ok(rust.includes('allow_directory(canonical, true)'));
  assert.ok(!rust.includes('follow_links(true)'));
  assert.ok(read('src/desktop.js').includes('convertFileSrc(path)'));
  assert.ok(read('src/desktop.js').includes("startResizeDragging('SouthEast')"));
  assert.ok(read('src-tauri/capabilities/default.json').includes('core:window:allow-start-resize-dragging'));
});
test('every app.js referenced DOM node exists',()=>{
  const html=read('index.html');
  const refs=[...read('public/app.js').matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]);
  for(const id of new Set(refs))assert.ok(html.includes(`id="${id}"`),`Missing DOM element: ${id}`);
  assert.ok(html.includes('<audio id="audio" preload="metadata" crossorigin="anonymous">'));
});
test('UI within platter and preview independent from native imports',()=>{
  const html=read('index.html');
  const within=html.split('id="platter"')[1].split('</div>\n      <button id="knob-search"')[0];
  for(const id of ['launcher','queue-view','search','search-results','onair','visual','milkdrop','toast','close','minimize'])
    assert.ok(within.includes(`id="${id}"`),`UI outside disk: ${id}`);
  assert.ok(!html.includes('class="receiver"'));
  assert.ok(read('preview/index.html').includes('src="./app.js"'));
  assert.ok(!read('preview/index.html').includes('desktop.js'));
  assert.ok(read('OFFLINE-PREVIEW.html').includes('data:image/png;base64,'));
});
test('playing visual keeps the platter layout and hides its indicators',()=>{
  const css=read('public/style.css');
  assert.ok(css.includes('.platter.is-playing .onair,.platter.is-playing .toast{display:none!important}'));
  assert.ok(!css.includes('.desktop.visual-only'));
  assert.ok(read('public/app.js').includes("if(view==='visual')showSearch();else visual()"));
  assert.ok(read('index.html').includes('src="/artwork/garrard-cutout_spindle.png"'));
  assert.ok(css.includes('.platter.is-playing~.spindle-overlay{display:block}'));
  assert.ok(read('public/app.js').includes("const scopeColors=['#31925b','#d8ad42','#a31620']"));
  const desktop=read('src/desktop.js');
  assert.ok(desktop.includes('const themePreset=(source)=>'));
  assert.ok(desktop.includes('vec3 cw_dark_red'));
  assert.ok(desktop.includes('vec3 cw_gold'));
  assert.ok(desktop.includes('vec3 cw_green'));
  assert.ok(desktop.includes('visualizer.loadPreset(themePreset('));
  assert.ok(!read('index.html').includes('class="visual-palette"'));
  assert.ok(read('index.html').includes('id="resize-widget"'));
  assert.ok(css.includes('.resize-handle:hover,.resize-handle:focus-visible{opacity:1'));
});
