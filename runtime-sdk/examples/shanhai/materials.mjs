// SPDX-License-Identifier: Apache-2.0
// This adapter works only on the byte-verified Shanhai project. Extract
// literal shader bodies at build time without executing the game.
export {surfaceColors} from './surface-colors.mjs';

function literal(files,file,name) {
  const text=files.get('src/'+file+'.mjs')?.toString('utf8');
  const match=text?.match(new RegExp('\\bconst '+name+'\\s*=\\s*(?:\\w+\\s*\\+\\s*)?`([^`]*)`'));
  if(!match) throw Error('Missing Shanhai shader '+file+' / '+name);
  return match[1];
}

function compact(source) {
  return source.replace(/\/\/[^\n]*/g,'').replace(/\s+/g,' ').replace(/\s*([,;{}=])\s*/g,'$1').trim();
}

// These pinned formulae use two-argument atan and nonnegative mod operands.
// Only the declared stage may receive the four constant vectors.
function metal(source) {
  return source.replace(/(\b(?:customSurface|customFragment|customVertex)\([^)]*)\)\{/,
      '$1,constant float4* parameters){')
    .replace(/\bvec([234])\b/g,'float$1').replace(/\bmat2\b/g,'float2x2')
    .replace(/\buCustom\b/g,'parameters').replace(/\batan\(/g,'atan2(')
    .replace(/\bmod\(/g,'fmod(').replace(/\bdiscard;/g,'discard_fragment();')
    .replace(/\b(fragment|thread|metal|kernel)\b/g,'local_$1');
}

// The native transport has literal lanes. Select one of the three lamps
// locally and leave the rest of the wet paving loop intact. World-space
// dithering replaces the browser's fragment-coordinate noise.
export function landShader(key,code,vertex='') {
  const entry=/vec4 customFragment\(vec4 lit,vec3 p,vec3 n,vec2 uv\)\{/;
  let source=compact(code);
  if(!entry.test(source))throw Error('Missing Shanhai surface '+key);
  source=source.replace(entry,
    'vec4 customSurface(vec4 lit,vec3 p,vec3 n,vec2 uv,vec4 vColor,vec3 uCameraPosition){vColor.rgb*=16.;')
    .replaceAll('gl_FragCoord.xy','(p.xy+p.z*vec2(.71,.29))*91.')
    .replaceAll('uCustom[i]','(i==1?uCustom[1]:i==2?uCustom[2]:uCustom[3])');
  if(key==='liubo-sky'){
    source=source.replace('moonPass(vec3 p,vec2 uv){float t=uCustom[3].w;float dawn=uCustom[1].z;float flash=uCustom[0].y;',
      'moonPass(vec3 p,vec2 uv,vec4 vColor,float t,float dawn,float flash){')
      .replace('moonPass(p,uv)','moonPass(p,uv,vColor,uCustom[3].w,uCustom[1].z,uCustom[0].y)');
  }
  const shader={key};
  if(vertex){
    // No extra interpolator is required for atmospheric motes. Evaluate
    // life from the immutable seed and time, falloff at the displaced point.
    let motion=compact(vertex);
    const varying=motion.match(/^out float (\w+);/)?.[1];
    if(varying){
      const fade=atmosphereFade[varying];
      if(!fade)throw Error('Unrecognized atmospheric varying '+varying);
      source=source.replace('in float '+varying+';','').replace('vColor.rgb*=16.;','vColor.rgb*=16.;'+fade);
      motion=motion.replace(/^out float \w+;/,'')
        .replace(/\bv(?:Glow|Power|Petal|Fade)\*?=[^;]+;/g,'')
        .replace('vec2 gap=p.xz-uCustom[0].zw;','')
        .replace('power*=smoothstep(2.,8.,uCameraPosition.y);','');
    }
    shader.glslVertex=motion.replace('vec4 color){','vec4 color){color.rgb*=16.;');
    shader.mslVertex=metal(shader.glslVertex);
  }
  shader.glsl=source;
  shader.msl=metal(source);
  return shader;
}

const atmosphereFade={
  vGlow:'float vGlow;{vec2 delta=p.xz-uCustom[0].zw;vGlow=1.-smoothstep(310.,1210.,dot(delta,delta));if(vColor.b<.5){float age=fract(vColor.r+uCustom[0].x*(.09+vColor.g*.11));vGlow*=smoothstep(0.,.24,age)*(1.-smoothstep(.56,1.,age));}}',
  vPetal:'float vPetal=1.;if(vColor.b<.5){float age=fract(vColor.r+uCustom[0].x*(.097+.13*vColor.g));vPetal=smoothstep(.01,.13,age)*(1.-smoothstep(.82,1.,age));}',
  vFade:'float vFade=1.;if(vColor.b<.5){float age=fract(vColor.r+uCustom[0].x*(.18+.14*vColor.g));vFade=smoothstep(0.,.19,age)*(1.-smoothstep(.62,1.,age));}',
  vPower:compact(`
    float vPower;
    {
      vec2 gap=p.xz-uCustom[0].yz;
      float time=uCustom[0].x;
      vPower=(1.-smoothstep(200.,414.,dot(gap,gap)))*(1.-.81*uCustom[0].w);
      if(vColor.b<.5){
        float age=fract(vColor.r+time*(.27+.31*vColor.g));
        vPower*=smoothstep(.0,.19,age)*(1.-smoothstep(.31,1.,age))*(1.-.88*uCustom[1].x);
      }else if(vColor.b<1.5)vPower*=.56+.44*sin((vColor.r*63.+.86*time)*2.1);
      else vPower*=(.72+.28*sin(vColor.r+time*.68))*smoothstep(2.,8.,uCameraPosition.y);
    }`)
};

function landscapes(files) {
  const read=(file,name)=>literal(files,'land/'+file,name);
  const weather=read('weather','weather'),response=read('surface-response','responseShader');
  const gust=read('surface-response','gustShader');
  const hooks=[];
  function add(key,source,vertex) {
    hooks.push({shader:landShader(key,source,vertex),variants:[1]});
  }
  const chapter=(prefix,file,parts)=>{
    for(const [key,body,motion] of parts){
      const helper=body==='sky'?read('storm','tempest'):['stone','paving','palace'].includes(body)?response:'';
      const vertex=motion&&read(file,motion).replace('${gustShader}',gust);
      add(prefix+'-'+key,weather+helper+read(file,body),vertex);
    }
  };
  chapter('liubo','weather',[['sky','sky'],['sea','sea'],['stone','paving'],['relief','relief'],['seal','barrier'],['fire','flame']]);
  chapter('luwu','cavern-light',[['stone','stone'],['water','water'],['air','air','airVertex']]);
  chapter('qingqiu','mirror-light',[['lake','water'],['palace','palace'],['echo','echo','echoVertex'],['phantom','ghost'],['petals','petal','petalVertex']]);
  chapter('realm','frontier-light',[['stone','stone'],['basin','basin'],['air','air','wind']]);
  const shafts=files.get('src/land/moonlight.mjs').toString('utf8');
  add('liubo-moonlight',shafts.split('glsl:`')[1].split('`')[0],shafts.split('glslVertex:`')[1].split('`')[0]);
  return hooks;
}

const surfaces = [
  [['shanhai-bronze-weave','shanhai-silk-weave'], `
    float rim=1.-abs(dot(n,normalize(vec3(.14,.37,1.))));
    vec3 c=color.rgb+vec3(.087,.115,.144)*rim*rim*rim;
    vec3 a=p-uCustom[0].xyz,b=p-uCustom[1].xyz;
    float right=1.+46.*dot(a,a),left=1.+46.*dot(b,b);
    float warm=uCustom[0].w/(right*right),cold=uCustom[1].w/(left*left);
    c+=vec3(1.71,.71,.18)*warm+vec3(.12,1.47,2.36)*cold;
    c+=vec3(.3,.16,.03)*uCustom[3].w*rim;
    return vec4(c,color.a);`],
  [['liubo-creature-wake'], `
    vec4 state=uCustom[1];
    vec3 tint=mix(uCustom[0].rgb,vec3(.795,.227,1.32),state.w);
    float rim=1.-abs(dot(n,normalize(vec3(.1,.67,.74))));
    float power=state.x*state.x;
    vec3 c=color.rgb*vec3(1.07,1.055,1.066);
    c+=tint*rim*(.12+.59*state.y+.74*state.z+uCustom[3].x);
    c+=power*vec3(1.16,.435,.14)*(.092+.61*rim);
    return vec4(c*(1.-.67*uCustom[2].y),color.a);`]
];

// The native base sampler has already applied the atlas transform. Recover
// the original tile UV for fog and edge fading, and reuse the sampled color.
function ridge(files) {
  const text=files.get('src/land/skyline.mjs').toString('utf8');
  const body=text.split('glsl:`')[1]?.split('vec3 ridge=texture(uMap,sampleUV).rgb;')[1]?.split('}`')[0];
  if(!body||!body.includes('return vec4('))throw Error('Missing Shanhai horizon formula');
  return [['shanhai-far-ridge'],`
    vec4 mist=uCustom[0];
    vec2 a=(uv-uCustom[1].xy)*vec2(1672./544.,941./306.);
    vec3 ridge=color.rgb;`+body];
}

// The four combat fragments are the game's exact formulae, including the
// cadence, glyphs, telegraphs and dodge window. The original instance alpha
// carries multiple fields. Unpack after the native normalized alpha channel.
function combat(files) {
  function fragment(file,name) {
    const text=files.get('src/'+file+'.mjs').toString('utf8');
    const begin='const '+name+'=`';
    const body=text.split(begin)[1]?.split('`;')[0];
    if (!body) throw Error('Expected Shanhai shader ' + name);
    return body;
  }
  const pattern=fragment('actors/signals','pattern');
  return Object.entries({danger:'warning',seals:'sigil',filaments:'ray',ripples:'ripple'}).map(([key,name])=>{
    const source=fragment('effects',name).replace('${pattern}',pattern)
      .replace(/vec4 customFragment\([^{]*\)\{/, 'vec4 customFragment(vec4 color,vec3 p,vec3 n,vec2 uv){color.a*=256.;')
      .replaceAll('vColor','color');
    return [['liubo-'+key],source];
  });
}

export function nativeMaterials(files, onCatalog) {
  // All ten maps use the LIT frame (fog or fill light). Only combat uses
  // instanced hooks. Compile just the variants these draws actually issue.
  const hooks=landscapes(files);
  const names=Object.fromEntries(hooks.map(({shader},index)=>[shader.key,index]));
  for (const [keys,body] of [...surfaces,ridge(files),...combat(files)]) {
    const instance=body.includes('customFragment(');
    const glsl=compact(instance?body:'vec4 customFragment(vec4 color,vec3 p,vec3 n,vec2 uv){'+body+'}');
    const shader={key:keys[0],glsl,msl:metal(glsl)};
    for (const key of keys) names[key]=hooks.length;
    hooks.push({shader,variants:[instance?3:1]});
  }
  onCatalog?.(hooks.map(({shader:{key,msl,mslVertex},variants}) => ({shader:{key,msl,...(mslVertex&&{mslVertex})},variants})),hooks);
  return `import {createCustomShader3D} from '@egret/engine/world3d';
const programs=${JSON.stringify(hooks)};
const byName=${JSON.stringify(names)};
export const materialHooks={metal:programs,glsl:programs};
export function nativeShader(options){
  const hook=programs[byName[options.key]];
  if (!hook) throw Error('Missing Shanhai native material '+options.key);
  return createCustomShader3D({...hook.shader,uniforms:options.uniforms});
}`;
}
