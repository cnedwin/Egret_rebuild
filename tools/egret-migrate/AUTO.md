# Have a whole game rewritten

English | [简体中文](AUTO.zh-CN.md)

`egret-migrate auto` takes an Egret 5 game from its old project to a project of Egret 7 in one command. It plays the original to learn what is in it, begins the new project, has your coding agents write it piece by piece, and holds both games side by side until they agree. You can watch both games in the browser while it works, and it asks you nothing on the way.

It does by itself what [the rewrite guide](REWRITE.md) has you do step by step. The result is the same: an ordinary project of Egret Wing without anything of the old engine in it.

## Begin

You need [Node.js](https://nodejs.org) 26 or newer, [Git](https://git-scm.com), the sources of the game, and a coding agent that works on this computer: [Claude Code](https://claude.com/claude-code) 2.1.314 or newer, [Codex](https://openai.com/codex), or WorkBuddy with its command line [CodeBuddy Code](https://www.workbuddy.ai/docs/cli/). The tool finds the ones that you have and calls them itself, so there is no model to set up and no key to enter. They work on your account and use up its allowance.

Say the folder of the old project is called `boats` and holds `egretProperties.json`. Open a terminal in that folder and run:

```sh
npx --yes @egret/migrate@1.7.0 auto
```

The new project goes beside it, as `boats-egret7`. The old one is only read. TypeScript, Playwright, Egret 7.6.0 and Egret Wing are installed into `~/.egret-migrate` where they are missing: about 300 MB the first time, with a bar on the page, and never again after that.

The [workbench](#the-workbench) opens in your browser. You can close it and come back at any time. The terminal shows its address. At the end you can play both games from there.

Everything the run knows stands in `boats-egret7-migration`. After a restart or a stop with Ctrl+C, run the same command again: it goes on where it was. A used-up allowance or a lost connection stops nothing: another agent takes over, or the run waits and tries again by itself.

## What happens

| Stage | What it does |
| --- | --- |
| Tools | Finds or installs what is needed, and the agents |
| Study | Compiles the old game and plays it by itself. It presses everything it finds on every screen, plays along where something moves, and writes down each way as a steps file. In the end it knows what the game does, and which of it ran |
| Look for the rest | An agent reads the code that never ran and writes steps that lead there: a lost round, a full bag, a save from yesterday |
| Begin the project | `rewrite` brings over pictures, sounds, data, interfaces and skeletons |
| Write and compare | The files are sorted into pieces: the common layer first, in several pieces if it is large, then each screen or window with what only it uses. Several agents write at the same time, each in a folder and on a branch of its own |
| Hand over | Writes `docs/map.md`, `AGENTS.md` and the report |

A piece becomes part of the game when all of this holds:

- there are no type errors, and all tests pass;
- every thing that the old files do has its place in the ledger;
- no line uses or imitates `egret.*`, `eui.*` or `RES.*`, switches the type check off, or takes `any`;
- no file of another piece was touched;
- a second agent, which did not write it, compared it with the old code and found nothing grave.

Once all pieces on a way through the game are there, both games play it with the same steps, and what looks, sounds or counts differently goes back to an agent with the pictures. Then every interface is looked at again in a longer window and on the sharp screen of a phone, and in the end all ways are played once more. A way that the original itself does not play to its end in another window is left out there, and the report names it.

An agent that brings nothing further begins afresh, then the other agent tries, and then the piece is set aside with the reason while the rest goes on. A difference that two agents in a row call beyond mending is set aside with their reasons too. Pieces set aside are the only ones that wait for you.

## The workbench

The page shows the game change sides: the egret at the top flies as far as the work has come.

- **Both games, live.** While they are played side by side you see them run, the original on the left and the new one on the right, with every touch. While an agent writes, a screen of the game goes from outline to colour as its things are done.
- **Who does what.** Each piece under way has a desk with the agent, what it does at the moment, and a bar for how much of the piece is written. While something is waited for, such as an allowance that was used up, the page says what it is and counts down to the next try.
- **The album.** Every screen that was compared, one strip for each way through the game. A screen is grey while only the original has it, and turns to colour with a tick once both agree.
- **Play them yourself.** Once the original was studied, “Play the original” stands under it, and “Play the new game” under the new one once everything is written. Play one of them, or both side by side.

Nothing here has to be pressed. If you want to have a say, these are there:

| | |
| --- | --- |
| Click a screen | Opens both pictures: slide one over the other, blink between them, put them side by side, or mark what differs |
| **Leave it as it is** | You take the difference as meant. The report and the ledger of the project keep it |
| **Change it so** | Write what you would like, also for a screen that agrees already. An agent gets the screen with your words, and the way is played again |
| **For you to look at** | Questions of the agents and pieces that were set aside. It goes on without your answer |
| The line at the bottom | Tells all agents something, from their next turn on |
| **Notify me** | Your browser shows a message once the run has ended, or when something first waits for you while the page is out of sight. Leave the page open for it |
| **Pause**, **Stop** | Pause lets every agent end its turn first. Stop ends the run, and the same command goes on |

The page follows the language and the light or dark look of your browser, and works on a small window too.

## What you decide

Agents decide as the original does. What only you can know they write down as a question, and go on. Questions, decisions and pieces set aside stand on the page and in `boats-egret7-migration/report.md`. Answer on the page, or with the next run. A part that is written already is changed to fit your answer:

```sh
npx --yes @egret/migrate@1.7.0 auto --note "The daily bonus no longer needs the server. Give it at midnight."
```

Run it in the folder of the old project or of the new one. At the end the terminal tells where the new project is and what to do next. A program that calls the command reads a JSON report on standard output instead, whose `status` is one of these:

| `status` | Meaning |
| --- | --- |
| `finished` | Every piece is written and every way agrees with the original |
| `needs you` | Some pieces or ways were set aside. All else is done |
| `stopped` | You stopped it. The same command goes on |
| `failed` | It could not go on. The message says why, and the same command tries again |

`finished` speaks of what was compared. The report also lists what was written and never seen at work in either game, such as a purchase or a season that is over. Try these yourself.

## Options

| Option | Effect |
| --- | --- |
| `--source <old project>`, `--out <new project>` | Names the old project when you are in another folder, or puts the new one elsewhere |
| `--agent claude`, `--agent codex`, `--agent workbuddy` | Takes only these, in this order. Otherwise it takes all that work on this computer: one writes, the next one checks, and one stands in for another. A module of your own that exports a function can stand in for them |
| `--model claude=opus`, `--effort high` | The model and the effort of the agents. Without them their own settings count |
| `--workers 3` | So many pieces at the same time. The default is 2 |
| `--explore 1800` | So many seconds the tool plays the original by itself. The default is 900 |
| `--steps ways/boss.mjs` | A way through the game that you wrote, compared like the others. It may also be added after the migration began |
| `--until plan` | Stops once the project is begun and the pieces are laid out, before an agent writes anything |
| `--no-judge`, `--no-scout` | Leaves out the second agent, or the agent that looks for the rest. `--judge` and `--scout` bring them back in a later run |
| `--no-open`, `--port 4900` | Does not open the page, or gives it this port. A port that is taken is replaced by another |
| `--stay` | Leaves the page open when the run has ended. In a terminal that is the default |
| `--show` | Only shows the page of a migration and changes nothing. To go on, run it again without this |
| `--run <folder>` | Another folder for what the run knows |

`--view`, `--density`, `--storage`, `--query`, `--seed`, `--page`, `--old`, `--classic-modules`, `--online` and `--executable` mean the same as for [`study` and `review`](REWRITE.md).

## Go on with the game

Open the project in Wing, or have an agent work on it. `AGENTS.md` says how the game is put together, and `docs/map.md` where the work of each old file is done now.

After a change, run `guard` in the folder of the new project. It shows what a player would notice:

```sh
npx --yes @egret/migrate@1.7.0 guard
```

It exports the game as it is and as it was in the last commit, plays both along the steps in `design/steps`, and compares pictures, sounds and values. It ends with an error when something differs. Where the report goes is told at the beginning, and `--out` names another place. `--from main` takes another version. The old game is not needed for this. What you meant to change is listed as well: look at it, commit it, and the next `guard` begins there.

## What is safe to know

- The agents have no shell in Claude Code and CodeBuddy, and stay in the folder of their piece. Codex works in its own sandbox: it writes to that folder alone and has no network, but can read other files of this computer. Your plugins, hooks and MCP servers are off while they work here.
- Steps that an agent wrote run in a process that can read their folder and nothing more. Tests can read the project, and neither write nor reach the network.
- The games play without the network, unless you pass `--online`.
- The page and the games that you can play answer on this computer alone, to whoever has the key in the address. While it runs, the address also stands in `page.json` in the folder of the migration. Give it to nobody.

Error codes that begin with `AUTO_` are in [Diagnostics](DIAGNOSTICS.md).
