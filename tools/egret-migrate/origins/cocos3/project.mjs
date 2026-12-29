// SPDX-License-Identifier: Apache-2.0
/**
 * Finds a project of Cocos Creator 3.8 and says what it is: its stage, its first scene, the folders that hold its assets
 * and the bundles they are shipped in. A build for the web has every setting filled in, so what it says goes first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isFolder, litter } from '../../classic-project.mjs';
import { keysUnder } from '../../rewrite/resources.mjs';

/** How the stage fits the window, by the number that a build has for it. The engine reads 0 and none as 3. */
const FITS = { 1: 'noBorder', 2: 'showAll', 3: 'fixedHeight', 4: 'fixedWidth' };

/** How many units of a stage the engine takes for a metre, in which a project says how strong its gravity is. */
const METRE = 32;

/** Where the editor keeps the first scene: for the last build, for everyone who has the project, and for a preview. */
const STARTS = [
  'profiles/v2/packages/builder.json',
  'settings/v2/packages/builder.json',
  'profiles/v2/packages/preview.json'
];

const namesIn = folder => (isFolder(folder) ? fs.readdirSync(folder).sort() : []);
const textIn = file => (isFile(file) ? fs.readFileSync(file, 'utf8') : '');

export const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/** The object in a JSON file of a folder. It is empty where there is no such file, and where it cannot be read. */
function objectIn(folder, name, problems) {
  try {
    const file = path.join(folder, name);
    return isFile(file) ? (readJson(file) ?? {}) : {};
  } catch (error) {
    // It may quote some lines of the file.
    problems.push(`${name}: ${error.message.replace(/\s+/g, ' ')}`);
    return {};
  }
}

/**
 * The Cocos project that a folder is. The version of its editor stands in `package.json`, where the first ones of 3.x wrote
 * it as that of the project. Before 3.0 it stood in `project.json`.
 */
export function cocosIn(root) {
  const { name = path.basename(root), creator, type, uuid, version: own } = objectIn(root, 'package.json', []),
    before = objectIn(root, 'project.json', []),
    isEarly = uuid && /^[23]d$/.test(type) && /^3\./.test(own),
    version = creator?.version ?? (isEarly ? own : /^cocos/.test(before.engine) ? before.version : undefined);
  if (!version) return undefined;
  if (/^3\.8\./.test(version)) {
    const assets = path.join(root, 'assets'),
      scenes = isFolder(assets) ? keysUnder(assets).filter(one => one.endsWith('.scene')) : [];
    if (!scenes.length || scenes.some(one => isFile(path.join(assets, `${one}.meta`)))) return { root, version, name };
    const problem = {
      en: 'The `.meta` files are missing from the `assets` of this project. The editor writes one beside each file, and scenes find their pictures and scripts by them, so nothing can be read without. They are often left out of a repository or an archive by mistake: take the project from where it is developed.',
      zh: '这个工程的 `assets` 里没有 `.meta` 文件。编辑器会在每个文件旁边写一份，场景靠它们找到图片和脚本，缺了就读不出来。上传仓库或打包时常会误把它们漏掉：请用平时开发的那一份工程。'
    };
    return { root, version, name, problem };
  }
  const problem = {
    en: `This project was made with Cocos Creator ${version}, and only projects of 3.8 can be brought over.`,
    zh: `这是 Cocos Creator ${version} 的工程，目前只能导入 3.8 的。`
  };
  if (/^3\.[0-7]\./.test(version)) {
    problem.en += ' Open a copy of it in Cocos Creator 3.8, which upgrades it, and start again from there.';
    problem.zh += '请先复制一份，用 Cocos Creator 3.8 打开，让它自动升级，再从那一份开始。';
  }
  return { root, version, name, problem };
}

/** A Cocos project that is the folder itself or lies right in it. One that can be brought over goes first. */
export function findCocos(folder) {
  const inside = namesIn(folder).filter(one => !one.startsWith('.')),
    found = [folder, ...inside.map(one => path.join(folder, one))].map(cocosIn).filter(Boolean);
  return found.find(one => !one.problem) ?? found[0];
}

/** The file with the settings of a build for the web. Its name may hold a hash. */
const settingsIn = folder => {
  const name = namesIn(path.join(folder, 'src')).find(one => /^settings(?:\.\w+)?\.json$/.test(one));
  return name && `src/${name}`;
};
const webSettings = (folder, problems) => {
  const file = settingsIn(folder);
  return file ? objectIn(folder, file, problems) : {};
};

const sceneOf = settings => settings.launch?.launchScene?.replace(/^db:\/\//, '');

/**
 * Every build for the web in a folder: those for phones first, of these the ones for debugging, and of these the newest. The
 * editor puts each new kind of build beside the old ones, as `web-mobile-001`.
 */
export function findWebBuilds(folder) {
  const found = [];
  (function look(at) {
    if (isFile(path.join(at, 'index.html')) && isFolder(path.join(at, 'cocos-js'))) {
      const settings = webSettings(at, []);
      if (settings.CocosEngine) found.push({ at, settings, made: fs.statSync(path.join(at, settingsIn(at))).mtimeMs });
      return;
    }
    for (const one of fs.readdirSync(at, { withFileTypes: true }))
      if (one.isDirectory() && !/^(?:\..*|node_modules|assets|library|temp)$/.test(one.name))
        look(path.join(at, one.name));
  })(folder);
  const isForPhones = ({ settings }) => settings.engine?.platform === 'web-mobile',
    isDebug = ({ settings }) => settings.engine?.debug === true;
  return found
    .sort(
      (one, two) =>
        isForPhones(two) - isForPhones(one) ||
        isDebug(two) - isDebug(one) ||
        two.made - one.made ||
        (one.at < two.at ? -1 : 1)
    )
    .map(one => ({
      folder: one.at,
      version: one.settings.CocosEngine,
      scene: sceneOf(one.settings),
      isDebug: isDebug(one)
    }));
}

/** The folders that hold assets: the one of the project, and those that its extensions bring. */
function rootsOf(root, problems) {
  const brought = namesIn(path.join(root, 'extensions')).flatMap(one => {
    const { name, contributions } = objectIn(root, `extensions/${one}/package.json`, problems),
      mount = contributions?.['asset-db']?.mount?.path;
    return mount ? { folder: path.posix.join('extensions', one, mount).replace(/\/$/, ''), url: `db://${name}` } : [];
  });
  return [{ folder: 'assets', url: 'db://assets' }, ...brought].filter(one => isFolder(path.join(root, one.folder)));
}

/** Every file and folder that the editor knows, with what the `.meta` beside it says. */
export function metasIn(root, roots, problems) {
  return roots.flatMap(({ folder }) => {
    const files = new Set(keysUnder(path.join(root, folder)).map(key => `${folder}/${key}`));
    for (const file of files)
      if (!file.endsWith('.meta') && !files.has(`${file}.meta`) && !file.split('/').some(one => litter.test(one)))
        problems.push([
          `${file} has no .meta, so nothing can refer to it.`,
          `${file} 没有 .meta 文件，所以别处用不到它。`
        ]);
    return [...files]
      .filter(file => file.endsWith('.meta'))
      .map(file => ({ file: file.slice(0, -5), meta: objectIn(root, file, problems) }))
      .filter(one => one.meta.uuid);
  });
}

/** The folders that are shipped as bundles of their own. What lies in two of them belongs to the first. */
function bundlesOf(root, metas) {
  const own = 'assets/resources',
    bundles = metas
      .filter(({ file, meta }) => meta.userData?.isBundle && file !== own)
      .map(({ file, meta: { userData } }) => ({
        name: userData.bundleName || path.basename(file).replace(/[^\w-]/g, '_'),
        folder: file,
        rank: userData.priority ?? 1
      }));
  if (isFolder(path.join(root, own))) bundles.push({ name: 'resources', folder: own, rank: 8 });
  return bundles
    .sort((one, two) => two.rank - one.rank || (one.name < two.name ? -1 : 1))
    .map(({ name, folder }) => ({ name, folder }));
}

/** The bundle that a file is shipped in. There is none for what is shipped with the game itself. */
export const bundleOf = (bundles, file) => bundles.find(({ folder }) => file.startsWith(`${folder}/`));

/**
 * What shows a model in 3D, also by the names that it had before 3.0. Nothing else tells a game in 3D from a flat one: a
 * new scene may bring a light and a camera that sees depth by itself, and flat games have particles in 3D as well.
 */
const MODEL =
    /"__type__"\s*:\s*"cc\.(?:(?:Skinned)?MeshRenderer|SkinnedMeshBatchRenderer|Terrain|ModelComponent|(?:Batched)?SkinningModelComponent)"/,
  SPINE = /"__type__"\s*:\s*"sp\.Skeleton"/;

/**
 * The scenes, and then the prefabs, that show what cannot be brought over: `models` in 3D, which may also stand there as
 * the file that they came in, and `spines`, the animations of Spine.
 */
export function leftBehind(root) {
  const files = rootsOf(root, []).flatMap(({ folder }) =>
      keysUnder(path.join(root, folder)).map(key => `${folder}/${key}`)
    ),
    imported = new Set(
      files.filter(file => /\.(?:fbx|gltf|glb)\.meta$/i.test(file)).map(file => objectIn(root, file, []).uuid)
    ),
    views = ['.scene', '.prefab'].flatMap(end =>
      files
        .filter(file => file.endsWith(end))
        .sort()
        .map(file => ({ file, text: textIn(path.join(root, file)) }))
    ),
    holding = isIt => views.filter(({ text }) => isIt(text)).map(({ file }) => file);
  return {
    models: holding(
      text => MODEL.test(text) || [...text.matchAll(/"__uuid__"\s*:\s*"([^"@]+)@/g)].some(([, id]) => imported.has(id))
    ),
    spines: holding(text => SPINE.test(text))
  };
}

/**
 * The scene that a game begins with: the one of its build, unless that is of another time than the project, then the one
 * that the editor keeps, and then the one that it would take by itself.
 */
function firstScene(root, metas, bundles, built, problems) {
  const scenes = metas.filter(({ file, meta }) => meta.importer === 'scene' && !bundleOf(bundles, file)),
    // Each kind of build has it at another place of the file.
    asked = STARTS.flatMap(file => [
      ...textIn(path.join(root, file)).matchAll(/"(?:startScene|start_scene)"\s*:\s*"([^"]+)"/g)
    ]),
    said = [
      metas.find(one => one.file === built),
      ...asked.map(([, id]) => scenes.find(one => one.meta.uuid === id))
    ].find(Boolean);
  if (!said && !scenes.length)
    problems.push(['There is no scene that the game could begin with.', '没有能拿来当首场景的场景。']);
  if (!said && scenes.length > 1)
    problems.push([
      `Nothing says which of the ${scenes.length} scenes comes first. ${scenes[0].file} is taken, as the editor would. A build for the web says it: name its folder with --old.`,
      `看不出 ${scenes.length} 个场景里哪一个最先打开，先用了 ${scenes[0].file}，和编辑器的做法一样。网页版里写着是哪一个：用 --old 指出它的文件夹。`
    ]);
  return (said ?? scenes[0])?.file;
}

/**
 * The size of the stage and how it fits the window, for which a build has a number, and a project two ticks. `orientation`
 * tells that a phone which is held the other way round has the game on its side.
 */
function stageOf({ designResolution: built, orientation } = {}, own = {}) {
  const { fitWidth = true, fitHeight = false } = own,
    policy = fitWidth ? (fitHeight ? 2 : 4) : fitHeight ? 3 : 1,
    { width, height } = { width: 1280, height: 720, ...(built ?? own) };
  return {
    ...{ width, height, fit: FITS[built ? built.policy : policy] ?? FITS[3] },
    ...(/^(?:portrait|landscape)$/.test(orientation) && { orientation })
  };
}

/**
 * What a project says of its collisions: gravity in units of the stage, upwards as in the engine, the number by which a node
 * has each group, and which groups meet, as two do that have each other in their lists. What a project leaves out is as in
 * the engine: things fall by 10 metres a second in each second, and `DEFAULT` meets itself and no other group.
 */
function physicsOf({ gravity: { x = 0, y = -10 } = {}, collisionGroups = [], collisionMatrix = {} }) {
  const lists = { 0: 1, ...collisionMatrix },
    groups = [{ index: 0, name: 'DEFAULT' }, ...collisionGroups],
    has = (one, other) => Boolean(lists[one.index] & (1 << other.index)),
    meetsOf = one => groups.filter(other => has(one, other) && has(other, one)).map(other => other.name);
  return {
    gravity: [x * METRE, y * METRE],
    groups: Object.fromEntries(groups.map(({ index, name }) => [name, 1 << index])),
    meets: Object.fromEntries(groups.map(one => [one.name, meetsOf(one)]))
  };
}

/** Everything about a project that is no asset. `web` is the folder of a build of it for the web. */
export function readCocosProject(root, web) {
  const problems = [],
    { name = path.basename(root), creator } = objectIn(root, 'package.json', problems),
    settings = web ? webSettings(web, problems) : {},
    own = objectIn(root, 'settings/v2/packages/project.json', problems),
    roots = rootsOf(root, problems),
    // Which of them cannot be read, `readAssets` tells.
    metas = metasIn(root, roots, []),
    bundles = bundlesOf(root, metas),
    page = web ? textIn(path.join(web, 'index.html')) : '';
  return {
    root,
    version: creator.version,
    name,
    title: /<title>\s*(?:Cocos Creator \| )?([^<]*?)\s*<\/title>/i.exec(page)?.[1] || undefined,
    // Without a build, what the editor would make one with is asked.
    stage: stageOf(
      settings.screen ??
        objectIn(root, 'profiles/v2/packages/web-mobile.json', problems).builder?.options?.['web-mobile'],
      own.general?.designResolution
    ),
    frameRate: settings.screen?.frameRate ?? 60,
    physics: physicsOf(own.physics ?? {}),
    /** The ids of the plugins that go before others, whatever their names are. */
    pluginOrder: own.script?.sortingPlugin ?? [],
    scene: firstScene(root, metas, bundles, sceneOf(settings), problems),
    roots,
    bundles,
    problems
  };
}
