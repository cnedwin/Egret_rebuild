// SPDX-License-Identifier: Apache-2.0
export type Bundle = { skeleton: object; atlas: object; png: string };
export type Artwork = { path: string; data: string }[];
const mb = 1024 * 1024;

export async function base64(file: File, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    if (signal) {
      const cancel = () => reader.abort();
      signal.addEventListener('abort', cancel, { once: true });
      reader.onabort = () => reject(signal.reason);
      reader.onloadend = () => signal.removeEventListener('abort', cancel);
    }
    reader.onerror = () => reject(Error('无法读取 ' + file.name));
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export async function readBundle(files: File[]): Promise<Bundle> {
  const json = files.filter(f => /\.json$/i.test(f.name));
  const png = files.find(f => /\.png$/i.test(f.name));
  if (files.length !== 3 || json.length !== 2 || !png)
    throw Error('请一起选择骨架 JSON、图集 JSON 和一张 PNG，共三个文件。');
  if (png.size > 12 * mb || json.some(f => f.size > 4 * mb))
    throw Error('骨架最大 4 MiB，图集 JSON 最大 1 MiB，PNG 最大 12 MiB。');
  let skeleton: object | undefined, atlas: object | undefined;
  for (const file of json) {
    let object;
    try {
      object = JSON.parse(await file.text());
    } catch {
      throw Error(file.name + ' 无法解析为 JSON。');
    }
    if (Array.isArray(object?.armature)) skeleton = object;
    else if (Array.isArray(object?.SubTexture)) {
      if (file.size > mb) throw Error('图集 JSON 最大 1 MiB。');
      atlas = object;
    }
  }
  if (!skeleton || !atlas) throw Error('未找到带 armature 的龙骨骨架或带 SubTexture 的图集。');
  return { skeleton, atlas, png: 'data:image/png;base64,' + (await base64(png)) };
}

// The browser supplies a leading directory component. Strip only that one,
// then retain only the explicitly supported artwork dependencies. Never send
// a path outside this folder or incidental design exports in sibling trees.
export function selectArtwork(files: File[]) {
  const entries = new Map<string, File>();
  let total = 0,
    folder = '';
  for (const file of files) {
    const [root, ...parts] = file.webkitRelativePath.split('/');
    if (
      !root ||
      !parts.length ||
      [root, ...parts].some(s => !s || s === '.' || s === '..' || /[\\:\u0000-\u001f]/.test(s))
    )
      continue;
    const path = parts.join('/');
    if (path === 'motion-plan.json')
      throw Error('该项目含 motion-plan.json。分层角色暂仅支持 motion-brief.json 关键姿态。');
    if (
      !/^(?:source\/character\.png|parts\/manifest\.json|parts\/[^./][^/]*\.png|(?:job|motion-brief|cut-plan)\.json)$/.test(
        path
      )
    )
      continue;
    if (folder && folder !== root) throw Error('请一次选择一个角色文件夹。');
    folder = root;
    if (entries.has(path)) throw Error('文件夹中有重复的素材路径。');
    total += file.size;
    entries.set(path, file);
    if (entries.size > 96 || total > 14 * mb) throw Error('分层素材最多 96 个文件，合计不超过 14 MiB。');
  }
  if (!entries.has('source/character.png') || (!entries.has('parts/manifest.json') && !entries.has('cut-plan.json')))
    throw Error('请选择包含 source/character.png 和 parts/manifest.json 或 cut-plan.json 的角色文件夹。');
  return entries;
}

export async function readArtwork(files: File[]): Promise<Artwork> {
  const result: Artwork = [];
  for (const [path, file] of selectArtwork(files)) result.push({ path, data: await base64(file) });
  return result;
}
