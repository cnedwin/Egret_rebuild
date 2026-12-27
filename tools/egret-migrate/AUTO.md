# Have a whole game rewritten

English | [简体中文](AUTO.zh-CN.md)

`egret-migrate auto` takes an Egret 5 game from its old project to a project of Egret 7 in one command. It plays the original to learn what is in it, begins the new project, has your coding agents write it piece by piece, and holds both games side by side until they agree. You can watch it in the browser, and you are asked for nothing while it works.

It does by itself what [the rewrite guide](REWRITE.md) has you do step by step. The result is the same: an ordinary project of Egret Wing without anything of the old engine in it.

## Begin

You need Node.js 26, Git, the sources of the game, and [Claude Code](https://claude.com/claude-code) 2.1.314 or newer, or [Codex](https://openai.com/codex), signed in on this computer. The agents work on your account and use up its allowance.

```sh
npx --yes @egret/migrate@1.6.0 auto --source ./old-game --out ./new-game
```

TypeScript, Playwright, Egret 7.6.0 and Egret Wing are installed into `~/.egret-migrate` where they are missing. The old project is only read.

The terminal shows an address on this computer. Open it to see how far the game is, what each agent does at the moment, and the pictures of both games. You can pause there, or tell the agents something.

Everything the run knows stands in `new-game-migration`. After a restart, a stop with Ctrl+C or a used-up allowance, run the same command again: it goes on where it was.

## What happens

| Stage | What it does |
| --- | --- |
| Tools | Finds or installs what is needed, and the agents |
| Study | Compiles the old game and plays it by itself. It presses everything it finds on every screen, plays along where something moves, and writes down each way as a steps file. In the end it knows what the game does, and which of it ran |
| Look for the rest | An agent reads the code that never ran and writes steps that lead there: a lost round, a full bag, a save from yesterday |
| Begin the project | `rewrite` brings over pictures, sounds, data, interfaces and skeletons |
| Write and compare | The files are sorted into pieces: the common layer first, then each screen or window with what only it uses. Several agents write at the same time, each in a folder and on a branch of its own |
| Hand over | Writes `docs/map.md`, `AGENTS.md` and the report |

A piece becomes part of the game when all of this holds:

- there are no type errors, and all tests pass;
- every thing that the old files do has its place in the ledger;
- no line uses or imitates `egret.*`, `eui.*` or `RES.*`, switches the type check off, or takes `any`;
- no file of another piece was touched;
- a second agent, which did not write it, compared it with the old code and found nothing grave.

Once all pieces on a way through the game are there, both games play it with the same steps, and what looks, sounds or counts differently goes back to an agent with the pictures. In the end every way is played again in a longer window, on the sharp screen of a phone, and once more in the first window.

An agent that brings nothing further begins afresh, then the other agent tries, and then the piece is set aside with the reason while the rest goes on. Pieces set aside are the only ones that wait for you.

## What you decide

Agents decide as the original does. What only you can know they write down as a question, and go on. Questions, decisions and pieces set aside stand on the page and in `new-game-migration/report.md`. Answer on the page, or with the next run:

```sh
npx --yes @egret/migrate@1.6.0 auto --out ./new-game --note "The daily bonus no longer needs the server. Give it at midnight."
```

The run ends with one of these:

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
| `--agent claude`, `--agent codex` | Takes only these, in this order. Otherwise it takes both if they are there: one writes, the other checks. A module of your own that exports a function can stand in for them |
| `--model claude=opus`, `--effort high` | The model and the effort of the agents. Without them their own settings count |
| `--workers 3` | So many pieces at the same time. The default is 2 |
| `--explore 1800` | So many seconds the tool plays the original by itself. The default is 900 |
| `--steps ways/boss.mjs` | A way through the game that you wrote. It is played too, and compared like the others |
| `--until plan` | Stops once the project is begun and the pieces are laid out, before an agent writes anything |
| `--no-judge`, `--no-scout` | Leaves out the second agent, or the agent that looks for the rest |
| `--no-open`, `--port 4900` | Does not open the page, or gives it this port |
| `--show` | Only shows the page of a migration |
| `--run <folder>` | Another folder for what the run knows |

`--view`, `--density`, `--storage`, `--query`, `--seed`, `--page`, `--old`, `--classic-modules`, `--online` and `--executable` mean the same as for [`study` and `review`](REWRITE.md).

## Go on with the game

Open the project in Wing, or have an agent work on it. `AGENTS.md` says how the game is put together, and `docs/map.md` where the work of each old file is done now.

After a change, `guard` shows what a player would notice:

```sh
npx --yes @egret/migrate@1.6.0 guard --project ./new-game
```

It exports the game as it is and as it was in the last commit, plays both along the steps in `design/steps`, and compares pictures, sounds and values. It ends with an error when something differs. `--from main` takes another version. The old game is not needed for this. What you meant to change is listed as well: look at it, commit it, and the next `guard` begins there.

## What is safe to know

- The agents have no shell in Claude Code, and Codex works in its own sandbox. Each sees the folder of its piece and nothing else.
- Steps that an agent wrote run in a process that can read their folder and nothing more. Tests can read the project, and neither write nor reach the network.
- The games play without the network, unless you pass `--online`.
- The page answers on this computer alone, to whoever has the key in its address.

Error codes that begin with `AUTO_` are in [Diagnostics](DIAGNOSTICS.md).
