import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const read=(p)=>fs.readFileSync(path.join(root,p),'utf8');
const preview=path.join(root,'preview');
fs.mkdirSync(path.join(preview,'artwork'),{recursive:true});
for(const file of ['app.js','search.js','style.css','favicon.png'])fs.copyFileSync(path.join(root,'public',file),path.join(preview,file));
fs.copyFileSync(path.join(root,'public/artwork/garrard-cutout.png'),path.join(preview,'artwork/garrard-cutout.png'));
let html=read('index.html')
  .replace('href="/favicon.png"','href="./favicon.png"')
  .replace('href="/style.css"','href="./style.css"')
  .replace('src="/artwork/garrard-cutout.png"','src="./artwork/garrard-cutout.png"')
  .replace('src="/artwork/garrard-cutout_spindle.png"','src="./artwork/garrard-cutout_spindle.png"')
  .replace('src="/search.js"','src="./search.js"')
  .replace('src="/app.js"','src="./app.js"')
  .replace('<script type="module" src="/src/desktop.js"></script>','')
  .replace('<body>','<body class="demo-bg">');
fs.writeFileSync(path.join(preview,'index.html'),html);
const image=(p)=>fs.readFileSync(path.join(root,p)).toString('base64');
html=html.replace('src="./artwork/garrard-cutout_spindle.png"',`src="data:image/png;base64,${image('public/artwork/garrard-cutout_spindle.png')}"`).replace('href="./favicon.png"',`href="data:image/png;base64,${image('public/favicon.png')}"`)
  .replace('<link rel="stylesheet" href="./style.css">',`<style>${read('public/style.css')}</style>`)
  .replace('src="./artwork/garrard-cutout.png"',`src="data:image/png;base64,${image('public/artwork/garrard-cutout.png')}"`)
  .replace('<script src="./search.js"></script>',`<script>${read('public/search.js')}</script>`)
  .replace('<script src="./app.js" defer></script>',`<script>${read('public/app.js')}</script>`);
fs.writeFileSync(path.join(root,'OFFLINE-PREVIEW.html'),html);
console.log('Updated preview/index.html and self-contained OFFLINE-PREVIEW.html');
