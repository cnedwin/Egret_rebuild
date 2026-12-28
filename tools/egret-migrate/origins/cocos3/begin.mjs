// SPDX-License-Identifier: Apache-2.0
/**
 * Takes over a game of Cocos Creator 3.8. Its pictures, sounds and fonts become slots, its scenes and prefabs code of Egret
 * 7, its motions and what it loads as JSON data, and scripts that never touched the engine are modules as they were.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isFolder, isInside, viewportIn } from '../../classic-project.mjs';
import { json, refuse } from '../../inspect.mjs';
import { compilerFor } from '../../port.mjs';
import { toTables, valueText } from '../../rewrite/tables.mjs';
import {
  checkStudy,
  letPass,
  openProject,
  writeActors,
  writeDesign,
  writeFonts,
  writePictures,
  writeShaders,
  writeSkins,
  writeStage,
  writeTemplate,
  writeTexts,
  writeWing
} from '../../rewrite/write.mjs';
import { takeCocosAssets } from './assets.mjs';
import { clipText, readClip } from './clips.mjs';
import { takeCocosSources } from './modules.mjs';
import { openCocos, soundsIn } from './read.mjs';
import { createCocosViews } from './views.mjs';

/** What of the kit only some games need: the parts of a node, and the words of a script, that ask for it. */
const ASKED_FOR = {
  mask: /\bMask\b/,
  particles: /\bParticleSystem2D\b/,
  scroll: /\b(?:ScrollView|PageView|ScrollBar)\b/,
  tone: /\b(?:AudioContext|createOscillator|createBufferSource)\b/
};
const ASKS_PHYSICS = /(?:Collider2D|RigidBody2D|PhysicsSystem2D)\b/;
/**
 * How the stage fits a window, in the words of Egret 7 where those are others. In these two what goes by the edges goes by
 * those of the design in every window. The first shows more around it then, and the second cuts some of it off.
 */
const FITS = { showAll: 'expand', noBorder: 'fixedWide' };
/** The kinds of parts that the nodes of a scene or prefab have. */
const kindsIn = node => [...node.parts.map(one => one.type), ...node.children.flatMap(kindsIn)];

/** What the camera of a scene fills the stage with, as six digits. */
function backgroundOf({ root }) {
  const cameras = [];
  (function look(node) {
    if (node.active === false) return;
    cameras.push(...node.parts.filter(one => one.type === 'cc.Camera' && one.enabled !== false).map(one => one.props));
    node.children.forEach(look);
  })(root);
  // One that clears no colour draws over what is there.
  return cameras.find(one => one.clearFlags & 1)?.color.slice(1, 7) ?? '000000';
}

/** A scene or prefab with every prefab that comes with it, as those that its scripts keep to make copies of. */
function treesIn(tree, treeOf, found = new Set()) {
  if (found.has(tree)) return found;
  found.add(tree);
  for (const id of tree.assets) if (treeOf(id)) treesIn(treeOf(id), treeOf, found);
  return found;
}

/** What the settings of the project say of 2D physics, in the words of `createPhysicsWorld`. */
const physicsText = ({ gravity: [x, y], groups, meets }) =>
  [
    '/** How strongly the original pulls at its bodies, in units a second squared. As on the stage, `y` is downwards. */',
    `export const GRAVITY = { x: ${x}, y: ${-y || 0} } as const;`,
    '',
    '/**',
    ' * The groups of its colliders, as the `layer` and the `mask` of a body. Two bodies meet if each has the other in its mask.',
    ' * The `group` that a skin tells of a node is such a `layer`.',
    ' */',
    `export const GROUPS_2D = ${valueText(
      Object.fromEntries(
        Object.entries(groups).map(([name, layer]) => [
          name,
          { layer: layer >>> 0, mask: meets[name].reduce((all, one) => all | groups[one], 0) >>> 0 }
        ])
      )
    )} as const;`
  ].join('\n');

/**
 * Fits the entry, the interface and the first screen of the template to a game that goes on and is drawn as in Cocos. It may
 * have font files, masks, characters with bones and pictures whose dots stay hard, and code that makes sounds itself. `maps`
 * are the slots of its maps.
 */
const inItsOrder =
  ({ hasFaces, hasMasks, hasActors, hasHard, hasTones, maps }) =>
  (name, text) => {
    const hasMaps = maps.length > 0,
      loaded = [
        ...['pictures', 'fonts', ...(hasFaces ? ['faces'] : []), ...(hasActors ? ['actors'] : [])],
        ...[...(hasMaps ? ['maps'] : []), 'sounds']
      ];
    const changes = {
      'src/main.ts': [
        ["import { dressPage } from './app/page.ts';\n", "import { frame, secondsPassed } from './app/frame.ts';\n$&"],
        ['    wing.scenes.step(seconds, game);\n', '$&    frame.step(secondsPassed(seconds, game.timeScale));\n']
      ],
      'src/app/ui.ts': [
        ...(hasHard ? [['import { SLICES }', 'import { HARD, SLICES }']] : []),
        [
          "import { watchFrames } from '../kit/frames.ts';\nimport { moveWithScreen, throwLater } from '../kit/motion.ts';\n",
          `import { throwLater } from '../kit/frame.ts';\nimport { watchFrames } from '../kit/frames.ts';\n${hasHard ? "import { keepHard } from '../kit/picture.ts';\n" : ''}`
        ],
        ["import { letWingEdit } from './editable.ts';\n", "$&import { followWindow } from './window.ts';\n"],
        ['  moveWithScreen(made);\n', `${hasHard ? '  keepHard(HARD);\n' : ''}  followWindow(made);\n`]
      ],
      'src/scenes/loading.ts': [
        [
          "import { prepareEffects } from '../kit/effects.ts';\n",
          [
            '$&',
            ...(hasFaces ? ["import { loadFaces } from '../kit/faces.ts';\n"] : []),
            ...(hasMasks ? ["import { prepareMasks } from '../kit/mask.ts';\n"] : []),
            "import { preparePictures } from '../kit/picture.ts';\n"
          ].join('')
        ],
        [
          '// The shaders of `setEffect`, before the first thing is shown grey.',
          '// The shaders of the kit, before the first thing is shown with them.'
        ],
        [
          'prepareEffects(game)]);',
          `prepareEffects(game), ${hasMasks ? 'prepareMasks(game), ' : ''}preparePictures(game)]);`
        ],
        ['{ pictures, fonts, sounds } = GROUPS.first', `{ ${loaded.join(', ')} } = GROUPS.first`],
        ...(hasFaces ? [['[load([], fonts), ', '[load([], fonts), loadFaces(faces, name => wing.asset(name)), ']] : []),
        ...(hasActors
          ? [
              ['import { prepareFirstPictures }', "import { loadRigs } from '../app/actors.ts';\n$&"],
              [
                '        await Promise.all([loadSounds(sounds), ',
                '        await loadRigs(game, wing, actors).catch(error => console.error(error));\n$&'
              ]
            ]
          : []),
        ...(hasMaps
          ? [
              ['import { loadSounds }', "import { loadMaps } from '../app/maps.ts';\n$&"],
              [
                '        await Promise.all([loadSounds(sounds), ',
                '        await loadMaps(ui, wing, maps).catch(error => console.error(error));\n$&'
              ]
            ]
          : [])
      ],
      ...((hasActors || hasMaps) && {
        'src/scenes/gallery.ts': [
          [
            "import { theUi } from '../app/ui.ts';\n",
            [
              ...(hasActors ? ["import { loadRigs } from '../app/actors.ts';\n"] : []),
              ...(hasMaps ? ["import { loadMaps } from '../app/maps.ts';\n"] : []),
              ...['$&', ...(hasActors ? ["import { ACTORS } from '../data/actors.ts';\n"] : [])]
            ].join('')
          ],
          [
            '    setup() {\n',
            [
              `    async setup(${hasActors ? 'game' : ''}) {\n`,
              ...(hasActors ? ['      await loadRigs(game, wing, Object.values(ACTORS).map(one => one.slot));\n'] : []),
              ...(hasMaps ? [`      await loadMaps(theUi(), wing, ${valueText(maps)});\n`] : [])
            ].join('')
          ]
        ]
      }),
      ...(hasActors && {
        // The figures move after every `update` and before the timers, and what hangs on their bones follows at last.
        'src/app/frame.ts': [
          [
            ' * What goes on from frame to frame, in the order of the original: `update` of the classes that ask for it, then timers,\n * clips and tweens, and `lateUpdate` at last. `main.ts` steps it.\n',
            ' * What goes on from frame to frame, in the order of the original: `update` of the classes that ask for it, then characters\n * with bones, timers, clips and tweens, and `lateUpdate` at last. `main.ts` steps it.\n'
          ],
          ["import { Clips } from '../kit/clip.ts';\n", "import { Armatures } from '../kit/armature.ts';\n$&"],
          ['  frame = new Frame([timers, clips, tweens]);\n', '  cast = new Armatures(),\n$&frame.add(cast);\n']
        ],
        // It goes by whole frames, as all does in Cocos.
        'src/kit/actor.ts': [
          [
            "import { paceOf, type Moment, type Pace } from './motion.ts';\n",
            [
              '',
              '/** How a game goes on that moves its figures in several steps a frame. This one goes by whole frames. */',
              'interface Moment { readonly frame: number; readonly step: number; }',
              'interface Pace {',
              '  readonly now: () => Moment;',
              '  readonly steps: (seconds: number, go: (seconds: number, step?: Moment) => void) => void;',
              '}',
              ''
            ].join('\n')
          ],
          ['  rig.pace = paceOf(game);\n', ''],
          ['had in Egret 5, so', 'had in the original, so'],
          [
            [
              '//   const cast = new Cast();                                       // the clock of a scene',
              '//   const keeper = cast.add(new Actor(rig));',
              '//   layer.addChild(keeper);',
              "//   keeper.play('attack', { fade: 0.12, times: 1, then: 'idle' });",
              '//   cast.onSound(({ name }) => playSound(`${name}_mp3`));          // the sounds that stand in the clips',
              '//   // in update(seconds): cast.update(seconds);',
              ''
            ].join('\n'),
            [
              '//   const keeper = armature(ui, cast, { in: layer, rig }).actor;   // see armature.ts',
              "//   keeper.play('attack', { fade: 0.12, times: 1, then: 'idle' });",
              '//   cast.onSound(({ name }) => playSound(name));                   // the sounds that stand in the clips',
              ''
            ].join('\n')
          ]
        ]
      }),
      ...(hasTones && {
        'src/app/sound.ts': [
          [
            'const sounds = new Map<string, Promise<AudioSound | undefined>>();\n',
            '$&/** The sounds that the code makes itself, by the names that it gives them. */\nconst made = new Map<string, string>();\n'
          ],
          ['=> player?.wing.asset(slot)', '=> made.get(slot) ?? player?.wing.asset(slot)'],
          ['  wing.settings.onChange(mix);\n', '$&  for (const name of made.keys()) void soundOf(name);\n'],
          [
            '/** Reads effects ahead,',
            `/** Names a sound that the code makes, for \`playSound\` and \`playMusic\`: \`addSound('coin', drawSound(0.2, …))\`. */
export async function addSound(name: string, file: Promise<string>): Promise<void> {
  try {
    made.set(name, await file);
    await soundOf(name);
  } catch (error) {
    console.error(error);
  }
}
$&`
          ]
        ]
      })
    };
    return (changes[name] ?? []).reduce((made, [from, to]) => {
      if (!made.includes(from)) throw new Error(`${name} of the template no longer holds ${JSON.stringify(from)}.`);
      return made.replace(from, to);
    }, text);
  };

export async function beginCocos3({ options, out, study, ledger }) {
  const played = path.join(study, 'original', 'web'),
    { owner, web, project, assets, trees, plugins, scripts, ...read } = openCocos(
      options.source,
      options.old ?? (isFolder(played) ? played : undefined),
      'REWRITE_INPUT'
    );
  if (isInside(owner, out)) refuse('REWRITE_OUTPUT', 'Write the output outside the project.');
  const { ts } = compilerFor(options.typescript, owner, 'REWRITE_TYPESCRIPT'),
    name = `Cocos Creator ${project.version}`;
  checkStudy(ledger, new Set(scripts), options.source);
  if (!trees.some(one => one.kind === 'scene')) refuse('REWRITE_INPUT', 'This project has no scene that can be read.');
  const made = openProject({
      ...{ out, options, from: [name, ` ${name}`], title: project.title ?? project.name, sources: [] },
      words: [...ledger.units, ...ledger.skins].flatMap(one => one.words ?? []).join('')
    }),
    { problems, projectId, title, say, write, freePlace } = made,
    /** What was told while reading has both languages, but for the words of an error. */
    inWords = one => (Array.isArray(one) ? say(...one) : one);
  problems.push(...read.problems.map(inWords));

  const taken = await takeCocosAssets({
    ...{ ts, owner, web, assets, trees, out, projectId, say, browser: options.browser, version: project.version }
  });
  problems.push(...taken.problems);

  const { width, height, orientation } = project.stage,
    fit = FITS[project.stage.fit] ?? project.stage.fit,
    page = web && isFile(path.join(web, 'index.html')) ? fs.readFileSync(path.join(web, 'index.html'), 'utf8') : '',
    treeOf = id => trees.find(one => one.file === assets.at(id)?.file),
    // Of a game whose first scene cannot be read, which is told of, another one opens.
    first = trees.find(one => one.file === project.scene) ?? trees.find(one => one.kind === 'scene'),
    hasFaces = Object.keys(taken.faces).length > 0,
    hasHard = taken.hard?.length > 0,
    asking = [
      ...trees.flatMap(one => kindsIn(one.root)),
      ...scripts.map(file => fs.readFileSync(path.join(owner, file), 'utf8'))
    ].join('\n'),
    isAsked = one => ASKED_FOR[one].test(asking);
  if (project.scene && first.file !== project.scene)
    problems.push(
      say(
        `The first scene, \`${project.scene}\`, cannot be read. \`${first.file}\` stands in for it here: its pictures are those of \`GROUPS.first\`, and the stage has its colour.`,
        `最先打开的场景 \`${project.scene}\` 读不出来，先用 \`${first.file}\` 顶替：\`GROUPS.first\` 里是它的图，舞台底色也按它。`
      )
    );
  const { actors } = taken,
    hasActors = actors.length > 0,
    maps = [...taken.maps.values()];
  writeTemplate(made, {
    ...{
      templates: [
        ...['template', 'template-cocos', ...(hasActors ? ['template-actors'] : [])],
        ...(maps.length ? ['template-maps'] : [])
      ],
      kits: ['kit', 'kit-cocos'],
      fit: inItsOrder({
        ...{ hasFaces, hasActors, hasHard, hasMasks: isAsked('mask'), hasTones: isAsked('tone') },
        maps: maps.map(one => one.id)
      })
    },
    unused: [
      ...['motion', 'particles', 'tilemap', 'shared-canvas'].map(one => `kit/${one}.ts`),
      ...(hasActors ? [] : ['kit/actor.ts', 'kit-cocos/armature.ts']),
      ...(maps.length ? [] : ['kit-cocos/tilemap.ts']),
      ...Object.keys(ASKED_FOR)
        .filter(one => !isAsked(one))
        .map(one => `kit-cocos/${one}.ts`),
      ...(hasFaces ? [] : ['kit-cocos/faces.ts'])
    ]
  });
  const shaders = writeShaders(made, study, project.frameRate);
  writeStage(made, {
    ...{
      width,
      height,
      fit,
      orientation,
      frameRate: project.frameRate,
      viewport: viewportIn(page),
      fontFamily: 'Arial'
    },
    background: backgroundOf(first)
  });
  const hasBodies = ASKS_PHYSICS.test(asking);
  if (hasBodies) write('src/data/physics.ts', physicsText(project.physics));

  // Motions are data, and `kit/clip.ts` plays them.
  const clips = new Map();
  for (const { id, file, name } of assets.all.filter(one => one.kind === 'clip')) {
    const clip = readClip(path.join(owner, file), assets),
      place = freePlace(`src/data/clips/${name}`);
    problems.push(...clip.problems.map(inWords));
    write(`${place}.ts`, clipText(name, clip, { from: file }));
    clips.set(id, { ...clip, file: place });
  }

  const sought = ledger.play?.names ?? [],
    views = createCocosViews({ trees, assets, ...taken, clips, say, freePlace, sought });
  problems.push(...views.problems.map(one => `${one.skin}: ${one.text}`));
  if (views.strangers.length) {
    const all = views.strangers.map(name => `\`${name}\``),
      way = "`ui.box({ in: root, name: '…' })`";
    problems.push(
      say(
        `Steps find these by their names, and no interface has them: ${all.join(', ')}. Whatever makes them gives them their names, as in ${way}.`,
        `步骤要按名字找这些东西，但界面里没有：${all.join('、')}。代码造出它们的时候要写上名字，例如 ${way}。`
      )
    );
  }
  writeSkins(made, views.files, taken.slots);
  write(
    'src/skins/theme.ts',
    '/** What controls wear that the code makes without a skin. The original has no such thing. */\nexport const THEME = {};'
  );
  const music = new Set(taken.slots.filter(one => one.kind === 'audio_bgm').map(one => one.id)),
    viewOf = tree => views.files.find(one => one.skin === tree.file),
    groupOf = ([name, tree]) => {
      const all = [...treesIn(tree, treeOf)],
        each = what => [...new Set(all.flatMap(what))];
      return {
        name,
        pictures: each(one => viewOf(one)?.pictures ?? []),
        fonts: each(one => viewOf(one)?.fonts ?? []),
        actors: each(one => viewOf(one)?.actors ?? []),
        ...(hasFaces && { faces: each(one => one.assets.map(id => taken.faces[assets.at(id)?.name]).filter(Boolean)) }),
        ...(maps.length && { maps: each(one => viewOf(one)?.maps ?? []) }),
        sounds: each(one => one.assets.map(id => taken.sounds.get(id)).filter(one => one && !music.has(one)))
      };
    },
    // A prefab that the code loads by its address comes with all that it shows, and so does a scene.
    hasAddress = new Set(assets.all.filter(one => one.load).map(one => one.file)),
    loaded = Object.groupBy(
      trees.filter(one => one !== first && (one.kind === 'scene' || hasAddress.has(one.file))),
      one => one.kind
    ),
    groups = new Map([['first', first]]);
  // Code asks for a scene by its name. A prefab that has the name of another one goes by where it lies.
  for (const one of [...(loaded.scene ?? []), ...(loaded.prefab ?? [])]) {
    const folder = path.posix.basename(path.posix.dirname(one.file)),
      name = [one.name, `${folder}-${one.name}`, one.file].find(name => !groups.has(name));
    groups.set(name, one);
    if (name !== one.name)
      problems.push(
        one.name === 'first'
          ? say(
              `\`first\` is the group of what the game opens with, so what \`${one.file}\` shows is loaded with \`loadGroup('${name}')\`, and \`goTo('first')\` does not do that by itself.`,
              `\`first\` 这个组名留给了一开始就要用的东西，所以 \`${one.file}\` 用到的东西要写 \`loadGroup('${name}')\` 来载入，\`goTo('first')\` 不会自动载入它。`
            )
          : say(
              `A scene is called \`${one.name}\` as well, so what \`${one.file}\` shows is loaded with \`loadGroup('${name}')\`.`,
              `有个场景也叫 \`${one.name}\`，所以 \`${one.file}\` 用到的东西要写 \`loadGroup('${name}')\` 来载入。`
            )
      );
  }
  writePictures(made, {
    slices: [...new Map([...taken.pictures.values()].filter(one => one.slice).map(one => [one.id, one.slice]))],
    ...{ hard: taken.hard, opening: viewOf(first)?.pictures ?? [] },
    groups: [...groups].map(groupOf)
  });
  writeFonts(
    made,
    Object.fromEntries(Object.entries(taken.fonts).map(([name, { picture, data }]) => [name, { picture, data }]))
  );
  writeActors(made, actors);
  writeTexts(made, taken.texts);
  write(
    'src/data/addresses.ts',
    [
      '/**',
      ' * What `resources.load` and a bundle knew by an address: the slot, the table or the interface that it is now. Code that',
      ' * puts the name together, as in `icon/${id}`, looks here.',
      ' */',
      `export const ADDRESSES: Readonly<Record<string, string>> = ${valueText(taken.addresses)};`
    ].join('\n')
  );
  const { tables, files: dataFiles } = toTables(taken.data, { freePlace });
  for (const one of dataFiles) write(one.path, one.text);
  write('tables.json', json(tables));

  const code = takeCocosSources({ ts, owner, scripts, plugins, write, freePlace, say });
  problems.push(...code.problems);
  if (code.plugins?.length)
    write(
      'src/main.ts',
      fs
        .readFileSync(path.join(out, 'src/main.ts'), 'utf8')
        .replace(
          'import { wingPlay }',
          `// As in the original, its plugins run before all else, one after the other, whoever asks for them.\n${code.plugins
            .map(one => `import './${path.posix.relative('src', one)}';\n`)
            .join('')}$&`
        )
    );
  letPass(made, ts, code.kept);
  writeWing(made, { width, height, slots: taken.slots });
  await writeDesign(made, {
    ...{ study, ledger, version: project.version, origins: taken.origins },
    ...{
      ...{ kept: code.kept, change: code.change, homes: code.homes },
      anew: code.modules.map(one => ({ ...one, place: one.file, source: one.from }))
    },
    skinOf(file) {
      const own = views.names.get(file);
      return own && `${own.file}.ts`;
    },
    textOf: source => fs.readFileSync(path.join(owner, source), 'utf8'),
    touch: [
      'As in the original, a finger reaches whatever lies below, unless something above it takes touches. Here controls do, and parts with `solid: true`.',
      '和原作一样，手指会碰到下面的东西，除非上面有东西接触摸。这里接触摸的是控件，和写了 `solid: true` 的部件。'
    ],
    places: [
      `Each scene is a screen of Wing, and the class that leads it registers that. The first scene is \`${first.name}\`, of \`${first.file}\`: \`NEXT\` in \`src/scenes/loading.ts\` has to name it.`,
      `每个场景是 Wing 的一个画面，由带头的那个类登记；最先打开的场景是 \`${first.name}\`（\`${first.file}\`），要写进 \`src/scenes/loading.ts\` 的 \`NEXT\`。`
    ],
    assets: { slots: taken.slots, particles: {}, maps: Object.fromEntries(maps.map(one => [one.from, one.id])) },
    ...{ tables, config: dataFiles.at(-1).path },
    ...{ actors, figure: 'src/kit/armature.ts', libraries: code.libraries, shaders, left: taken.left, different: [] },
    more: [
      [['Animation clips', '动画剪辑'], clips.size, '`src/data/clips/`, `src/kit/clip.ts`'],
      [['Collision groups, and gravity', '碰撞分组和重力'], hasBodies ? 1 : 0, '`src/data/physics.ts`']
    ].filter(([, many]) => many),
    sounding: soundsIn(trees, assets).map(({ clip, file, node, loops, volume, isHidden, script }) => {
      const place = `\`${views.names.get(file)?.file}.ts\` \`${node.path}\``,
        more = [
          loops ? say('again and again', '循环播放') : say('once', '只放一遍'),
          ...(volume === 1 ? [] : [say(`at a volume of ${volume}`, `音量 ${volume}`)]),
          ...(isHidden ? [say('its node is hidden at first', '节点一开始藏着')] : [])
        ].join(say(', ', '，')),
        by = script ? say(`Played by \`${script.class}\`.`, `由 \`${script.class}\` 来放。`) : '';
      return say(
        `\`${taken.sounds.get(clip)}\` with ${place}: ${more}. ${by}`,
        `\`${taken.sounds.get(clip)}\`，在 ${place} 上：${more}。${by}`
      ).trim();
    })
  });
  return {
    out,
    ...{ id: projectId, title, stage: [width, height, fit] },
    ...{ slots: taken.slots.length, skins: views.files.length, clips: clips.size, tables: Object.keys(tables).length },
    ...(hasActors && { actors: actors.map(({ id, sums, notes }) => ({ id, clips: Object.keys(sums.clips), notes })) }),
    ...(maps.length && { maps: maps.map(({ id, layers }) => ({ id, layers: layers.map(one => one.name) })) }),
    ...(shaders.length && { shaders: shaders.map(({ name, status, file }) => ({ name, status, file })) }),
    modules: { kept: code.kept, anew: code.modules.map(one => `${one.file}.ts`) },
    ...{ libraries: code.libraries, left: taken.left, problems }
  };
}
