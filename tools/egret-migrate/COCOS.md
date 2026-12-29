# Rewrite a game of Cocos Creator 3.8

English | [简体中文](COCOS.zh-CN.md)

Egret Migrate also takes 2D games of Cocos Creator 3.8. The command is the one for a game of Egret 5, and the tool sees by itself which of the two it has before it. You get the same as well: a project of Egret Wing that looks and plays like the original, is written for Egret 7, and has nothing of Cocos Creator in it.

This page says what is different for these games. [Have a whole game rewritten](AUTO.md) tells the rest: what your computer needs, how long it takes, what the workbench shows, and how you go on afterwards.

## Before you begin

You need the project and a build of it for the web.

- **The project** is the folder with `package.json` and `assets`, made with Cocos Creator 3.8. It needs the `.meta` file beside each asset, by which scenes find their pictures and scripts, and which a repository sometimes lacks. If yours is of 3.0 to 3.7, copy it, open the copy in 3.8, which upgrades it, and take that one. Projects of 2.x cannot be taken.
- **The build for the web** is what the tool plays to see what the game does. It is also the only place that has the pictures and fonts which the editor brings itself. In Cocos Creator, choose **Project > Build**, add a task for **Web Mobile**, tick **Debug** and build. The tool finds it in the `build` folder of the project. Of several it takes one for phones first, then one made with Debug, then the newest, and it says which it took.

Make the build from the sources as they are now. If the one in the project is much older than they are, the tool says so and stops before an agent writes anything, because the new game would become one of the past. A build without Debug works too. The tool then knows less exactly which parts of the code ran.

## Run it

Open a terminal in the folder of the project:

```sh
npx --yes @egret/migrate@1.7.0 auto
```

A build that lies elsewhere is named with `--old`:

```sh
npx --yes @egret/migrate@1.7.0 auto --old ../boats-web
```

It is taken as it is, even if it is older. Which scripts differ is told to you all the same.

The new project goes beside the old one, as `boats-egret7`. Neither the old project nor the build is changed.

## What comes over by rule

| In Cocos Creator | In the new project |
| --- | --- |
| A scene or a prefab | A function in `src/skins` that puts every node where it was. Above it stands which scripts hang on which node, and what each button calls. What was filled in for the scripts in the editor stands in the same file |
| Pictures and atlases | Pictures under their old names, with the borders that keep their size |
| Bitmap fonts, digits in a picture, font files | The same, loaded with the screen that shows them |
| Sounds | The same files, under their old names |
| JSON | Tables that you can edit in Wing where the data is a list of rows, and otherwise data in `src/data` |
| CSV, the `.plist` of 2D particles and other text | The same text, in `src/data/texts.ts` |
| Animation clips | Data in `src/data/clips`, with the same curves and the same calls on the way |
| Characters with bones, made with DragonBones | The same characters and clips, on bones that you can edit in Wing. Armatures within one another, colours, blends, the events of a clip and what hangs on a bone are all kept |
| Maps of Tiled | The same maps, in the JSON form of Tiled, so that you can go on with them there. Cells that are squares, diamonds or hexagons, tiles that are turned over or that move, objects with what was written on them, and pictures are all kept. Maps without an end, staggered ones and those packed with zstd are not read: Cocos Creator does not read them either |
| Scripts that never touch the engine | The same scripts, in the same folders. One in which Wing looks for no code, such as `assets`, has a `_` at the end of its name |

Everything else is code, and the agents write it anew. `src/kit` has what they need for it to go as in Cocos Creator: the order of a frame, timers, tweens, buttons, lists that glide, words in their boxes, masks and 2D particles. All of that was held against the engine of Cocos Creator 3.8.8 number by number, the characters against that of 3.8.0 picture by picture, and the maps against both tile by tile. Sounds that the code makes with an `AudioContext` are part of it: an agent draws each of them once into a sound that is then played like any other, and `design.md` names the scripts.

## What it does not take

- **3D.** Scenes with models, lights and cameras of their own do not come over.
- **Spine.** An empty box stands in the place of an animation. Egret 7 plays it once Spine 4.3 has exported it again, and you can put it in then.
- **Videos and trails.** An empty box stands in their place, and an agent or you put them in.
- **Web pages inside the game.** Egret 7 has no part for them. In a game that only runs in browsers, a frame laid over the canvas can show one.
- **Shaders and materials of your own.** They have to be written anew.
- **Data files with addresses of servers or keys.** A JSON, CSV or text file in which the tool finds one stays behind, its name is told to you, and no agent gets it. Scripts are what the agents rewrite, so they read them as they are. What you filled in for a script in the editor comes along with its scene or prefab. Take keys and passwords out of both before you begin.

If a scene or prefab shows a model in 3D or an animation of Spine, `auto` names it and stops at once, before an agent is asked for anything. When the game can do without them, go on with `--anyway`.

`design.md` in the new project lists everything that has to be made by hand, under “To look at”.

## Where it looks a little different

Around the clear parts of a picture, Cocos Creator draws a thin darker rim whenever the picture is not shown at its own size. Egret 7 does not, so such edges are cleaner. Where the rim matters, write `exact: true` for that picture.

## Step by step

`study`, `rewrite` and `review` take these games as well, and [the rewrite guide](REWRITE.md) tells how to go through them. Name the build with `--old` in all three if you named it for the first. The instructions for the coding agent are in [another file](skill/rewrite-cocos.md), which `rewrite` puts into the new project as `design/how.md`.

`port`, `compare` and `convert` are for Egret 5 only.
