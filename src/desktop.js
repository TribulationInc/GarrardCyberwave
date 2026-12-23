/* Windows bridge: only Tauri grants access to an explicitly selected library.
   convertFileSrc streams the selected track via the asset protocol (no blobs
   containing a whole audio library and no HTTP server). */
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke, convertFileSrc } from '@tauri-apps/api/core';

if (window.__TAURI_INTERNALS__) {
  const nativeWindow=getCurrentWindow();
  window.cyberwaveLibrary={
    load:()=>invoke('load_library'),
    choose:()=>invoke('choose_library'),
    rescan:()=>invoke('rescan_library'),
    url:path=>convertFileSrc(path),
    minimize:()=>nativeWindow.minimize(),
    close:()=>nativeWindow.close(),
    drag:()=>nativeWindow.startDragging(),
    resize:()=>nativeWindow.startResizeDragging('SouthEast')
  };
  window.dispatchEvent(new Event('cyberwave:native-ready'));
}

// Shaders stay lazy and local. Full-spectrum rendering and decoding share the
// same source audio node, so the visualization responds to the real tune.
const appendCompShader=(shader,body)=>{
  const source=shader||'shader_body { ret = texture2D(sampler_main, uv).rgb; }';
  const end=source.lastIndexOf('}');
  return end<0?source:`${source.slice(0,end)}${body}${source.slice(end)}`;
};
const themePreset=(source)=>{
  const colorEq='a.wave_r=.92;a.wave_g=.62;a.wave_b=.08;';
  const waves=(source.waves||[]).map((wave,index)=>{
    const colors=[[.92,.62,.08],[.10,.48,.18],[.38,.015,.025],[.72,.42,.04]];
    const [r,g,b]=colors[index%colors.length];
    return {...wave,
      baseVals:{...wave.baseVals,r,g,b},
      point_eqs_str:`${wave.point_eqs_str||''}a.r=${r};a.g=${g};a.b=${b};`
    };
  });
  const shapes=(source.shapes||[]).map((shape,index)=>{
    const colors=[[.38,.015,.025],[.92,.62,.08],[.03,.48,.12],[.16,.16,.16]];
    const [r,g,b]=colors[index%colors.length];
    return {...shape,baseVals:{...shape.baseVals,r,g,b,r2:r*.55,g2:g*.55,b2:b*.55,border_r:.78,border_g:.48,border_b:.05}};
  });
  const centerShape={
    baseVals:{enabled:1,sides:64,additive:1,thickoutline:0,textured:0,num_inst:1,x:.5,y:.5,rad:.16,ang:0,r:.02,g:.48,b:.12,a:.22,r2:.92,g2:.62,b2:.08,a2:.04,border_r:.68,border_g:.44,border_b:.04,border_a:.24},
    init_eqs_str:'',
    frame_eqs_str:'a.x=.5;a.y=.5;a.rad=.13+.045*a.bass_att;a.r=.02;a.g=.42+.12*a.mid_att;a.b=.10;a.a=.14+.09*a.bass_att;a.r2=.92;a.g2=.62;a.b2=.08;a.a2=.035;'
  };
  const centerSlot=shapes.findIndex(shape=>!shape.baseVals?.enabled);
  if(centerSlot>=0)shapes[centerSlot]=centerShape;
  else if(shapes.length)shapes[shapes.length-1]=centerShape;
  else shapes.push(centerShape);
  const paletteShader=`
    float cw_luma=clamp(dot(ret,vec3(0.299,0.587,0.114)),0.0,1.0);
    vec3 cw_dark_red=vec3(0.16,0.006,0.012);
    vec3 cw_gold=vec3(0.92,0.62,0.08);
    vec3 cw_green=vec3(0.02,0.48,0.12);
    vec3 cw_palette=mix(cw_dark_red,cw_gold,smoothstep(0.08,0.86,cw_luma));
    float cw_center=1.0-smoothstep(0.0,0.52,length(uv-vec2(0.5)));
    cw_palette=mix(cw_palette,cw_green,clamp(cw_center*(0.72+0.28*cw_luma),0.0,0.88));
    ret=cw_palette*(cw_luma*1.38);
  `;
  return {...source,
    baseVals:{...source.baseVals,wave_r:.92,wave_g:.62,wave_b:.08,ib_r:.32,ib_g:.012,ib_b:.02,ib_a:.52,ib_size:.012,ob_r:.03,ob_g:.28,ob_b:.08,ob_a:.38,ob_size:.018,mv_r:.04,mv_g:.42,mv_b:.12,mv_a:.3},
    frame_eqs_str:`${source.frame_eqs_str||''}${colorEq}`,
    shapes,waves,comp:appendCompShader(source.comp,paletteShader)
  };
};
window.cyberwaveButterchurn=async(audioContext,sourceNode,canvas)=>{
  const [rendererMod,presetsMod]=await Promise.all([import('butterchurn'),import('butterchurn-presets')]);
  const butterchurn=rendererMod.default||rendererMod;
  const presetPkg=presetsMod.default||presetsMod;
  const presets=presetPkg.getPresets();
  const names=Object.keys(presets);
  if(!names.length)throw new Error('No presets installed');
  const visualizer=butterchurn.createVisualizer(audioContext,canvas,{width:512,height:512,pixelRatio:1,textureRatio:1});
  visualizer.connectAudio(sourceNode);
  visualizer.loadPreset(themePreset(presets[names.find(n=>/geiss|flexi|shifter|orb/i.test(n))||names[0]]),0);
  let frames=0;
  return {render(){visualizer.render();frames++;if(frames%7200===0)visualizer.loadPreset(themePreset(presets[names[(frames/7200)%names.length]]),2);}};
};
window.dispatchEvent(new Event('cyberwave:butterchurn-ready'));
