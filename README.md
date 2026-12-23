# GarrardCyberwave 0.2.0
Local music launcher and visualizer. The supplied turntable photographs and all old installers are excluded. This snapshot uses original geometric placeholder artwork; no redesign of controls or playback.
```powershell
npm.cmd ci
node scripts/build-preview.mjs
npm.cmd test
npm.cmd run dev
# Native Windows: Rust, Visual Studio C++ Build Tools, Windows SDK, WebView2
npm.cmd run desktop:build
```
NSIS output is under `src-tauri/target/release/bundle/nsis`. No rebuilt native installer is supplied. npm dependencies retain their individual licenses; install them with npm, they are not bundled in this source ZIP.


Original TRIBU code: MIT, Copyright (c) 2026 TribulationInc contributors. Other rights and notices remain with their owners.
