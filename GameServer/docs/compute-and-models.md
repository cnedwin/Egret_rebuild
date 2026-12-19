# Egret Game Server model adapters and WebAssembly example

English | [简体中文](compute-and-models.zh-CN.md) · [Project](../README.md) · [M2 acceptance](../MILESTONES.md#m2)

The buzzer quiz, cooperative dribble and Firefly Relay run offline. The optional authoring model selects an editable template. A separately configured player model can propose moves for one quiz seat. The dribble command demonstrates a batch calculation in Wasmtime. Rooms use the TypeScript rules by default.

## Create an offline game

Run these POSIX shell commands from the repository root with Node.js 26.7.0 and Rust 1.100.0 on the path. The first Cargo build needs the dependencies in the [server lockfile](../Cargo.lock). Keep the generated projects, recordings and build products outside the tracked source tree.

```sh
export CARGO_TARGET_DIR="$PWD/work/cargo-target"
cargo build --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$CARGO_TARGET_DIR/debug/egs"
lab=$(mktemp -d)
unset EGS_AUTHOR_URL EGS_BOT_URL EGS_DATABASE_URL EGS_SECRET
"$EGS_BIN" new "$lab/quiz" --description "Buzzer quiz, 12 seconds, 7 points, lock on wrong"
"$EGS_BIN" new "$lab/ball" --description "Cooperative dribble"
"$EGS_BIN" --project "$lab/quiz" test --games 2
"$EGS_BIN" --project "$lab/ball" test --games 2
```

The offline selector recognizes `buzzer`, `quiz`, `trivia`, `抢答` and `答题` for the quiz, and `dribble`, `dribbling` and `运球` for dribble. For Firefly Relay use `firefly`, `fireflies` or `萤火`. Select exactly one family. For the quiz, put an integer before `points` or `分` (1–100) and `seconds` or `秒` (1–120). Use `lock on wrong` or `答错锁定` to prevent that player from buzzing again in the same round. The defaults are 5 points, 10 seconds and retries enabled. The fallback delay is 40% of the question duration. Additional prose may be ignored. Review the generated `game.json` and edit the rules before publishing.

`new` takes a fresh directory and simulates one match before saving the client, rules, rule bots and tests. To play locally, use `"$EGS_BIN" --project "$lab/quiz" dev --port 0 --record-dir "$lab/records"` and open the two private player links in separate browser sessions. Start with `p1` after `p2` joins. After one match, stop the server and use `"$EGS_BIN" --project "$lab/quiz" replay "$lab"/records/*.egs`. Replay uses the accepted inputs, timestamps and pinned rules. Keep one recording per invocation.

## Configure a model explicitly

### Check before creating a project

In a build containing this change, run `egs capabilities --template quest` from an empty directory. No project, provider request or prompt is required. The JSON reports the compiled `modelHttp` flag and separates the author and bot roles. `configured` means the URL and model variables are present. Check `supported` as well. The author can write a Quest brief. Description selection covers buzzer, dribble and firefly. Only buzzer accepts one model player, p1–p3. This limit does not apply to ordinary rule bots.

| Role status | Next step |
|---|---|
| `featureMissing` | Choose the HTTP build below. |
| `unconfigured` | Set the role endpoint and model if needed. |
| `invalid` | Correct the role settings, including the bot seat. |
| `ready` | Local configuration passed. Service availability is unknown. |
| `available` / `unavailable` | The selected service did or did not return the expected fixed JSON in the explicit probe. |

Only the CLI flag `--probe author` or `--probe bot` requests a live check. With a supported role and valid settings it sends one fixed, potentially billable message using that role's credentials. It excludes player and project data. Check the role status in the JSON, even on a successful command. A successful probe cannot guarantee a later creation request. With no author URL, `--description` stays offline. Setting it opts that command into online selection. A blocked or failed online path does not retry locally. `--brief` always needs the online author. Use a reviewed local `--design` for offline Quest generation.

The [source launcher](../release/README.md) keeps the offline executable by default. Set `EGS_NPM_MODEL_HTTP=1` for the optional build. For Docker, run `docker build -f GameServer/deploy/Dockerfile --build-arg EGS_MODEL_HTTP=1 -t egs-model .` from the repository root, then `docker run --rm --network none egs-model capabilities --template buzzer`. Omit the build argument for the offline image. Supply model configuration at runtime only.

The default build keeps offline descriptions and rule bots and omits the model HTTP client. With `EGS_AUTHOR_URL` set, `new --description` reports the missing feature. With `EGS_BOT_URL` set, `dev` and `serve` report it. Rebuild before configuring a role that needs model access.

```sh
cargo build --locked --manifest-path GameServer/Cargo.toml --features model-http
```

[The adapter](../src/model.rs) uses the [Chat Completions request format](https://developers.openai.com/api/reference/resources/chat). It expects non-streaming JSON with a string at `choices[0].message.content`. That string must contain a single JSON object. The provider must support `max_completion_tokens`. No provider SDK or general-purpose API key is required.

| Role | Complete endpoint | Model ID | Optional bearer credential | Request budget |
| --- | --- | --- | --- | --- |
| Project creation | `EGS_AUTHOR_URL` | `EGS_AUTHOR_MODEL` | `EGS_AUTHOR_KEY` | 10 s, 160 output tokens |
| Live quiz player | `EGS_BOT_URL` | `EGS_BOT_MODEL` | `EGS_BOT_KEY` | Up to 600 ms, 64 output tokens |

Omit a role’s URL to disable it. Set its URL and model ID only in the relevant process. Use a complete HTTPS endpoint ending in `/chat/completions`. Loopback servers may also use HTTP at `127.0.0.1`, `[::1]` or `localhost`, for example `http://127.0.0.1:8080/v1/chat/completions`. Redirects, proxy discovery, URL credentials, query strings and fragments are disabled. The HTTP body limit is 16 KiB. Message limits are 512 bytes for template selection and player decisions, 4,096 for a Quest brief and 128 for a probe. Probes request at most 32 completion tokens and time out after five seconds. Even after a failed probe, `description: online` means the next description will be sent to the configured service. Unset the author URL before using offline selection.

- **Authoring** sends the trimmed description (1–2048 UTF-8 bytes) and a fixed template instruction. Alongside the Firefly Relay design below, supported responses include `{"game":"dribble"}` or `{"game":"buzzer","targetScore":7,"questionSeconds":12,"lockOnWrong":true}`. The host checks the ranges, converts seconds to milliseconds and copies local project files. An invalid or unavailable configured model fails creation. Unset `EGS_AUTHOR_URL` to use offline selection.
- **Seat control** defaults to `p3`. When the player model is enabled, set `EGS_BOT_SEAT=p1` or `p2` on the server to cover a disconnected player instead. A request can start only after the server hands that seat to a bot. The server checks the seat again on return. A human reclaiming the seat invalidates pending decisions, even if a later disconnect delegates it again. Accepted substitute actions are recorded as system inputs. A player cannot send these inputs.
- **Live play** sends only `seat`, `actions`, `question` and `choices` from the delegated seat’s playing view with a fixed role instruction. Legal replies are `{"type":"buzz"}` and `{"type":"answer","choice":1}`. Choices are zero-based (0–3). The host fixes the seat, checks the permitted action, then checks the room epoch and sequence again before applying ordinary game rules. Even a legal action expires when another transition commits.
- **Fallback** keeps the room running during inference. Each room owner allows one outstanding call and up to 64 attempts per ownership period, with at least 100 ms between starts. Four calls can run concurrently across the server adapter. Timeout, a dropped connection, unavailable capacity or an invalid response leaves the normal timer in charge. A new owner starts a fresh attempt budget. These limits do not establish an account-wide spending cap.

Treat descriptions and question content as data disclosed to the chosen provider. Avoid personal data, keys and private assets in either field. Keep credentials in server-side secret storage and out of game files, URLs, recordings and browser code. A provider may retain requests under its own policy. Local play links grant seat access. Recordings contain accepted inputs, including answers, and per-view hashes. Restrict access to both links and recordings.

## Generate a turn-based game

The [Firefly Relay example](agent-workflow.md) supports the following design. The host accepts a JSON object with bounded values. The model cannot provide source text, dependencies or output paths.

~~~json
{"game":"firefly","length":11,"maxStep":4,"noRepeat":true,"misere":false,"strategy":"winning","palette":"violet"}
~~~

Use 5–48 lights and a maximum of 2–4 per turn. Offline, write `11 lights`, `4 per turn`, `no repeats` and `last loses` as needed. Defaults are 7, 3, false and false. The bot picks the highest legal count unless asked for `lowest` or `winning`. The latter looks for a forced win, then falls back to the highest legal count. A `violet` board replaces the default `lagoon`. Start from the original template. A missing or ambiguous source anchor stops generation.

The host emits [scene styling](../play/board.mjs), [rule defaults](../rules/firefly.ts), a [bot preference](../rules/agents/firefly.ts) and a defaults test. It runs one match on the generated snapshot before saving. The separate [ten briefs](../tests/generation.test.mjs) compile the exported rules strictly, build the deployment and verify real commands, seat views and results using independent expectations. The CLI does not run project tests on behalf of the author. Use trusted source only.

## Run the batch calculation

Install the `wasm32-unknown-unknown` target for the active Rust toolchain. With rustup, use `rustup target add wasm32-unknown-unknown`. From the repository root, keep `CARGO_TARGET_DIR` set as above. This example builds a trusted local guest, records its SHA-256 and submits two independent vectors.

```sh
(
  cd GameServer/compute || exit 1
  rustc --edition=2024 --target=wasm32-unknown-unknown --crate-type=cdylib -O -Cpanic=abort -Clink-arg=-zstack-size=65536 -Cstrip=symbols guest.rs -o "$lab/ball.wasm"
  pin=$(node -p 'require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")' "$lab/ball.wasm")
  printf '%s\n' '[[100,500,1,-1],[995,7,2,-2]]' | cargo run --locked --quiet -- "$lab/ball.wasm" "$pin"
)
```

The output is `[[108,492],[1000,0]]`. Each row holds `[x,y,dx,dy]` for one 50 ms step. Coordinates are integers in 0–1000. The two players’ combined directions are integers in −2–2. [TypeScript](../rules/dribble.ts) and the [Rust guest](../compute/guest.rs) both add eight times the direction to each coordinate and clamp the result to the board.

The [Rust host](../compute/src/main.rs) accepts 1–256 rows, up to 16 KiB of input and a module up to 128 KiB. Use a lowercase SHA-256 from a trusted build record for a distributed module. A digest computed after an untrusted download cannot establish provenance. The host checks the exact bytes before compilation, refuses imports and gives a fresh store 100,000 [Wasmtime fuel units](https://docs.rs/wasmtime/51.0.1/wasmtime/struct.Store.html#method.set_fuel), 256 KiB of guest linear memory and a 64 KiB WebAssembly stack.

`egret_buffer()` returns the byte offset of a four-i32 little-endian row buffer. `egret_advance(count)` updates the first two cells of each row and must return the same count. The host sizes the read from its original row count and checks each output coordinate. Each CLI run compiles one guest and processes one batch. There is no persistent compilation cache, automatic room integration or performance claim. Guest execution budgets do not cover host compilation or total process memory.

## Reproduce the checks

```sh
cargo test --locked --manifest-path GameServer/Cargo.toml model::tests
cargo test --locked --manifest-path GameServer/Cargo.toml --features model-http model::tests
cargo build --locked --manifest-path GameServer/Cargo.toml --features model-http
cargo test --locked --manifest-path GameServer/Cargo.toml a_new_delegation_does_not_revive_an_old_decision
EGS_TEST_MODEL_HTTP=1 node --test GameServer/tests/models.test.mjs
node --test GameServer/rules/tests/rules.test.mjs
node --test GameServer/compute/tests/compare.test.mjs
```

On 12 December 2026, macOS 27.2.1 arm64, Node.js 26.7.0, TypeScript 7.0.2 and Rust/Cargo 1.100.0 produced the following local results.

- The two offline commands completed two matches each. The quiz took 32 logged steps and dribble took 198. Eight [rule tests](../rules/tests/rules.test.mjs) passed.
- The default build passed two Rust model tests covering offline parsing and refusal of configured endpoints. With no model URLs, both builds produced byte-identical settings and single-match recordings for quiz and dribble.
- With `model-http` enabled, five [adapter tests](../src/model/tests.rs) and four [server tests](../tests/models.test.mjs) passed against loopback HTTP. They exercised accepted and invalid replies, a stale buzz that became legal again, disconnection and timeout. Two fresh replays per recorded case matched with zero extra model requests. No paid model was called. Remote accuracy, billing and provider latency remain unmeasured.
- The [batch suite](../compute/tests/compare.test.mjs) matched 256 TypeScript vectors and repeated the output. It rejected invalid hashes, imports, sizes, coordinates, buffer offsets and result counts. An infinite guest exhausted fuel and an oversized memory declaration failed. The local guest was 240 bytes with SHA-256 `dd290b80686c92514e789565031b88517c28f4370af4978f9b471b3f8ea1a4da`. Compiler or flag changes may produce different bytes.

### Local generation run on 12 December 2026

Use a dedicated loopback Ollama instance with the model already installed and cloud features off. Substitute its port below. The optional [driver](../tests/author-local.mjs) loads and unloads that model, prefills an empty thinking section and requests JSON. It forwards the two role messages without the expected answers. CI runs the offline test only.

~~~sh
cd GameServer
cargo build --locked --features model-http
node --test tests/generation.test.mjs
node tests/author-local.mjs 11434
~~~

On Apple M4 Pro with 64 GB RAM, Ollama 0.40.17 served `qwq:32b`, manifest `009cb3f08d74437380f3b84194c1bd34f1cc3d95a2bb87241d89387fc22a9ddf`. Each of ten fixed briefs received one request per run with a 10 s timeout, 160 output tokens, a 2048-token context, seed 42 and temperature 0. Provider times sum individual request durations rounded up to milliseconds and exclude initial load and project checks.

| Run | Passed | Input tokens | Output tokens | Provider ms | Failed briefs |
| --- | --- | --- | --- | --- | --- |
| 1 | 9/10 | 2750 | 295 | 33720 | 10 |
| 2 | 6/10 | 2860 | 246 | 29294 | 5, 7, 9, 10 |
| 3 | 10/10 | 2990 | 294 | 34098 | — |

The first prompt led to an unrequested winning bot on brief 10. Asking for optional fields only when requested caused four schema refusals. After the second revision, specifying every field and its default passed the same ten checks. The deployed instruction is in [model.rs](../src/model.rs). No answer fixture changed. The final run covered three quiz designs, one dribble game and six relay variants. These are repeated measurements on one development set. Independent human review of the intended rules remains open.

The full dribble comparison used directions (1, −1) and (1, 1). At each of 48 steps, 50 ms apart, the WASM coordinates matched all three TypeScript views through x = 868 at 2400 ms. The test checked TypeScript events, phases and winner separately against fixed expectations. The WASM input occupied 673 bytes and the output 482 bytes with line endings. Nine samples gave medians of 0.0159 ms for the TypeScript kernel and 10.7396 ms for the entire Wasmtime CLI, including process launch, transport, hashing and compilation. These timings have different scopes and establish no speedup.

EGS code is [Apache-2.0](../../LICENSE). The [compute lockfile](../compute/Cargo.lock) pins Wasmtime 51.0.1 (Apache-2.0 WITH LLVM-exception), anyhow 1.0.105, sha2 0.10.9 and serde_json 1.0.157 (the latter three MIT OR Apache-2.0). The server uses optional reqwest 0.12.28, serde 1.0.230 and serde_json 1.0.157 (MIT OR Apache-2.0), Tokio 1.54.2 and Axum 0.8.9 (MIT). Review the full lockfiles and upstream notices before redistributing compiled artifacts.
