// SPDX-License-Identifier: Apache-2.0
// Portable CPU-side registry and wire contract. No GPU program is admitted here.
export const PORTABLE_FRAGMENT_LIMITS = Object.freeze({programs:16,sourceBytes:8192,catalogBytes:65536,draws:4096});
const CATALOG = 0x31443353; // S3D1
const DRAWS = 0x31443343; // C3D1
const HEADER = 16, ENTRY = 12, RECORD = 72;
const identifier = /^[A-Za-z_][A-Za-z_0-9]*$/;
const unsupportedToken = /^(?:main|discard|uniform|layout|buffer|shared|attribute|varying|precision|subroutine|[iu]?sampler\w*|[iu]?image\w*|texture\w*|texelFetch\w*|gl_\w*)$/;
const variant = value => Number.isInteger(value) && value >= 0 && value <= 3;
const aligned = n => (n + 3) & ~3;
const dataView = bytes => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
function refuse(reason) { throw new RangeError('Portable CustomShader3D: '+reason); }

function fragmentSource(shader,admission=false) {
  if (!shader || typeof shader.key !== 'string' || !shader.key.length || shader.key.length > 128 || /[^!-~]|[|/]/.test(shader.key))
    refuse('invalid shader key');
  if (shader.glslVertex !== undefined || shader.wgslVertex !== undefined || shader.glslNormal !== undefined || shader.wgslNormal !== undefined)
    refuse('native fragment only profile');
  const text = shader.glsl;
  if (typeof text !== 'string') refuse('native GLSL fragment source required; WGSL is not a native implementation');
  if (admission && (!text.length || text.length > PORTABLE_FRAGMENT_LIMITS.sourceBytes || !/^[\t\n\r\x20-\x7e]+$/.test(text)))
    refuse('invalid or oversized ASCII fragment source');
  return text;
}

// Structural admission prevents replacing the engine entry or declaring external
// input resources. This is not a GLSL sandbox: the host must compile trusted,
// packaged project hooks before drawing and surface any compilation failure.
function validateSource(text) {
  const body = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,' ');
  if (body.includes('/*') || body.includes('*/') || body.includes('#')) refuse('invalid comment or preprocessor in hook');
  const tokens = body.match(/[A-Za-z_][A-Za-z_0-9]*|[^\s]/g) ?? [];
  if (tokens.some(token=>unsupportedToken.test(token))) refuse('unsupported external symbol or declaration');
  let fragment = -1;
  const stack = [];
  for (let i=0;i<tokens.length;i++) {
    const token=tokens[i];
    if (token==='customFragment') {
      if (fragment!==-1 || stack.length!==0) refuse('exactly one top-level customFragment definition required');
      fragment=i;
    }
    if ('([{'.includes(token)) stack.push(token);
    else if (')]}'.includes(token) && stack.pop()!=='([{'[')]}'.indexOf(token)]) refuse('unbalanced hook delimiters');
  }
  if (stack.length || fragment<1) refuse('incomplete customFragment definition');
  const signature=tokens.slice(fragment-1,fragment+15);
  const fixed=['vec4','customFragment','(','vec4',null,',','vec3',null,',','vec3',null,',','vec2',null,')','{'];
  if (signature.length!==fixed.length || fixed.some((token,i)=>token===null ? !identifier.test(signature[i]) : token!==signature[i]))
    refuse('expected vec4 customFragment(vec4,vec3,vec3,vec2)');
}

/** Prepare the exact GLSL hook and native Standard program variant combinations once. */
export function createPortableFragmentRegistry(declarations) {
  if (!Array.isArray(declarations)) refuse('expected explicit fragment declarations');
  if (declarations.length>PORTABLE_FRAGMENT_LIMITS.programs) refuse('program declaration limit');
  const keys=new Map(), programs=[], bySource=new Map();
  let size=HEADER;
  for (const declaration of declarations) {
    const {shader,variants}=declaration??{};
    const source=fragmentSource(shader,true);
    if (!Array.isArray(variants) || !variants.length || !Array.from(variants).every(variant) || new Set(variants).size!==variants.length)
      refuse('invalid or duplicate native program variant');
    let byVariant=bySource.get(source);
    if (!byVariant) {validateSource(source);bySource.set(source,byVariant=new Map());}
    let key=keys.get(shader.key);
    if (key && key.source!==source) refuse('conflicting shader key source');
    if (!key) keys.set(shader.key,key={source,variants:new Map()});
    for (const flags of variants) {
      let id=byVariant.get(flags);
      if (id===undefined) {
        id=programs.length+1;
        size+=ENTRY+aligned(source.length);
        if (id>PORTABLE_FRAGMENT_LIMITS.programs || size>PORTABLE_FRAGMENT_LIMITS.catalogBytes) refuse('program catalog limit');
        byVariant.set(flags,id);programs.push({id,flags,source});
      }
      key.variants.set(flags,id);
    }
  }
  const catalog=new Uint8Array(size), cv=dataView(catalog);
  cv.setUint32(0,CATALOG,true);cv.setUint32(4,programs.length,true);cv.setUint32(8,size,true);
  let offset=HEADER;
  for (const {id,flags,source} of programs) {
    cv.setUint32(offset,id,true);cv.setUint32(offset+4,flags,true);cv.setUint32(offset+8,source.length,true);
    for (let i=0;i<source.length;i++) catalog[offset+ENTRY+i]=source.charCodeAt(i);
    offset+=ENTRY+aligned(source.length);
  }
  return Object.freeze({
    /** Return a fresh catalog snapshot for native admission or context replay. */
    catalog:()=>catalog.slice(),
    /** Records are sorted in actual render-draw order; ordinary draws need no record. */
    draws(drawCount,flags,records) {
      if (!Number.isInteger(drawCount) || drawCount<0 || drawCount>PORTABLE_FRAGMENT_LIMITS.draws) refuse('invalid draw count');
      if (!variant(flags)) refuse('invalid native program variant');
      if (!Array.isArray(records) || records.length>drawCount) refuse('invalid fragment draw records');
      const bytes=new Uint8Array(HEADER+records.length*RECORD),v=dataView(bytes);
      v.setUint32(0,DRAWS,true);v.setUint32(4,drawCount,true);v.setUint32(8,records.length,true);v.setUint32(12,flags,true);
      let last=-1,at=HEADER;
      for (const {index,material} of records) {
        if (!Number.isInteger(index) || index<0 || index>=drawCount) refuse('invalid fragment draw index');
        if (index<=last) refuse('fragment records must follow draw order');
        if (material?.shading!=='standard') refuse('native standard material required');
        const shader=material.shader,source=fragmentSource(shader), key=keys.get(shader.key);
        if (!key) refuse('shader not prepared');
        if (source!==key.source) refuse('admitted shader source changed');
        const id=key.variants.get(flags);
        if (id===undefined) refuse('program variant not prepared');
        if (!(shader.uniforms instanceof Float32Array) || shader.uniforms.length!==16 || !shader.uniforms.every(Number.isFinite))
          refuse('expected sixteen finite float32 uniforms');
        v.setUint32(at,index,true);v.setUint32(at+4,id,true);
        for (let i=0;i<16;i++) v.setFloat32(at+8+4*i,shader.uniforms[i],true);
        at+=RECORD;last=index;
      }
      return bytes;
    }
  });
}

const WFX = 0x31584657, LIGHTING = 0x3154494c, REFLECTION = 0x31464552, MATERIALS = 0x3154414d, POST = 0x31545350,HOOK_CATALOG=0x31534b48,HOOK_DRAWS=0x31444b48;
export const WORLD_FX_MAX_BYTES = 65532;

/** WFX1 is a typed auxiliary region, not a standalone frame. REF1 is bounded planar reflection (v6 in E3DB); MAT1 is composable-v4+ only. */
export function encodeWorldFx(blocks) {
  if (!blocks || typeof blocks!=='object' || Object.keys(blocks).some(key=>!['lighting','catalog','fragments','reflection','materials','post','samplers','hookCatalog','hookDraws','tiled','depthPost','sceneScale','ibl','advancedShadows','uvTransform','billboards','linearFog','skyCube','water','thinTransmission'].includes(key)))
    refuse('unsupported World3D effect block');
  const records=[];let length=HEADER;
  for(const [key,kind] of [['lighting',LIGHTING],['catalog',CATALOG],['fragments',DRAWS],['reflection',REFLECTION],['materials',MATERIALS],['post',POST],['samplers',0x31504d53],['hookCatalog',HOOK_CATALOG],['hookDraws',HOOK_DRAWS],['tiled',0x314c4954],['depthPost',0x31545044],['sceneScale',0x314c5352],['ibl',0x314c4249],['advancedShadows',0x32444853],['uvTransform',0x31545655],['billboards',0x314c4942],['linearFog',0x32474f46],['skyCube',0x31594b53],['water',0x31544157],['thinTransmission',0x314e5254]]) {
    const bytes=Object.hasOwn(blocks,key) ? blocks[key] : undefined;
    if (bytes===undefined) continue;
    if (!(bytes instanceof Uint8Array) || bytes.length<4 || bytes.length%4 || dataView(bytes).getUint32(0,true)!==kind)
      refuse('invalid World3D effect block: '+key);
    length+=8+bytes.length;records.push({kind,bytes});
  }
  // The enclosing World3D frame has only a 16-bit byte count for this region.
  if (length>WORLD_FX_MAX_BYTES) refuse('World3D effects exceed auxiliary region');
  const bytes=new Uint8Array(length),view=dataView(bytes);
  view.setUint32(0,WFX,true);view.setUint32(4,length,true);view.setUint32(8,records.length,true);
  let offset=HEADER;
  for(const record of records) {
    view.setUint32(offset,record.kind,true);view.setUint32(offset+4,record.bytes.length,true);
    bytes.set(record.bytes,offset+8);offset+=8+record.bytes.length;
  }
  return bytes;
}
