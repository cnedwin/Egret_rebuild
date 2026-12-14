// SPDX-License-Identifier: Apache-2.0
// Local build step, executed only on the fingerprinted game revision.
// Native fragment hooks have four uniform vectors, world position, normal,
// UV and lit color. Share these stage bodies across GLES and Metal.
const surfaces = [
  [['liubo-sky'], `
    vec3 d=normalize(p);
    float t=uCustom[0].x,flash=uCustom[0].y;
    vec2 q=vec2(atan(d.x,-d.z),asin(d.y));
    float moon=length(q-vec2(-.328,.071));
    float haze=exp(-abs(q.y)*13.);
    float cloud=sin(24.*q.y+sin(7.*q.x+t*.04)+t*.071)*sin(9.*q.x-12.*q.y-t*.028);
    vec3 c=mix(vec3(.002,.005,.017),vec3(.043,.12,.19),haze*(.73+.24*cloud));
    c+=vec3(.26,.56,.84)*(.71*exp(-moon*9.)+.05*cloud*cloud+flash*.44);
    c+=vec3(1.3,1.19,.74)*(1.-smoothstep(.038,.042,moon));
    return vec4(c,1.);`],
  [['liubo-sea','luwu-water','qingqiu-lake','realm-basin'], `
    float t=uCustom[0].x;
    float ripple=sin(5.*p.x+11.*p.z+1.3*t)*sin(4.*p.x-9.*p.z-t);
    float glint=pow(max(0.,ripple),4.);
    vec3 c=vec3(.008,.041,.065)+vec3(.042,.17,.231)*(.24+.14*ripple+.61*glint);
    c+=vec3(.19,.32,.48)*max(0.,uCustom[0].y)*glint;
    c+=vec3(.66,.21,.052)*glint*exp(-abs(p.x+4.)*.55);
    return vec4(c,color.a);`],
  [['liubo-stone','luwu-stone','qingqiu-palace','realm-stone'], `
    float t=uCustom[0].x;
    vec2 tile=p.xz*vec2(.74,1.12);
    tile.x+=.5*mod(floor(tile.y),2.);
    vec2 line=abs(fract(tile)-.5);
    float grout=smoothstep(.466,.498,max(line.x,line.y));
    float rain=sin(15.*p.x+9.*p.z+t)*cos(7.*p.x-12.*p.z+.48*t);
    vec3 c=color.rgb*vec3(.74,.88,1.08)+vec3(.027,.073,.11)*(.76+.13*rain);
    c+=vec3(.078,.14,.179)*max(0.,uCustom[0].y);
    return vec4(c*(1.-.53*grout),color.a);`],
  [['liubo-relief','qingqiu-echo','qingqiu-phantom'], `
    vec3 c=color.rgb;
    float lantern=smoothstep(.24,.88,c.r-.31*c.g);
    c=mix(c*vec3(.41,.49,.62)+vec3(.007,.014,.021),vec3(1.19,.38,.056),lantern);
    return vec4(c,color.a);`],
  [['liubo-moonlight','luwu-air','qingqiu-petals','realm-air'], `
    vec2 q=uv-.5;
    float t=uCustom[0].x;
    float falloff=max(0.,1.-4.*dot(q,q));
    float power=.34+.11*sin(1.43*t+p.x*3.4+p.z);
    vec3 tint=mix(vec3(.23,.58,.83),vec3(1.41,.47,.12),1.-step(.5,color.b));
    return vec4(tint*falloff*falloff*power,.37);`],
  [['liubo-fire'], `
    vec2 q=uv-.5;
    float t=uCustom[0].x;
    float heat=max(0.,1.-3.92*dot(q,q));
    float flicker=.89+.11*sin(t*7.21+p.x*5.);
    return vec4(vec3(1.32,.255,.021)*heat*heat*flicker,heat);`],
  [['liubo-seal'], `
    vec2 q=uv*vec2(6.,3.6)-vec2(3.,1.3);
    float seal=1.-smoothstep(.012,.047,abs(length(q)-.81));
    float curtain=.23+.091*sin(q.x*27.+uCustom[0].x);
    return vec4(vec3(.088,.52,.97)*(seal+curtain),1.-smoothstep(.64,1.,uv.y));`],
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
    return vec4(c*(1.-.67*uCustom[2].y),color.a);`],
  [['shanhai-far-ridge'], `
    vec4 mist=uCustom[0];
    vec3 c=color.rgb*uCustom[1].z;
    float fog=smoothstep(.48,.72,uv.y);
    return vec4(mix(mist.rgb,c*(.49+.47*fog),mist.w*(.046+.954*fog)),1.);`]
];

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
  const names={};
  const hooks=[];
  for (const [keys,body] of [...surfaces,...combat(files)]) {
    const source=body.includes('customFragment(') ? body :
      'vec4 customFragment(vec4 color,vec3 p,vec3 n,vec2 uv){'+body+'}';
    const glsl=source.replace(/\/\/[^\n]*/g,'').replace(/\s+/g,' ').replace(/\s*([,;{}=])\s*/g,'$1');
    // These fixed bodies use only two-argument atan and non-negative cues.
    const msl=glsl.replace('vec2 uv){','vec2 uv,constant float4* parameters){')
      .replace(/\bvec([234])\b/g,'float$1').replaceAll('uCustom','parameters')
      .replace(/\batan\(/g,'atan2(').replace(/\bmod\(/g,'fmod(');
    const shader={key:keys[0],glsl,msl};
    for (const key of keys) names[key]=hooks.length;
    hooks.push({shader,variants:body.includes('customFragment(')?[2,3]:[0,1]});
  }
  onCatalog?.(hooks.map(({shader:{key,msl},variants}) => ({shader:{key,msl},variants})));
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
