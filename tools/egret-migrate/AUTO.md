# Have a whole game rewritten

English | [简体中文](AUTO.zh-CN.md)

`egret-migrate auto` takes an Egret 5 game from its old project to a project of Egret 7 in one command: it looks and plays as before, and its code is that of Egret 7. It plays the original to learn what is in it, begins the new project, has coding agents write it piece by piece, and holds both games side by side until they agree. A coding agent is an AI that writes code by itself, such as Codex or Claude Code. You can watch both games in the browser while it works, and it asks you nothing on the way.

It takes 2D games of Cocos Creator 3.8 as well. [What is different for them](COCOS.md) has a page of its own.

It does by itself what [the rewrite guide](REWRITE.md) has you do step by step. The result is the same: an ordinary project of Egret Wing without anything of the old engine in it. Egret Wing is where games of Egret 7 are made: you open a project there to change it, to try it, and to export it for each platform.

## Begin

You need these:

- [Node.js](https://nodejs.org) 26 or newer. `node --version` in a terminal tells which one you have. If it is older than 26, install a new one from their page.
- [Git](https://git-scm.com) 2.34 or newer. `git --version` tells which one you have.
- One coding agent: [Claude Code](https://claude.com/claude-code) 2.1.314 or newer, [Codex](https://openai.com/codex), or the command line of WorkBuddy, [CodeBuddy Code](https://www.workbuddy.ai/docs/cli/). The desktop app of ChatGPT or Claude is enough as well, because it brings Codex or Claude Code along. The tool finds the ones that you have and calls them itself, so there is no model to set up and no key to enter.
- The sources of the game. For one of Cocos Creator, [a build for the web](COCOS.md#before-you-begin) as well.

Say the folder of the old project is called `boats`. It is the one with `egretProperties.json`, and for a game of Cocos Creator the one with `assets` and `package.json`. Open a terminal in that folder and run:

```sh
npx --yes @egret/migrate@1.7.1 auto
```

If Windows says that running scripts is disabled, write `npx.cmd` in place of `npx`, or use the Command Prompt.

The new project goes beside it, as `boats-egret7`. The old one is only read. The [workbench](#the-workbench) opens in your browser. You can close it and come back at any time. The terminal shows its address. At the end you can play both games from there, and a folder beside the project, `boats-egret7-web`, is ready to go [on your web site](#put-it-on-your-web-site).

**The first time it fetches its tools.** They are about 300 MB (TypeScript, Playwright, Egret 7.7.0 and Egret Wing), go into `~/.egret-migrate` (on Windows `%LOCALAPPDATA%\egret-migrate`), and are not fetched again. A computer without Edge or Chrome gets a browser of about 260 MB as well.

**How long it takes.** That depends on the game: a small one of 20 classes took about an hour when it was measured, and a large one of 127 source files with some 9,100 lines took just under nine hours with four agents at once (`--workers 4`). The page and the terminal always say about how long it takes yet. While both games are compared, each way through them takes about 3 GB of memory in the browser. The tool plays as many ways at once as the memory of the computer allows, so more of it saves time.

**What it uses.** The agents work on your account, and use about as much of its allowance as if they wrote code for that long. A subscription costs nothing more. For whoever pays by use, what Claude Code did for that small game came to about $35 by the price list of the API, and a small wish afterwards to one or two dollars. The report says what it was. If you have several agents, it uses all of them. An option such as `--agent codex` keeps it to one.

**It may be cut off.** Everything the run knows stands in `boats-egret7-migration`. After a restart or a stop with Ctrl+C, run the same command again: it goes on where it was, and a page that is still open finds its way back. Without a connection it tries again by itself. When an allowance is used up, another agent takes over, or the run waits and tries again. If something is in the way that it cannot settle, the page and the terminal say what it is and what helps, and **Try again** goes on from there.

Where downloads are slow, take a mirror, for example `npx --yes --registry=https://registry.npmmirror.com @egret/migrate@1.7.1 auto`. The tools come from there as well.

## What happens

| Stage | What it does |
| --- | --- |
| Tools | Finds or installs what is needed, and the agents |
| Study | Compiles the old game, or takes its build for the web, and plays it by itself. It presses everything it finds on every screen, and plays along where something moves. What is done one after another from the opening of the game is a way through it, and each way is kept as a steps file. In the end it knows what the game does, and which of it ran |
| Look for the rest | An agent reads the code that never ran and writes steps that lead there: a lost round, a full bag, a save from yesterday. It is left out when little is missing |
| Begin the project | `rewrite` brings over pictures, sounds, data, interfaces and skeletons |
| Write and compare | The files are sorted into pieces: first what is needed everywhere, in several pieces if it is large, then each screen or window with what only it uses. Several agents write at the same time, each in a folder of its own and out of the way of the others |
| Hand over | Has an agent read once more what you will be told: what is like the original by now is left out, and what says the same twice is told once. Then it writes `docs/map.md`, `AGENTS.md` and the report |

A piece becomes part of the game when all of this holds:

- the type check finds nothing, and all tests pass;
- for every thing that the old files do it is written down which place of the new code does it. This table is `design/ledger.json` in the project;
- no line uses or imitates `egret.*`, `eui.*`, `RES.*` or `cc.*`, switches the type check off, or takes `any`;
- no file of another piece was touched;
- a second agent, which did not write it, compared it with the old code, and whatever grave it found was given back to be mended. It goes through all of it twice at most. What it finds the second time is looked at once more after it was mended, and what is still not right stands in the report for you to try.

Once all pieces on a way through the game are there, both games play it with the same steps, and what looks, sounds or counts differently goes back to an agent with the pictures. Where several ways show the same fault, one agent mends it, and the others are played again after that. Then every interface is looked at twice more. The first time the window is opened on its side, and turned upright once the first screen is there, as when somebody turns a phone while playing. It is longer than usual then. A game that lies is turned the other way. The second time it is the sharp screen of a phone, drawn with WebGL 2, which is all that mini games and many phones have. In the end all ways are played once more. A way that the original itself does not play to its end in another window is left out there, and the report names it.

An agent that brings nothing further thinks it through anew, then the other agent tries, and then the piece is set aside with the reason while the rest goes on. A difference that two agents in a row call beyond mending is set aside with their reasons too. Pieces set aside are the only ones that wait for you. If such a piece passes the type check and the tests, what is written of it joins the game all the same, so that the rest can go on.

## The workbench

The page shows the game change sides: the egret at the top flies as far as the work has come. Under the name of the game stands how many pieces are written, how much was compared, and about how long it takes yet.

- **Both games, live.** While they are played side by side you see them run, the original on the left and the new one on the right, with every touch. While an agent writes, a screen of the new game appears from the top as its things are done, and what is pale has yet to come.
- **Who does what.** Each piece under way has a desk with the agent, what it does at the moment and at which line it is, and a bar for how much of the piece is written. While something is waited for, such as an allowance that was used up, the page says what it is and counts down to the next try.
- **Decided for you.** Where an agent decided to do something not quite as in the original, it stands here. **As in the original, please** takes it back.
- **The album.** Every screen that was compared, one strip for each way through the game. A screen is grey while only the original has it, and turns to colour with a tick once both agree. A screen marked ≈ has a small difference, and one marked ≠ is different on purpose. The tabs above show only the one or the other.
- **Play them yourself.** Once the original was studied, “Play the original” stands under it, and “Play the new game” under the new one once everything is written. Play one of them, or both side by side.

Nothing here has to be pressed. If you want to have a say, these are there:

| | |
| --- | --- |
| Click a screen | Opens both pictures: slide one over the other, blink between them, put them side by side, or mark what differs |
| **Leave it as it is** | You take the difference as meant. The report and the ledger of the project keep it |
| **Change it so** | Write what you would like, also for a screen that agrees already. An agent gets the screen with your words, and the way is played again. After a fault it finds the cause and mends every place where that can show, and tells you what it changed and what it could not try |
| **For you to look at** | Questions of the agents and pieces that were set aside. While there are any, an orange button at the top leads to them. It goes on without your answer |
| The field at the bottom | Tells all agents something. Enter sends it, and Shift+Enter begins a new line. Those that write do it from their next turn on, and an agent goes back to what is written already. You can go on asking there when all is done, such as for another name of the game |
| **Notify me** | Your browser shows a message once the run has ended, or when something first waits for you while the page is out of sight. It rings instead where the browser shows none. Leave the page open for it. The terminal rings at the end as well |
| **Pause**, **Stop** | Pause lets every agent end its turn first. Stop takes two clicks and ends the run, and the same command goes on |

The page follows the language and the light or dark look of your browser, and works on a small window too.

## What you decide

Agents decide as the original does, and add nothing that it does not have. What only you can know they write down as a question, and go on. Questions, decisions and pieces set aside stand on the page and in `boats-egret7-migration/report.html`, the report, which opens in a browser. `report.md` beside it holds every detail, for programmers and agents. Answer on the page, or with the next run. A part that is written already is changed to fit your answer:

```sh
npx --yes @egret/migrate@1.7.1 auto --note "The daily bonus no longer needs the server. Give it at midnight."
```

Run it in the folder of the old project or of the new one. At the end the terminal tells where the new project is and what to do next. A program that calls the command reads a JSON report on standard output instead, whose `status` is one of these:

| `status` | Meaning |
| --- | --- |
| `finished` | Every piece is written and every way agrees with the original |
| `needs you` | Some pieces or ways were set aside. All else is done |
| `planned` | With `--until plan`: the project is begun and divided into pieces, and nothing is written yet |
| `stopped` | You stopped it. The same command goes on |

The exit code is 0 for `finished` and `planned`, and 1 for the others. When it cannot go on, standard output is empty, and the last line of standard error is JSON with the code and the reason. The same command tries again.

`finished` speaks of what was compared. Some things are written and never came up while both games were played, such as a purchase or a season that is over. “Try these yourself” in the report says how to get to each of them and what you should see there. Go through that list before players do. Where there are very many, the report says how many more stand in `report.md` alone.

## Options

| Option | Effect |
| --- | --- |
| `--source <old project>`, `--out <new project>` | Names the old project when you are in another folder, or puts the new one elsewhere |
| `--agent claude`, `--agent codex`, `--agent workbuddy` | Takes only these, in this order. Otherwise it takes all that work on this computer: one writes, the next one checks, and one stands in for another. A module of your own that exports a function can stand in for them |
| `--model claude=opus`, `--effort high` | The model and the effort of the agents. Without them their own settings count |
| `--workers 3` | So many pieces at the same time. The default is 2 |
| `--explore 1800` | So many seconds the tool plays the original by itself. The default is 900 |
| `--steps ways/boss.mjs` | A way through the game that you wrote, compared like the others. It may also be added after the migration began |
| `--until plan` | Stops once the project is begun and the pieces are laid out, before an agent writes any of the game. An agent may look for the rest of the original before that, which uses some of its allowance. Add `--no-scout` to leave it out |
| `--anyway` | Goes on with a game of Cocos Creator that has models in 3D or animations of Spine, which cannot be brought over. Without it such a game is not begun |
| `--no-judge`, `--no-scout` | Leaves out the second agent, or the agent that looks for the rest. `--judge` and `--scout` bring them back in a later run. Once the new project is begun it is too late for `--scout`: add a way of your own with `--steps` |
| `--no-open`, `--port 4900` | Does not open the page, or gives it this port. A port that is taken is replaced by another |
| `--stay` | Leaves the page open when the run has ended. In a terminal that is the default |
| `--show` | Only shows the page of a migration and changes nothing. To go on, run it again without this |
| `--run <folder>` | Another folder for what the run knows |
| `--title <name>`, `--id <short name>` | The name of the new project, and its short one in Latin letters. Without them it takes those of the original. A later run may change the name |
| `--wing <folder>`, `--engine <file>`, `--typescript <module>`, `--playwright <module>` | An Egret Wing, engine or module of your own in place of the one that would be fetched |

`--view`, `--density`, `--storage`, `--query`, `--seed`, `--page`, `--old`, `--classic-modules`, `--online` and `--executable` mean the same as for [`study` and `review`](REWRITE.md). `auto --help` lists all of them.

## Go on with the game

When resuming a run, check the engine selected in Wing. A rewrite that has not yet created its project targets 7.7.0. An existing project keeps its selection. After a reset to the Wing default, `auto`, `guard` and `web` follow that default even if the original `engineVersion` remains in the file. If it says `default`, check which engine Wing loaded. Before running `guard`, make sure the engines selected by both revisions are available.

Open the project in Wing, or have an agent work on it. `AGENTS.md` says how the game is put together, and `docs/map.md` where the work of each old file is done now.

The new project is a Git repository of its own, in which `auto` keeps every step as a version. Within a larger repository `guard` and `web` work as before, while `auto` stops and changes nothing: it would commit whatever else is open there.

After a change, run `guard` in the folder of the new project. It shows what a player would notice:

```sh
npx --yes @egret/migrate@1.7.1 guard
```

It exports the game as it is and as it was kept last, plays both along the steps in `design/steps`, and compares pictures, sounds and values. The address, the save and the time of day are those of the migration, so you need not name them, and the old game is not needed any more. When nothing changed, it simply ends. When something did, or a way was not played to its end, it ends with an error (exit code 1) and opens a report with pictures: first whether something is broken, then what is different, each change once.

- **All of it is what you want.** Run `guard --keep`. It writes the game as it is and the reasons for the changes into the project, commits them with Git, and compares with that from then on. Let it make the commit, and not `git commit`: `auto` leaves what you committed yourself as it is too, but no reason is written down, and it takes more work to find out.
- **Some of it is not.** Mend it yourself, and look again. Or open “Not what you wanted?” below it, and run the command there to have the agents change it back. That commits your changes along with theirs, so look afterwards with the `guard --from` that the terminal gives you.
- **Nothing has changed.** The tool sees nothing where none of the ways leads. So it names the files that have changed, for you to go there and have a look. What the agents change for you is kept as soon as it is done, and a plain `guard` does not show it. The `guard --from` does.
- **A button has other words or another picture.** The ways still go through: the tool finds the new one where the old one stood. After `--keep` it asks for the new name at once.
- **Not looked at to the end.** Some ways stop at the same place in both versions. This change did not break them, and the report lists them apart.

`--from main` compares with another version. The report goes to the folder for temporary files, which the system may clear after some days: `--out` keeps it elsewhere. `--no-open` does not open it.

The folder of the migration, `boats-egret7-migration`, holds its progress, its pictures and the report: about 100 MB for a small game, about 1 GB for one of more than a hundred files, and several times as much while it goes on. Delete it once you want nothing more from `auto` and need the report no longer. The game, `guard` and `web` do without it. Only if you gave `--storage` for the migration, keep a copy of the `storage.json` in it first, and name that with `--storage` when you run `guard`.

Shader comparisons use the engine in the Wing export, including a module renamed to `vendor/egret/egret2d.js`. If you specify a file with `--engine` or `EGRET_MIGRATE_ENGINE`, check that it matches the project being tested. If that file is missing, `auto` asks you to check its path.

## Put it on your web site

`boats-egret7-web` holds what players need, and nothing else. Put all of its files on your web site. The game plays from any folder there, but not with a double click on `index.html` on your computer. The file `.egret-web.json` is a list that the tool keeps for itself, and need not go along.

**The saves of those who played before.** They lie in the browser of each player, which gives them only to the same web site. Put the new game on the site of the old one, and it finds them. On another site everybody begins anew.

**The devices of your players.** The new game asks for more than the old one: iOS 16.4 on an iPhone or iPad, Safari 16.4 on a Mac, and elsewhere a browser of October 2021 or later (Chrome or Edge 94, Firefox 93). It does not begin on anything older, and the player reads so. If many of yours still have old phones, keep the old page for them as well.

**Icon, summary and version.** The icon of the page is the first letter of the name, or the picture called `icon` where the project has one. The summary is that of the old page, and the version begins at 2.0.0. Both are changed in Egret Wing: open the new project, go to **发布与测试** (publish and test) and fill in “上架信息” (store details).

After a change, run `web` in the folder of the new project to make it anew:

```sh
npx --yes @egret/migrate@1.7.1 web
```

Then put all files on your site again. Pictures, sounds and code that have changed get another address, so the browser of somebody who has played before does not take the old ones that it kept.

It replaces only what it wrote there itself, and leaves other files that you put beside them. A file of its own that you changed, say to add statistics to `index.html`, is replaced as well. It names such files, so that you can put your change in again. `--out` takes another folder.

Do not put the source ZIP of Wing on a site: it holds the whole project, plays only at the root of a site, and stays empty on the many servers that do not know what a `.mjs` file is. Mini games for WeChat and Douyin and apps for phones and computers come from **发布与测试** (publish and test) in Wing.

## What is safe to know

- The agents have no shell in Claude Code and CodeBuddy, and stay in the folder of their piece. Codex works in its own sandbox: it writes to that folder alone and has no network, but can read other files of this computer. Your plugins, hooks and MCP servers are off while they work here.
- Steps that an agent wrote run in a process that can read their folder and nothing more. Tests can read the project, and neither write nor reach the network.
- The games play without the network, unless you pass `--online`. If the migration had it, `guard` has it too.
- The page and the games that you can play answer on this computer alone, to whoever has the key in the address. The key also stands in `page.json` in the folder of the migration, and the next run takes it again. Give it to nobody.

Error codes that begin with `AUTO_` are in [Diagnostics](DIAGNOSTICS.md).
