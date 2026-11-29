import {readFile,readdir,stat,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {planSinceLedgers} from './contribution-metadata.mjs';
import {fileURLToPath} from 'node:url';
import {logicalPath,fingerprintFile,samePhysicalPath,ownerRelativePath} from './lib/file-identity.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const han=/\p{Script=Han}/u;
const identity=s=>/^(?:https?:\/\/|[RDHVS]\d{3}$|(?:outputs|docs|knowledge-base|registry|experiments|evidence|templates|proposals|work|packages|tests|tools|verification)\/)/.test(s)||/\.(?:md|json|mjs|ts|png|gltf|bin|zip)(?:$|#)/.test(s);
const ignored=new Set(['.superpowers','.agents','.codex','.git','work','node_modules','dist','build','pnpm-store','.pnpm-store','private','raw-logs','traces','screenshots','counterexample-trees']);
// Exact sealed research artifacts are exceptions only to generated build paths.
const sealedVendor=new Map([
 ['knowledge-base/experiments/asset-reference-probe/vendor/three/r186/build/three.core.js','9edde002b066a9a05676a6127f67735b62baf399bdea529f2f7e31657da769e6'],
 ['knowledge-base/experiments/asset-reference-probe/vendor/three/r186/build/three.module.js','9052042d676cb0fdc1ddfefe193053f34b7ac0513a616fdac4535d49987812ea']
]);
// Retain this upstream original at its historical path, separately from reading copies.
const sealedOriginal=new Map([
 ['examples/paragraph-panel/vendor/licenses/libjpeg-turbo-LICENSE.md','96f5b328adbb78eeaaec6980d73fd558cb1e4d62560ed615646bc3cf5e532430'],
 ['knowledge-base/experiments/asset-reference-probe/assets/RiggedSimple/LICENSE.md','4343fbd97e5ecfc4c872a85cb1d755a3006f8848e15135fd6c4534839909bdbb']
]);
const validPath=p=>{try{logicalPath(p);return true;}catch{return false;}};
const excluded=p=>p.split('/').some(x=>ignored.has(x.toLowerCase())||/^\.env(?:\.|$)/i.test(x))&&!sealedVendor.has(p);
const preservedAncestor=p=>[...sealedVendor.keys()].some(x=>x===p||x.startsWith(p+'/'));

function documentationLayout(inventory,files,retainedOriginals,issues){
 const isKnowledgeBase=p=>typeof p==='string'&&/^knowledge-base\//i.test(p);
 const readingFiles=files.filter(x=>isKnowledgeBase(x)&&/\.md$/i.test(x));
 const registryPairs=(inventory.registries??[]).filter(x=>isKnowledgeBase(x.source)||isKnowledgeBase(x.target));
 const layout=inventory.documentationLayout;
 if(layout===undefined){
  if(readingFiles.some(x=>!retainedOriginals.has(x))||registryPairs.length)issues.push('missing documentation layout');
  return;
 }
 const englishRoot='knowledge-base/en/',chineseRoot='knowledge-base/Cns/';
 const entryDocuments=['knowledge-base/README.md','knowledge-base/README.zh-CN.md'];
 if(layout?.schemaVersion!==1||layout?.englishRoot!==englishRoot||layout?.chineseRoot!==chineseRoot||!Array.isArray(layout?.entryDocuments)||JSON.stringify([...layout.entryDocuments].sort())!==JSON.stringify([...entryDocuments].sort()))issues.push('invalid documentation layout');
 for(const item of inventory.documents??[]){
  if(!isKnowledgeBase(item.zh)&&!isKnowledgeBase(item.en)){
   const originalLicensePair=item.kind==='informational_legal'&&item.en==='LICENSE'&&item.zh==='LICENSE.zh-CN.md';
   if(!originalLicensePair){
    if(!validPath(item.en)||!item.en.endsWith('.md')||/\.(?:en|zh-CN)\.md$/i.test(item.en))issues.push(`documentation English default: ${item.en}`);
    if(typeof item.en!=='string'||item.zh!==item.en.slice(0,-3)+'.zh-CN.md')issues.push(`documentation Chinese companion: ${item.zh}`);
    if(validPath(item.en)&&!item.en.split('/').every(x=>/^[A-Za-z0-9._-]+$/.test(x)))issues.push(`documentation filename: ${item.en}`);
   }
   continue;
  }
  const bridge=item.zh===entryDocuments[1]&&item.en===entryDocuments[0];
  if(!bridge){
   if(typeof item.zh!=='string'||!item.zh.startsWith(chineseRoot))issues.push(`documentation Chinese root: ${item.zh}`);
   if(typeof item.en!=='string'||!item.en.startsWith(englishRoot))issues.push(`documentation English root: ${item.en}`);
  }
 }
 for(const item of registryPairs){
  if(typeof item.source!=='string'||!item.source.startsWith(chineseRoot))issues.push(`documentation registry Chinese root: ${item.source}`);
  if(typeof item.target!=='string'||!item.target.startsWith(englishRoot))issues.push(`documentation registry English root: ${item.target}`);
 }
 for(const f of files.filter(x=>isKnowledgeBase(x)&&/\.(?:md|json)$/i.test(x))){
  if(retainedOriginals.has(f))continue;
  if(/\.md$/i.test(f)&&!f.startsWith(englishRoot)&&!f.startsWith(chineseRoot)&&!entryDocuments.includes(f))issues.push(`documentation outside language roots: ${f}`);
  if(f.startsWith(englishRoot)&&!f.split('/').every(x=>/^[A-Za-z0-9._-]+$/.test(x)))issues.push(`documentation filename: ${f}`);
 }
}

function inventoryPathPairs(inventory){
 const pairs=new Map();
 for(const [source,target] of [...(inventory.documents??[]).map(x=>[x.zh,x.en]),...(inventory.registries??[]).map(x=>[x.source,x.target])]){
  if(!validPath(source)||!validPath(target))continue;
  pairs.set(source,target);
  if(source.startsWith('knowledge-base/')&&target.startsWith('knowledge-base/'))pairs.set(source.slice('knowledge-base/'.length),target.slice('knowledge-base/'.length));
  // Registry readings share the KB root as their base, including inventoried repository files.
  pairs.set(path.posix.relative('knowledge-base',source),path.posix.relative('knowledge-base',target));
 }
 return pairs;
}

/** Compare authority with bounded prose translations and exact inventory path pairs. */
function parity(a,b,location,issues,pathPairs){
 if(typeof a!==typeof b||Array.isArray(a)!==Array.isArray(b)){issues.push(`parity shape: ${location}`);return;}
 if(a===null||b===null||typeof a!=='object'){
  // Only an exact inventory source string may use its exact paired target identity.
  if(typeof a==='string'&&pathPairs.get(a)===b)return;
  if(typeof a==='string'&&han.test(a)&&!identity(a)){
   if(a===b)issues.push(`parity untranslated prose: ${location}`);
   const numbers=s=>s.match(/\d+(?:\.\d+)*/g)??[];
   if(JSON.stringify(numbers(a))!==JSON.stringify(numbers(b)))issues.push(`parity numerical prose: ${location}`);
  }else if(a!==b)issues.push(`parity value: ${location}`);
  return;
 }
 const keys=Object.keys(a),other=Object.keys(b);
 if(JSON.stringify(keys.sort())!==JSON.stringify(other.sort())){issues.push(`parity keys: ${location}`);return;}
 for(const k of keys)parity(a[k],b[k],`${location}.${k}`,issues,pathPairs);
}

/** Checks current file identities and structure; it cannot certify prose meaning or authorization. */
export async function checkPublication(inputRoot,derivedInventory){
 const root=path.resolve(inputRoot),issues=[],files=[],retainedOriginals=new Set();
 async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){
  const full=path.join(dir,e.name),rel=path.relative(root,full).replaceAll('\\','/');
  if((excluded(rel)&&!preservedAncestor(rel))||e.name.toLowerCase().endsWith('.tsbuildinfo'))continue;
  if(e.isSymbolicLink()){issues.push(`outside or symbolic file: ${rel}`);continue;}
  if(e.isDirectory())await walk(full);else {
   files.push(rel);
   if(sealedVendor.has(rel)&&sha(await readFile(full))!==sealedVendor.get(rel))issues.push(`sealed vendor hash stale: ${rel}`);
   if(sealedOriginal.has(rel)){
    if(sha(await readFile(full))!==sealedOriginal.get(rel))issues.push(`sealed original hash stale: ${rel}`);
    else retainedOriginals.add(rel);
   }
  }
 }}
 await walk(root);
 const inventory=derivedInventory??JSON.parse(await readFile(path.join(root,'localization.json'),'utf8'));
 if(inventory.schemaVersion!==1||inventory.semanticReview?.status!=='reviewed_with_scope')issues.push('missing scoped semantic review record');
 documentationLayout(inventory,files,retainedOriginals,issues);
 const pathPairs=inventoryPathPairs(inventory);
 const paired=new Set(),seen=new Set();
 async function verifyFile(rel,hash){
  if(!validPath(rel)){issues.push(`invalid listed path: ${rel}`);return;}
  if(excluded(rel)||rel.toLowerCase().endsWith('.tsbuildinfo')){issues.push(`excluded listed file: ${rel}`);return;}
  const full=path.resolve(root,rel);
  if(!full.startsWith(root+path.sep)){issues.push(`outside: ${rel}`);return;}
  if(seen.has(rel))issues.push(`duplicate listed file: ${rel}`);seen.add(rel);
  try{
   let current=root;
   for(const component of rel.split('/')){current=path.join(current,component);if((await lstat(current)).isSymbolicLink()){issues.push(`outside or symbolic file: ${rel}`);return;}}
   // A Windows-readable case alias must not inherit another portable file key.
   const pin=fingerprintFile(root,rel);
   const bytes=await readFile(full);
   // Bind parsing to the same raw snapshot that supplies this hash comparison.
   if(pin.sha256!==hash||sha(bytes)!==hash)issues.push(`hash stale: ${rel}`);
   return bytes.toString('utf8');
  }
  catch(error){issues.push(error?.message?.includes('spelling differs')?`path spelling mismatch: ${rel}`:`missing: ${rel}`);}
 }
 for(const item of inventory.documents??[]){
  paired.add(item.zh);paired.add(item.en);
  const pairedBodies=[];
  for(const [rel,hash] of [[item.zh,item.zhSha256],[item.en,item.enSha256]]){
   const body=await verifyFile(rel,hash);if(body===undefined)continue;
   pairedBodies.push(body);
   // Code blocks and identity lists are shared technical data, not prose links.
   const prose=body.replace(/^```[^\n]*\n.*?^```\s*$/gms,'');
   for(const m of prose.matchAll(/\[[^\]\n]*\]\(([^)\n]+)\)/g)){
    const target=m[1].replace(/^<|>$/g,'').split('#')[0];if(!target||/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target))continue;
    const dest=path.resolve(path.dirname(path.join(root,rel)),decodeURIComponent(target));
    if(!dest.startsWith(root+path.sep)){issues.push(`outside link: ${rel} -> ${target}`);continue;}
    const destRel=path.relative(root,dest).replaceAll('\\','/');
    if(excluded(destRel)||destRel.toLowerCase().endsWith('.tsbuildinfo')){issues.push(`excluded link: ${rel} -> ${target}`);continue;}
    try{
     if(!(await stat(dest)).isFile())issues.push(`missing linked file: ${rel} -> ${target}`);
     else fingerprintFile(root,ownerRelativePath(root,dest));
    }catch{issues.push(`missing or noncanonical link: ${rel} -> ${target}`);}
   }
  }
  // A presence-only check misses a damaged duplicate occurrence in an evidence table.
  if(pairedBodies.length===2&&item.kind!=='informational_legal'){
   const opaque=s=>(s.match(/\b(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{64}|[0-9a-f]{40})\b/gi)??[]).map(x=>x.toLowerCase()).sort();
   if(JSON.stringify(opaque(pairedBodies[0]))!==JSON.stringify(opaque(pairedBodies[1])))issues.push(`opaque identifier occurrence drift: ${item.en}`);
  }
 }
 for(const f of files.filter(x=>/\.md$/i.test(x)))if(!paired.has(f)&&!retainedOriginals.has(f))issues.push(`unlisted reading document: ${f}`);
 const registryFiles=new Set();
 for(const item of inventory.registries??[]){
  registryFiles.add(item.source);registryFiles.add(item.target);
  const source=await verifyFile(item.source,item.sourceSha256),target=await verifyFile(item.target,item.targetSha256);
  if(source===undefined||target===undefined)continue;
  const a=JSON.parse(source),b=JSON.parse(target),meta=b._localization;delete b._localization;
  if(meta?.canonicalSource!==path.basename(item.source)||meta?.canonicalSha256!==sha(source)||meta?.role!=='read_only_translation'||meta?.language!=='en')issues.push(`parity localization authority: ${item.target}`);
  parity(a,b,item.source,issues,pathPairs);
 }
 for(const f of files.filter(x=>/(^|\/)registry\/[^/]+\.json$/.test(x)))if(!registryFiles.has(f))issues.push(`unlisted registry view: ${f}`);
 for(const item of inventory.criticalComments??[]){
  const body=await verifyFile(item.path,item.sha256);
  // Inspect comment text itself so following English code cannot satisfy the rule.
  const comments=body?.match(/\.(?:ps1|py)$/i.test(item.path)?/^[ \t]*#[^\r\n]*/gm:/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g)??[];
  if(body!==undefined&&!comments.some(s=>!han.test(s)&&(s.match(/\b[A-Za-z]{3,}\b/g)??[]).length>=3))issues.push(`missing English comment: ${item.path}`);
 }
 const critical=new Set((inventory.criticalComments??[]).map(x=>x.path));
 for(const f of files.filter(x=>(/^packages\/[^/]+\/src\/.*\.ts$/.test(x)||/^packages\/engine\/(?:web|rendering)\/.*\.ts$/.test(x))&&!x.endsWith('/index.ts'))){
  if(!critical.has(f))issues.push(`unlisted critical source: ${f}`);
 }
 return {documents:inventory.documents?.length??0,registryViews:inventory.registries?.length??0,criticalSourceFiles:inventory.criticalComments?.length??0,issues};
}
const script=fileURLToPath(import.meta.url);
if(process.argv[1]&&samePhysicalPath(path.resolve(process.argv[1]),script)){
 const args=process.argv.slice(2);
 if(args.length>1||args.length===1&&args[0]!=='--contribution')throw Error('Only --contribution is supported');
 const root=fileURLToPath(new URL('..',import.meta.url));
 // Ledgers are refreshed after merges, so the working copy can be behind. Derive the current
 // inventory from everything that changed since they were last brought up to date.
 const derived=args.length?JSON.parse(planSinceLedgers(root,{base:process.env.EGRET_METADATA_BASE||undefined}).outputs['localization.json']):undefined;
 const result=await checkPublication(root,derived);
 if(result.issues.length){console.error(JSON.stringify(result,null,2));process.exitCode=1;}
 else console.log(JSON.stringify({...result,scope:'Structural identities/parity/links only; author review supplies translation meaning and public-content authorization.'}));
}
