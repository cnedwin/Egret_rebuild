// SPDX-License-Identifier: Apache-2.0
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {PNG} from 'pngjs';
import {lanternLetteringPlan} from './assets-lettering.mjs';
import {prepareLanternAudio} from './prepare-audio.mjs';

const {values,positionals} = parseArgs({allowPositionals:true, options:{
  font:{type:'string'}, 'font-license':{type:'string'}, audio:{type:'boolean'}, python:{type:'string'}
}});
const [source, destination] = positionals;
if (positionals.length !== 2 || !values.font || !values['font-license'] || (values.python && !values.audio))
  throw Error('Usage: node prepare-portable.mjs <pinned LanternShadows> <new project> --font <licensed TTF> --font-license <notice> [--audio --python <Python with NumPy>]');
const font = path.resolve(values.font), license = path.resolve(values['font-license']);
const licenseBytes = await readFile(license);
if (!licenseBytes.length) throw Error('Supply the font distribution notice');
const target = path.resolve(destination);
try { await lstat(target); throw Error('Use a new output directory'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(path.dirname(target), {recursive:true});
const stage = await mkdtemp(path.join(path.dirname(target),'.lantern-portable-'));
const game = path.join(stage,'game');
try {
  // The established Android preparer checks the actual pinned rules, art,
  // metadata and notices. Only host services and packaging change here.
  execFileSync(process.execPath,[fileURLToPath(new URL('prepare.mjs',import.meta.url)),path.resolve(source),game],{stdio:'inherit'});
  const projectPath = path.join(game,'project.json');
  const project = JSON.parse(await readFile(projectPath,'utf8'));
  const catalog = JSON.parse(await readFile(path.join(game,'assets/lantern-index.json'),'utf8'));
  const images = {};
  const newAssets = new Set(project.assets);
  for (const image of catalog.images) {
    for (const strip of image.strips) {
      const original = path.join(game,strip.file);
      const {width,height,data} = PNG.sync.read(await readFile(original));
      if (width !== image.width || height !== strip.height) throw Error('Prepared PNG dimensions changed');
      const file = strip.file + '.rgba';
      await writeFile(path.join(game,file),data);
      images[strip.file] = {file,width,height};
      newAssets.delete(strip.file);
      newAssets.add(file);
    }
  }
  const known = await readFile(path.join(game,'assets/lantern-lettering.txt'),'utf8');
  const text = [];
  const java = process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME,'bin',process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
  for (const page of lanternLetteringPlan(known).pages) {
    const file = 'assets/portable-letter-' + page.start + '.rgba';
    const rows = path.join(stage,'codepoints.txt'), widths = path.join(stage,'widths.txt');
    await writeFile(rows,page.rows.map(row => row.text.codePointAt(0).toString(16)).join('\n') + '\n');
    execFileSync(java,['-Djava.awt.headless=true',fileURLToPath(new URL('portable-lettering.java',import.meta.url)),
      font,rows,path.join(game,file),widths],{stdio:'inherit'});
    const measurements = (await readFile(widths,'utf8')).trim().split(/\s+/).map(Number);
    if (measurements.length !== page.rows.length || !measurements.every(value => Number.isFinite(value) && value >= 0) ||
        (await lstat(path.join(game,file))).size !== page.width*page.height*4) throw Error('Incomplete glyph atlas');
    text.push({...page,file,widths:measurements});
    newAssets.add(file);
  }
  const metadata = 'assets/portable-raster.json';
  await writeFile(path.join(game,metadata),JSON.stringify({images,text})+'\n');
  newAssets.add(metadata);
  for (const file of ['portable.mjs','portable-raster.mjs','portable-audio.mjs']) await copyFile(new URL(file,import.meta.url),path.join(game,file));
  if(values.audio)for(const file of await prepareLanternAudio(path.resolve(source),game,stage,
    values.python??process.env.PYTHON??(process.platform==='win32'?'python':'python3')))newAssets.add(file);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  await copyFile(license,path.join(game,'notices/lettering-font.LICENSE.txt'));
  await writeFile(path.join(game,'notices/portable-source.json'),JSON.stringify({
    game:'cnedwin/PortedGamesEgret@7b774670237666d73247cc793c55530f7f7c1e5f',
    font:{file:path.basename(font),sha256:hash(await readFile(font)),noticeSha256:hash(licenseBytes)},
    presentation:'Prepared original PNG strips and fixed glyph pages'+(values.audio?', original synthesized foley and three stereo PCM scores.':' with muted audio.')
  },null,2)+'\n');
  newAssets.add('notices/lettering-font.LICENSE.txt');
  newAssets.add('notices/portable-source.json');
  // Keep the portable entry shared across all hosts. The Android entry installs it
  // into the existing native player lifecycle rather than the old muted raster path.
  await writeFile(path.join(game,'main.mjs'),[
    "import { installAndroidPortableProject } from '@egret/android-player-portable';",
    "import { lanternProject } from './campaign.mjs';",
    "import { openGame } from './portable.mjs';",
    'installAndroidPortableProject({width:lanternProject.width,height:lanternProject.height,openGame});'
  ].join('\n')+'\n');
  await writeFile(path.join(game,'notices/game-source.txt'),
    'Lantern Shadows, cnedwin/PortedGamesEgret@7b774670237666d73247cc793c55530f7f7c1e5f\n'+
    'Game and generated art: Apache-2.0. The portable adapter replaces browser I/O and keeps the original campaign and control rules. '+
    (values.audio?'The prepared project includes the original synthesized music and foley.':'Audio is muted for this comparison.')+'\n');
  project.name ??= 'Lantern Shadows';
  project.portableEntry = 'portable.mjs';
  project.nativeCapabilities={required:['assets','input.touch','storage','ui',...(values.audio?['audio']:[])]};
  project.orientation = 'landscape';
  project.assets = [...newAssets];
  await writeFile(projectPath,JSON.stringify(project,null,2)+'\n');
  await rename(game,target);
} finally { await rm(stage,{recursive:true,force:true}); }
