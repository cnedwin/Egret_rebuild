# Wing usage statistics

[简体中文](TELEMETRY_SERVER.zh-CN.md)

## Your choice

Usage statistics start off. You can keep them off, dismiss the notice or choose **More → Privacy and usage statistics**. Agreeing enables collection only for the current channel. Desktop and npm use different random IDs even when they share a Wing home. Either choice leaves the editor fully available.

Turning sharing off stops this workbench, cancels pending sends where possible and replaces this channel's local setting with a refusal without the ID. Other workbenches check the setting again before sending. A request already delivered cannot be recalled. A later opt-in creates a fresh ID. Events from before opt-in are never replayed. If Wing cannot save a withdrawal, this workbench stops sending, but other workbenches or a restarted one may still send events. Reload the setting and retry turning sharing off until the saved ID is gone.

The two files in `EGRET_WING_HOME` (default `~/.egret-wing`) are `usage-v2-desktop.json` and `usage-v2-npm.json`. Set `EGRET_WING_TELEMETRY=0` before launch to block both channels. An existing `"enabled": false` in `telemetry.json` also blocks sharing. A previous automatic opt-in or machine ID cannot enable v2. Old installed versions have their own behavior.

### Multiple windows

Workbenches for the same channel share one saved choice. Every write increments a local `generation` counter, even when sharing stays off. The counter may restart when repairing a damaged setting, so Wing also checks locally whether the saved refusal file was replaced. Each local host issues a temporary token for the choice it read. Opt-ins and browser events carry this token in the local `X-Wing-Consent` header. The host rejects stale opt-ins and late events after the choice changes. Reload the setting before choosing again. Turning off needs no token. Neither the counter nor the token goes to the statistics service.

If Wing cannot read the setting, it shows an unconfirmed status and still offers reload and withdrawal. After a write failure, confirm that the choice to turn sharing off was saved before closing the workbench.

## What leaves the machine

Only the local host sends a JSON POST to `https://www.egret.com/api/wing/usage/v2`. Every record contains `v` (2), a random UUIDv4 `id` for this Wing home and channel, a fresh UUIDv4 `eid`, `channel`, `event`, Wing `version` and `os` (windows, macos, linux or other). Only the events below with a category include `dimension`. Only exports include `result`.

The body excludes project names, IDs, paths, code, input, conversations, model details, credentials, local timestamps, IP addresses and detailed system information. A network connection necessarily exposes its source address to the receiving network. The v2 statistics service must exclude raw IP addresses from records and retain events for at most 35 calendar days. These are separate requirements for the receiving site. The client uses no disk queue, replay, retry, credential or redirect. It drops events on overload, shutdown, timeout or network failure.

## What each event means

| Event | Counted action |
| --- | --- |
| `first_open`, `open` | First explicit opt-in and each later successful workbench boot, respectively. Opting out and in again during one launch counts as another opt-in with a new ID. No count for installing a package, a browser refresh or a watchdog restart. |
| `create` | A game is created or adopted. `new` includes guided and resumed creation, `fork` includes automatic copies and trials, and `import` includes Egret 5 and first-time adoption of an external directory. A process remembers up to 512 project IDs locally to suppress duplicate notifications. A later build can still fail. |
| `project_open` | After consent is known, the editor first shows a project or changes projects. This includes restoring a project after reloading the workbench. Loading the hub in the background and refreshing the same editor state stay out. |
| `edit`, `play` | A covered editor save succeeds, or Wing observes the first qualifying input after a playable stage loads. The latter does not count rounds or establish game completion or frame rate. |
| `agent` | The first CLI or model progress notification for each tracked build. Wing matches the current job, a running build for the project or the only new game in progress. Unmatched notifications count separately. A turn can fail. |
| `feature` | A workbench action indicates use of bones, multiplayer, shader, skin or gameplay tools. A feature count measures use of that control. The local API also accepts `other`. The current UI uses only the five named categories. |
| `export` | A file response finishes, a local build ends, or a mini-game preview or developer tool operation returns. `ok` or `fail` accompanies web, wechat, douyin, android, ios, harmony, desktop or other. Source ZIP and playable HTML count as web. A character ZIP counts as other. A file delivered by the server does not establish a disk save, successful installation, signature, upload or store approval. |

The shell sets `EGRET_WING_DESKTOP_SHELL=1` for desktop. The ordinary `egret-wing` workbench launcher, including GitHub Packages, uses npm otherwise. This describes how the service started. It cannot identify which registry or download supplied the files. CLI-only operations, standalone stdio MCP, CI, the development proxy and test or benchmark servers do not report to the public receiver. Exports through HTTP MCP connected to a consenting workbench count within that workbench.

An active day requires at least one received event that day (UTC+8). There is no background heartbeat. These figures describe consenting installations observed by the receiver. They cannot establish a count of people, total installs or independent games.

## Local verification and earlier versions

Run `node --test tests/desktop-telemetry.test.mjs` inside Wing. The tests use temporary profiles with a loopback receiver or a test transport. The package test uses the registry entrypoint in a staged layout. It does not install or publish a release.

The [v1 receiver](../scripts/official-telemetry-server.mjs) and its [deployment script](../scripts/deploy-official-telemetry.sh) serve the former `/api/wing/telemetry` protocol. That protocol accepted a machine-derived ID and OS details, and its receiver could record source IP addresses. Keep those records separate from v2. This client never calls that endpoint or falls back to it.
