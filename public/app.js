/* Garrard SHA-KA v0.2 — local-first keyboard music launcher.
   Search, queue and visual occupy ONE accurately aligned vinyl ellipse.
   No remote services; music index is in the user's app-data directory. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const {prep,search:searchTunes} = window.CyberwaveSearch;
  const audio=$('audio');
  const storedVolume=settingsSafeGet('cw-volume');
  const startingVolume=storedVolume===null?75:Number(storedVolume);
  audio.volume=Number.isFinite(startingVolume)&&startingVolume>=0&&startingVolume<=100?startingVolume/100:.75;
  function settingsSafeGet(k){try{return localStorage.getItem(k);}catch{return null;}}
  const canvas=$('visual'), pen=canvas.getContext('2d',{alpha:true});
  const allowed=/\.(mp3|m4a|mp4|aac|flac|wav|wave|ogg|opus|webm)$/i;
  const settings={get(k){try{return localStorage.getItem(k);}catch{return null;}},set(k,v){try{localStorage.setItem(k,v);}catch{}}};
  let library=[], libraryRoot='',results=[],selected=0,queue=[],current=-1;
  let view='search', searchArmed=false, queueHighlight=0, busy=false, lastSearched='';
  let context=null,source=null,analyser=null,freqs=null,wave=null,milkdrop=null,milkdropStarting=false;
  let visualMode=settings.get('cw-visual')||'milkdrop', raf=0, lastFrame=0, toastTimer=0, lastURL=null;
  let audioPlaying=false, isNative=false, nativeBridge=null;
  const time=(seconds)=>{
    if(!Number.isFinite(seconds)||seconds<0)return '00:00';
    const t=Math.floor(seconds);return `${String(Math.floor(t/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;
  };
  function updateScale(){ $('stage').style.setProperty('--stage-scale', String(Math.min(window.innerWidth/850,window.innerHeight/650,1.4))); }
  window.addEventListener('resize',updateScale,{passive:true});updateScale();
  function toast(message){$('toast').textContent=message;$('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),2800);}
  function setStatus(message){$('library-status').textContent=message;}
  function total(){return String(queue.length).padStart(2,'0');}
  function displayView(next,focusSearch=false){
    view=next;
    $('launcher').hidden=next!=='search';
    $('queue-view').hidden=next!=='queue';
    $('onair').hidden=next!=='visual';
    if(next==='search'&&focusSearch){$('search').focus({preventScroll:true});$('search').select();searchArmed=false;}
    else if(next!=='search'&&document.activeElement===$('search'))$('search').blur();
    renderQueue();
  }
  function showSearch(){displayView('search',true);}
  function trackKey(t){return t.path||t.key||t.fileName;}
  function addToQueue(t,announce=true){
    if(queue.some(q=>trackKey(q)===trackKey(t))){if(announce)toast('Tune già nella coda');return false;}
    queue.push(t);updateCounts();return true;
  }
  function updateCounts(){
    $('queue-count').textContent=total();$('queue-total').textContent=total();$('onair-count').textContent='Q '+total()+' / VOL '+String(Math.round(audio.volume*100)).padStart(2,'0');
  }
  function textSpan(className,content){const s=document.createElement('span');s.className=className;s.textContent=content;return s;}
  function renderResults(){
    const root=$('search-results');root.replaceChildren();
    const noLib=!library.length;
    $('empty-state').hidden=!(!results.length && !noLib);
    $('match-count').textContent=results.length?`TOP ${results.length}`:'0 MATCHES';
    if(noLib){
      const b=document.createElement('button');b.type='button';b.className='result selected';b.style.justifyContent='center';b.textContent='⊕  SELECT YOUR MUSIC FOLDER';
      b.addEventListener('click',chooseFolder);root.append(b);return;
    }
    results.forEach((track,i)=>{
      const btn=document.createElement('button');btn.className=`result${i===selected?' selected':''}`;
      btn.type='button';btn.setAttribute('role','option');btn.setAttribute('aria-selected',String(i===selected));
      btn.dataset.index=String(i);btn.title=`${track.title} · ${track.artist} · ${track.album} · ${track.label}`;
      const info=document.createElement('span');info.className='track-info';
      info.append(textSpan('title',track.title),textSpan('meta',[track.artist,track.album,track.label].filter(Boolean).join(' / ')||track.fileName));
      btn.append(textSpan('seq',String(i+1).padStart(2,'0')),info,textSpan('length',time(track.duration)));
      btn.addEventListener('click',()=>{
        selected=i;searchArmed=true;renderResults();
        root.querySelector(`[data-index="${i}"]`)?.focus({preventScroll:true});
      });
      btn.addEventListener('dblclick',()=>playResult(i));
      root.append(btn);
    });
  }
  function runSearch(){
    const query=$('search').value.trim();lastSearched=query;
    results=searchTunes(library,query,4);selected=0;searchArmed=false;renderResults();
  }
  function setLibrary(payload){
    const tracks=Array.isArray(payload?.tracks)?payload.tracks:[];
    libraryRoot=payload?.root||'';
    library=tracks.map(t=>prep(t));
    const folder=libraryRoot.replace(/\\/g,'/').split('/').filter(Boolean).pop()||'LOCAL FILES';
    setStatus(library.length?`${folder.toUpperCase()} / ${library.length.toLocaleString('it-IT')} TUNES`:'NO LIBRARY · SELECT FOLDER');
    runSearch();
    if(payload?.truncated)toast('Indice limitato a 100.000 tune');
    else if(payload?.skipped)toast(`${payload.skipped} file/cartelle non accessibili`);
  }
  function browserFiles(files){
    const candidates=[...files].filter(f=>allowed.test(f.name)||f.type.startsWith('audio/'));
    candidates.sort((a,b)=>(a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name,undefined,{numeric:true}));
    const tracks=candidates.map((file,i)=>{
      const rel=file.webkitRelativePath||file.name;
      const title=file.name.replace(/\.[^.]+$/,'');
      const dash=title.indexOf(' - ');
      const parts=rel.split('/');
      return {key:`web-${Date.now()}-${i}`,path:rel,fileName:file.name,
        title:dash>0?title.slice(dash+3):title,artist:dash>0?title.slice(0,dash):'',
        album:parts.length>1?parts[parts.length-2]:'',label:'',duration:0,file};
    });
    // Browser File objects cannot be restored after the browser is closed.
    // Do not mix old object URLs with a replacement folder.
    stopAndClearQueue();
    setLibrary({root:tracks[0]?.path?.split('/')?.[0]||'Browser folder',tracks});
    if(tracks.length)toast(`INDEXED / ${tracks.length} TUNES · browser session only`);
  }
  async function chooseFolder(){
    if(busy)return;
    if(nativeBridge){
      busy=true;setStatus('INDEXING LIBRARY…');
      try {const index=await nativeBridge.choose();if(index){stopAndClearQueue();setLibrary(index);toast(`INDEXED / ${library.length} TUNES`);}else{setLibrary({root:libraryRoot,tracks:library});}}
      catch(error){toast('Index failed: '+(error?.message||error));setStatus('INDEX ERROR · TRY AGAIN');}
      finally{busy=false;}
    }else $('folder-input').click();
  }
  async function rescanFolder(){
    if(busy)return;
    if(!nativeBridge){toast('In anteprima scegli di nuovo la cartella');$('folder-input').click();return;}
    busy=true;setStatus('RE-INDEXING LIBRARY…');
    try {const index=await nativeBridge.rescan();setLibrary(index);toast(`UPDATED / ${library.length} TUNES`);}
    catch(error){toast('Rescan failed: '+(error?.message||error));setStatus('INDEX ERROR');}
    finally{busy=false;}
  }
  function stopAndClearQueue(){audio.pause();audio.removeAttribute('src');audio.load();if(lastURL){URL.revokeObjectURL(lastURL);lastURL=null;}queue=[];current=-1;updateCounts();updateNowPlaying();}
  async function connectAudio(){
    if(!context){
      const AC=window.AudioContext||window.webkitAudioContext;
      if(!AC)return;
      context=new AC();source=context.createMediaElementSource(audio);analyser=context.createAnalyser();
      analyser.fftSize=2048;analyser.smoothingTimeConstant=.78;
      freqs=new Uint8Array(analyser.frequencyBinCount);wave=new Uint8Array(analyser.fftSize);
      source.connect(analyser);analyser.connect(context.destination);
    }
    if(context.state==='suspended')await context.resume();
    if(visualMode==='milkdrop')startMilkdrop();
  }
  async function startMilkdrop(){
    if(milkdrop||milkdropStarting||!window.cyberwaveButterchurn||!context||!source)return;
    milkdropStarting=true;
    try {milkdrop=await window.cyberwaveButterchurn(context,source,$('milkdrop'));$('platter').classList.toggle('has-milkdrop',Boolean(milkdrop)&&visualMode==='milkdrop');}
    catch(e){console.warn('MilkDrop fallback:',e);$('platter').classList.remove('has-milkdrop');}
    finally{milkdropStarting=false;}
  }
  window.addEventListener('cyberwave:butterchurn-ready',startMilkdrop);
  function currentTrack(){return queue[current];}
  function updateNowPlaying(){
    const t=currentTrack();$('onair-title').textContent=t?.title||'NO TUNE LOADED';
    $('onair-artist').textContent=t?.artist||'CHOOSE A MUSIC FOLDER';
    $('duration').textContent=time(audio.duration||t?.duration||0);
    if('mediaSession' in navigator){try{navigator.mediaSession.metadata=t?new MediaMetadata({title:t.title,artist:t.artist||'',album:t.album||''}):null;}catch{}}
    renderQueue();
  }
  function audioSource(track){
    if(track.file)return URL.createObjectURL(track.file);
    if(nativeBridge && track.path)return nativeBridge.url(track.path);
    return null;
  }
  async function playAt(i){
    if(i<0||i>=queue.length)return;
    audio.pause();
    if(lastURL){URL.revokeObjectURL(lastURL);lastURL=null;}
    current=i;const t=queue[i];const src=audioSource(t);
    if(!src){toast('File non disponibile · reindicizza la cartella');return;}
    if(t.file)lastURL=src;
    audio.src=src;audio.load();updateNowPlaying();
    try{const ready=connectAudio(),start=audio.play();await Promise.all([ready,start]);displayView('visual');}
    catch(error){toast('Cannot play tune: '+(error?.message||error));}
  }
  function playResult(i=selected){const t=results[i];if(!t)return;if(!queue.some(q=>trackKey(q)===trackKey(t)))queue.splice(Math.max(0,current+1),0,t);updateCounts();playAt(queue.findIndex(q=>trackKey(q)===trackKey(t)));}
  async function resume(){if(current<0){if(queue.length)playAt(0);else if(results.length)playResult(selected);else showSearch();return;}
    try{const ready=connectAudio(),start=audio.play();await Promise.all([ready,start]);displayView('visual');}catch(error){toast('Playback failed: '+(error?.message||error));}}
  function togglePlay(){if(audio.paused)resume();else audio.pause();}
  function next(step=1,ended=false){
    if(!queue.length){showSearch();return;}
    if(step<0 && audio.currentTime>3 && !ended){audio.currentTime=0;return;}
    const i=current+step;
    if(i<0){playAt(queue.length-1);return;}
    if(i>=queue.length){audio.pause();if(!ended)toast('END OF QUEUE');return;}
    playAt(i);
  }
  function renderQueue(){
    updateCounts();const root=$('queue-list');root.replaceChildren();
    if(!queue.length){root.append(textSpan('empty-state','NO TRACKS · SEARCH AND PRESS SPACE TO QUEUE'));return;}
    const begin=Math.min(Math.max(0,queueHighlight-1),Math.max(0,queue.length-4));
    queue.slice(begin,begin+4).forEach((t,offset)=>{
      const i=begin+offset;
      const btn=document.createElement('button');btn.type='button';btn.className=`queue-item${i===current?' active':''}${i===queueHighlight?' selected':''}`;
      btn.textContent=`${String(i+1).padStart(2,'0')}  ${t.artist?t.artist+' · ':''}${t.title}`;
      btn.addEventListener('click',()=>{queueHighlight=i;renderQueue();});
      btn.addEventListener('dblclick',()=>playAt(i));
      root.append(btn);
    });
  }
  function draw(t){
    if(!analyser||!pen)return;
    const w=canvas.width,h=canvas.height,cx=w/2,cy=h/2;
    analyser.getByteFrequencyData(freqs);analyser.getByteTimeDomainData(wave);
    pen.clearRect(0,0,w,h);
    const power=freqs.subarray(2,80).reduce((a,b)=>a+b,0)/78/255;
    if(visualMode==='scope'){
      const scopeColors=['#31925b','#d8ad42','#a31620'];
      for(let c=0;c<3;c++){
        pen.beginPath();
        for(let x=0;x<w;x+=2){const index=(Math.floor(x/w*wave.length)+c*23)%wave.length;
          const y=cy+(wave[index]-128)/128*(75+c*14);x?pen.lineTo(x,y):pen.moveTo(x,y);}
        pen.strokeStyle=scopeColors[c];pen.lineWidth=c===0?2.5:1.6;
        pen.shadowBlur=12;pen.shadowColor=pen.strokeStyle;pen.stroke();
      }
    }else{
      const bars=132;
      const palette=[[31,111,65],[216,173,66],[151,21,31],[58,58,58],[91,10,18]];
      for(let i=0;i<bars;i++){
        const f=freqs[Math.min(freqs.length-1,Math.floor(Math.pow(i/(bars-1),1.4)*freqs.length*.72))]/255;
        const a=i*Math.PI*2/bars-t*.00008;
        const r1=45+power*23,r2=r1+f*(91+power*50);
        pen.beginPath();pen.moveTo(cx+Math.cos(a)*r1,cy+Math.sin(a)*r1);
        pen.lineTo(cx+Math.cos(a)*r2,cy+Math.sin(a)*r2);
        const [red,green,blue]=palette[i%palette.length];
        pen.strokeStyle=`rgba(${red},${green},${blue},${.32+f*.55})`;
        pen.lineWidth=2.8;pen.shadowBlur=8;pen.shadowColor=pen.strokeStyle;pen.stroke();
      }
    }
    pen.shadowBlur=0;
  }
  function animation(t){
    raf=0;if(!audioPlaying)return;
    if(t-lastFrame>27){lastFrame=t;
      if(visualMode==='milkdrop'&&milkdrop){try{milkdrop.render();}catch(e){milkdrop=null;$('platter').classList.remove('has-milkdrop');console.warn(e);}}
      else draw(t);
      const d=audio.duration;$('elapsed').textContent=time(audio.currentTime);
      $('duration').textContent=time(d||currentTrack()?.duration||0);
      $('progress-fill').style.width=Number.isFinite(d)&&d>0?`${audio.currentTime/d*100}%`:'0%';
    }
    raf=requestAnimationFrame(animation);
  }
  function setPlaying(state){
    audioPlaying=state;$('platter').classList.toggle('is-playing',state);
    if(state){if(!raf)raf=requestAnimationFrame(animation);} else {cancelAnimationFrame(raf);raf=0;}
  }
  function setVolume(value){audio.volume=Math.max(0,Math.min(1,value));settings.set('cw-volume',String(Math.round(audio.volume*100)));updateCounts();toast('VOLUME / '+String(Math.round(audio.volume*100)).padStart(2,'0'));}
  function visual(){displayView(audioPlaying?'visual':'search',!audioPlaying);}
  function switchVisual(){const modes=['milkdrop','scope','spectrum'];visualMode=modes[(modes.indexOf(visualMode)+1)%modes.length];settings.set('cw-visual',visualMode);$('platter').classList.toggle('has-milkdrop',!!milkdrop&&visualMode==='milkdrop');if(visualMode==='milkdrop')startMilkdrop();toast('VISUAL / '+visualMode.toUpperCase());}
  function moveResults(step){selected=Math.max(0,Math.min(results.length-1,selected+step));searchArmed=true;renderResults();$('search-results').querySelector(`[data-index="${selected}"]`)?.focus({preventScroll:true});}
  function inSearchContext(el){return view==='search'&&(el===$('search')||el?.closest?.('#search-results'));}
  window.addEventListener('keydown',event=>{
    if(event.ctrlKey&&event.key.toLowerCase()==='k'){event.preventDefault();showSearch();return;}
    if(event.ctrlKey&&event.key.toLowerCase()==='o'){event.preventDefault();chooseFolder();return;}
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    const tag=event.target?.tagName||'';
    const insideSearch=inSearchContext(event.target);
    if(event.key==='Escape'){event.preventDefault();if(view==='visual')showSearch();else visual();return;}
    if(event.key==='/'&&event.target!==$('search')){event.preventDefault();showSearch();return;}
    if(insideSearch){
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();moveResults(event.key==='ArrowDown'?1:-1);return;}
      if(event.key==='Enter'){event.preventDefault();playResult();return;}
      if(event.key===' '&&event.target!==$('search')){event.preventDefault();if(results[selected])addToQueue(results[selected]);return;}
      if(event.key===' '&&event.target===$('search')&&event.shiftKey){event.preventDefault();if(results[selected])addToQueue(results[selected]);return;}
      // Plain space in the edit box is an actual word separator, so queries
      // like "roots jamaica 1976" remain possible. ↓ then SPACE = enqueue.
      if(event.target===$('search'))return;
      if(event.key.length===1&&event.key!==' '){$('search').focus();$('search').value+=event.key;runSearch();event.preventDefault();return;}
    }
    if(view==='queue'){
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();queueHighlight=Math.max(0,Math.min(queue.length-1,queueHighlight+(event.key==='ArrowDown'?1:-1)));renderQueue();return;}
      if(event.key==='Enter'){event.preventDefault();playAt(queueHighlight);return;}
    }
    if(tag==='INPUT')return;
    if(event.key===' '){event.preventDefault();togglePlay();return;}
    if(event.key==='+'||event.key==='='||event.key==='-'){event.preventDefault();setVolume(audio.volume+(event.key==='-'?-.05:.05));return;}
    if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();next(event.key==='ArrowRight'?1:-1);return;}
    if(event.key.toLowerCase()==='q'){event.preventDefault();displayView(view==='queue'?'search':'queue');return;}
    if(event.key.toLowerCase()==='v'){event.preventDefault();switchVisual();return;}
    if(event.key.length===1&&/^[\p{L}\p{N}]$/u.test(event.key)){showSearch();$('search').value=event.key;runSearch();event.preventDefault();}
  });
  // Main interaction is focus-aware. On the vinyl, click to search; on the
  // chassis, click to release typing focus and return to playback controls.
  $('platter').addEventListener('click',(e)=>{if(e.target.closest('button,input'))return;if(view==='visual')showSearch();else if(view==='search')$('search').focus();});
  $('turntable').addEventListener('pointerdown',(e)=>{
    if(e.target.closest('.platter,.hotspot'))return;
    if(document.activeElement===$('search'))$('search').blur();
    if(e.button===0&&nativeBridge?.drag)nativeBridge.drag();
  });
  $('search').addEventListener('input',runSearch);
  $('search').addEventListener('focus',()=>{searchArmed=false;});
  $('clear-search').addEventListener('click',()=>{$('search').value='';runSearch();$('search').focus();});
  $('choose-folder').addEventListener('click',chooseFolder);
  $('rescan').addEventListener('click',rescanFolder);
  $('queue-switch').addEventListener('click',()=>{queueHighlight=Math.max(0,current);displayView('queue');});
  $('back-search').addEventListener('click',showSearch);$('queue-back').addEventListener('click',showSearch);
  $('clear-queue').addEventListener('click',()=>{stopAndClearQueue();renderQueue();toast('QUEUE CLEARED');});
  $('knob-search').addEventListener('click',showSearch);
  $('knob-play').addEventListener('click',togglePlay);
  $('knob-play').addEventListener('wheel',e=>{e.preventDefault();setVolume(audio.volume+(e.deltaY<0?.05:-.05));},{passive:false});
  $('knob-next').addEventListener('click',()=>next(1));
  $('knob-visual').addEventListener('click',switchVisual);
  $('resize-widget').addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();nativeBridge?.resize?.();});
  $('minimize').addEventListener('click',()=>nativeBridge?.minimize?.()||toast('Minimize only on Windows'));
  $('close').addEventListener('click',()=>nativeBridge?.close?.()||toast('Close the browser tab to exit'));
  $('folder-input').addEventListener('change',e=>{if(e.target.files?.length)browserFiles(e.target.files);e.target.value='';});
  $('file-input').addEventListener('change',e=>{if(e.target.files?.length)browserFiles(e.target.files);e.target.value='';});
  $('onair').addEventListener('click',showSearch);
  $('progress').addEventListener('click',e=>{
    e.stopPropagation();if(!Number.isFinite(audio.duration)||!audio.duration)return;
    const box=e.currentTarget.getBoundingClientRect();audio.currentTime=Math.max(0,Math.min(1,(e.clientX-box.left)/box.width))*audio.duration;
  });
  audio.addEventListener('play',()=>{setPlaying(true);if(view==='search'&&document.activeElement!==$('search'))displayView('visual');});
  audio.addEventListener('pause',()=>{setPlaying(false);if(view==='visual')displayView('search');});
  audio.addEventListener('ended',()=>next(1,true));
  audio.addEventListener('error',()=>{if(audio.getAttribute('src'))toast('File non leggibile / codec WebView2 non supportato');});
  audio.addEventListener('durationchange',()=>{const t=currentTrack();if(t&&Number.isFinite(audio.duration))t.duration=audio.duration;});
  if('mediaSession'in navigator){try{
    navigator.mediaSession.setActionHandler('play',resume);
    navigator.mediaSession.setActionHandler('pause',()=>audio.pause());
    navigator.mediaSession.setActionHandler('nexttrack',()=>next(1));
    navigator.mediaSession.setActionHandler('previoustrack',()=>next(-1));
  }catch{}}
  // Desktop bridge loads after module evaluation, possibly after this file.
  async function nativeReady(){
    if(isNative)return;
    if(!window.cyberwaveLibrary)return;
    isNative=true;nativeBridge=window.cyberwaveLibrary;
    setStatus('RESTORING LOCAL INDEX…');
    try{setLibrary(await nativeBridge.load());}
    catch(error){setStatus('INDEX ERROR / CHOOSE FOLDER');console.warn(error);}
  }
  window.addEventListener('cyberwave:native-ready',nativeReady);
  nativeReady();
  if(new URLSearchParams(location.search).has('demo')||!window.__TAURI_INTERNALS__)document.body.classList.add('demo-bg');
  displayView('search');setLibrary({root:'',tracks:[]});
  window.__cyberwaveTest={setLibrary,search:runSearch,addToQueue,playResult,next,displayView,changeMode:switchVisual,
    get state(){return {view,selected,queueLength:queue.length,current,results:results.map(t=>t.title),libraryLength:library.length,audioPlaying};}};
})();
