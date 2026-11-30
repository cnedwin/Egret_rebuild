// SPDX-License-Identifier: Apache-2.0
// Source/emission policy only. Lexer/named-export parser adapted from the
// first-party SequencePlayback policy; no product module is imported/evaluated.
import {readFileSync,readdirSync,lstatSync,realpathSync} from 'node:fs';
import { projectWorld3dPackage } from '../lib/world3d-boundary.mjs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
// Preserve the frozen policy; only this complete source/emission pair may succeed it.
const m12IncrementalOwnershipSuccessor = [{"path":"packages/runtime/dist/ownership.js","bytes":6711,"sha256":"a26b1fcd8232dc000ed45fc522784668cb5c69b35d187cea21419cf6b3da7b52"},{"path":"packages/runtime/src/ownership.ts","bytes":9594,"sha256":"0b3bdfbba67ba6e9e30a31b7384c3379fc3fb0352b7be8e7425956372bfbbbfd"}];
const declaredRoot=fileURLToPath(new URL('../..',import.meta.url));
const root=realpathSync(declaredRoot);
const platform=process.platform==='win32'?'win32':process.platform;
const physicalAPI=platform==='win32'?path.win32:path.posix;
const bbtbFail=(code,message)=>{const error=Error(message);error.code=code;throw error;};
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
if(process.argv.length!==2)bbtbFail('BBT_BOUNDARY_INPUT','No arguments or external root override is accepted');
if(!physicalAPI.isAbsolute(root)||physicalAPI.relative(root,declaredRoot)!==''||lstatSync(root).isSymbolicLink())bbtbFail('BBT_BOUNDARY_INPUT','Canonical physical owner required');
// Builtins authenticate every exact helper path component and raw bytes first.
let helperFile=root;
for(const [index,part] of ['tools','lib','file-identity.mjs'].entries()){
 if(!readdirSync(helperFile).includes(part))bbtbFail('BBT_BOUNDARY_HELPER','Helper spelling differs');
 helperFile=physicalAPI.join(helperFile,part);const stat=lstatSync(helperFile);
 if(stat.isSymbolicLink()||(index<2?!stat.isDirectory():!stat.isFile()))bbtbFail('BBT_BOUNDARY_HELPER','Helper owner component differs');
}
if(physicalAPI.relative(root,realpathSync(helperFile)).replaceAll('\\','/')!=='tools/lib/file-identity.mjs')bbtbFail('BBT_BOUNDARY_HELPER','Helper has another physical owner');
const helperURL=pathToFileURL(helperFile),helperRaw=readFileSync(helperFile);
if(physicalAPI.relative(helperFile,fileURLToPath(helperURL))!==''||helperRaw.length!==5065||hash(helperRaw)!=='999b355c6e0d03f17853ee05f33abc9fecbb34ad80607963e11f913a4f815569')bbtbFail('BBT_BOUNDARY_HELPER','Shared helper raw bootstrap differs');
const {fingerprintFile,logicalPath,samePhysicalPath}=await import(helperURL.href);
if(!samePhysicalPath(root,declaredRoot,platform))bbtbFail('BBT_BOUNDARY_INPUT','Physical owner differs');
const seen=new Map();
function read(file){logicalPath(file);const pin=fingerprintFile(root,file),raw=readFileSync(path.join(root,file));if(pin.bytes!==raw.length||pin.sha256!==hash(raw))bbtbFail('BBT_BOUNDARY_SOURCE_DRIFT',file);seen.set(file,pin);return raw;}

// Retain the historical pin and admit only the reviewed optional-entry successor.
// This is one complete path and two exact raw identities, never a path wildcard.
// Only the two reviewed optional GL entries extend this exact historical package.
// Reconstruct its full predecessor; unrelated fields and routes remain byte-bound.
// Exact M1.5 package successors; all retained package tuples/inverses remain below.
const m15ResourcePackageSuccessors = [{"base":{"path":"packages/contracts/package.json","bytes":179,"sha256":"fceaef2ae55a77347ce9f99acd2165d36e991d89c76bf0480ff5048f3e7a94a1"},"current":{"path":"packages/contracts/package.json","bytes":319,"sha256":"f40591968003b235cddf38a576c1250a28ef965726750d377f0691a8e6f48e9e"}},{"base":{"path":"packages/engine/package.json","bytes":1567,"sha256":"e01d48a51c0845783afeec93ffcc7674c7980797cd6a9c58cc74ec3f13d2e0c5"},"current":{"path":"packages/engine/package.json","bytes":2167,"sha256":"be2a5a1e13136e99111ebc0fdfa657e4067fbba79647eeb93431395210516143"}},{"base":{"path":"packages/project/package.json","bytes":397,"sha256":"295e6bc8d81a4647f5b99355ea27879563ced216fa2af406c65cc78b95f40945"},"current":{"path":"packages/project/package.json","bytes":621,"sha256":"e6ec9743041ee5489297861ad5ed810021875dae7c041011a0f6d4e754eb6462"}}];
const m15ResourceAtlasPackageSuccessor = [{"base":{"path":"packages/project/package.json","bytes":503,"sha256":"4b4380142316c6ab2f0727eab44c80eff2a21640c701871c6ace3a0ab1b276af"},"current":{"path":"packages/project/package.json","bytes":621,"sha256":"e6ec9743041ee5489297861ad5ed810021875dae7c041011a0f6d4e754eb6462"}}];
// M33-KEYBOARD-CURRENT-BEGIN
// Exact current keyboard additions invert to the unchanged retained package.
const m33KeyboardPackagePairs = [{"base":{"path":"packages/engine/package.json","bytes":2933,"sha256":"afcc7ed24ddd5e73f0ebed1f60b1c1b31d1bac59d2127e0b061c499cfe8e93fe"},"current":{"path":"packages/engine/package.json","bytes":3172,"sha256":"93aa97c85bf7c58d9ff462851f1f63aa101aa3a73bf07d2b0518dc14189cec61"}}];
const m33KeyboardSourcePairs = [{"base":{"path":"packages/engine/src/input.ts","bytes":418,"sha256":"c6be2e7fe994333ea745add616eaaa125be1600c93cafda95cd5e1a4bd1ca35b"},"current":{"path":"packages/engine/src/input.ts","bytes":521,"sha256":"769543b5e34181e2bd23ecc7ba7c0a70ccd16826495c9ef9261410f51a95b9e2"}},{"base":{"path":"packages/engine/dist/input.js","bytes":210,"sha256":"834623a834ac38d8b4c537c613a7d4a8e54100661631b0d11b09f49f6a459f50"},"current":{"path":"packages/engine/dist/input.js","bytes":268,"sha256":"552829011c6e5022b042e9d6acab1cbd4fda112d815f69b201e0a22161e89c5e"}},{"base":{"path":"packages/engine/dist/input.d.ts","bytes":429,"sha256":"bc994dad542569bdb2fca049ad73eb6a4310d4c1dfeb541cd124f71e4ff9e498"},"current":{"path":"packages/engine/dist/input.d.ts","bytes":533,"sha256":"6db9202a2cb5261207254648f83227b510a9d5ebdcea1d82623b7154dc7b8051"}},{"base":{"path":"packages/engine/src/internal/mouseInputFactoryState.ts","bytes":5963,"sha256":"ef3d075050fc7f29c9dd7d94f7542cf23e11e6c9b59a037f5f0f41afa738142f"},"current":{"path":"packages/engine/src/internal/mouseInputFactoryState.ts","bytes":6739,"sha256":"6fef55c1cc4aad67a5fa8f113e022742d6beb95b4faafcc2c03e7e346c83d16a"}},{"base":{"path":"packages/engine/dist/internal/mouseInputFactoryState.js","bytes":4356,"sha256":"bfb0f749f658c2365e8d8a3605f0de8269e2d27cb978a689ef6f3af0b149bbe9"},"current":{"path":"packages/engine/dist/internal/mouseInputFactoryState.js","bytes":4961,"sha256":"82e9331c803fd5cfcfd24cfe7edf10ca20eaded2342cdfd66f4caa48d9a70435"}},{"base":{"path":"packages/engine/dist/internal/mouseInputFactoryState.d.ts","bytes":2847,"sha256":"ee0f110477892343ec32e895c303ca2f81854dcdb7914367a633c0531f12f7bc"},"current":{"path":"packages/engine/dist/internal/mouseInputFactoryState.d.ts","bytes":3258,"sha256":"6e4d93da3abe7b5cfb3f7c32888a2214ff47ff90b5a932de0ba91beec09d2836"}}];
function m33KeyboardPackageSuccessor(expected,raw){
 const pair=m33KeyboardPackagePairs[0],digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 if(expected?.path!==pair.base.path||raw.length!==pair.current.bytes||digest(raw)!==pair.current.sha256)return false;
 const value=JSON.parse(raw.toString('utf8'));
 if(JSON.stringify(value.exports['./web/keyboard'])!==JSON.stringify({types:'./dist/web/keyboard.d.ts',import:'./dist/web/keyboard.js'})||JSON.stringify(value.imports['#egret-keyboard-input'])!==JSON.stringify({types:'./dist/keyboardInput.d.ts',import:'./dist/keyboardInput.js'}))return false;
 delete value.exports['./web/keyboard'];delete value.imports['#egret-keyboard-input'];
 const previous=Buffer.from(JSON.stringify(value,null,2)+'\n');
 if(previous.length!==pair.base.bytes||digest(previous)!==pair.base.sha256)return false;
 return JSON.stringify(expected)===JSON.stringify(pair.base)||m31UiPackageSuccessor(expected,previous);
}
// M33-KEYBOARD-CURRENT-END

// M3-POINTER-PACKAGE-BEGIN
// Two exact current packages invert to their retained predecessors; no old row changes.
const m3PointerPackageSuccessors = [{"base":{"path":"packages/engine/package.json","bytes":2167,"sha256":"be2a5a1e13136e99111ebc0fdfa657e4067fbba79647eeb93431395210516143"},"current":{"path":"packages/engine/package.json","bytes":2494,"sha256":"65d0583089d297c3e9d0cc39fb653a9d3642b04081f34d5341b6f5d74a9f1951"}},{"base":{"path":"packages/runtime/package.json","bytes":327,"sha256":"b9294c479d38614dd8866adcd8775f5d6f43c787d9b08c8ef54371e426cb5032"},"current":{"path":"packages/runtime/package.json","bytes":471,"sha256":"97b2d4678df4fd137b681a54511ce625935accfc3014da4800902f4a241c8db1"}}];
const m3RuntimePackagePredecessor = "{\n  \"name\": \"@egret/runtime\",\n  \"version\": \"0.0.0\",\n  \"private\": true,\n  \"type\": \"module\",\n  \"exports\": {\n    \".\": { \"types\": \"./dist/index.d.ts\", \"import\": \"./dist/index.js\" },\n    \"./text\": { \"types\": \"./dist/text/index.d.ts\", \"import\": \"./dist/text/index.js\" }\n  },\n  \"dependencies\": { \"@egret/contracts\": \"workspace:*\" }\n}\n";
function m3PointerPackageSuccessor(expected, raw) {
  const pair=m3PointerPackageSuccessors.find(row=>row.base.path===expected?.path);
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  if(!pair||raw.length!==pair.current.bytes||digest(raw)!==pair.current.sha256)return false;
  const value=JSON.parse(raw.toString('utf8'));
  const remove=(key,mapping)=>{if(JSON.stringify(value.exports[key])!==JSON.stringify(mapping))return false;delete value.exports[key];return true;};
  let predecessor;
  if(expected.path==='packages/engine/package.json') {
    if(!remove('./input',{types:'./dist/input.d.ts',import:'./dist/input.js'})
      ||!remove('./web/pointer',{types:'./dist/web/pointer.d.ts',import:'./dist/web/pointer.js'})
      ||JSON.stringify(value.imports['#egret-pointer-input'])!==JSON.stringify({types:'./dist/pointerInput.d.ts',import:'./dist/pointerInput.js'}))return false;
    delete value.imports['#egret-pointer-input'];
    predecessor=Buffer.from(JSON.stringify(value,null,2)+String.fromCharCode(10));
  } else {
    if(!remove('./input',{types:'./dist/input/index.d.ts',import:'./dist/input/index.js'})
      ||JSON.stringify(value)!==JSON.stringify(JSON.parse(m3RuntimePackagePredecessor)))return false;
    predecessor=Buffer.from(m3RuntimePackagePredecessor);
  }
  if(predecessor.length!==pair.base.bytes||digest(predecessor)!==pair.base.sha256)return false;
  return expected.bytes===pair.base.bytes&&expected.sha256===pair.base.sha256
    ||m15ResourcePackageSuccessor(expected,predecessor);
}
// M3-POINTER-PACKAGE-END

// M22-SEQUENCE-SUCCESSOR-BEGIN
// Exact optional sequence profile; preceding source/package groups remain immutable.
const m22SequencePackagePairs = [{"base":{"path":"packages/engine/package.json","bytes":2591,"sha256":"817ff4de665885cae85bb3563aeb80f2955eda5c9fda3d0954e1a0a7c513bcc5"},"current":{"path":"packages/engine/package.json","bytes":2933,"sha256":"afcc7ed24ddd5e73f0ebed1f60b1c1b31d1bac59d2127e0b061c499cfe8e93fe"}},{"base":{"path":"packages/runtime/package.json","bytes":568,"sha256":"cb9822d5bbc457edf1256a98d2a7437ee8e13bc58caffe9914afdaa9345ef8c3"},"current":{"path":"packages/runtime/package.json","bytes":686,"sha256":"4d420a3f9896562972c959a1aeaeb5a7cb3e6e74e0fd47595a011f08665741c0"}}];
const m22SequenceSourcePairs = [{"base":{"path":"packages/engine/src/Engine.ts","bytes":25315,"sha256":"ad13f34fd2229c081dd185322918a0043624eed36a8a06f69d7915991aa2110d"},"current":{"path":"packages/engine/src/Engine.ts","bytes":27132,"sha256":"9fedacae6f7b73dfbcf9e947aa361e2a8f11d6d0fd3ca4dfd36ebc26c6be8a33"}},{"base":{"path":"packages/engine/dist/Engine.js","bytes":22046,"sha256":"42ea7f41b79061115a2ed3ac9312163201ca0a942627c8279b3484bf5a9b5239"},"current":{"path":"packages/engine/dist/Engine.js","bytes":23756,"sha256":"83050b49d34c654f94e887d676419cb43fa4653dff4d2105f3ba9cfd5744a6b9"}},{"base":{"path":"packages/engine/src/sequencePlayback.ts","bytes":13644,"sha256":"dd72d68e12037cbfe4fb47d20e3133ed07ec1af14f88cb76bab1d3241a35c4f6"},"current":{"path":"packages/engine/src/sequencePlayback.ts","bytes":13879,"sha256":"8673bd380e3c0b4e2b535dc11f4698867d42bb6331788d37b65bf81f8754c4d6"}},{"base":{"path":"packages/engine/dist/sequencePlayback.js","bytes":12959,"sha256":"d608693c9d2a6219feba89fe5e357e2a4325331417a6e66fa41692896ad3980d"},"current":{"path":"packages/engine/dist/sequencePlayback.js","bytes":13139,"sha256":"2ff3c2561326a8d101720becf3a9444448e22c698f8c342222dd96335fbabe6e"}},{"base":{"path":"packages/engine/dist/sequencePlayback.d.ts","bytes":819,"sha256":"acca205bef6b10938ea7ab0e6e3c8e193a161bfe8cc42efc5ace0e4476b007d7"},"current":{"path":"packages/engine/dist/sequencePlayback.d.ts","bytes":933,"sha256":"4297f7a6267b3ff97aa61e0001321f9f20352334ab2862ca4bfb5fe1c08f853d"}},{"base":{"path":"packages/engine/src/resources.ts","bytes":325,"sha256":"db405ec5a4de624e74b1d0f05950d3527126c341b76b44bbc42ec49718e06d04"},"current":{"path":"packages/engine/src/resources.ts","bytes":511,"sha256":"90c1864d75bffd32a02c20319e32e8c156f030cd7ada4c729ca2c4fa0fe6256a"}},{"base":{"path":"packages/engine/dist/resources.js","bytes":231,"sha256":"6f0f57d9eaa19c6831d1085eee3cae26666fe67cd76774c0d9f901eeadc97562"},"current":{"path":"packages/engine/dist/resources.js","bytes":289,"sha256":"782db97f1c067225f74111696cd51bcc15db02929ae41b940b94d166be30bf31"}},{"base":{"path":"packages/engine/dist/resources.d.ts","bytes":325,"sha256":"65f26f39e5692313250696adebba1c17b5eb9f21ce07fe0c22080920775589c2"},"current":{"path":"packages/engine/dist/resources.d.ts","bytes":511,"sha256":"c44ea7667725102c0a57aac82d2e16fae9ae62b0fb36eeb4f4bcfc3ac9623844"}},{"base":{"path":"packages/engine/web/resources.ts","bytes":1909,"sha256":"beebdb71e9a1e03d7c18f6a8f649f451c50d5cccd1b2a89cb10ee99702eb6891"},"current":{"path":"packages/engine/web/resources.ts","bytes":5556,"sha256":"a562f3774e27b79a472d1940b9dca57940c63364a4695516488e94dfd1e1d0e2"}},{"base":{"path":"packages/engine/dist/web/resources.js","bytes":1386,"sha256":"2b40df1b56ee6a78f2aa7f19355e92c04d594afb80fbf0340266c77cd4d0305a"},"current":{"path":"packages/engine/dist/web/resources.js","bytes":4131,"sha256":"c4b6d4acbc38ee0653bf0cf7bbbeb6fe3c5fddae45d184ffb71d77d5591d13bf"}},{"base":{"path":"packages/engine/dist/web/resources.d.ts","bytes":810,"sha256":"f01106264b029449c8406a9481f11de449f5df512fa758ef197093ae183dc10e"},"current":{"path":"packages/engine/dist/web/resources.d.ts","bytes":1640,"sha256":"545df2b849dc8013afb105dc3b85e8fc3ec9656ece4d1eff11f185e5e30b1216"}},{"base":{"path":"packages/engine/src/internal/textFieldFactoryState.ts","bytes":1535,"sha256":"8602e59028681b31fa2156c1e725290f4eb8a782f5324b7c3c2b22e549279014"},"current":{"path":"packages/engine/src/internal/textFieldFactoryState.ts","bytes":1829,"sha256":"fbd5e1211ed000fde0397dff98de6c706ffbc8f2e18c48b3d1578361421e1624"}},{"base":{"path":"packages/engine/dist/internal/textFieldFactoryState.js","bytes":1108,"sha256":"fa69fb138980f01bfda9cf70214705a89f88de52435a8d59abe51a2e729c7568"},"current":{"path":"packages/engine/dist/internal/textFieldFactoryState.js","bytes":1209,"sha256":"320085d19f32fdf1957b356709b114897364d0bd48f10fbe4c57da6d0d06468e"}},{"base":{"path":"packages/engine/dist/internal/textFieldFactoryState.d.ts","bytes":699,"sha256":"83f64ae1033b24455c6548e98f291d51ea625135ac00708cac2bea6fd78ee2de"},"current":{"path":"packages/engine/dist/internal/textFieldFactoryState.d.ts","bytes":777,"sha256":"c26a508556e57c4669081aa370897194e66575dcee85cd56ab0fba1b85805da1"}},{"base":{"path":"packages/runtime/src/assetManagerOwnerState.ts","bytes":4195,"sha256":"876d4e019270abda5ac30b710ee2aeec6ebd71dc78a5c5b9d05231e04b5cef15"},"current":{"path":"packages/runtime/src/assetManagerOwnerState.ts","bytes":5440,"sha256":"d7bc393df5ae03a252e1803a788b42faa23f4debfa606f01f66c9c074a5cdb79"}},{"base":{"path":"packages/runtime/dist/assetManagerOwnerState.js","bytes":2888,"sha256":"9db66146430152ab5a0d07f704d9b27f5daa70834981ac33b5e9eb1194de563a"},"current":{"path":"packages/runtime/dist/assetManagerOwnerState.js","bytes":4102,"sha256":"864a608dccaf23b7df91758416c229dc7f19afce1529214893648a6d6827608e"}},{"base":{"path":"packages/runtime/dist/assetManagerOwnerState.d.ts","bytes":2182,"sha256":"e3aeb01ae81c8c318bd8e35e9c63691658833953d10351cfa817838fcfaae6bb"},"current":{"path":"packages/runtime/dist/assetManagerOwnerState.d.ts","bytes":2453,"sha256":"b5f503523de0c2601bcb7f799f703a6b8b94d0ef7628e57d1b087bc3b7719435"}},{"base":{"path":"packages/runtime/src/ownership.ts","bytes":9816,"sha256":"1510c8ae9fb345b9dbd39cf3fb820acd1937ec73729af1ccc87765948194fd18"},"current":{"path":"packages/runtime/src/ownership.ts","bytes":9855,"sha256":"cb3f8463303927329d88800578b3e7a3882eb27663bd478a4ec69a7ea8b38e71"}},{"base":{"path":"packages/runtime/dist/ownership.d.ts","bytes":4326,"sha256":"6a7bcbcd81f736a8952217b07909f455bb811fa41595ddeaa81100df115bd44e"},"current":{"path":"packages/runtime/dist/ownership.d.ts","bytes":4365,"sha256":"33121d6df9a0eba7db600b2607ba9deb1d244d5639f83e79a740d7259fe72c86"}},{"base":{"path":"packages/engine/src/ui/index.ts","bytes":409,"sha256":"9ca17e7bc2f991957971def9860c99918ead58399912e65a9780211890a3aa48"},"current":{"path":"packages/engine/src/ui/index.ts","bytes":446,"sha256":"6c2d2918abe6f4090a88fbed67950255ad987c48d2f3f0169cc2342a73357959"}},{"base":{"path":"packages/engine/dist/ui/index.d.ts","bytes":405,"sha256":"d688771a3fa804d3b23292aaaad656846dd70ea1c94fdc982d284733b794ce7c"},"current":{"path":"packages/engine/dist/ui/index.d.ts","bytes":442,"sha256":"a32ddd032f7bc5276665e37a318b44c177fadd21e1cf0fc01392f2110043b0ac"}},{"base":{"path":"packages/engine/src/ui/types.ts","bytes":6682,"sha256":"6e4134d6518f816f416a3a2cc7b2ce7baf11a220755a93fdec0e79ec6c1f4ec9"},"current":{"path":"packages/engine/src/ui/types.ts","bytes":7178,"sha256":"d9af4b4876a47f36547ece782a55b8aa86d3574663a83207ebdbb3658e4c58eb"}},{"base":{"path":"packages/engine/dist/ui/types.d.ts","bytes":6689,"sha256":"0f599f4f622a8339e92bfc45b1debb95ea905f12536d7cd594704d86aad78aa9"},"current":{"path":"packages/engine/dist/ui/types.d.ts","bytes":7185,"sha256":"09af413d3ea48c94478ca1e88eabb6112e330ac934624b0563efd894a160b51f"}},{"base":{"path":"packages/engine/src/ui/uiRoot.ts","bytes":49636,"sha256":"fc7e364ca14a63cfd21cb4688a77a15393fc51622cc8246f2803232702da098b"},"current":{"path":"packages/engine/src/ui/uiRoot.ts","bytes":56855,"sha256":"2996e1293e544771adbd62888b555a980dc1012ff947954772f6a85854a8df27"}},{"base":{"path":"packages/engine/dist/ui/uiRoot.js","bytes":44969,"sha256":"e48bffc5adb71cabf40e1ee44444f82a60a1e3f91c99e206b2d08671f13d8ac6"},"current":{"path":"packages/engine/dist/ui/uiRoot.js","bytes":51640,"sha256":"ce9105fd69411fd41580bd9b12ed845d6578f4bbe8c03a0592b4df1b387f682d"}}];
function m22SequencePackageSuccessor(expected,raw){
 if(m33KeyboardPackageSuccessor(expected,raw))return true;
 const pair=m22SequencePackagePairs.find(pair=>pair.base.path===expected?.path),digest=raw=>createHash('sha256').update(raw).digest('hex');
 if(!pair||raw.length!==pair.current.bytes||digest(raw)!==pair.current.sha256)return false;
 const value=JSON.parse(raw.toString('utf8'));
 const entries=expected.path==='packages/runtime/package.json'
  ? [['./paragraph',{types:'./dist/paragraph/index.d.ts',import:'./dist/paragraph/index.js'}]]
  : [['./paragraph',{types:'./dist/paragraph.d.ts',import:'./dist/paragraph.js'}],['./web/paragraph',{types:'./dist/web/paragraph.d.ts',import:'./dist/web/paragraph.js'}],['./animation',{types:'./dist/animation/index.d.ts',import:'./dist/animation/index.js'}]];
 for(const [name,mapping]of entries){if(JSON.stringify(value.exports[name])!==JSON.stringify(mapping))return false;delete value.exports[name];}
 const previous=Buffer.from(JSON.stringify(value,null,2)+'\n');
 if(previous.length!==pair.base.bytes||digest(previous)!==pair.base.sha256)return false;
 return JSON.stringify(expected)===JSON.stringify(pair.base)||m31UiPackageSuccessor(expected,previous);
}
// M22-SEQUENCE-SUCCESSOR-END

// M31-UI-SUCCESSOR-BEGIN
// Exact current UI identities preserve all preceding package and source groups.
const m31UiPackagePairs = [{"base":{"path":"packages/engine/package.json","bytes":2494,"sha256":"65d0583089d297c3e9d0cc39fb653a9d3642b04081f34d5341b6f5d74a9f1951"},"current":{"path":"packages/engine/package.json","bytes":2591,"sha256":"817ff4de665885cae85bb3563aeb80f2955eda5c9fda3d0954e1a0a7c513bcc5"}},{"base":{"path":"packages/runtime/package.json","bytes":471,"sha256":"97b2d4678df4fd137b681a54511ce625935accfc3014da4800902f4a241c8db1"},"current":{"path":"packages/runtime/package.json","bytes":568,"sha256":"cb9822d5bbc457edf1256a98d2a7437ee8e13bc58caffe9914afdaa9345ef8c3"}}];
const m31UiSourcePairs = [{"base":{"path":"packages/engine/dist/Engine.js","bytes":21169,"sha256":"61e9613b37d886859d2f11ed23b889684b24a0aba39b4d8f324fb2d5a003f933"},"current":{"path":"packages/engine/dist/Engine.js","bytes":22046,"sha256":"42ea7f41b79061115a2ed3ac9312163201ca0a942627c8279b3484bf5a9b5239"}},{"base":{"path":"packages/engine/src/Engine.ts","bytes":24333,"sha256":"ee2e61e0e038ae425e26bc9913da38b80cfe9117b782f0712c3ebeca51f92cfd"},"current":{"path":"packages/engine/src/Engine.ts","bytes":25315,"sha256":"ad13f34fd2229c081dd185322918a0043624eed36a8a06f69d7915991aa2110d"}}];
// Exact optional editing package inverses; retained package rows remain original.
const nativeEditingPackagePairs = [{"base":{"path":"packages/engine/package.json","bytes":3172,"sha256":"93aa97c85bf7c58d9ff462851f1f63aa101aa3a73bf07d2b0518dc14189cec61"},"current":{"path":"packages/engine/package.json","bytes":3514,"sha256":"5a25b72eb6843c22f4b47e949f8c761dc679fee6865fe4dc6a7dc302b01228db"}},{"base":{"path":"packages/runtime/package.json","bytes":686,"sha256":"4d420a3f9896562972c959a1aeaeb5a7cb3e6e74e0fd47595a011f08665741c0"},"current":{"path":"packages/runtime/package.json","bytes":795,"sha256":"2533e015708632dd8f536b54835021d62e34a2be535ecd97c07f47610f61aa8f"}}];
function nativeEditingPackageSuccessor(expected,raw){
 const pair=nativeEditingPackagePairs.find(pair=>pair.base.path===expected?.path),digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 if(!pair||raw.length!==pair.current.bytes||digest(raw)!==pair.current.sha256)return false;
 const value=JSON.parse(raw.toString('utf8'));
 if(JSON.stringify(value.exports['./ui/editing'])!==JSON.stringify({types:'./dist/ui/editing.d.ts',import:'./dist/ui/editing.js'}))return false;
 delete value.exports['./ui/editing'];
 if(expected.path==='packages/engine/package.json'){
  if(JSON.stringify(value.exports['./web/editing'])!==JSON.stringify({types:'./dist/web/editing.d.ts',import:'./dist/web/editing.js'})||JSON.stringify(value.imports['#egret-text-editor'])!==JSON.stringify({types:'./dist/ui/textEditor.d.ts',import:'./dist/ui/textEditor.js'}))return false;
  delete value.exports['./web/editing'];delete value.imports['#egret-text-editor'];
 }
 const previous=Buffer.from(JSON.stringify(value,null,2)+'\n');
 if(previous.length!==pair.base.bytes||digest(previous)!==pair.base.sha256)return false;
 return JSON.stringify(expected)===JSON.stringify(pair.base)||m31UiPackageSuccessor(expected,previous);
}
// AUTHORED-SCENE-PACKAGE-BEGIN
// Only the exact authored-scene package may project to its complete predecessor.
const authoredScenePackagePair = {"base":{"path":"packages/engine/package.json","bytes":3514,"sha256":"5a25b72eb6843c22f4b47e949f8c761dc679fee6865fe4dc6a7dc302b01228db"},"current":{"path":"packages/engine/package.json","bytes":3662,"sha256":"32bdc997a04e80bc65fc014a174a46e874b565960703d005850be6120811beec"}};
function projectAuthoredScenePackage(raw){
  const {base,current}=authoredScenePackagePair,digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  if(raw.length!==current.bytes||digest(raw)!==current.sha256)return raw;
  const value=JSON.parse(raw.toString('utf8'));
  if(JSON.stringify(value.exports['./scene3d/authoring'])!=="{\"types\":\"./dist/rendering/scene3dAuthoring.d.ts\",\"import\":\"./dist/rendering/scene3dAuthoring.js\"}")return raw;
  delete value.exports['./scene3d/authoring'];
  const prior=Buffer.from(JSON.stringify(value,null,2)+'\n');
  return prior.length===base.bytes&&digest(prior)===base.sha256?prior:raw;
}
// AUTHORED-SCENE-PACKAGE-END
function m31UiPackageSuccessor(expected,raw){
 if(expected?.path==='packages/engine/package.json')raw=projectAuthoredScenePackage(projectWorld3dPackage(raw));
 if(nativeEditingPackageSuccessor(expected,raw))return true;
 if(m22SequencePackageSuccessor(expected,raw))return true;
 const pair=m31UiPackagePairs.find(pair=>pair.base.path===expected?.path),digest=raw=>createHash('sha256').update(raw).digest('hex');
 if(!pair||raw.length!==pair.current.bytes||digest(raw)!==pair.current.sha256)return false;
 const value=JSON.parse(raw.toString('utf8'));
 if(JSON.stringify(value.exports['./ui'])!==JSON.stringify({types:'./dist/ui/index.d.ts',import:'./dist/ui/index.js'}))return false;
 delete value.exports['./ui'];const predecessor=Buffer.from(JSON.stringify(value,null,2)+'\n');
 if(predecessor.length!==pair.base.bytes||digest(predecessor)!==pair.base.sha256)return false;
 return JSON.stringify(expected)===JSON.stringify(pair.base)||m3PointerPackageSuccessor(expected,predecessor);
}
// M31-UI-SUCCESSOR-END

function m15ResourcePackageSuccessor(expected, raw) {
  const pair=[...m15ResourcePackageSuccessors,...m15ResourceAtlasPackageSuccessor].find(row=>row.base.path===expected?.path
    &&row.base.bytes===expected.bytes&&row.base.sha256===expected.sha256);
  if(!pair)return false;
  const bytes=Buffer.from(raw),digest=raw=>createHash('sha256').update(raw).digest('hex');
  if(bytes.length!==pair.current.bytes||digest(bytes)!==pair.current.sha256)return false;
  const value=JSON.parse(bytes.toString('utf8'));
  const remove=(key,mapping)=>{if(JSON.stringify(value.exports[key])!==JSON.stringify(mapping))return false;delete value.exports[key];return true;};
  const resourceIndex={types:'./dist/resources/index.d.ts',import:'./dist/resources/index.js'};
  if(expected.path==='packages/contracts/package.json') {
    if(!remove('./resources',resourceIndex))return false;
  } else if(expected.path==='packages/project/package.json') {
    if(!remove('./resources',resourceIndex))return false;
    if(expected.bytes===397&&!remove('./atlas',{types:'./dist/atlas/index.d.ts',import:'./dist/atlas/index.js'}))return false;
  } else {
    if(!remove('./resources',{types:'./dist/resources.d.ts',import:'./dist/resources.js'})
      ||!remove('./web/resources',{types:'./dist/web/resources.d.ts',import:'./dist/web/resources.js'})
      ||JSON.stringify(value.imports['#egret-manifest-resources'])!==JSON.stringify({types:'./dist/manifestResourceState.d.ts',import:'./dist/manifestResourceState.js'}))return false;
    delete value.imports['#egret-manifest-resources'];
    if(!remove('./webgl2',{types:'./dist/web/webgl2.d.ts',import:'./dist/web/webgl2.js'})
      ||!remove('./webgl2/scene3d',{types:'./dist/web/webgl2Scene3d.d.ts',import:'./dist/web/webgl2Scene3d.js'}))return false;
  }
  let predecessor=JSON.stringify(value,null,2)+'\n';
  if(expected.path==='packages/contracts/package.json'){
    const expanded="  \"exports\": {\n    \".\": {\n      \"types\": \"./dist/index.d.ts\",\n      \"import\": \"./dist/index.js\"\n    }\n  }",compact="  \"exports\": { \".\": { \"types\": \"./dist/index.d.ts\", \"import\": \"./dist/index.js\" } }";
    if(predecessor.split(expanded).length!==2)return false;
    predecessor=predecessor.replace(expanded,compact);
  }
  const prior=Buffer.from(predecessor);
  return prior.length===expected.bytes&&digest(prior)===expected.sha256;
}

function m14EnginePackageSuccessor(expected, raw) {
  const bytes = Buffer.from(raw);
  if (expected?.path !== 'packages/engine/package.json' || expected.bytes !== 1567
      || expected.sha256 !== 'e01d48a51c0845783afeec93ffcc7674c7980797cd6a9c58cc74ec3f13d2e0c5' || bytes.length !== 1799
      || createHash('sha256').update(bytes).digest('hex') !== 'c106c84b479f88ac1570418a21672b6148b1bdd0b870631198c359d467f2f0c7') return false;
  const value = JSON.parse(bytes.toString('utf8'));
  const entries = {"./webgl2":{"types":"./dist/web/webgl2.d.ts","import":"./dist/web/webgl2.js"},"./webgl2/scene3d":{"types":"./dist/web/webgl2Scene3d.d.ts","import":"./dist/web/webgl2Scene3d.js"}};
  for (const [name, mapping] of Object.entries(entries)) {
    if (JSON.stringify(value.exports[name]) !== JSON.stringify(mapping)) return false;
    delete value.exports[name];
  }
  const prior = Buffer.from(JSON.stringify(value, null, 2) + '\n');
  return prior.length === expected.bytes && createHash('sha256').update(prior).digest('hex') === expected.sha256;
}

function bbtbAtlasPackageSuccessor(expected, raw) {
  return expected?.path === 'packages/project/package.json'
    && expected.bytes === 397 && expected.sha256 === '295e6bc8d81a4647f5b99355ea27879563ced216fa2af406c65cc78b95f40945'
    && raw.length === 503 && hash(raw) === '4b4380142316c6ab2f0727eab44c80eff2a21640c701871c6ace3a0ab1b276af';
}

// M2.1 dev-only dependency identities; historical package and lock pins remain intact.
const m21ContentConfigurationPairs = [{"base":{"path":"package.json","bytes":1108,"sha256":"16a969b9a50653b1733893c59ee4cd1d29845208c11bd182036bc585372834d0"},"current":{"path":"package.json","bytes":1165,"sha256":"6e9855e62a56dafb463a293b2a5955fc70d552fe0c658cd3f99e6034dd983ced"}},{"base":{"path":"pnpm-lock.yaml","bytes":9017,"sha256":"79383095fd4bb2bb4682a12f9651d9a876a01fc6dc1326d09bc0ad587db23084"},"current":{"path":"pnpm-lock.yaml","bytes":9876,"sha256":"7bf20612bfb56d834d35106fa29b0684314e60e3dbc6f83d04aef36bb44549e9"}}];
// M24-SPINE-CURRENT-BEGIN
// Only these exact complete predecessor identities may select the integrated revision.
const m24SpineSourcePairs = [{"base":{"path":"packages/engine/dist/Engine.d.ts","bytes":4824,"sha256":"67864a735d8a100219821eb9b542346cad169819abc57e2ae4f6a4d5a1b6a7b5"},"current":{"path":"packages/engine/dist/Engine.d.ts","bytes":5576,"sha256":"77a535493e1224c3df9364cbf7578d041a3f35bf882ef748407e2286291bbabd"}},{"base":{"path":"packages/engine/dist/Engine.js","bytes":23756,"sha256":"83050b49d34c654f94e887d676419cb43fa4653dff4d2105f3ba9cfd5744a6b9"},"current":{"path":"packages/engine/dist/Engine.js","bytes":25052,"sha256":"5a9ab652df0cd369f062468174133f00c31dda7d135dd2dee8c02ea87509f46e"}},{"base":{"path":"packages/engine/dist/index.d.ts","bytes":4196,"sha256":"74dcf197b05678d39f9946dd49ab5ac20ad2e04cc5aa2ba72ab1c4e9f973d134"},"current":{"path":"packages/engine/dist/index.d.ts","bytes":4337,"sha256":"7668be2213f241d88278761845f1b253d75461d61988d8ce791deb33aaa94166"}},{"base":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":187635,"sha256":"c23ac47a7a5176ac91f56d70055ae2cf00b9bf22ba2ff2323b0e6019ec6853f3"},"current":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":194045,"sha256":"719568799281dc35ae3d5ed2b9e503d276b43d6995f694ee8229b57e33f3e12f"}},{"base":{"path":"packages/engine/src/Engine.ts","bytes":27132,"sha256":"9fedacae6f7b73dfbcf9e947aa361e2a8f11d6d0fd3ca4dfd36ebc26c6be8a33"},"current":{"path":"packages/engine/src/Engine.ts","bytes":28957,"sha256":"d6c2fc20246db6b2f0d590a065ba7312356ddd901b18a6feb97886c97e673bde"}},{"base":{"path":"packages/engine/src/index.ts","bytes":4162,"sha256":"c83485f3f51530025dd0567d4f7685930a8171821dd04d6916dfa9f8241d1fad"},"current":{"path":"packages/engine/src/index.ts","bytes":4307,"sha256":"312e2dfadc24c1195311b68741c80a77109d36855d1820cc18c8c10e6184f9db"}},{"base":{"path":"packages/engine/web/WebGPUHost.ts","bytes":190117,"sha256":"f3d324c1357ecce0f2f4067d017d2ae88886c5e26fe7458df0b5d16e59fdfb93"},"current":{"path":"packages/engine/web/WebGPUHost.ts","bytes":195968,"sha256":"cdcaef7f728507e3407e7ffd3e827ee164d9cd5f1597458fefc3685bde0e75ac"}},{"base":{"path":"packages/runtime/dist/Scope.d.ts","bytes":776,"sha256":"db9af884acd7e62fe89f71f9525da55046a000652c02be27ff6813d0ae9fa2ac"},"current":{"path":"packages/runtime/dist/Scope.d.ts","bytes":909,"sha256":"09895cf2631b648e5f7a13b28fd44f6d2cb34b5782055d7099c899d84b37cc8a"}},{"base":{"path":"packages/runtime/dist/Scope.js","bytes":4927,"sha256":"f49aff05fbef7adde7e96bb36f968ea2cbfb64b2875ba10a6c07f9455d1307ab"},"current":{"path":"packages/runtime/dist/Scope.js","bytes":5113,"sha256":"8565aadd35a4ebf6293e29a43ea9fa6079f7721e620895e577ebf47745476730"}},{"base":{"path":"packages/runtime/dist/Stage.js","bytes":1170,"sha256":"06a06d17ec70f30ddc16692eb2fc7434cbf609e07f05328c48e48b72674e864d"},"current":{"path":"packages/runtime/dist/Stage.js","bytes":1340,"sha256":"a6709e5c3338ba4bcdb8afc06888a4ddb3056ab5408cfda32ffac8aba7cf82a9"}},{"base":{"path":"packages/runtime/dist/displayTreeState.d.ts","bytes":5856,"sha256":"ff47fc399e00d4715ca519354083aa44e812ffae9c8bafe96f2e48b651bfccff"},"current":{"path":"packages/runtime/dist/displayTreeState.d.ts","bytes":6093,"sha256":"8a226f508c3a29e6368dd876debc26c12225719d135a2bcbd46d31618541f159"}},{"base":{"path":"packages/runtime/dist/displayTreeState.js","bytes":17075,"sha256":"c7f4b2dc7895c9f14c532be2ef752fe54d7eeefba0716f2bf549e460864b0b0f"},"current":{"path":"packages/runtime/dist/displayTreeState.js","bytes":17568,"sha256":"95fd7624cf06ab8969d3864c33a468f835781880db8fab17f1972477858a8bbc"}},{"base":{"path":"packages/runtime/dist/ownership.d.ts","bytes":4365,"sha256":"33121d6df9a0eba7db600b2607ba9deb1d244d5639f83e79a740d7259fe72c86"},"current":{"path":"packages/runtime/dist/ownership.d.ts","bytes":4799,"sha256":"1472f3f383aca0955159e839c50d0674ca122a708078b84b058b33b3aa0ff776"}},{"base":{"path":"packages/runtime/src/Scope.ts","bytes":4871,"sha256":"4119ad9d9dcbb96039c22aa54af0a761ae747c16c233cb3e2857d9b9fee4581e"},"current":{"path":"packages/runtime/src/Scope.ts","bytes":5085,"sha256":"5fa589e6239835e871faa244d9a2b3d6246afd16bf4fc3d951d21859edafad23"}},{"base":{"path":"packages/runtime/src/Stage.ts","bytes":1448,"sha256":"629b19abac38cc3ecd6c340b808dec5158650e381407eaba7a5d1050d2b2dfb1"},"current":{"path":"packages/runtime/src/Stage.ts","bytes":1615,"sha256":"f696311ea22325e88aee02c701ba03289e9204ed09a3b7cf7dcad7abb038b3bf"}},{"base":{"path":"packages/runtime/src/displayTreeState.ts","bytes":19883,"sha256":"e6f87a10f1fc437925c8a941a583faf6231ade1ea97b9035f8782b59f384fca2"},"current":{"path":"packages/runtime/src/displayTreeState.ts","bytes":20413,"sha256":"8e4506432b2419370544df25d3a04f6248055d37b17fcde58aafb09b48d716e9"}},{"base":{"path":"packages/runtime/src/ownership.ts","bytes":9855,"sha256":"cb3f8463303927329d88800578b3e7a3882eb27663bd478a4ec69a7ea8b38e71"},"current":{"path":"packages/runtime/src/ownership.ts","bytes":10263,"sha256":"2453b092acc9c7a6903dfe64756ec5d06772f3ad70f314671d7d1662ad46e172"}},{"base":{"path":"packages/runtime/dist/sharedFrameCapture.d.ts","bytes":1004,"sha256":"e2aa68a40eb861a64d12fadbb0ad88fa6820eeec1beb00b0b6f635077fe98bb2"},"current":{"path":"packages/runtime/dist/sharedFrameCapture.d.ts","bytes":1384,"sha256":"f8d16044fc809f5e0e13e58a2b431d1d77b25f61a526b87912ffd922e3f0d61a"}},{"base":{"path":"packages/runtime/dist/sharedFrameCapture.js","bytes":19247,"sha256":"81358a25a54262dca6439fee2710cc9b4255f43bd3e9b1aad6894f675f3028bc"},"current":{"path":"packages/runtime/dist/sharedFrameCapture.js","bytes":21675,"sha256":"be6f4ef6ac9a98e2937279749e1fd70a98eadc9fcae836d2009a43f0bcb30e54"}},{"base":{"path":"packages/runtime/src/sharedFrameCapture.ts","bytes":21282,"sha256":"4ef0a109ca0040d56cc71822deb1ea3435b42b06ef0cf328252cb672785917b2"},"current":{"path":"packages/runtime/src/sharedFrameCapture.ts","bytes":23703,"sha256":"e712da67bc21be71116085ce341172ee5e4ba3d7dc1a824c089047f685f06870"}}];
// M24-SPINE-CURRENT-END
// Finite current interfaces for shared effects; unknown identities still refuse.
const m34EffectInterfacePairs = [{"base":{"path":"packages/contracts/dist/index.d.ts","bytes":2486,"sha256":"955bbf2feaeafdab5b155e3e4875f077c667d074fe6d807a85c9a5fec6f24434"},"current":{"path":"packages/contracts/dist/index.d.ts","bytes":2550,"sha256":"119a1bcc358036b23cf868676eaff6ea236ab6aeb87fa8681cd8c70546e8f62e"}},{"base":{"path":"packages/contracts/src/index.ts","bytes":2452,"sha256":"dcdc09ded4557146775ee700087cfc2e9b14dc45e30f6d569848cebe0e3583e0"},"current":{"path":"packages/contracts/src/index.ts","bytes":2517,"sha256":"271dd2e2e919fd11df64a34268360788e5a4ddfa867f99eacda085f3df84b1f6"}},{"base":{"path":"packages/engine/dist/index.d.ts","bytes":4267,"sha256":"d1df2470d1ec7a8725b3fbfec86981af210dd0662db245185f8cb74d88232d32"},"current":{"path":"packages/engine/dist/index.d.ts","bytes":4337,"sha256":"7668be2213f241d88278761845f1b253d75461d61988d8ce791deb33aaa94166"}},{"base":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":187809,"sha256":"f9cb7a11a5e42911aa64c754032e13ace9162219808e0d4db2c2700f7b233e6e"},"current":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":194045,"sha256":"719568799281dc35ae3d5ed2b9e503d276b43d6995f694ee8229b57e33f3e12f"}},{"base":{"path":"packages/engine/src/index.ts","bytes":4234,"sha256":"9dbb84fa042941fac8e7273309a82a6d697d559d293f1b86d8b0aead59994e18"},"current":{"path":"packages/engine/src/index.ts","bytes":4307,"sha256":"312e2dfadc24c1195311b68741c80a77109d36855d1820cc18c8c10e6184f9db"}},{"base":{"path":"packages/engine/web/WebGPUHost.ts","bytes":190291,"sha256":"4ee6437d165dac8a76279be42d87054075cc722ba0063f7f76048d7b3ba9441c"},"current":{"path":"packages/engine/web/WebGPUHost.ts","bytes":195968,"sha256":"cdcaef7f728507e3407e7ffd3e827ee164d9cd5f1597458fefc3685bde0e75ac"}},{"base":{"path":"packages/runtime/dist/DisplayObject.d.ts","bytes":2937,"sha256":"b77d15dcf6f3463c73275a97f98c43aa9547b046461d739e44883e69bfc67c05"},"current":{"path":"packages/runtime/dist/DisplayObject.d.ts","bytes":3187,"sha256":"db62503de2961701af2af2bb4c08105058328ba69710eee3c0e58366bf277214"}},{"base":{"path":"packages/runtime/dist/DisplayObject.js","bytes":7755,"sha256":"581492976c85f3f8abb3c44039c06a4aa6fcf6e8153d4b174fa67d25249fd7aa"},"current":{"path":"packages/runtime/dist/DisplayObject.js","bytes":8017,"sha256":"469dc4ba94441681c247cd91869c2385550073168738fd8e954188e3352dc446"}},{"base":{"path":"packages/runtime/dist/displayVisualState.d.ts","bytes":2099,"sha256":"9c8f20e49ee5787718f3f74b38f54fe0233328fa9ac42cf61e2fbcd83e946ec0"},"current":{"path":"packages/runtime/dist/displayVisualState.d.ts","bytes":2202,"sha256":"a7d8deba9f19653589f67695934ea4e54d339130db270a87b1236ec629fad17e"}},{"base":{"path":"packages/runtime/dist/displayVisualState.js","bytes":4129,"sha256":"a3740df92ab4e1e2b8807674f5e79f2d07bf39bba18a4d6150249c0a22f7b998"},"current":{"path":"packages/runtime/dist/displayVisualState.js","bytes":4154,"sha256":"8eef508a215bb6239c4558a4ccf92d43f27380d028c8be871456019c1ed71dc8"}},{"base":{"path":"packages/runtime/dist/frameCapture.js","bytes":8393,"sha256":"0ea5d699ed3dbaff63904ed5fcb0cb1b99f10b9c5357740e6186f7dc6a8f9e72"},"current":{"path":"packages/runtime/dist/frameCapture.js","bytes":8499,"sha256":"349bba5d51caeee4e18f710a527c60b39b1d1434d120ae0563d60191a919870e"}},{"base":{"path":"packages/runtime/dist/index.d.ts","bytes":3209,"sha256":"80882b9feafe084db79179fc33161c51e655f9748df813619c2869b04377ddeb"},"current":{"path":"packages/runtime/dist/index.d.ts","bytes":3266,"sha256":"f89d477fe5e053cdfd03ec0c530695811a7bdabc334dbe075f068341e008a9ff"}},{"base":{"path":"packages/runtime/dist/texturedFrameCapture.js","bytes":15193,"sha256":"987bfb7d35185b57ddbf3aed8a73933b2b6c2a5cc0fe4beb31f016feef6dbf85"},"current":{"path":"packages/runtime/dist/texturedFrameCapture.js","bytes":15312,"sha256":"c24d52a9fc718807f5acc33555dd9b22c3bedef681cfe56545b3ddcb2e9d49ac"}},{"base":{"path":"packages/runtime/src/DisplayObject.ts","bytes":8252,"sha256":"8f10e9d7fa0359ad55ad89d70c4d710314f73413065473b6f78dd1ee008e5373"},"current":{"path":"packages/runtime/src/DisplayObject.ts","bytes":8635,"sha256":"a9c5264ea251eccbd8c9d2018cc85472f04fbd9b45ff5121ac7f008142c0b3eb"}},{"base":{"path":"packages/runtime/src/displayVisualState.ts","bytes":5101,"sha256":"8c484a7330e03ecfd30845b05f3277096f7f88b5ba49bd938f123cee4f1f1a02"},"current":{"path":"packages/runtime/src/displayVisualState.ts","bytes":5228,"sha256":"b6326b2887b572f619daf6cfd2404fb1efe1f8f74cfef26e104267f0be63d79f"}},{"base":{"path":"packages/runtime/src/frameCapture.ts","bytes":8422,"sha256":"2910a1ffb0113aa7192a7d1c0dea49b3697b3621e2b34fe5485ade35ee1d34b9"},"current":{"path":"packages/runtime/src/frameCapture.ts","bytes":8508,"sha256":"fe974636975174896f19eb3e6bfa1e01c4546d2d4e6e27a20aa88ecb89128ce6"}},{"base":{"path":"packages/runtime/src/index.ts","bytes":3175,"sha256":"49dea0acbe38ef6fde21431b335da2c74e5324d8f607c9b9d6712323d8cf8beb"},"current":{"path":"packages/runtime/src/index.ts","bytes":3233,"sha256":"de8b01b16f27bcaf2ae181569d3274148dfb55865e3b3ee1a182590bdf4dcb3f"}},{"base":{"path":"packages/runtime/src/texturedFrameCapture.ts","bytes":15606,"sha256":"b245c0df9d3a05455a56e69e96352d6f98193e6c8bc3b7f644c3aeec70329734"},"current":{"path":"packages/runtime/src/texturedFrameCapture.ts","bytes":15705,"sha256":"5389b3ae7dc94d8555cec79679a2cdd36b6538399b2751658d1ca8aefa0a067b"}},{"base":{"path":"packages/contracts/dist/SharedRenderFrame2D.d.ts","bytes":3469,"sha256":"13a5f207acd792a3ee8e17fa6a7564ccc7f0d438a74448c80294eeab526cec4b"},"current":{"path":"packages/contracts/dist/SharedRenderFrame2D.d.ts","bytes":3862,"sha256":"5fda1dd213babadcc6545494ab8a63e8081c4269ae01553fc590b2a1c54c9ccf"}},{"base":{"path":"packages/contracts/src/SharedRenderFrame2D.ts","bytes":3470,"sha256":"2d4586da83d5bc57113166568c27ea3be7d797be067f2ed2293759637d8ec120"},"current":{"path":"packages/contracts/src/SharedRenderFrame2D.ts","bytes":3842,"sha256":"9447e7e602c8d9ced18d69f7d9217b5d1f9c8c3e76119a0eca7864c9a9073f88"}},{"base":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.d.ts","bytes":2697,"sha256":"091f9bf9555d6498d6b0d890c3f27e92306628c6916471f2fcf2477d89c37dc7"},"current":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.d.ts","bytes":2839,"sha256":"aaec02a8fde56bcb738cdf68f2a8e5a461d2e0d9bc5629063044144f117f7235"}},{"base":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.js","bytes":13524,"sha256":"19db787c5805700203e8eb7f8f8c4e82fe3ceb03b320e905a3879081352a78d1"},"current":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.js","bytes":13916,"sha256":"55cd7ed455dcbf9f8417dcc0324e19cc1609ef3bbd89dd7e40f519937a6122d5"}},{"base":{"path":"packages/engine/dist/web/sharedWebGPUOptions.d.ts","bytes":1246,"sha256":"688fcec21177a3f661c53aecd8304e71068901da63cf4489d586e07ace4a380e"},"current":{"path":"packages/engine/dist/web/sharedWebGPUOptions.d.ts","bytes":1321,"sha256":"04fd3c642624c9b87055e188e1ac2bb5183fa8f00b9a4f6f144c807d68da1696"}},{"base":{"path":"packages/engine/dist/web/sharedWebGPUOptions.js","bytes":3853,"sha256":"8bcdf60791f837ef3a489807a0e7e75d7ef905dffc187ffb008ea1bcdcc70eb7"},"current":{"path":"packages/engine/dist/web/sharedWebGPUOptions.js","bytes":4034,"sha256":"c6fab0c7669825d3f7666367c48ec6d28f10b2cd85e51b6c190ef322bf355775"}},{"base":{"path":"packages/engine/rendering/prepareSharedDraws2D.ts","bytes":13493,"sha256":"96a768df3d10f9481a7dfa79a7ebecaece0c49334175a7100a0dd8a2839fada2"},"current":{"path":"packages/engine/rendering/prepareSharedDraws2D.ts","bytes":13975,"sha256":"c9c4e9db48d844d7e3296d8fa3aa8670235f8ba72e22f13d2a23f3602d7f2250"}},{"base":{"path":"packages/engine/web/sharedWebGPUOptions.ts","bytes":4932,"sha256":"e57495a45d6b628cf0a4dea757e6f2ebd3aab32acb0dfdd871ffbc292eb94419"},"current":{"path":"packages/engine/web/sharedWebGPUOptions.ts","bytes":5158,"sha256":"6088a243c00de1d2d80767c0a66b5c474d0c6b61303281e05cf7b2f3a8e4d5bb"}},{"base":{"path":"packages/runtime/dist/sharedFrameCapture.js","bytes":19873,"sha256":"70b2c1ef6d131deb34859abc12cfe297d556d435d1c88baeb176949553c97864"},"current":{"path":"packages/runtime/dist/sharedFrameCapture.js","bytes":21675,"sha256":"be6f4ef6ac9a98e2937279749e1fd70a98eadc9fcae836d2009a43f0bcb30e54"}},{"base":{"path":"packages/runtime/src/sharedFrameCapture.ts","bytes":22170,"sha256":"80b2e22a80264fd0fad0a1c90297dcf3b9bbd5bc4bfef9201c043a187d94778a"},"current":{"path":"packages/runtime/src/sharedFrameCapture.ts","bytes":23703,"sha256":"e712da67bc21be71116085ce341172ee5e4ba3d7dc1a824c089047f685f06870"}},{"base":{"path":"packages/engine/dist/web/WebGL2Host.js","bytes":91664,"sha256":"3f2489e7d215299a467e387ee1e66311722939c17c55f6abcb108f15a3e9624e"},"current":{"path":"packages/engine/dist/web/WebGL2Host.js","bytes":97727,"sha256":"735f0b9e28ebe10a005a13e43c11bd492ce6aac493cd84de798cb9232c0f7de2"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3124,"sha256":"1a69e1dac2c2d90146b6dabf1e0146452ed3bfb5797e22bdd26bc67796da5328"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3158,"sha256":"5065061397486980cb50c13d2679b8c8f518af0db43db31d883f4e4a2928200b"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":3778,"sha256":"81c4c37de3347fbe762881c3f3f7108eda030027e5a3633600d6ab43309511e5"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":3884,"sha256":"03fe3db2d0a018269cf11e5970bfb539a24a770c4d42db1e6b62efe2400154d1"}},{"base":{"path":"packages/engine/dist/web/sharedWebGL2Options.d.ts","bytes":1235,"sha256":"e16117f557d92417e715881230be700685dfbafdb18ef6fa2d215fdfdd0f9b58"},"current":{"path":"packages/engine/dist/web/sharedWebGL2Options.d.ts","bytes":1272,"sha256":"e3dbaa29559285a2894be963a8a14ecd8af2b8b1943e6d35b20cbdfc267a6f5b"}},{"base":{"path":"packages/engine/dist/web/sharedWebGL2Options.js","bytes":2690,"sha256":"e121b191a3baf3eceeb9bca503b9ef7ab8fa424fdd16b27fdcb166031d7b43c7"},"current":{"path":"packages/engine/dist/web/sharedWebGL2Options.js","bytes":2756,"sha256":"3dedd11300425c7eb2766ec98b7923d3c4fabdfd8aad520f46ffcd3e8e3b7d31"}},{"base":{"path":"packages/engine/dist/web/webgl2Native.js","bytes":16467,"sha256":"11db9e0a39e553a4e4fb59c21dae1f4234a3666bc15e1f6dd0ef99ce668b2996"},"current":{"path":"packages/engine/dist/web/webgl2Native.js","bytes":16484,"sha256":"6f63a1b816a12c9b2855712c735fa95436114b8d0c7e2958cecacab4b461217b"}},{"base":{"path":"packages/engine/web/WebGL2Host.ts","bytes":84303,"sha256":"e0d7d26866a40084426cdf3ca61625077be2923cfb60b50405498826713886ef"},"current":{"path":"packages/engine/web/WebGL2Host.ts","bytes":89508,"sha256":"b4cb569617f8a9cd90e0c1e35cc8912dc5e322bac07f4987e557a6cfde127bc6"}},{"base":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":5558,"sha256":"6ea64edd2d567b08a05672d9a24ac5ba8a698814cb358732a8b7cb28a534050c"},"current":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":5683,"sha256":"6732e63c0d14a5ff2270458de3cf57593285048ba5a4b079ce50717572b615b7"}},{"base":{"path":"packages/engine/web/sharedWebGL2Options.ts","bytes":3878,"sha256":"4c625fe8cb3fb31e4a4f0c7a28d78ec250fc85ae721d483534484837120846a5"},"current":{"path":"packages/engine/web/sharedWebGL2Options.ts","bytes":3981,"sha256":"fb93c16410adcea2978382e02125893cbe7fa7f5dfe715ad168bcdfde1a14cb9"}},{"base":{"path":"packages/engine/web/webgl2Native.ts","bytes":16606,"sha256":"8abb2517448d6175c5e02065846dd4ad3232d9b9fd2b1e11537fa5028e37a8fe"},"current":{"path":"packages/engine/web/webgl2Native.ts","bytes":16621,"sha256":"990c1f4b991dfa42a163e97b5a618f74d7a7f8011412d4edb806a0aff51808e6"}}];
// Contained clipping changes only the private SHARED preparation body.
// WORLD-CARD-RAW-BEGIN
// Select only the changed shared host and storage source or generated declarations.
const worldCardRawPairs = [{"base":{"path":"packages/engine/web/WebGPUHost.ts","bytes":195968,"sha256":"cdcaef7f728507e3407e7ffd3e827ee164d9cd5f1597458fefc3685bde0e75ac"},"current":{"path":"packages/engine/web/WebGPUHost.ts","bytes":200125,"sha256":"aa72fa15df521aaee5a34e73b61448d5207f346ec26301bae188901bad033882"}},{"base":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":194045,"sha256":"719568799281dc35ae3d5ed2b9e503d276b43d6995f694ee8229b57e33f3e12f"},"current":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":198228,"sha256":"9b18c6abc1db34d2a9055297c8176b8d7c26b18cf6ce88806f50b18ce130e834"}},{"base":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":5683,"sha256":"6732e63c0d14a5ff2270458de3cf57593285048ba5a4b079ce50717572b615b7"},"current":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":7327,"sha256":"71b2aeccfab90057ef87cd40d8d65943f951dfe2a2e66eb6c64ac62cf3d18104"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":3884,"sha256":"03fe3db2d0a018269cf11e5970bfb539a24a770c4d42db1e6b62efe2400154d1"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":5363,"sha256":"e84f959ed9b30405bef927ef76ab2c1713ffa5b7acdccfe23f48669d75211bd6"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3158,"sha256":"5065061397486980cb50c13d2679b8c8f518af0db43db31d883f4e4a2928200b"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3660,"sha256":"85ea3896b6bb61adb63bdbe420b573f631da22a6002e867a9f3ac26b5293c010"}}];
// WORLD-CARD-RAW-END
// TEXTURED-GLB-RAW-BEGIN
// Exact textured-scene successors of the selected world-card host and storage artifacts.
const texturedGlbRawPairs = [{"base":{"path":"packages/engine/web/WebGPUHost.ts","bytes":200125,"sha256":"aa72fa15df521aaee5a34e73b61448d5207f346ec26301bae188901bad033882"},"current":{"path":"packages/engine/web/WebGPUHost.ts","bytes":203818,"sha256":"c673d33d7ac329724dc7f222bf8f14a3f26d2d90e940e74167303dd54a917c4c"}},{"base":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":198228,"sha256":"9b18c6abc1db34d2a9055297c8176b8d7c26b18cf6ce88806f50b18ce130e834"},"current":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":201653,"sha256":"d3bdd65cc83576e3dff688c19a1e0feb4c60b543abe38b6836fe74857b1bc732"}},{"base":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":7327,"sha256":"71b2aeccfab90057ef87cd40d8d65943f951dfe2a2e66eb6c64ac62cf3d18104"},"current":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":8040,"sha256":"619cea0eb40067b2f8239ba7d84102be5978ccdbd388a32369994ba45ea1e469"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":5363,"sha256":"e84f959ed9b30405bef927ef76ab2c1713ffa5b7acdccfe23f48669d75211bd6"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":5791,"sha256":"a371ea7b6d1bca34d0a3584ad47adeec98ba3ca0b61ce1ab8172de6a22610397"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3660,"sha256":"85ea3896b6bb61adb63bdbe420b573f631da22a6002e867a9f3ac26b5293c010"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3777,"sha256":"0fd60de4e004b8aa1368651cd7c1dd5900304da6e68798fea2d70e47973e6b52"}}];
// TEXTURED-GLB-RAW-END
// LAMBERT-GLB-RAW-BEGIN
// Exact opaque Lambert successors of the selected textured-scene host and storage artifacts.
const lambertGlbRawPairs = [{"base":{"path":"packages/engine/web/WebGPUHost.ts","bytes":203818,"sha256":"c673d33d7ac329724dc7f222bf8f14a3f26d2d90e940e74167303dd54a917c4c"},"current":{"path":"packages/engine/web/WebGPUHost.ts","bytes":205694,"sha256":"e91be7252e869987d0b2e4fc261fd3940521f1a28f916cbe1d8507cb892f7d73"}},{"base":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":201653,"sha256":"d3bdd65cc83576e3dff688c19a1e0feb4c60b543abe38b6836fe74857b1bc732"},"current":{"path":"packages/engine/dist/web/WebGPUHost.js","bytes":203362,"sha256":"98d7b9579bb7f65a598dfb6a31e4d37bcb5de146733fab3f7506718bdf03bd25"}},{"base":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":8040,"sha256":"619cea0eb40067b2f8239ba7d84102be5978ccdbd388a32369994ba45ea1e469"},"current":{"path":"packages/engine/web/sharedSubmissionStorage2D.ts","bytes":8655,"sha256":"6ea2c85a99188abc3b24d3a385443d0ce0cdef81950dd372bc9856178961358c"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":5791,"sha256":"a371ea7b6d1bca34d0a3584ad47adeec98ba3ca0b61ce1ab8172de6a22610397"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.js","bytes":6378,"sha256":"c3601de39bded017c4b15ccb2064de7159f30a2bed120af896e921a7206f3105"}},{"base":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3777,"sha256":"0fd60de4e004b8aa1368651cd7c1dd5900304da6e68798fea2d70e47973e6b52"},"current":{"path":"packages/engine/dist/web/sharedSubmissionStorage2D.d.ts","bytes":3952,"sha256":"17caca1341ef1fb61824b9d35e704ce3da66a7da121d68e1fe90c3ea1d98ab3b"}},{"base":{"path":"packages/engine/web/webgl2Native.ts","bytes":16621,"sha256":"990c1f4b991dfa42a163e97b5a618f74d7a7f8011412d4edb806a0aff51808e6"},"current":{"path":"packages/engine/web/webgl2Native.ts","bytes":16642,"sha256":"2488fe3dba2225a7a6a195521a1e65fcf23d46cd6e707fc25b3e415e58496d73"}},{"base":{"path":"packages/engine/dist/web/webgl2Native.js","bytes":16484,"sha256":"6f63a1b816a12c9b2855712c735fa95436114b8d0c7e2958cecacab4b461217b"},"current":{"path":"packages/engine/dist/web/webgl2Native.js","bytes":16508,"sha256":"22f01b9ce3f84fe4b8499a2dab19fee841c6c4b30b2c1f73ed715dd6d6c52ea3"}}];
// LAMBERT-GLB-RAW-END
const sharedContainedClipPairs = [{"base":{"path":"packages/engine/rendering/prepareSharedDraws2D.ts","bytes":13975,"sha256":"c9c4e9db48d844d7e3296d8fa3aa8670235f8ba72e22f13d2a23f3602d7f2250"},"current":{"path":"packages/engine/rendering/prepareSharedDraws2D.ts","bytes":14356,"sha256":"d1382518ed5357bc2d9ab5cffb9e6ecd55dc072ca00afe6873025542269a350f"}},{"base":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.js","bytes":13916,"sha256":"55cd7ed455dcbf9f8417dcc0324e19cc1609ef3bbd89dd7e40f519937a6122d5"},"current":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.js","bytes":14216,"sha256":"3de9c4e3b1e89eba05d11b8a56220b2625168fe659604eed88d8019db3991c17"}}];


const m24SpineProjectedPairs = [{"base":{"path":"packages/engine/src/index.ts","bytes":4093,"sha256":"e4365269cdd2dcac13d7a2605693c945ce9b130083f25728c64a14ae53347d21"},"current":{"path":"packages/engine/src/index.ts","bytes":4238,"sha256":"8f311ec45b6129dc0eb4f42107ee429f8441a65e53bca37d9c74504052e7b966"}},{"base":{"path":"packages/engine/dist/index.d.ts","bytes":4127,"sha256":"d4439f22d3dc56ace0e3c85fea434eb0dda4fec1f499099f9d50dcf4342324f3"},"current":{"path":"packages/engine/dist/index.d.ts","bytes":4268,"sha256":"b3c085a421cb720f4c5da4548215363b730be53836650fff385d992745c34760"}},{"base":{"path":"packages/engine/dist/Engine.d.ts","bytes":4574,"sha256":"d04a9439127540f86f3934141e685268a3f4a26a3e41658c78dfe92ce4a88793"},"current":{"path":"packages/engine/dist/Engine.d.ts","bytes":5326,"sha256":"81b88b7015945de12d7fd0fd619cb2855a6d063ae529076fb89a6c586482c66e"}}];
// M12-FULL-DIRTY-IDENTITY-BEGIN
// Exact successors of the two previously admitted capture identities.
const m12FullDirtyCapturePairs = [
  {"base":{"path":"packages/runtime/src/texturedFrameCapture.ts","bytes":15705,"sha256":"5389b3ae7dc94d8555cec79679a2cdd36b6538399b2751658d1ca8aefa0a067b"},"current":{"path":"packages/runtime/src/texturedFrameCapture.ts","bytes":16233,"sha256":"967cc1319248b49530c53b13ae1ae3eccbdddd471b2be510a8e213621315ddb0"}},
  {"base":{"path":"packages/runtime/dist/texturedFrameCapture.js","bytes":15312,"sha256":"c24d52a9fc718807f5acc33555dd9b22c3bedef681cfe56545b3ddcb2e9d49ac"},"current":{"path":"packages/runtime/dist/texturedFrameCapture.js","bytes":15785,"sha256":"c67b0b3966a17d06d4886841865086b6c7423c92005b5e5958badd27f7466e12"}},
];
function m12FullDirtyCapturePin(pin,code){
 const pair=m12FullDirtyCapturePairs.find(row=>equal(row.base,pin));
 if(!pair)return pin;
 const marker=m12FullDirtyCapturePairs[0].current;
 const source=read(marker.path);
 if(source.length!==marker.bytes||hash(source)!==marker.sha256)return pin;
 for(const row of m12FullDirtyCapturePairs){
  if(row.base.path!==row.current.path||!m34EffectInterfacePairs.some(prior=>equal(prior.current,row.base)))
   bbtbFail(code,'M1.2 full-dirty capture predecessor differs: '+row.base.path);
  const raw=row.current.path===marker.path?source:read(row.current.path);
  if(raw.length!==row.current.bytes||hash(raw)!==row.current.sha256)
   bbtbFail(code,'M1.2 full-dirty capture group differs: '+row.current.path);
 }
 return pair.current;
}
// M12-FULL-DIRTY-IDENTITY-END
// 2D-COST-IDENTITY-BEGIN
// Exact successors of the six previously admitted tree, capture and preparation identities.
const twoDCostSourcePairs = [
  {"base":{"path":"packages/runtime/src/displayTreeState.ts","bytes":20413,"sha256":"8e4506432b2419370544df25d3a04f6248055d37b17fcde58aafb09b48d716e9"},"current":{"path":"packages/runtime/src/displayTreeState.ts","bytes":22775,"sha256":"12b0c7c33ab2c34f569c620de4cac5f4cba68866129ddf1db320ca0817d6b4f8"}},
  {"base":{"path":"packages/runtime/dist/displayTreeState.js","bytes":17568,"sha256":"95fd7624cf06ab8969d3864c33a468f835781880db8fab17f1972477858a8bbc"},"current":{"path":"packages/runtime/dist/displayTreeState.js","bytes":19914,"sha256":"b5e00bfab0be41c350061e8fbae47b740798a66ea979edb6032b482970d3527d"}},
  {"base":{"path":"packages/runtime/src/sharedFrameCapture.ts","bytes":23703,"sha256":"e712da67bc21be71116085ce341172ee5e4ba3d7dc1a824c089047f685f06870"},"current":{"path":"packages/runtime/src/sharedFrameCapture.ts","bytes":26109,"sha256":"03db395eeff4d32012f12cf2c92a076f06a9c6de6d1c2ed839deed8743116359"}},
  {"base":{"path":"packages/runtime/dist/sharedFrameCapture.js","bytes":21675,"sha256":"be6f4ef6ac9a98e2937279749e1fd70a98eadc9fcae836d2009a43f0bcb30e54"},"current":{"path":"packages/runtime/dist/sharedFrameCapture.js","bytes":24278,"sha256":"97cedf42ac29a8b11edbb7ec075b9afcc70fc61825d17b78f41f2f9f78907ced"}},
  {"base":{"path":"packages/engine/rendering/prepareSharedDraws2D.ts","bytes":14356,"sha256":"d1382518ed5357bc2d9ab5cffb9e6ecd55dc072ca00afe6873025542269a350f"},"current":{"path":"packages/engine/rendering/prepareSharedDraws2D.ts","bytes":16973,"sha256":"611900ecc04208ade99907f81beb1df1cd54c99e1d90935dfcc246bc7ccb300e"}},
  {"base":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.js","bytes":14216,"sha256":"3de9c4e3b1e89eba05d11b8a56220b2625168fe659604eed88d8019db3991c17"},"current":{"path":"packages/engine/dist/rendering/prepareSharedDraws2D.js","bytes":16810,"sha256":"ba92b37871f2fe3a2fefc8dc0551e8c549c3dd90ded23536c4ba81ef24ec605d"}},
];
function twoDCostSourcePin(pin,code){
 const pair=twoDCostSourcePairs.find(row=>equal(row.base,pin));
 if(!pair)return pin;
 const marker=twoDCostSourcePairs[0].current;
 const source=read(marker.path);
 if(source.length!==marker.bytes||hash(source)!==marker.sha256)return pin;
 for(const row of twoDCostSourcePairs){
  if(row.base.path!==row.current.path||![m24SpineSourcePairs,m34EffectInterfacePairs,sharedContainedClipPairs].some(list=>list.some(prior=>equal(prior.current,row.base))))
   bbtbFail(code,'2D cost predecessor differs: '+row.base.path);
  const raw=row.current.path===marker.path?source:read(row.current.path);
  if(raw.length!==row.current.bytes||hash(raw)!==row.current.sha256)
   bbtbFail(code,'2D cost group differs: '+row.current.path);
 }
 return pair.current;
}
// 2D-COST-IDENTITY-END
function pinCheck(pin,code){const raw=read(pin.path);pin=m31UiSourcePairs.find(pair=>equal(pair.base,pin))?.current??pin;pin=m22SequenceSourcePairs.find(pair=>equal(pair.base,pin))?.current??pin;pin=m33KeyboardSourcePairs.find(pair=>equal(pair.base,pin))?.current??pin;pin=m24SpineSourcePairs.find(pair=>equal(pair.base,pin))?.current??pin;pin=m34EffectInterfacePairs.find(pair=>equal(pair.base,pin))?.current??pin;pin=sharedContainedClipPairs.find(pair=>equal(pair.base,pin))?.current??pin;pin=m12FullDirtyCapturePin(pin,code);pin=twoDCostSourcePin(pin,code);const worldCard=worldCardRawPairs.find(pair=>equal(pair.base,pin));if(worldCard&&raw.length===worldCard.current.bytes&&hash(raw)===worldCard.current.sha256)pin=worldCard.current;const texturedGlb=texturedGlbRawPairs.find(pair=>equal(pair.base,worldCard?.current??pin));if(texturedGlb&&raw.length===texturedGlb.current.bytes&&hash(raw)===texturedGlb.current.sha256)pin=texturedGlb.current;const lambertGlb=lambertGlbRawPairs.find(pair=>equal(pair.base,texturedGlb?.current??pin));if(lambertGlb&&raw.length===lambertGlb.current.bytes&&hash(raw)===lambertGlb.current.sha256)pin=lambertGlb.current;const content=m21ContentConfigurationPairs.find(pair=>equal(pair.base,pin));if(content&&raw.length===content.current.bytes&&hash(raw)===content.current.sha256)pin=content.current;if(m31UiPackageSuccessor(pin,raw)||m3PointerPackageSuccessor(pin,raw)||m15ResourcePackageSuccessor(pin,raw)||m14EnginePackageSuccessor(pin,raw)||bbtbAtlasPackageSuccessor(pin,raw))return;if(raw.length!==pin.bytes||hash(raw)!==pin.sha256)bbtbFail(code,'Changed complete source identity: '+pin.path);}
const policyPin={"path":"tools/bitmap-binding-ticket-policy.json","bytes":17762,"sha256":"81fb8a30379ae85782fb4eff61c25a890ab1f4a79404b4ea9bb8b3f1468de6e5"};
pinCheck(policyPin,'BBT_BOUNDARY_POLICY_IDENTITY');
const policy=JSON.parse(read(policyPin.path));
const bbtbTypes=policy.types;
const bbtbPrivate=new Set(['BitmapBindingContext','BitmapBindingOwner','createBitmapBindingOwner','captureBatch','prepareBatch','commitBatch','clearBatchIfCurrent']);
function bbtbTokens(text, file) {
  const tokens = [], backtick = String.fromCharCode(96);
  let index = 0;
  while (index < text.length) {
    const c = text[index];
    if (/\s/.test(c)) { index++; continue; }
    if (text.startsWith('//', index)) { const end = text.indexOf('\n', index + 2); index = end < 0 ? text.length : end; continue; }
    if (text.startsWith('/*', index)) {
      const end = text.indexOf('*/', index + 2);
      if (end < 0) bbtbFail('BBT_BOUNDARY_LEXICAL', 'Unclosed comment: ' + file);
      index = end + 2; continue;
    }
    if (c === '"' || c === "'" || c === backtick) {
      const quote = c; let value = '', closed = false; index++;
      while (index < text.length) {
        const next = text[index++];
        if (next === quote) { closed = true; break; }
        if (next === '\\') {
          if (index >= text.length) break;
          const escaped = text[index++];
          if (escaped === '\r' && text[index] === '\n') index++;
          else if (escaped !== '\n') value += '\\' + escaped;
          continue;
        }
        if (quote === backtick && next === '$' && text[index] === '{') bbtbFail('BBT_BOUNDARY_LEXICAL', 'Uninspected template substitution: ' + file);
        if (quote !== backtick && (next === '\n' || next === '\r')) bbtbFail('BBT_BOUNDARY_LEXICAL', 'Unclosed literal: ' + file);
        value += next;
      }
      if (!closed) bbtbFail('BBT_BOUNDARY_LEXICAL', 'Unclosed literal: ' + file);
      tokens.push({ kind: 'string', value }); continue;
    }
    if (c === '\\' || c.charCodeAt(0) > 127) bbtbFail('BBT_BOUNDARY_LEXICAL', 'Uninspected identifier encoding: ' + file);
    const word = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(text.slice(index));
    if (word) { tokens.push({ kind: 'word', value: word[0] }); index += word[0].length; continue; }
    tokens.push({ kind: 'punctuation', value: c }); index++;
  }
  return tokens;
}
function bbtbNamed(raw, file) {
  const tokens = bbtbTokens(raw, file), found = []; let index = 0;
  while (index < tokens.length) {
    if (tokens[index++]?.value !== 'export') bbtbFail('BBT_BOUNDARY_ROOT_GRAMMAR', 'Unconsumed root barrel: ' + file);
    const typeOnly = tokens[index]?.value === 'type'; if (typeOnly) index++;
    if (tokens[index++]?.value !== '{') bbtbFail('BBT_BOUNDARY_ROOT_GRAMMAR', 'Non-named export: ' + file);
    const names = [];
    while (tokens[index]?.value !== '}') {
      const local = tokens[index++];
      if (local?.kind !== 'word') bbtbFail('BBT_BOUNDARY_ROOT_GRAMMAR', 'Invalid export member: ' + file);
      let exposed = local.value;
      if (tokens[index]?.value === 'as') { index++; const alias = tokens[index++]; if (alias?.kind !== 'word') bbtbFail('BBT_BOUNDARY_ROOT_GRAMMAR', 'Invalid alias'); exposed = alias.value; }
      names.push({ local: local.value, exposed });
      if (tokens[index]?.value !== ',') break; index++;
    }
    if (tokens[index++]?.value !== '}' || tokens[index++]?.value !== 'from' || tokens[index]?.kind !== 'string') bbtbFail('BBT_BOUNDARY_ROOT_GRAMMAR', 'Incomplete export');
    const from = tokens[index++].value;
    if (tokens[index++]?.value !== ';') bbtbFail('BBT_BOUNDARY_ROOT_GRAMMAR', 'Unterminated export');
    for (const name of names) found.push({ ...name, typeOnly, from });
  }
  return found;
}

function authority(tokens,file,rootEntry){
 for(const token of tokens){
  if(token.kind==='word'&&bbtbPrivate.has(token.value))bbtbFail('BBT_BOUNDARY_PRIVATE_OWNER',file+': private capability leaked');
  if(!rootEntry&&token.kind==='word'&&bbtbTypes.includes(token.value))bbtbFail('BBT_BOUNDARY_NONROOT_TYPES',file+': Engine-only type leaked');
  if(token.kind==='string'&&/(?:^|\/)bitmapBindingTicket(?:\.[cm]?js|\.ts)?$/.test(token.value)&&(!rootEntry||token.value!=='./bitmapBindingTicket.js'))bbtbFail('BBT_BOUNDARY_PRIVATE_OWNER',file+': private leaf exposed');
 }
}
function host(tokens,raw,file){
 if(/^\s*\/\/\/\s*<reference\b[^\n]*(?:lib\s*=\s*["']dom|types\s*=\s*["']node)/m.test(raw))bbtbFail('BBT_BOUNDARY_HOST',file+': ambient host reference');
 const prohibited=new Set(['window','document','navigator','global','globalThis','process','require','Buffer','fetch','Worker','WebSocket','HTMLElement','Element','EventTarget','HTMLCanvasElement','CanvasRenderingContext2D','WebGLRenderingContext','ImageBitmap','ImageData','OffscreenCanvas','Blob']);
 const timers=new Set(['Date','performance','setTimeout','clearTimeout','setInterval','clearInterval','requestAnimationFrame','cancelAnimationFrame','requestIdleCallback','cancelIdleCallback','queueMicrotask']);
 for(const token of tokens)if(token.kind==='word'&&prohibited.has(token.value))bbtbFail('BBT_BOUNDARY_HOST',file+': DOM/Node authority');
 for(const token of tokens)if(token.kind==='word'&&timers.has(token.value))bbtbFail('BBT_BOUNDARY_AUTOMATIC_TIME',file+': automatic clock');
 for(let i=0;i<tokens.length;i++){
  if(tokens[i].value==='import'&&tokens[i+1]?.value==='(')bbtbFail('BBT_BOUNDARY_DAG',file+': dynamic import');
  if(!['import','from'].includes(tokens[i].value)||tokens[i+1]?.kind!=='string')continue;
  const spec=tokens[i+1].value;
  if(file.startsWith('packages/engine/')&&spec!=='@egret/runtime'&&spec!=='@egret/contracts')bbtbFail('BBT_BOUNDARY_DAG',file+': coordinator import leaves selected DAG');
  if(file.startsWith('packages/runtime/')){
   if(spec==='@egret/contracts')continue;
   const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),spec));
   const owner=file.includes('/src/')?'packages/runtime/src/':'packages/runtime/dist/';
   if(!spec.startsWith('..')||!target.startsWith(owner))bbtbFail('BBT_BOUNDARY_DAG',file+': runtime import leaves owner');
  }
 }
}
function inversePin(file,raw,expected,code){if(raw.length!==expected.bytes||hash(raw)!==expected.sha256)bbtbFail(code,'Only selected declaration additions are permitted: '+file);}
function removeRootTypes(raw,file){
 const text=raw.toString('utf8');
 const pattern=/^export\s+type\s*\{[^\n]*\}\s+from\s+(['"])\.\/bitmapBindingTicket\.js\1;\n/gm;
 const matches=[...text.matchAll(pattern)];if(matches.length!==1)bbtbFail('BBT_BOUNDARY_ROOT_TYPES','One canonical forwarding declaration required: '+file);
 return Buffer.from(text.slice(0,matches[0].index)+text.slice(matches[0].index+matches[0][0].length),'utf8');
}
function oldEngineDeclaration(raw){
 const lines=raw.toString('utf8').split('\n');
 const exact='    captureBitmapBindings(scope: Scope, targets: readonly Bitmap[]): BitmapBindingTicket;';
 const positions=lines.flatMap((line,index)=>line===exact?[index]:[]);
 if(positions.length!==1)bbtbFail('BBT_BOUNDARY_ENGINE_METHOD','Exact selected method declaration required');
 let first=positions[0],last=first+1;
 // An adjacent documentation comment is authored with the one new method.
 if(first>0&&/^    \/\*\*.*\*\/$/.test(lines[first-1]))first--;
 else if(first>0&&/^    \*\/$/.test(lines[first-1])){
  let start=first-2;while(start>=0&&/^     \*/.test(lines[start]))start--;
  if(start<0||!/^    \/\*\*/.test(lines[start]))bbtbFail('BBT_BOUNDARY_ENGINE_METHOD','Malformed method documentation');first=start;
 }
 lines.splice(first,last-first);
 const imports=lines.flatMap((line,index)=>/^import type \{ BitmapBindingTicket \} from ['"]\.\/bitmapBindingTicket\.js['"];\s*$/.test(line)?[index]:[]);
 if(imports.length!==1)bbtbFail('BBT_BOUNDARY_ENGINE_METHOD','One erased method-result import required');
 lines.splice(imports[0],1);return Buffer.from(lines.join('\n'),'utf8');
}
function m12SelectedProductPins() {
 const paths = ['packages/runtime/src/ownership.ts', 'packages/runtime/dist/ownership.js'];
 const prior = policy.selectedProductPins.filter(row => paths.includes(row.path));
 const tuples = [...prior].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0).map(row=>[row.path,row.bytes,row.sha256]);
 const rows = m12IncrementalOwnershipSuccessor;
 if (prior.length!==2 || hash(Buffer.from(JSON.stringify(tuples)))!=='f32e7e99a5d08e707b38da86a23e355cf76349426c8a6312b6e455c69f790a7f'
     || rows.length!==2 || !equal(rows.map(row=>row.path).sort(),[...paths].sort())
     || rows.some(row=>!equal(Object.keys(row).sort(),['bytes','path','sha256']) || !Number.isSafeInteger(row.bytes) || row.bytes<0 || !/^[a-f0-9]{64}$/.test(row.sha256))) {
  bbtbFail('BBT_BOUNDARY_SELECTED_PRODUCT_IDENTITY','Invalid finite M1.2 ownership predecessor or successor');
 }
 if(m15InterfaceSelected()){
  m15InterfaceValidate();
  for(const file of paths){const old=m13InterfaceRawSuccessor.find(row=>row.path===file);if(!old)bbtbFail('BBT_BOUNDARY_SELECTED_PRODUCT_IDENTITY','Missing retained ownership member');pinCheck(m15InterfacePin(old),'BBT_BOUNDARY_SELECTED_PRODUCT_IDENTITY');}
  return policy.selectedProductPins;
 }
 const actual = new Map(paths.map(file=>{const raw=read(file);return [file,{bytes:raw.length,sha256:hash(raw)}];}));
 const matches = group=>group.every(row=>actual.get(row.path).bytes===row.bytes&&actual.get(row.path).sha256===row.sha256);
 if (matches(prior)) return policy.selectedProductPins;
 if (!matches(rows)) bbtbFail('BBT_BOUNDARY_SELECTED_PRODUCT_IDENTITY','Complete M1.2 ownership source/emission pair differs');
 const reviewed = new Map(rows.map(row=>[row.path,row]));
 return policy.selectedProductPins.map(row=>reviewed.get(row.path)??row);
}

// M1.3 keeps the frozen interface policy and its exact inverse transforms.
const m13InterfaceRawSuccessor = [{"path":"packages/contracts/dist/index.d.ts","bytes":2486,"sha256":"955bbf2feaeafdab5b155e3e4875f077c667d074fe6d807a85c9a5fec6f24434"},{"path":"packages/contracts/dist/index.js","bytes":540,"sha256":"f90933caf2643c0d4aa688eff5264160a7e931ee54b94c80163e1535e398ebce"},{"path":"packages/contracts/src/index.ts","bytes":2452,"sha256":"dcdc09ded4557146775ee700087cfc2e9b14dc45e30f6d569848cebe0e3583e0"},{"path":"packages/engine/dist/Engine.d.ts","bytes":4164,"sha256":"95cafab27f02fe7cc60ff84f4f2c8e6f0647169a8da14fbd3c7ba343f7f31b4e"},{"path":"packages/engine/dist/Engine.js","bytes":19361,"sha256":"7dd89b839af28df8ee92e3832140c85dece6ee4700c8c1d5cfd2d0ddad67bc71"},{"path":"packages/engine/dist/bitmapBindingTicket.d.ts","bytes":882,"sha256":"74384e0772282729962db5fe7e7c0708296326ff5e03609138ade702299b5aa4"},{"path":"packages/engine/dist/bitmapBindingTicket.js","bytes":6424,"sha256":"e73da40785fee46bced473aefd0ea5d30bff97491f9461072cb56e31779e4b52"},{"path":"packages/engine/dist/index.d.ts","bytes":4196,"sha256":"74dcf197b05678d39f9946dd49ab5ac20ad2e04cc5aa2ba72ab1c4e9f973d134"},{"path":"packages/engine/dist/index.js","bytes":1358,"sha256":"96afca247999dc46d1321ce15138fbe01fffde0aafbb76fb48440a09b67ca082"},{"path":"packages/engine/dist/layout.d.ts","bytes":421,"sha256":"68e15d413ec3a4b1bdf50459cd4dd5b91cfc74ea141fa6a0eb16767cab696e37"},{"path":"packages/engine/dist/layout.js","bytes":5349,"sha256":"7e8b71d24685d3e1ca5109919bad86c1abcc216a551696450f5a79bf336daafd"},{"path":"packages/engine/dist/rendering/scene3d.d.ts","bytes":1275,"sha256":"4efe7c389cb1e312124984b6a6b8ed02115a2a131a937e0f83c70f06406d5c3e"},{"path":"packages/engine/dist/rendering/scene3d.js","bytes":1324,"sha256":"4d71aed1486089f3da2c59fcb3d81b8067008c63d1565e89b9d3f74d419b247c"},{"path":"packages/engine/dist/text.d.ts","bytes":1038,"sha256":"44cc298f7bf35cce45cea088c81b1e5902055fb4463f3b701723de4fe9100e5a"},{"path":"packages/engine/dist/text.js","bytes":227,"sha256":"7259c2f8f859bc5dd8a17055f0be1b906652fbd47e6965dedbfb96bb25236964"},{"path":"packages/engine/dist/web/image.d.ts","bytes":346,"sha256":"11e0348e549ed825d0c7e00c5864d1df9a2f24fa4ab2cbf7c43ad66e3d26c0ca"},{"path":"packages/engine/dist/web/image.js","bytes":234,"sha256":"28c0f728e5a1cdf35414806409623500267376b19a4a06f296310ee4d674d9c3"},{"path":"packages/engine/dist/web/index.d.ts","bytes":157,"sha256":"8633bffa640fd23f9c3a6b6c1683ba447ea875e5822ddc9cc5cbd265316f0300"},{"path":"packages/engine/dist/web/index.js","bytes":85,"sha256":"5df04a30354456e0d8a316ba156a4a8b9b43f5ff7c8601ac2e0b41af4c7fd27d"},{"path":"packages/engine/dist/web/input.d.ts","bytes":477,"sha256":"cf4ffaea56d4e80feb4b41f306ab4a9883e385c0689499b66dc080a2f7e1a916"},{"path":"packages/engine/dist/web/input.js","bytes":228,"sha256":"e9279a344270805e83bddd7afdacbe499d7e5a88b305a852301dd168a866eb4b"},{"path":"packages/engine/dist/web/scene3d.d.ts","bytes":1433,"sha256":"54ae3906765ca00ff8a0de7bbbdacd182816aabb03e79edc57ec5b00b099f62c"},{"path":"packages/engine/dist/web/scene3d.js","bytes":532,"sha256":"7d95b104c9e547fef5a6b479cc713ad753ce702286d1b4724ccf300725e0a14a"},{"path":"packages/engine/dist/web/text.d.ts","bytes":195,"sha256":"ba992555448590fbe7bc6777a367f68c71e4ebcbd6d3d34c5999403f204eafe1"},{"path":"packages/engine/dist/web/text.js","bytes":193,"sha256":"d128297057cbd480b05d25a65a982be3d1d72da47fee51cabb230d8d1db5b81b"},{"path":"packages/engine/dist/web/webgpu.d.ts","bytes":595,"sha256":"3916e5931b13bb607303ca87568454a0fb4eaa37dab9e09c4433ee864d8d0ffa"},{"path":"packages/engine/dist/web/webgpu.js","bytes":248,"sha256":"59ff7e9981cbb680644404d113da72878f38e4a135de0c1301bc269cb8109450"},{"path":"packages/engine/rendering/scene3d.ts","bytes":2176,"sha256":"dc10f0cec74891a7a9e8fa67427eeeef6e5ac02012d57e1eee213ed9daad7ca3"},{"path":"packages/engine/src/Engine.ts","bytes":22118,"sha256":"69e224758234cdd63fa9610317d267a9cf5d7f304913586521742349c7e43d39"},{"path":"packages/engine/src/bitmapBindingTicket.ts","bytes":7544,"sha256":"9956863e485077e94f1a0871d0f48e154335e79926aadd8c3b00a7b1140c0158"},{"path":"packages/engine/src/index.ts","bytes":4162,"sha256":"c83485f3f51530025dd0567d4f7685930a8171821dd04d6916dfa9f8241d1fad"},{"path":"packages/engine/src/layout.ts","bytes":5432,"sha256":"64227cd76bda5818ff2c257b1c94b2825dac385c915efb77f1ab21153f5d5580"},{"path":"packages/engine/src/text.ts","bytes":985,"sha256":"d52c84ce6a50057d13c95291b81a120bb57bd6507ba9b237693aeaa9f84f8175"},{"path":"packages/engine/web/image.ts","bytes":358,"sha256":"beb530b0351e1c235ca75a27a831e0df491d6be7dc057ba6c6eca09492280359"},{"path":"packages/engine/web/index.ts","bytes":122,"sha256":"1c06c610493ff706ed07983a2bdd826aaf8a2b3af8c88563ad99e1324f2a7e4e"},{"path":"packages/engine/web/input.ts","bytes":442,"sha256":"4c90ee48e9228cfab06a45235587e9337118e9a4391a2975e9e6f6b44657fdab"},{"path":"packages/engine/web/scene3d.ts","bytes":1638,"sha256":"b0621adc967bd2b646d33dcc4704ce2927fd6bd16f24874b489a25c9e9e9d010"},{"path":"packages/engine/web/text.ts","bytes":161,"sha256":"f80a1cc204922ca45c180fb82f3860522852108922af25a200df3c27c0654047"},{"path":"packages/engine/web/webgpu.ts","bytes":638,"sha256":"5279441b47636a27fc3589102e8bfffeccea1f138915dc4012539b1fd3d8a5df"},{"path":"packages/project/dist/index.d.ts","bytes":804,"sha256":"f3cf8e24297a0fb50c3d01b002b563c9c3e6f06fbe925d5233fcf7bf7ba53217"},{"path":"packages/project/dist/index.js","bytes":390,"sha256":"302a10921ab9ed63d6601738650a845b4219ac25c505d8b669e3ec6eff309710"},{"path":"packages/project/dist/spine/index.d.ts","bytes":351,"sha256":"ef6a841b06f8e69e2db5cba87ef3030e7f43ca46c087de3764c136bb334de88a"},{"path":"packages/project/dist/spine/index.js","bytes":232,"sha256":"d559e5dbf5a9373ace8bc26ea1dbebbc8afa67439fc62a85eefb17a2c50d373e"},{"path":"packages/project/src/index.ts","bytes":932,"sha256":"95f833ab8c6b93e4b7eb33a0d403c73142648a36b2736a159407bda3eeb6ed2e"},{"path":"packages/project/src/spine/index.ts","bytes":444,"sha256":"658bffaa24a5651cb42923e4222307ac841389441a1082c67934363b3d2b8c36"},{"path":"packages/runtime/dist/Bitmap.d.ts","bytes":2135,"sha256":"f0b750c75909d8a5ebab613f7dbfdead941e0c33b22a3c2e8bdb054bbd0b959b"},{"path":"packages/runtime/dist/Bitmap.js","bytes":21049,"sha256":"b7d91499cb36d73c6b0b0767ec90080b2acaec52a2d0ccf0a785d793b48b6544"},{"path":"packages/runtime/dist/index.d.ts","bytes":3209,"sha256":"80882b9feafe084db79179fc33161c51e655f9748df813619c2869b04377ddeb"},{"path":"packages/runtime/dist/index.js","bytes":1708,"sha256":"c8cbc112cd5597e0729c34368954d74a94511638d3efab1fec78603e2f7007f5"},{"path":"packages/runtime/dist/ownership.d.ts","bytes":4100,"sha256":"2fbb46cdf1aa876df0593e93b3164e73622bcf0bc6772b64c4316a3b204d30c1"},{"path":"packages/runtime/dist/ownership.js","bytes":6711,"sha256":"a26b1fcd8232dc000ed45fc522784668cb5c69b35d187cea21419cf6b3da7b52"},{"path":"packages/runtime/dist/text/index.d.ts","bytes":207,"sha256":"04cdff5643d9a816ee0c396158533c1d082968853933cd939838de309dfb259d"},{"path":"packages/runtime/dist/text/index.js","bytes":172,"sha256":"9c68180bcfbbcc01fb762501f660ad8e61da9929799c5b55e7518382c764e7ab"},{"path":"packages/runtime/src/Bitmap.ts","bytes":21487,"sha256":"ce11656e4a4b2e9b60bd3a1d70f31da6cdfd66d7abcbce41e803993a72c1f3fe"},{"path":"packages/runtime/src/index.ts","bytes":3175,"sha256":"49dea0acbe38ef6fde21431b335da2c74e5324d8f607c9b9d6712323d8cf8beb"},{"path":"packages/runtime/src/ownership.ts","bytes":9594,"sha256":"0b3bdfbba67ba6e9e30a31b7384c3379fc3fb0352b7be8e7425956372bfbbbfd"},{"path":"packages/runtime/src/text/index.ts","bytes":172,"sha256":"550f5349821f81ed9257780a1e4b5a409afe52e370c90a5fef6334ec7a06191f"}];
const m13InterfaceProjectedSuccessor = [{"base":{"path":"packages/engine/src/index.ts","bytes":3406,"sha256":"073d5ce7d30ba0ca4977f1b561b1696797e6bbb9e691373ae8b84d0a90349fce"},"current":{"path":"packages/engine/src/index.ts","bytes":4093,"sha256":"e4365269cdd2dcac13d7a2605693c945ce9b130083f25728c64a14ae53347d21"}},{"base":{"path":"packages/engine/dist/index.js","bytes":1196,"sha256":"d34379ae7b19c048f90b23cc97a819a3037dec8a49ef5c4f330a9e3ed7db6192"},"current":{"path":"packages/engine/dist/index.js","bytes":1358,"sha256":"96afca247999dc46d1321ce15138fbe01fffde0aafbb76fb48440a09b67ca082"}},{"base":{"path":"packages/engine/dist/index.d.ts","bytes":3440,"sha256":"c795ff57405558b7a1d336b9658f16f13ced50dec312c0f8cfc4aa9a8bbde2dd"},"current":{"path":"packages/engine/dist/index.d.ts","bytes":4127,"sha256":"d4439f22d3dc56ace0e3c85fea434eb0dda4fec1f499099f9d50dcf4342324f3"}},{"base":{"path":"packages/engine/dist/Engine.d.ts","bytes":3328,"sha256":"9904b53a624ab5be83a28c4a906791edf1fd1e8a5cd383bb2bf98d4d510463b3"},"current":{"path":"packages/engine/dist/Engine.d.ts","bytes":3914,"sha256":"b10c557e6b470928e49be963e615b3b5a7b64c0c37dcf24301f5dfd641fbb766"}}];
const m13InterfaceStableSuccessor = [{"base":{"path":"packages/contracts/src/index.ts","bytes":1585,"sha256":"75d513766f2d2087ec0a07f097dff7abf5739289f3f9d0bf0e372576467a94c5"},"current":{"path":"packages/contracts/src/index.ts","bytes":2452,"sha256":"dcdc09ded4557146775ee700087cfc2e9b14dc45e30f6d569848cebe0e3583e0"}},{"base":{"path":"packages/contracts/dist/index.js","bytes":304,"sha256":"cd9227c66a8fc34729ecb9a4e462fd432fe5b9be76dc25950f44f3c3725ba95c"},"current":{"path":"packages/contracts/dist/index.js","bytes":540,"sha256":"f90933caf2643c0d4aa688eff5264160a7e931ee54b94c80163e1535e398ebce"}},{"base":{"path":"packages/contracts/dist/index.d.ts","bytes":1619,"sha256":"b714fec938e235591ddfadc53fa72ba183aaea506267aadaebe5abe65e22c10f"},"current":{"path":"packages/contracts/dist/index.d.ts","bytes":2486,"sha256":"955bbf2feaeafdab5b155e3e4875f077c667d074fe6d807a85c9a5fec6f24434"}},{"base":{"path":"packages/runtime/src/index.ts","bytes":3015,"sha256":"d18e00809b0bd48ecb380e33233988225e85cd348935f7fe72617fb2ebdb3bba"},"current":{"path":"packages/runtime/src/index.ts","bytes":3175,"sha256":"49dea0acbe38ef6fde21431b335da2c74e5324d8f607c9b9d6712323d8cf8beb"}},{"base":{"path":"packages/runtime/dist/index.js","bytes":1620,"sha256":"4fd1a98e92b80394a74fe547db1aef39cf663619b61bc5d03be4499d09146eb3"},"current":{"path":"packages/runtime/dist/index.js","bytes":1708,"sha256":"c8cbc112cd5597e0729c34368954d74a94511638d3efab1fec78603e2f7007f5"}},{"base":{"path":"packages/runtime/dist/index.d.ts","bytes":3049,"sha256":"dbfe6572dd526c8bb9c35271f16a1244c93ff9b7474cac813efd1f1e11e6e3d4"},"current":{"path":"packages/runtime/dist/index.d.ts","bytes":3209,"sha256":"80882b9feafe084db79179fc33161c51e655f9748df813619c2869b04377ddeb"}},{"base":{"path":"packages/engine/web/webgpu.ts","bytes":451,"sha256":"84a69d7c3de60a5e3f83cd0d31cb6cd0bcabdebe5553a89abe0fb3f07540c3cb"},"current":{"path":"packages/engine/web/webgpu.ts","bytes":638,"sha256":"5279441b47636a27fc3589102e8bfffeccea1f138915dc4012539b1fd3d8a5df"}},{"base":{"path":"packages/engine/dist/web/webgpu.js","bytes":190,"sha256":"ae83c0c5f2cb2797e81a72ceaac2b7b19060a985fb3bc201b264881a34e62f31"},"current":{"path":"packages/engine/dist/web/webgpu.js","bytes":248,"sha256":"59ff7e9981cbb680644404d113da72878f38e4a135de0c1301bc269cb8109450"}},{"base":{"path":"packages/engine/dist/web/webgpu.d.ts","bytes":409,"sha256":"d2d9e0f5d317dd8ff2a1c536a4fb9c68b0b068da137492daa1e93bddeacc2b8e"},"current":{"path":"packages/engine/dist/web/webgpu.d.ts","bytes":595,"sha256":"3916e5931b13bb607303ca87568454a0fb4eaa37dab9e09c4433ee864d8d0ffa"}},{"base":{"path":"packages/engine/web/scene3d.ts","bytes":1484,"sha256":"f1e659b0eee592caf9eef33974e5468c802884d251c933c7df9ade108fb2d7b3"},"current":{"path":"packages/engine/web/scene3d.ts","bytes":1638,"sha256":"b0621adc967bd2b646d33dcc4704ce2927fd6bd16f24874b489a25c9e9e9d010"}},{"base":{"path":"packages/engine/dist/web/scene3d.js","bytes":471,"sha256":"84c56083682a75cad68c065da06700cc18d448278144f130411d709fdc7e6f4b"},"current":{"path":"packages/engine/dist/web/scene3d.js","bytes":532,"sha256":"7d95b104c9e547fef5a6b479cc713ad753ce702286d1b4724ccf300725e0a14a"}},{"base":{"path":"packages/engine/dist/web/scene3d.d.ts","bytes":1280,"sha256":"e2533624b4e0035d837e50bc963e1e39e665685daafa5ca1577d894b15085416"},"current":{"path":"packages/engine/dist/web/scene3d.d.ts","bytes":1433,"sha256":"54ae3906765ca00ff8a0de7bbbdacd182816aabb03e79edc57ec5b00b099f62c"}}];
const m13InterfaceRawPaths = ["packages/contracts/dist/index.d.ts","packages/contracts/dist/index.js","packages/contracts/src/index.ts","packages/engine/dist/Engine.d.ts","packages/engine/dist/Engine.js","packages/engine/dist/bitmapBindingTicket.d.ts","packages/engine/dist/bitmapBindingTicket.js","packages/engine/dist/index.d.ts","packages/engine/dist/index.js","packages/engine/dist/layout.d.ts","packages/engine/dist/layout.js","packages/engine/dist/rendering/scene3d.d.ts","packages/engine/dist/rendering/scene3d.js","packages/engine/dist/text.d.ts","packages/engine/dist/text.js","packages/engine/dist/web/image.d.ts","packages/engine/dist/web/image.js","packages/engine/dist/web/index.d.ts","packages/engine/dist/web/index.js","packages/engine/dist/web/input.d.ts","packages/engine/dist/web/input.js","packages/engine/dist/web/scene3d.d.ts","packages/engine/dist/web/scene3d.js","packages/engine/dist/web/text.d.ts","packages/engine/dist/web/text.js","packages/engine/dist/web/webgpu.d.ts","packages/engine/dist/web/webgpu.js","packages/engine/rendering/scene3d.ts","packages/engine/src/Engine.ts","packages/engine/src/bitmapBindingTicket.ts","packages/engine/src/index.ts","packages/engine/src/layout.ts","packages/engine/src/text.ts","packages/engine/web/image.ts","packages/engine/web/index.ts","packages/engine/web/input.ts","packages/engine/web/scene3d.ts","packages/engine/web/text.ts","packages/engine/web/webgpu.ts","packages/project/dist/index.d.ts","packages/project/dist/index.js","packages/project/dist/spine/index.d.ts","packages/project/dist/spine/index.js","packages/project/src/index.ts","packages/project/src/spine/index.ts","packages/runtime/dist/Bitmap.d.ts","packages/runtime/dist/Bitmap.js","packages/runtime/dist/index.d.ts","packages/runtime/dist/index.js","packages/runtime/dist/ownership.d.ts","packages/runtime/dist/ownership.js","packages/runtime/dist/text/index.d.ts","packages/runtime/dist/text/index.js","packages/runtime/src/Bitmap.ts","packages/runtime/src/index.ts","packages/runtime/src/ownership.ts","packages/runtime/src/text/index.ts"];
function m13InterfaceSelected(){return ["SHARED_FRAME_PROFILE_2D","createSharedGeometry2D","createSharedMaterial2D","createTextureView"].some(name=>new RegExp('\\b'+name+'\\b').test(read('packages/engine/src/index.ts').toString('utf8')));}
// M1.5 retains the exact existing inverse and complete original interface membership.
const m15InterfaceRawSuccessor = [{"base":{"path":"packages/engine/dist/Engine.d.ts","bytes":4164,"sha256":"95cafab27f02fe7cc60ff84f4f2c8e6f0647169a8da14fbd3c7ba343f7f31b4e"},"current":{"path":"packages/engine/dist/Engine.d.ts","bytes":4824,"sha256":"67864a735d8a100219821eb9b542346cad169819abc57e2ae4f6a4d5a1b6a7b5"}},{"base":{"path":"packages/engine/dist/Engine.js","bytes":19361,"sha256":"7dd89b839af28df8ee92e3832140c85dece6ee4700c8c1d5cfd2d0ddad67bc71"},"current":{"path":"packages/engine/dist/Engine.js","bytes":21169,"sha256":"61e9613b37d886859d2f11ed23b889684b24a0aba39b4d8f324fb2d5a003f933"}},{"base":{"path":"packages/engine/dist/bitmapBindingTicket.d.ts","bytes":882,"sha256":"74384e0772282729962db5fe7e7c0708296326ff5e03609138ade702299b5aa4"},"current":{"path":"packages/engine/dist/bitmapBindingTicket.d.ts","bytes":1067,"sha256":"226ee4bd1371fa8e77d3e07d79b1ae26260c762f617d4a1352500abd5a023799"}},{"base":{"path":"packages/engine/dist/bitmapBindingTicket.js","bytes":6424,"sha256":"e73da40785fee46bced473aefd0ea5d30bff97491f9461072cb56e31779e4b52"},"current":{"path":"packages/engine/dist/bitmapBindingTicket.js","bytes":7431,"sha256":"3024b2d5e809b4e304796fd22ccc1bdaecad3a87080701d757bb64b822f81e42"}},{"base":{"path":"packages/engine/dist/web/scene3d.d.ts","bytes":1433,"sha256":"54ae3906765ca00ff8a0de7bbbdacd182816aabb03e79edc57ec5b00b099f62c"},"current":{"path":"packages/engine/dist/web/scene3d.d.ts","bytes":1698,"sha256":"541cb0fa320cf0e807f471116a1466863e7ee7e9f4aea3047c40ea2481474f38"}},{"base":{"path":"packages/engine/dist/web/webgpu.d.ts","bytes":595,"sha256":"3916e5931b13bb607303ca87568454a0fb4eaa37dab9e09c4433ee864d8d0ffa"},"current":{"path":"packages/engine/dist/web/webgpu.d.ts","bytes":860,"sha256":"9834eb7ee6e69b79598174b1e6b6a086ca676b414a6dd3bcf2f3ab8d3f6cd9fa"}},{"base":{"path":"packages/engine/src/Engine.ts","bytes":22118,"sha256":"69e224758234cdd63fa9610317d267a9cf5d7f304913586521742349c7e43d39"},"current":{"path":"packages/engine/src/Engine.ts","bytes":24333,"sha256":"ee2e61e0e038ae425e26bc9913da38b80cfe9117b782f0712c3ebeca51f92cfd"}},{"base":{"path":"packages/engine/src/bitmapBindingTicket.ts","bytes":7544,"sha256":"9956863e485077e94f1a0871d0f48e154335e79926aadd8c3b00a7b1140c0158"},"current":{"path":"packages/engine/src/bitmapBindingTicket.ts","bytes":8604,"sha256":"752f57b884d37477730622e4942fa08d321ebf2b250670ad81de7a9812b32179"}},{"base":{"path":"packages/engine/web/scene3d.ts","bytes":1638,"sha256":"b0621adc967bd2b646d33dcc4704ce2927fd6bd16f24874b489a25c9e9e9d010"},"current":{"path":"packages/engine/web/scene3d.ts","bytes":1904,"sha256":"6c185440ccb4ef077a83bc6f0529334ecba53cbd3aa7e40bf1663ccb0c1757ed"}},{"base":{"path":"packages/engine/web/webgpu.ts","bytes":638,"sha256":"5279441b47636a27fc3589102e8bfffeccea1f138915dc4012539b1fd3d8a5df"},"current":{"path":"packages/engine/web/webgpu.ts","bytes":904,"sha256":"bc32aef3a8e03cf725a480e5e0c3af3b1fb554a875aca6504e12dbcb9cb54ccb"}},{"base":{"path":"packages/runtime/dist/Bitmap.js","bytes":21049,"sha256":"b7d91499cb36d73c6b0b0767ec90080b2acaec52a2d0ccf0a785d793b48b6544"},"current":{"path":"packages/runtime/dist/Bitmap.js","bytes":23075,"sha256":"075a6f146714c98fec748aeabe52e3cf38d0213eb6a4f868d7fb846bb59196b8"}},{"base":{"path":"packages/runtime/dist/ownership.d.ts","bytes":4100,"sha256":"2fbb46cdf1aa876df0593e93b3164e73622bcf0bc6772b64c4316a3b204d30c1"},"current":{"path":"packages/runtime/dist/ownership.d.ts","bytes":4326,"sha256":"6a7bcbcd81f736a8952217b07909f455bb811fa41595ddeaa81100df115bd44e"}},{"base":{"path":"packages/runtime/src/Bitmap.ts","bytes":21487,"sha256":"ce11656e4a4b2e9b60bd3a1d70f31da6cdfd66d7abcbce41e803993a72c1f3fe"},"current":{"path":"packages/runtime/src/Bitmap.ts","bytes":23492,"sha256":"8bfbaffa087e502b6b53863f7ae2e63ee00db7eb3642db9b15c1ad2b20917868"}},{"base":{"path":"packages/runtime/src/ownership.ts","bytes":9594,"sha256":"0b3bdfbba67ba6e9e30a31b7384c3379fc3fb0352b7be8e7425956372bfbbbfd"},"current":{"path":"packages/runtime/src/ownership.ts","bytes":9816,"sha256":"1510c8ae9fb345b9dbd39cf3fb820acd1937ec73729af1ccc87765948194fd18"}}];
const m15InterfaceProjectedSuccessor = [{"base":{"path":"packages/engine/dist/Engine.d.ts","bytes":3914,"sha256":"b10c557e6b470928e49be963e615b3b5a7b64c0c37dcf24301f5dfd641fbb766"},"current":{"path":"packages/engine/dist/Engine.d.ts","bytes":4574,"sha256":"d04a9439127540f86f3934141e685268a3f4a26a3e41658c78dfe92ce4a88793"}}];
function m15InterfaceSelected(){return /capturePreparedSharedFrame|createManifestGroup|manifestResourceTypes/.test(read('packages/engine/dist/Engine.d.ts').toString('utf8'));}
function m15InterfacePin(expected,projected=false){
 if(!m15InterfaceSelected())return expected;
 return (projected?m15InterfaceProjectedSuccessor:m15InterfaceRawSuccessor).find(row=>equal(row.base,expected))?.current??expected;
}
function m15InterfaceValidate(){
 if(!m15InterfaceSelected())return;
 const rows=m15InterfaceRawSuccessor,projected=m15InterfaceProjectedSuccessor;
 if(rows.length!==14||new Set(rows.map(row=>row.base.path)).size!==14||projected.length!==1
  ||rows.some(row=>!m13InterfaceRawSuccessor.some(old=>equal(old,row.base)))
  ||projected.some(row=>row.base.path!=='packages/engine/dist/Engine.d.ts'||!m13InterfaceProjectedSuccessor.some(old=>equal(old.current,row.base)))
  ||[...rows,...projected].some(row=>row.base.path!==row.current.path||[row.base,row.current].some(pin=>!equal(Object.keys(pin).sort(),['bytes','path','sha256'])||!Number.isSafeInteger(pin.bytes)||pin.bytes<0||!/^[a-f0-9]{64}$/.test(pin.sha256))))
  bbtbFail('BBT_BOUNDARY_DEFAULT_ENTRY_IDENTITY','Invalid finite M1.5 interface group');
}
function m13InterfacePin(expected,projected=false){
 if(!m13InterfaceSelected())return expected;
 const pair=(projected?m13InterfaceProjectedSuccessor:m13InterfaceStableSuccessor).find(row=>equal(row.base,expected));
 const previous=m15InterfacePin(pair?.current??expected,projected);
 return projected?m24SpineProjectedPairs.find(row=>equal(row.base,previous))?.current??previous:previous;
}
function m13InterfaceComplete(){
 if(!m13InterfaceSelected())return;
 if(m13InterfaceRawSuccessor.length!==57||!equal(m13InterfaceRawSuccessor.map(row=>row.path),m13InterfaceRawPaths)||new Set(m13InterfaceRawPaths).size!==57
    ||m13InterfaceRawSuccessor.some(row=>!equal(Object.keys(row).sort(),['bytes','path','sha256'])||!Number.isSafeInteger(row.bytes)||row.bytes<0||!/^[a-f0-9]{64}$/.test(row.sha256)))bbtbFail('BBT_BOUNDARY_DEFAULT_ENTRY_IDENTITY','Invalid finite M1.3 interface group');
 m15InterfaceValidate();
 for(const row of m13InterfaceRawSuccessor)pinCheck(m15InterfacePin(row),'BBT_BOUNDARY_DEFAULT_ENTRY_IDENTITY');
}

function run(){
 if(policy.schemaVersion!==1||policy.kind!=='BITMAP_BINDING_TICKET_FINITE_INTERFACE_POLICY'||!equal(bbtbTypes,['BitmapBindingTicket']))bbtbFail('BBT_BOUNDARY_POLICY_IDENTITY','Exact finite policy schema required');
 // Assigned exposure rules run before generic pinned-identity refusals.
 for(const entry of policy.entries)for(const file of [entry.source,entry.js,entry.declaration])authority(bbtbTokens(read(file).toString('utf8'),file),file,entry.package==='engine'&&entry.entry==='..');
 for(const file of ['packages/engine/src/index.ts','packages/engine/dist/index.d.ts','packages/engine/dist/index.js']){
  const exports=bbtbNamed(read(file).toString('utf8'),file),values=exports.filter(q=>!q.typeOnly).map(q=>q.exposed).sort();
  if(new Set(values).size!==values.length||!equal(values,m13InterfaceSelected()?[...policy.rootValues,...["SHARED_FRAME_PROFILE_2D","createSharedGeometry2D","createSharedMaterial2D","createTextureView"]].sort():policy.rootValues))bbtbFail('BBT_BOUNDARY_ROOT_VALUES','Default runtime namespace changed');
  const selected=exports.filter(q=>q.from==='./bitmapBindingTicket.js'),expected=file.endsWith('index.js')?[]:bbtbTypes;
  if(selected.some(q=>!q.typeOnly||q.local!==q.exposed)||!equal(selected.map(q=>q.exposed).sort(),expected))bbtbFail('BBT_BOUNDARY_ROOT_TYPES','Exactly one canonical erased name required');
 }
 for(const q of policy.oldRootPins){const raw=read(q.path);inversePin(q.path,q.path.endsWith('/index.js')?raw:removeRootTypes(raw,q.path),m13InterfacePin(q,true),'BBT_BOUNDARY_ROOT_INTERFACE_IDENTITY');}
 const dts='packages/engine/dist/Engine.d.ts';inversePin(dts,oldEngineDeclaration(read(dts)),m13InterfacePin(policy.oldEngineDeclarationPin,true),'BBT_BOUNDARY_ENGINE_PUBLIC_DECLARATION');
 for(const file of ['packages/engine/src/Engine.ts','packages/engine/dist/Engine.js','packages/engine/dist/Engine.d.ts']){
  const tokens=bbtbTokens(read(file).toString('utf8'),file);
  if(tokens.filter(q=>q.kind==='word'&&q.value==='captureBitmapBindings').length!==1)bbtbFail('BBT_BOUNDARY_ENGINE_METHOD','Exactly one Engine method: '+file);
 }
 for(const file of ['packages/engine/src/bitmapBindingTicket.ts','packages/engine/dist/bitmapBindingTicket.js','packages/engine/dist/bitmapBindingTicket.d.ts',
  'packages/runtime/src/Bitmap.ts','packages/runtime/dist/Bitmap.js','packages/runtime/dist/Bitmap.d.ts','packages/runtime/src/ownership.ts','packages/runtime/dist/ownership.js','packages/runtime/dist/ownership.d.ts']){
  const raw=read(file).toString('utf8'),tokens=bbtbTokens(raw,file);host(tokens,raw,file);
  if(file.endsWith('bitmapBindingTicket.ts')||file.endsWith('bitmapBindingTicket.d.ts'))for(const name of bbtbTypes){
   const count=tokens.filter((q,i)=>q.value==='export'&&['interface','type'].includes(tokens[i+1]?.value)&&tokens[i+2]?.value===name).length;
   if(count!==1)bbtbFail('BBT_BOUNDARY_CANONICAL_TYPES','One original erased declaration required: '+name);
  }
 }
 for(const pin of policy.packages){const pkg=JSON.parse(read(pin.path));if(/bitmapBindingTicket/.test(JSON.stringify({exports:pkg.exports,imports:pkg.imports})))bbtbFail('BBT_BOUNDARY_PRIVATE_EXPORT','Private assembly became package entry');pinCheck(pin,'BBT_BOUNDARY_PACKAGE_DAG');}
 for(const pin of policy.configurations)pinCheck(pin,'BBT_BOUNDARY_CONFIGURATION_DAG');
 for(const pin of policy.stableEntries)pinCheck(m13InterfacePin(pin),'BBT_BOUNDARY_DEFAULT_ENTRY_IDENTITY');
 for(const pin of policy.workspacePins)pinCheck(pin,'BBT_BOUNDARY_PACKAGE_DAG');
 // The new leaf is reached through the ordinary Engine; it is never an optional GFX exception.
 for(const file of ['packages/engine/src/Engine.ts','packages/engine/dist/Engine.js','packages/engine/dist/Engine.d.ts']){
  const tokens=bbtbTokens(read(file).toString('utf8'),file);
  const incoming=tokens.filter((token,index)=>token.kind==='string'&&token.value===policy.coreClosureMembership.engineImport&&tokens[index-1]?.value==='from');
  const expectedIncoming=file==='packages/engine/src/Engine.ts'?2:1;
  if(incoming.length!==expectedIncoming)bbtbFail('BBT_BOUNDARY_CORE_CLOSURE','Exact ordinary Engine-to-core value/type edges required: '+file);
 }
 for(const pin of m12SelectedProductPins()){const current=m13InterfaceSelected()?m13InterfaceRawSuccessor.find(row=>row.path===pin.path):undefined;pinCheck(m15InterfacePin(current??pin),'BBT_BOUNDARY_SELECTED_PRODUCT_IDENTITY');}
 m13InterfaceComplete();
 // Complete raw readback catches source drift during this bounded inspection.
 for(const [file,pin] of seen){const now=fingerprintFile(root,file);if(!equal(now,pin))bbtbFail('BBT_BOUNDARY_SOURCE_DRIFT',file);}
 console.log('BBT_BOUNDARY_PASS '+JSON.stringify({scope:'finite source/emission policy only',method:'Engine.captureBitmapBindings',erasedTypes:bbtbTypes,defaultRuntimeValues:policy.rootValues.length+(m13InterfaceSelected()?4:0),readFiles:seen.size,productExecution:false}));
}
try{run();}catch(error){const code=typeof error?.code==='string'&&error.code.startsWith('BBT_BOUNDARY_')?error.code:'BBT_BOUNDARY_SETUP';process.stderr.write(code+': '+String(error?.message??error)+'\n');process.exitCode=1;}
