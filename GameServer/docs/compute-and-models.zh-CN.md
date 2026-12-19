# Egret Game Server 模型适配器与 WebAssembly 示例

[English](compute-and-models.md) | 简体中文 · [项目](../README.zh-CN.md) · [M2 验收](../MILESTONES.zh-CN.md#m2)

四人抢答、协作运球和《萤火接力》都能离线运行。可选的创作模型负责挑选可编辑的模板。单独配置的玩家模型可为一个抢答席位提议动作。协作运球另有一条命令演示 Wasmtime 批量计算。房间默认执行 TypeScript 规则。

## 离线创建游戏

在仓库根目录使用 POSIX shell，确保 PATH 能找到 Node.js 26.7.0 和 Rust 1.100.0。首次使用 Cargo 构建时需要获取[服务端锁文件](../Cargo.lock)列出的依赖。将生成的工程、回放和构建产物放在 Git 跟踪的源码目录之外。

```sh
export CARGO_TARGET_DIR="$PWD/work/cargo-target"
cargo build --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$CARGO_TARGET_DIR/debug/egs"
lab=$(mktemp -d)
unset EGS_AUTHOR_URL EGS_BOT_URL EGS_DATABASE_URL EGS_SECRET
"$EGS_BIN" new "$lab/quiz" --description "四人抢答，每题 12 秒，先得 7 分，答错锁定"
"$EGS_BIN" new "$lab/ball" --description "协作运球"
"$EGS_BIN" --project "$lab/quiz" test --games 2
"$EGS_BIN" --project "$lab/ball" test --games 2
```

离线选择器用 `抢答`、`答题`、`buzzer`、`quiz`、`trivia` 识别抢答，用 `运球`、`dribble`、`dribbling` 识别协作运球。用 `firefly`、`fireflies` 或 `萤火` 识别《萤火接力》。每次选择一种玩法。抢答支持在 `分` 或 `points` 前写 1–100 的整数，在 `秒` 或 `seconds` 前写 1–120 的整数。加入 `答错锁定` 或 `lock on wrong`，本轮答错的玩家就不能再次抢答。默认先得 5 分获胜，每题 10 秒，答错可再抢。规则机器人等待时间为题限的 40%。其他描述可能被忽略，发布前请核对生成的 `game.json` 并调整规则。

`new` 需要全新的目标目录，先模拟一局，再保存客户端、规则、规则机器人和测试。使用 `"$EGS_BIN" --project "$lab/quiz" dev --port 0 --record-dir "$lab/records"` 在本机启动，用两个独立的浏览器会话分别打开玩家专属链接。`p2` 加入后由 `p1` 开局。完成一局后停止服务器，使用 `"$EGS_BIN" --project "$lab/quiz" replay "$lab"/records/*.egs` 回放。回放依赖已采纳的输入、时间戳和锁定的规则，每次只传一个回放文件。

## 显式配置模型

### 建项前检查

使用含本次改动的构建，在空目录运行 `egs capabilities --template quest`。无需工程或提示词，默认不请求服务。JSON 分别给出编译开关 `modelHttp`、作者和机器人两种角色。`configured` 只表示已提供地址和模型变量，还应检查模板是否支持该角色（`supported`）。作者可以编写 Quest 简报，描述选型覆盖抢答、运球、萤火接力。仅抢答允许一个模型玩家，范围 p1–p3。普通规则机器人不受这一限制。

| 角色状态 | 下一步 |
|---|---|
| `featureMissing` | 选择下方的联网构建。 |
| `unconfigured` | 按需配置该角色的端点与模型。 |
| `invalid` | 更正角色配置，包括机器人席位。 |
| `ready` | 本地配置通过，服务可用性未知。 |
| `available` / `unavailable` | 主动探测时，指定服务是否按要求返回固定 JSON。 |

仅原生 CLI 的 `--probe author` 或 `--probe bot` 会主动探测。角色受支持且配置有效时，用该角色的授权发送一次可能计费的固定消息，不含玩家和工程数据。命令正常返回也应检查角色状态。探测成功不能保证下次建项成功。未配置作者地址时 `--description` 在本地解析，设置地址即选择在线解析。配置受阻或请求失败时不会静默回退。`--brief` 始终需要在线作者，离线创建 Quest 可用已审阅的本地 `--design`。

[源码启动器](../release/README.zh-CN.md)默认使用离线程序，设置 `EGS_NPM_MODEL_HTTP=1` 可选用联网构建。容器从仓库根目录运行 `docker build -f GameServer/deploy/Dockerfile --build-arg EGS_MODEL_HTTP=1 -t egs-model .`，再运行 `docker run --rm --network none egs-model capabilities --template buzzer`。省略构建参数即为离线镜像。仅在运行时传入模型配置。

默认构建保留离线描述解析和规则机器人，省去模型 HTTP 客户端。若设置了 `EGS_AUTHOR_URL`，默认构建在 `new --description` 时会明确报错。设置 `EGS_BOT_URL` 时，`dev` 和 `serve` 也会提示所需特性。需要访问模型时，用下列命令重新构建，再配置对应角色。

```sh
cargo build --locked --manifest-path GameServer/Cargo.toml --features model-http
```

[适配器](../src/model.rs)采用 [Chat Completions 请求格式](https://developers.openai.com/api/reference/resources/chat)。服务应返回非流式 JSON，`choices[0].message.content` 是只含单个 JSON 对象的字符串。服务需要支持 `max_completion_tokens`。无需安装模型厂商的 SDK 或配置通用 API 密钥。

| 角色 | 完整端点 | 模型 ID | 可选 Bearer 凭据 | 单次请求预算 |
| --- | --- | --- | --- | --- |
| 创建工程 | `EGS_AUTHOR_URL` | `EGS_AUTHOR_MODEL` | `EGS_AUTHOR_KEY` | 10 秒，输出 160 个 token |
| 在线抢答玩家 | `EGS_BOT_URL` | `EGS_BOT_MODEL` | `EGS_BOT_KEY` | 最多 600 毫秒，输出 64 个 token |

未配置角色的 URL 时，该角色关闭模型功能。仅在对应进程配置 URL 和模型 ID。端点必须是以 `/chat/completions` 结尾的完整 HTTPS 地址。回环服务还可在 `127.0.0.1`、`[::1]` 或 `localhost` 上使用 HTTP，例如 `http://127.0.0.1:8080/v1/chat/completions`。客户端禁用重定向、代理发现、URL 凭据、查询串和片段。HTTP 响应体上限为 16 KiB。返回的消息正文按用途限制，选模板和机器人决策为 512 字节，Quest 简报为 4,096 字节，探测为 128 字节。探测最多请求 32 个输出 token，超时为 5 秒。即使上次探测失败，`description: online` 仍表示下一次描述会发给配置的服务。需要离线解析时先取消设置作者地址。

- **创作**只发送去除首尾空白的描述（1–2048 个 UTF-8 字节）和固定的模板选择指令。除下文的萤火方案外，服务还可以返回 `{"game":"dribble"}` 或 `{"game":"buzzer","targetScore":7,"questionSeconds":12,"lockOnWrong":true}`。宿主核对取值范围、将秒换算为毫秒，并复制本地工程文件。已配置的模型不能使用或回复不合法时，创建失败。取消设置 `EGS_AUTHOR_URL` 即可使用离线选择器。
- **席位控制**默认使用 `p3`。启用玩家模型后，可在服务端设置 `EGS_BOT_SEAT=p1` 或 `p2` 代管断线玩家。只有服务端将该席位交给机器人后才可请求模型，收到回复时还会复核控制权。玩家接回席位后，之前的提议失效，即使再次断线也不会生效。已采纳的代管动作以系统输入录制，玩家不能自行提交。
- **在线对局**只从当前代管席位的对局视图选取 `seat`、`actions`、`question`、`choices`，附带固定的角色指令。合法回复形如 `{"type":"buzz"}` 和 `{"type":"answer","choice":1}`。选项下标为 0–3。宿主固定席位，检查当前允许的动作，应用普通游戏规则前再次检查房间代次和序号。其间只要发生了新的提交，原动作就失效，即使此时该动作仍然合法。
- **回退**时推理不会阻塞房间。每个房间拥有者最多保留 1 个进行中的请求，每次接管期间最多尝试 64 次，发起间隔至少 100 毫秒。一个服务端适配器最多并发 4 次调用。遇到超时、断线、并发额度耗尽或回复非法，原有定时器继续驱动规则机器人。新拥有者会重新获得尝试预算。这些限制不能替代账户级费用上限。

描述和题面会交给所选服务处理，其中请勿放入个人数据、密钥或私有素材。凭据应放入服务端密钥存储，避免写进游戏文件、URL、回放和浏览器代码。服务提供方可能按自身政策保留请求。本地试玩链接授予席位访问权。回放包含已采纳的输入（包括答案）和各视图哈希。请限制链接和回放的访问范围。

## 生成回合制游戏

[《萤火接力》示例](agent-workflow.zh-CN.md)支持下列方案。宿主只接受取值受限的 JSON 对象。模型不能提供源码、依赖或输出路径。

~~~json
{"game":"firefly","length":11,"maxStep":4,"noRepeat":true,"misere":false,"strategy":"winning","palette":"violet"}
~~~

全局可设 5–48 格，每回合上限可设 2–4 步。离线可按需写入 `11 格`、`4 步`、`禁重复`、`最后点亮者输`，默认值依次为 7、3、false、false。机器人默认取最多，可指定 `取最少` 或 `求胜`。求胜策略先寻找必胜走法，找不到时取合法最大值。指定 `紫色` 可把默认的湖色场景换成紫色。请从原始模板开始，源码替换位置缺失或不唯一时会停止生成。

宿主生成[场景配色](../play/board.mjs)、[规则默认值](../rules/firefly.ts)、[机器人偏好](../rules/agents/firefly.ts)和默认值测试，在生成的快照上完成一局模拟才保存。[十份独立用例](../tests/generation.test.mjs)严格编译导出的规则，构建部署包，用独立预期核对真实命令、席位视图和结果。CLI 不会代替作者执行工程内的测试。只运行可信源码。

## 运行批量计算

给当前 Rust 工具链安装 `wasm32-unknown-unknown` 目标。使用 rustup 时执行 `rustup target add wasm32-unknown-unknown`。在仓库根目录继续使用前面设置的 `CARGO_TARGET_DIR`。示例从可信的本地源码编译模块，记录 SHA-256，再提交两组独立输入。

```sh
(
  cd GameServer/compute || exit 1
  rustc --edition=2024 --target=wasm32-unknown-unknown --crate-type=cdylib -O -Cpanic=abort -Clink-arg=-zstack-size=65536 -Cstrip=symbols guest.rs -o "$lab/ball.wasm"
  pin=$(node -p 'require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")' "$lab/ball.wasm")
  printf '%s\n' '[[100,500,1,-1],[995,7,2,-2]]' | cargo run --locked --quiet -- "$lab/ball.wasm" "$pin"
)
```

结果为 `[[108,492],[1000,0]]`。每行 `[x,y,dx,dy]` 表示一次 50 毫秒步进。坐标为 0–1000 的整数，两名玩家合并后的方向为 −2 至 2 的整数。[TypeScript](../rules/dribble.ts) 和 [Rust 模块](../compute/guest.rs)均在每个坐标上加上方向值的 8 倍，再将结果限制在场地内。

[Rust 宿主](../compute/src/main.rs)接收 1–256 行输入。输入上限为 16 KiB，模块上限为 128 KiB。分发模块时请使用可信构建记录中的小写 SHA-256。自行计算未经信任的下载文件的摘要无法证明其来源。宿主在编译前核对原始字节，拒绝所有导入，给每个新执行环境分配 100,000 个 [Wasmtime fuel 单位](https://docs.rs/wasmtime/51.0.1/wasmtime/struct.Store.html#method.set_fuel)、256 KiB 模块线性内存和 64 KiB WebAssembly 栈。

`egret_buffer()` 返回缓冲区的字节偏移，每行存放 4 个小端序 i32。`egret_advance(count)` 更新每行的前两个值，必须返回相同的行数。宿主按原始输入行数读取并核对每个输出坐标。每次 CLI 运行编译一个模块、处理一个批次。示例尚无持久化编译缓存，默认房间也未调用它，未评估性能收益。模块执行预算不包含宿主编译开销和整个进程的内存。

## 复现检查

```sh
cargo test --locked --manifest-path GameServer/Cargo.toml model::tests
cargo test --locked --manifest-path GameServer/Cargo.toml --features model-http model::tests
cargo build --locked --manifest-path GameServer/Cargo.toml --features model-http
cargo test --locked --manifest-path GameServer/Cargo.toml a_new_delegation_does_not_revive_an_old_decision
EGS_TEST_MODEL_HTTP=1 node --test GameServer/tests/models.test.mjs
node --test GameServer/rules/tests/rules.test.mjs
node --test GameServer/compute/tests/compare.test.mjs
```

2026 年 12 月 12 日，本机使用 macOS 27.2.1 arm64、Node.js 26.7.0、TypeScript 7.0.2 和 Rust/Cargo 1.100.0 完成以下检查。

- 两条离线测试命令各完成两局。抢答共记录 32 步，协作运球共 198 步。8 项[规则测试](../rules/tests/rules.test.mjs)通过。
- 默认构建通过两项 Rust 模型测试，覆盖离线解析与拒绝配置的远程端点。两种构建均未设置模型地址时，抢答与运球生成的配置和单局录像逐字节一致。
- 启用 `model-http` 后，使用回环 HTTP 的 5 项[适配器测试](../src/model/tests.rs)和 4 项[真实服务器测试](../tests/models.test.mjs)通过，覆盖合法和非法回复、已过期但重新变得合法的抢答动作、断线和超时。每个有记录的用例各在两个新进程中回放一致，额外模型请求为零。未调用付费模型，远程准确率、费用和提供方延迟尚未测量。
- [批量计算测试](../compute/tests/compare.test.mjs)的 256 组结果与 TypeScript 相同，重复执行输出一致。错误哈希、宿主导入、超限尺寸、非法坐标、越界偏移和伪造结果行数均被拒绝。无限循环耗尽 fuel，超限内存声明失败。本机生成的模块为 240 字节，SHA-256 为 `dd290b80686c92514e789565031b88517c28f4370af4978f9b471b3f8ea1a4da`。更换编译器或参数后原始字节可能变化。

### 2026 年 12 月 12 日本地生成实测

使用已安装模型并关闭云功能的专用回环 Ollama 实例，将下方端口改为实例端口。可选的[测试驱动](../tests/author-local.mjs)加载和卸载模型，预填空的思考段并请求 JSON。它转发两个角色的消息，不传预期答案。CI 只运行离线用例。

~~~sh
cd GameServer
cargo build --locked --features model-http
node --test tests/generation.test.mjs
node tests/author-local.mjs 11434
~~~

Apple M4 Pro 配备 64 GB 内存，Ollama 0.40.17 运行 `qwq:32b`，清单摘要为 `009cb3f08d74437380f3b84194c1bd34f1cc3d95a2bb87241d89387fc22a9ddf`。十份固定说明每轮各请求一次，超时 10 秒，输出限 160 个词元，上下文为 2048 个词元，种子为 42，温度为 0。模型耗时为各请求向上取整至毫秒之和，排除首次加载和工程检查。

| 轮次 | 通过 | 输入词元 | 输出词元 | 模型毫秒数 | 失败编号 |
| --- | --- | --- | --- | --- | --- |
| 1 | 9/10 | 2750 | 295 | 33720 | 10 |
| 2 | 6/10 | 2860 | 246 | 29294 | 5, 7, 9, 10 |
| 3 | 10/10 | 2990 | 294 | 34098 | — |

首轮第 10 题擅自选择了求胜策略。第一次调整要求仅在指定时填写可选项，四次输出因结构不符被拒。第二次调整明确各字段及默认值，原十题全部通过。最终指令见 [model.rs](../src/model.rs)，预期答案未变。末轮覆盖三种抢答配置、一款运球和六种接力变体。三轮复用了同一开发集，仍需人工独立核对玩法原意。

完整运球对照采用方向 (1, −1) 和 (1, 1)。每步 50 毫秒，48 步的 WASM 坐标与三个 TypeScript 视图逐步一致，2400 毫秒到达 x = 868。测试另用固定预期核对 TypeScript 事件、阶段和赢家。WASM 输入含换行 673 字节，输出 482 字节。九个样本的中位数分别为 TypeScript 内核 0.0159 毫秒、Wasmtime 完整命令行 10.7396 毫秒，后者包含进程启动、传输、散列和编译。计时范围不同，无法推断加速比。

EGS 采用 [Apache-2.0](../../LICENSE)。[计算示例锁文件](../compute/Cargo.lock)固定 Wasmtime 51.0.1（Apache-2.0 WITH LLVM-exception）、anyhow 1.0.105、sha2 0.10.9 和 serde_json 1.0.157（后三项为 MIT OR Apache-2.0）。服务端使用可选的 reqwest 0.12.28、serde 1.0.230 和 serde_json 1.0.157（MIT OR Apache-2.0），以及 Tokio 1.54.2 和 Axum 0.8.9（MIT）。分发编译产物前请检查完整的锁文件与上游声明。
