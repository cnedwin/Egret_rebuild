// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { portableBonesGuide } from './bones-guide.mjs';
import { engineNotices } from './engine-notices.mjs';
import { validSegment } from './project-modules.mjs';
import { isDeepStrictEqual } from 'node:util';
import { createBonesRig } from './motionforge/lib/pose.mjs';
import { decodePng } from './motionforge/lib/png.mjs';
import { previewHtml } from './motionforge/lib/preview.mjs';
import { readZip, writeZip } from './motionforge/lib/zip.mjs';

const guide = [
  'Egret Bones 1 · Portable character',
  '',
  'Open preview.html directly in a browser to review this saved character offline.',
  'It embeds a snapshot. Re-export after changing the source assets.',
  'For integration, keep character.bones.json, character.atlas and all PNG pages together.',
  'The atlas names are case-sensitive. The manifest lists clips, skins, expressions and file hashes.',
  'SHA256SUMS also covers the manifest. The checksums detect changes but do not authenticate the author.',
  '',
  '白鹭龙骨 1 · 独立角色',
  '',
  '解压后直接用浏览器打开 preview.html，可离线预览本次保存的角色。',
  '预览页内嵌了本次快照。修改素材后请重新导出。',
  '接入时请将 character.bones.json、character.atlas 和全部 PNG 贴图放在同一目录，保留文件名大小写。',
  'manifest.json 列出动作、皮肤、表情和文件校验值。SHA256SUMS 还覆盖清单，可用于核对文件变化。',
  '',
  'ES modules · 模块示例（HTTP / HTTPS）',
  'Read bones.guide.json for actual names and player calls. 角色名表和调用示例见 bones.guide.json。',
  'In Wing replace "hero" with your destination slot. A null example has no matching data.',
  '在 Wing 中把示例槽位 "hero" 替换为实际目标槽位。示例为 null 表示没有匹配的数据。',
  "import { createBonesRig,createBonesPlayer } from './runtime/egret-bones.mjs';",
  "const doc = await (await fetch('./character.bones.json')).json();",
  "const atlas = await (await fetch('./character.atlas')).text();",
  'const rig = createBonesRig(doc, atlas);',
  'const actor = createBonesPlayer(rig);',
  'if (actor.clips.length) actor.play(actor.clips[0]);',
  'const markers = actor.update(1 / 60);',
  'const pose = actor.pose();',
  'actor.dispose();',
  '',
  '// Optional WebGL preview on a dedicated canvas. Load decoded images in rig.pages order.',
  '// 可选的 WebGL 预览使用独立画布，按 rig.pages 的顺序准备解码后的图片。',
  "import { createBonesSurface } from './runtime/skin-gl.mjs';",
  'const images = await Promise.all(rig.pages.map(async p => { const img=new Image(); img.src=p.name; await img.decode(); return img; }));',
  "const canvas=document.createElement('canvas'); document.body.append(canvas);",
  'const surface=createBonesSurface(canvas,images,rig.pages);',
  'if(surface){',
  '  const player=createBonesPlayer(rig,{gpu:true});',
  '  let l=Infinity,b=Infinity,r=-Infinity,t=-Infinity;',
  '  for(const {positions:p} of rig.pose().draws) for(let i=0;i<p.length;i+=2){',
  '    l=Math.min(l,p[i]); r=Math.max(r,p[i]); b=Math.min(b,p[i+1]); t=Math.max(t,p[i+1]);',
  '  }',
  '  if(l<=r && b<=t){',
  '    const scale=0.9*Math.min(canvas.width/Math.max(1,r-l),canvas.height/Math.max(1,t-b));',
  '    const sx=2*scale/canvas.width, sy=2*scale/canvas.height;',
  '    surface.draw(player.pose(),sx,sy,-(l+r)*sx/2,-(b+t)*sy/2);',
  '  }',
  '  player.dispose(); surface.dispose();',
  '}',
  '// pose.draws[i].page indexes rig.pages. 贴图文件名为 rig.pages[draw.page].name。',
  '',
  'MotionForge preview and pose code · Apache-2.0 · LICENSE, NOTICE',
  'Artwork rights remain with their owners. 美术素材权利归各自权利人所有。',
  ''
].join('\n');

const MiB = 1024 * 1024;
const maxArchive = 48 * MiB,
  maxExpanded = 80 * MiB;
const archiveType = 'data:application/zip;base64,';
const fixed = [
  'character.bones.json',
  'character.atlas',
  'preview.html',
  'README.txt',
  'runtime/pose.mjs',
  'runtime/atlas.mjs',
  'LICENSE',
  'NOTICE'
];
const renderer = 'runtime/skin-gl.mjs';
const kitFiles = ['bones.guide.json', 'runtime/egret-bones.mjs', 'runtime/motionforge/pose.mjs'];
const invalid = message => {
  throw Error(message);
};

const checksum = ({ name, data }) => ({
  path: name,
  bytes: Buffer.byteLength(data),
  sha256: createHash('sha256').update(data).digest('hex')
});
const sums = (hashes, record) => [...hashes, checksum(record)].map(f => f.sha256 + '  ' + f.path + '\n').join('');

function checkPages(pages) {
  const occupied = new Set();
  let pixels = 32 * 1024 * 1024,
    remaining = 16 * MiB;
  if (!pages.size || pages.size > 32) invalid('图集需要 1 至 32 张贴图。');
  for (const [name, bytes] of pages) {
    // Reject ambiguous cross-platform extraction, preserving the authored name.
    const portable = name.normalize('NFKC').toUpperCase();
    if (
      !validSegment(name) ||
      !validSegment(portable) ||
      !/\.png$/i.test(name) ||
      /[#%\x7f]/.test(name) ||
      Buffer.byteLength(name) > 255 ||
      occupied.has(portable)
    )
      invalid('请使用不含目录且大小写互不冲突的 PNG 图集页名。');
    occupied.add(portable);
    if (!bytes || bytes.length < 33 || bytes.length > remaining) invalid('缺少图集贴图，或大小超过 16 MiB。');
    remaining -= bytes.length;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    pixels -= view.getUint32(16) * view.getUint32(20);
    if (pixels < 0) invalid('贴图尺寸超出预览范围。');
    try {
      decodePng(bytes);
    } catch {
      invalid('图集贴图损坏，请重新导入 PNG。');
    }
  }
}

function describe(document, names) {
  return {
    schema: 1,
    format: document.format,
    skeleton: 'character.bones.json',
    atlas: 'character.atlas',
    preview: 'preview.html',
    pages: names,
    clips: Object.keys(document.animations),
    skins: (document.skins ?? []).map(s => s.name),
    expressions: Object.keys(document.expressions ?? {})
  };
}

function portableCharacter(document, manifest) {
  // Do not export editor preview URLs, generation metadata or workspace paths.
  const { images, audio, ...skeleton } = document.skeleton;
  return {
    ...document,
    skeleton,
    _wingBonesMeta: {
      atlasUrl: manifest.atlas,
      pageUrls: Object.fromEntries(manifest.pages.map(name => [name, name])),
      textureUrl: manifest.pages[0],
      clips: manifest.clips,
      ...(document._wingBonesMeta?.profile === 'front-standing' && { profile: 'front-standing' })
    }
  };
}

// Consume the editor's bounded snapshot only. Neither an atlas page name nor the
// caller's slot ID is a path from which the exporter may fetch another file.
export function writeBonesZip({ document, atlasText, slotId, pages: images }) {
  const pages = new Map(
    Object.entries(images).map(([name, data]) => [
      name,
      Buffer.from(data.slice('data:image/png;base64,'.length), 'base64')
    ])
  );
  checkPages(pages);
  const manifest = describe(document, [...pages.keys()]);
  const character = portableCharacter(document, manifest);
  const files = [
    { name: manifest.skeleton, data: JSON.stringify(character) + '\n' },
    { name: manifest.atlas, data: atlasText },
    ...Array.from(pages, ([name, data]) => ({ name, data, store: true })),
    {
      name: manifest.preview,
      data: previewHtml({ title: slotId, skeleton: character, atlas: atlasText, pages, loops: manifest.clips })
    },
    { name: 'README.txt', data: guide },
    { name: kitFiles[0], data: JSON.stringify(portableBonesGuide(character, atlasText), null, 2) + '\n' },
    { name: kitFiles[1], data: readFileSync(new URL('../public/runtime/egret-bones.mjs', import.meta.url)) },
    // Preserve the player's relative import and keep a single copy of the evaluator.
    { name: kitFiles[2], data: "export {createBonesRig} from '../pose.mjs';\n" }
  ];
  for (const name of ['pose.mjs', 'atlas.mjs', 'skin-gl.mjs'])
    files.push({ name: 'runtime/' + name, data: readFileSync(new URL('./motionforge/lib/' + name, import.meta.url)) });
  const notices = engineNotices();
  for (const name of ['LICENSE', 'NOTICE']) files.push({ name, data: notices['vendor/egret/' + name] });
  const hashes = files.map(checksum);
  const record = { name: 'manifest.json', data: JSON.stringify({ ...manifest, files: hashes }, null, 2) + '\n' };
  files.push(record, { name: 'SHA256SUMS', data: sums(hashes, record) });
  // A preview duplicates the atlas inline. Never report an export that our
  // importer cannot reopen because of its compressed or expanded size.
  if (
    Buffer.byteLength(record.data) > MiB ||
    hashes[0].bytes > 8 * MiB ||
    files.reduce((sum, file) => sum + Buffer.byteLength(file.data), 0) > maxExpanded
  )
    invalid('角色清单、骨架或展开后的角色包过大，请精简动作或压缩贴图。');
  const zip = writeZip(files);
  if (zip.byteLength > maxArchive) invalid('独立角色包超过 48 MiB，请压缩贴图或精简动作。');
  return zip;
}

// Inspect the bounded ZIP entirely in memory. The reader checks local and central
// headers, names, CRC and inflation limits. Viewer code is hashed as opaque bytes.
// Only verified native data leaves this function. No archive entry becomes a path.
export function readBonesZip(input, parse) {
  if (
    typeof input !== 'string' ||
    input.length > archiveType.length + 4 * Math.ceil(maxArchive / 3) ||
    !input.startsWith(archiveType)
  )
    invalid('请选择不超过 48 MiB 的白鹭龙骨 ZIP 文件。');
  const encoded = input.slice(archiveType.length);
  const zip = Buffer.from(encoded, 'base64');
  if (zip.length > maxArchive || zip.toString('base64') !== encoded) invalid('角色包编码无效或超过 48 MiB。');
  let files;
  try {
    files = readZip(zip, { maxEntries: 43 + kitFiles.length, maxTotalBytes: maxExpanded });
  } catch {
    invalid('角色包损坏、过大或包含不安全的路径。');
  }
  const text = (name, limit) => {
    const data = files.get(name);
    if (!data || !data.length || data.length > limit) invalid('角色包缺少必要文件或文件过大。');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  };
  const record = parse(Buffer.from(text('manifest.json', MiB)));
  const hashes = record.files;
  // Earlier data-only snapshots have no portable player. A partial kit is invalid.
  const required = kitFiles.some(name => files.has(name)) ? [...fixed, ...kitFiles] : fixed;
  if (files.has(renderer) && required !== fixed) required.push(renderer);
  const expected = new Set([...required, ...Array.from(files.keys()).filter(name => /\.png$/i.test(name))]);
  if (!Array.isArray(hashes) || hashes.length !== expected.size || files.size !== expected.size + 2)
    invalid('角色包文件清单不匹配。');
  for (const item of hashes) {
    if (
      !expected.delete(item?.path) ||
      !files.has(item.path) ||
      !isDeepStrictEqual(item, checksum({ name: item.path, data: files.get(item.path) }))
    )
      invalid('角色包校验值或文件路径不匹配。');
  }
  if (text('SHA256SUMS', 65536) !== sums(hashes, { name: 'manifest.json', data: files.get('manifest.json') }))
    invalid('角色包清单校验值不匹配。');
  const document = parse(Buffer.from(text('character.bones.json', 8 * MiB)));
  const atlasText = text('character.atlas', MiB);
  const rig = createBonesRig(document, atlasText);
  if (rig.pages.length < 1 || rig.pages.length > 32) invalid('图集需要 1 至 32 张贴图。');
  const names = rig.pages.map(p => p.name);
  if (files.size !== names.length + required.length + 2) invalid('图集页与角色包不匹配。');
  const manifest = describe(document, names);
  if (
    !isDeepStrictEqual(record, { ...manifest, files: hashes }) ||
    !isDeepStrictEqual(document, portableCharacter(document, manifest))
  )
    invalid('角色动作、皮肤、表情或贴图路径与清单不匹配。');
  const pages = new Map(names.map(name => [name, files.get(name)]));
  checkPages(pages);
  for (const page of rig.pages) {
    const png = pages.get(page.name);
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    if (view.getUint32(16) !== page.width || view.getUint32(20) !== page.height) invalid('图集与 PNG 尺寸不一致。');
  }
  // The timeline needs a selectable clip. A zero-duration clip with no
  // tracks evaluates to exactly the static setup pose and remains editable.
  if (!manifest.clips.length) {
    document.animations.idle = {};
    document._wingBonesMeta.clips = ['idle'];
  }
  return { document, atlasText, pages };
}
