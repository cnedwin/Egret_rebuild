// SPDX-License-Identifier: Apache-2.0
/**
 * The kinds of games that are written anew: how the folder of one is told, what people call it, and what differs for
 * whoever reads it or moves it. The rest of a migration is the same for all of them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, titleIn } from '../classic-project.mjs';
import { holdsSecrets } from './cocos3/assets.mjs';
import { beginCocos3 } from './cocos3/begin.mjs';
import { cocosIn, findWebBuilds, leftBehind, readCocosProject } from './cocos3/project.mjs';
import { outlineOf, readCocos3 } from './cocos3/read.mjs';
import { beginEgret5 } from './egret5/begin.mjs';
import { readEgret5 } from './egret5/read.mjs';
import { LOOKS } from './looks.mjs';

/** What somebody hears whose game shows what cannot be brought over: what it is, where it is, and how to go on. */
function whatStays({ models, spines }) {
  const first = files => files.slice(0, 3),
    english = files => first(files).join(', ') + (files.length > 3 ? ` and ${files.length - 3} more` : ''),
    chinese = files => first(files).join('、') + (files.length > 3 ? ` 等 ${files.length} 个场景和预制体` : ' '),
    all = [
      models.length && [`models in 3D (${english(models)})`, `3D 模型（在 ${chinese(models)}里）`],
      spines.length && [`animations of Spine (${english(spines)})`, `Spine 动画（在 ${chinese(spines)}里）`]
    ].filter(Boolean),
    later = spines.length
      ? [
          ' You can put an animation there yourself once Spine 4.3 has exported it again.',
          'Spine 动画用 Spine 4.3 重新导出以后，可以自己放进去。'
        ]
      : ['', ''];
  return [
    `Not all of this game can be brought over: it has ${all.map(([en]) => en).join(' and ')}. In the new game their places stay empty.${later[0]} Nothing was begun, and no AI was asked. If that will do, run the same command again with --anyway.`,
    `这款游戏里有带不过来的东西：${all.map(([, zh]) => zh).join('，')}。新游戏里它们的位置会空着。${later[1]}现在什么都还没有开始，也没有用到 AI。这样也行的话，在同一条命令后面加上 --anyway，再运行一次。`
  ];
}

export const ORIGINS = {
  egret5: {
    name: ['Egret 5', '白鹭 5'],
    /** What tells such a project, for somebody who looks for it. */
    sign: ['an egretProperties.json', 'egretProperties.json'],
    isIn: folder => isFile(path.join(folder, 'egretProperties.json')),
    /** What the papers of a study call the engine and its interfaces, and what they say of the files that hold them. */
    says: {
      ...{ engine: ['Egret', '白鹭'], interfaces: [['skin', 'skins'], '皮肤'] },
      tree: ['Every skin as a tree: places, states, bindings and motions', '每份皮肤的结构树：位置、状态、绑定和动画'],
      web: [
        'The original, compiled and ready to run on a web server. Opened by itself it is drawn by Egret 7, as after `port`; the pictures here and `review` show it as its own renderer draws it',
        '编译好的原作，放在网页服务器上就能运行。直接打开时，画面由白鹭 7 来画，和 `port` 的结果一样；这里的图和 `review` 用的是它自己的渲染器'
      ],
      /** What the original that runs has in another way than the files of the project. */
      notes: [
        ['What the build says', '编译时的提示'],
        [
          'It chose, changed or left out these, or could not read them. The game that players know may differ there.',
          '编译时替你选定、改动或略过了下面这些，或者读不了它们。玩家手里的版本在这些地方可能不一样。'
        ]
      ]
    },
    /** What the project calls its game. */
    title({ source }) {
      const page = ['index.html', 'template/web/index.html'].map(name => path.join(source, name)).find(isFile);
      return titleIn(page ? fs.readFileSync(page, 'utf8') : '', source);
    },
    /** Reads the project, and gives what `study` goes on with. */
    read: readEgret5,
    /** Begins the new project with what this original holds. */
    begin: beginEgret5,
    /** The guide in `skill/` that says how one is written anew. */
    guide: 'rewrite',
    /** How the original is asked what is on its stage, and how the game that is written after it. */
    looks: LOOKS.egret5,
    /** The files that say what the game does and shows. */
    isRead: file => /^(?:src|resource|libs\/[^/]+\.d)\b.*\.(?:ts|exml|json|csv|xml|txt)$/.test(file),
    /** What `study` takes for this kind of game alone. */
    options: ['page', 'classic-modules'],
    /** How its lists move, for whoever looks why two games differ. */
    lists:
      'Lists of `ui.scroll` glide and come back as those of Egret 5 do: write nothing of your own for it. In one thing they are better, and stay so: a list of Egret 5 begins to move only while the finger is on it, and one of Egret 7 also when a quick finger has left it by then. Once a list moves, it follows the finger anywhere in both. Where the steps drag a low list, let the drag begin at a place from which its first steps stay on the list.',
    /** What of the old engine must not be in the new code: a pattern, what to say of it, and whether only code counts. */
    habits: [
      [
        /(?:(?<![\w.$])(?:(?:window|globalThis|self)\.)?|\)\.)(?:egret|eui|RES|dragonBones)\.[A-Za-z_$]/,
        ...['uses or imitates Egret 5', true]
      ]
    ]
  },
  cocos3: {
    name: ['Cocos Creator 3.8', 'Cocos Creator 3.8'],
    sign: ['a package.json that names Cocos Creator', 'package.json，里面写着 Cocos Creator 的版本'],
    isIn: folder => Boolean(cocosIn(folder)),
    /**
     * What keeps this one from being brought over, as far as its files tell. `old` is a build that lies elsewhere, and
     * with `anyway` a part of the game may stay behind. That comes before the build, which nobody is to make in vain.
     */
    trouble({ source, old, anyway }) {
      const { problem } = cocosIn(source);
      if (problem) return [problem.en, problem.zh];
      const left = leftBehind(source);
      if (!anyway && (left.models.length || left.spines.length)) return whatStays(left);
      if (old || findWebBuilds(source).length) return undefined;
      return [
        'The project has no build for the web, which is needed to see what the original does. Open it in Cocos Creator, choose Project > Build, make a build for Web Mobile with Debug ticked, and run the same command again. A build that lies elsewhere can be named with --old.',
        '这个工程里没有网页版，而工具要把原作跑起来看。请用 Cocos Creator 打开它，点「项目 → 构建发布」，新建一个「Web 手机端」的构建任务，勾上「调试模式」再构建，然后重新运行同一条命令。如果网页版放在别处，用 --old 指出它的文件夹。'
      ];
    },
    /**
     * Why the build that was found, in the folder `build`, is no measure once the game was studied: it was made from other
     * sources, or nobody can read it. One that was named with `--old` is taken as it is.
     */
    doubt({ old }, { notes, units, isScrambled, build }) {
      if (old) return undefined;
      if (isScrambled)
        return [
          `The code of the build for the web that lies in ${build} was scrambled after it was made, as by an obfuscator, so nothing would tell which parts of the game were seen. Turn that off in Cocos Creator, make the build anew for Web Mobile with Debug ticked, and run the same command again. If there is no other build, name the folder of this one with --old: it can be played all the same.`,
          `工程里 ${build} 这份网页版混淆过代码，和源码对不上号，玩过以后也说不出哪些功能见到了。请在 Cocos Creator 里关掉混淆，重新构建一次「Web 手机端」，勾上「调试模式」，再运行同一条命令。如果只有这一份，用 --old 写明它所在的文件夹，照样能玩。`
        ];
      if (notes.length <= units / 10) return undefined;
      return [
        `The build for the web that lies in ${build} was made from other sources than the project has now: ${notes.length} scripts differ. The new game would be held to an old one. Make the build anew in Cocos Creator, for Web Mobile with Debug ticked, and run the same command again. If this build is the one to go by all the same, name its folder with --old.`,
        `工程里 ${build} 这份网页版不是用现在的源码构建的，有 ${notes.length} 份脚本对不上。照它去对，新游戏会做成旧版的样子。请在 Cocos Creator 里重新构建一次「Web 手机端」，勾上「调试模式」，再运行同一条命令。如果就是要以这个网页版为准，用 --old 写明它所在的文件夹。`
      ];
    },
    says: {
      ...{ engine: ['Cocos Creator', 'Cocos Creator'] },
      interfaces: [['scene or prefab', 'scenes and prefabs'], '场景和预制体'],
      tree: [
        'Every scene and prefab as a tree: where each node lies, its parts with what was filled in for them, and who uses it',
        '每个场景和预制体的结构树：每个节点的位置、它的组件和编辑器里填的数值、谁会用到它'
      ],
      web: ['The build for the web that was played', '拿来试玩的网页版原作'],
      notes: [
        ['Where the build differs from the sources', '网页版和源码对不上的地方'],
        [
          'The build for the web was made from other sources than these. What it does in these places is not what the code says. When the sources are newer, build it anew and study it again.',
          '这个网页版不是用现在这份源码构建的：下面这些地方，玩到的和代码写的不一样。如果源码比较新，请重新构建网页版，再运行一次 `study`。'
        ]
      ]
    },
    title({ source, old }) {
      const { title, name } = readCocosProject(source, old ?? findWebBuilds(source)[0]?.folder);
      return title ?? name;
    },
    read: readCocos3,
    begin: beginCocos3,
    guide: 'rewrite-cocos',
    looks: LOOKS.cocos3,
    outline: outlineOf,
    isRead: file => /^(?:assets|extensions)\/.*\.(?:ts|js|json|csv|xml|txt)$/.test(file),
    /** Whether an agent must not have a file of data, by its path: what names a server or a key to one stays with its owner. */
    isSecret: file => /\.(?:json|csv|xml|txt)$/.test(file) && holdsSecrets(file),
    options: [],
    lists:
      'Lists of `src/kit/scroll.ts` glide and come back as those of Cocos Creator do: write nothing of your own for it.',
    /** What the first part has to write that no class of the original stands for. */
    starts:
      'No class of the original starts the game: Cocos Creator opens the first scene that `design.md` names. So `src/scenes/loading.ts` stays. It loads what that scene shows at once, shows no more than the original did meanwhile, and its `NEXT` is the name of that scene. Every scene of the original becomes a screen of the same name, which the part with the script at the root of that scene registers, and `director.loadScene(name)` opens it.',
    habits: [
      [
        /\bfrom\s*['"]cc(?:\/\w+)?['"]|(?<![\w.$])(?:(?:window|globalThis|self)\.)?(?:cc|sp|jsb|dragonBones)\.[A-Za-z_$]/,
        ...['uses or imitates Cocos Creator', true]
      ]
    ]
  }
};

/** What people read of a folder that holds none of them: how each kind is told. `folder` is left out where they are. */
export function noProject(folder) {
  const signs = n =>
    Object.values(ORIGINS).map(({ name, sign }) =>
      n ? `${name[n]} 的工程里有 ${sign[n]}` : `a project of ${name[n]} has ${sign[n]}`
    );
  return [
    `${folder ?? 'This folder'} holds no old project that can be moved: ${signs(0).join(', and ')}.`,
    `${folder ? `${folder} ` : '这个文件夹'}里没有能重写的旧工程：${signs(1).join('，')}。`
  ];
}

/** Which kind of game a folder holds, by the name that `run.json` keeps. */
export const originIn = folder => Object.keys(ORIGINS).find(id => ORIGINS[id].isIn(folder));

/** The kind of game that a migration takes over. One that was begun before there were others moves Egret 5. */
export const originOf = run => ORIGINS[run?.origin?.id ?? 'egret5'];
