# 在 Egret Wing 中联调 EGS 多人游戏

[English](README.md) | 简体中文 · [Egret Game Server](../README.zh-CN.md)

这个适配器使用仓库中的 [Wing 实时舞台](../../Wing/server/play-preview.mjs)，支持多人联机试玩。默认抢答模板有两名玩家、两名服务端机器人和一名观众。每个视角独立建立 WebSocket 连接，只收到本席位可见的数据。切换视角时，其他会话保持连接。适配器复用 Wing 的预览服务和体检记录，从终端运行 `node GameServer/wing/egs-wing.mjs --project <副本目录> preview`，也可启用[可选的 Wing MCP 工具](../docs/agent-workflow.zh-CN.md)并调用 `wing_egs_preview`。[试玩八人外部示例《星桥》](#在-wing-试玩八人外部示例星桥)。桌面菜单保持不变。

## 在工程副本中试玩

从仓库根目录运行。准备 Node 26.7.0、pnpm 11.25.0、npm 和 [EGS 构建环境](../README.zh-CN.md)。以下示例使用 POSIX shell。Windows 上将 `EGS_BIN` 设为编译得到的 `egs.exe` 路径。也可以通过 `--egs <binary>` 指定程序，或将 `egs` 加入 `PATH`。

~~~sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
npm ci --ignore-scripts --prefix Wing
cargo build --locked --manifest-path GameServer/Cargo.toml --target-dir work/cargo-target
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
workdir="$(mktemp -d)"
adapter=GameServer/wing/egs-wing.mjs
node "$adapter" new "$workdir/quiz" --template buzzer
node "$adapter" --project "$workdir/quiz" preview --check --record-dir "$workdir/records"
~~~

在两分钟内用本机浏览器打开返回的 `url`，点击**打开联机舞台**。等两名玩家都连上后，由 1 号玩家开始游戏。按空格或点按**抢答**，再选 A 到 D 的答案。先达到目标分数者获胜。体验第二款游戏时，换用新目录和 `--template dribble`。按住方向键或 WASD，把球送到金色旗帜下。两人的方向输入会合并。

**请勿分享启动页地址。** CLI 和 MCP 只返回不含票据的一次性本机链接。点击按钮后，浏览器使用短期邀请打开舞台，各页面会移除自己的地址片段。需要新链接时请重新启动预览。公开报告中不要出现启动 JSON、原始录制文件和私人路径。按 Ctrl+C 可停止本地服务。外部启动器可传入 `--stdio`，通过关闭标准输入停止服务。预览使用内存宿主和新票据，不继承部署密钥和数据库设置。

## 建项前检查模型配置

使用上面配置的可信 EGS 程序。以下命令只读取本机配置，无需打开工程，也不会请求模型服务。

~~~sh
node "$adapter" capabilities
node "$adapter" capabilities --template quest
~~~

在已配置的 Wing stdio 会话中，用 `{}` 或 `{"template":"quest"}` 调用 `wing_egs_capabilities`。注册仍需指定 `EGS_BIN` 和私有工作目录 `EGS_WORKSPACE`，目录可以为空。工具只接受可选的 `template` 参数，可选值为 `buzzer`、`dribble`、`firefly` 和 `quest`。省略时可查看两个角色的配置，不限定模板。

- `modelHttp` 表示程序是否包含模型 HTTP 客户端。对 `author` 和 `bot` 两个角色，用 `supported` 查看模板支持情况，用 `configured` 查看是否已提供端点和模型变量，再看 `status` 与 `next` 给出的本地结果和下一步建议。`featureMissing`、`unconfigured`、`invalid` 分别表示缺少编译特性、未配置和配置无效。`ready` 表示本地检查通过，服务可用性仍待验证。
- Quest 的 `author` 对应必须联网的 `--brief`，其他模板对应 `--description` 的模型选型。`description` 表示后续提交的描述会在本地解析（`offline`）、发送给已配置的创作模型（`online`）或因配置受阻（`blocked`）。要离线建项，可使用 `--template` 或 Quest 本地 `--design`。
- 只有原生抢答宿主支持模型玩家。**Wing 试玩和联机体检均不传入模型配置。** 即使 `bot.status` 为 `ready`，试玩仍使用规则机器人。

Wing 不接受探测参数。只有显式执行[原生 CLI 探测](../docs/compute-and-models.zh-CN.md)才会发送固定内容的请求，可能产生费用，并可返回 `available` 或 `unavailable`。凭据只放在可信进程的环境中。Wing 只返回约定字段和已知状态码。遇到 `EGS_CAPABILITIES_UNAVAILABLE` 时，检查可执行文件及其版本是否支持该命令。`EGS_CAPABILITIES_INVALID` 表示返回内容不符合约定。旧命令无需先执行此检查。

## 试玩 12 人抢答或分队赛

按 Ctrl+C 停止上一个预览。沿用前面的终端变量，创建两个独立的工程副本。

~~~sh
node GameServer/wing/egs-wing.mjs new "$workdir/party" --template buzzer --players 12 --min-players 10
node GameServer/wing/egs-wing.mjs new "$workdir/teams" --template buzzer --players 10 --teams 2
node "$adapter" --project "$workdir/party" preview --check
~~~

- 抢答模板可用 `--players` 开放 2 到 16 个玩家席位。省略此参数时，仍为两名玩家和两名服务端机器人。运球与《萤火接力》保留双人规则。
- `--min-players` 指定开局人数，最少 2 人，最多为席位总数，默认满员开局。第一个副本有 10 名玩家连上时，1 号玩家就可以开局。开局时，宿主安排机器人补齐空位。
- `--teams 2` 要求席位数为偶数且至少 4 人。奇数席位进入 A 队，偶数席位进入 B 队。队员得分之和先达到目标的队伍获胜。个人得分公开，作答选项仅本人可见。默认使用个人赛规则（`--teams 0`）。

Wing 先显示 1 号、2 号和观众视角，其余席位默认由无界面客户端入场，方便直接开局。用 1 号玩家开局，在**其他玩家视角**中选择 12 号，抢答后切到别的席位，再切回来作答。首次选中其他席位时才加载对应页面，隐藏的页面保持连接。点击 **1、2 号和观众** 返回初始视角。要试玩分队赛，停止预览后运行 `node "$adapter" --project "$workdir/teams" preview --check`。

使用 Wing MCP 时，`wing_egs_create` 直接接收 `playerCount`、`minPlayers` 和 `teamCount`，例如 `{"projectId":"party","template":"buzzer","playerCount":12,"minPlayers":10}`。要调整房间参数，向 `wing_egs_plan` 传入 `{"projectId":"party","patch":{"playerCount":10,"minPlayers":10,"teamCount":2}}`。调用 `wing_egs_fork` 时，在 `patch` 中平铺同样的字段，再提供方案返回的 `sourceId` 和未使用的 `newProjectId`。

## 读取本机集群容量快照

此可选诊断需要由运维人员在同一台电脑上运行 EGS 集群服务。将 `EGS_FLEET_PORT` 设为该服务的监听端口，并通过私密方式向受信任的 CLI 或 Wing stdio 进程提供 `EGS_ADMIN_KEY`。使用独立密钥，长度为 32–4096 个不含空格的可打印 ASCII 字符。不要在工程、命令参数、提示词或提交到仓库的 MCP 配置中写入密钥。只配置运维人员控制的本机端口。普通试玩无需设置这两个变量。

~~~sh
node GameServer/wing/egs-wing.mjs capacity --json
~~~

在已配置上述变量的 [stdio 会话](../docs/agent-workflow.zh-CN.md)中，使用 `{"projectId":"quiz","includeCapacity":true}` 调用 `wing_egs_inspect`。默认检查不会发出容量请求。Wing 仅连接预设的本机回环端口，不跟随重定向，不接收工具参数传入的密钥、地址或端口。命令行返回版本 1 的报告。工程检查将报告放在 `capacity` 字段中，并拒绝游戏类型不一致的结果。请另行将集群的 `buildHash` 与目标部署进行核对。

同时查看活跃房间数 `activeRooms`、连接数 `connections` 和预留房间数 `reservedRooms`。预留已占用容量。结合 `availableRooms`、`availableConnections` 和 `estimatedRooms` 估算按配置人数还能开多少间房。操作前检查各节点的 `ready`、`draining`、队列、拒绝次数 `rejected` 和规则失败次数 `ruleFailures`。旧报告可能缺少部分字段，缺失值按未知处理。持续吞吐能力需另做负载测试。

分配新 ID 前还要看集群的 `routeCapacity.remaining` 和目标节点的 `layoutCapacity.remaining`。即使可运行房间数大于零，内存布局表满时新 ID 仍会收到 HTTP 429。旧式房间与 PostgreSQL 没有此内存额度，旧版本未提供的字段表示未知。

将建议节点数 `recommendedNodes` 与目标节点数 `desiredNodes` 和上限 `maxNodes` 对照。以 `egs fleet --auto` 启动的集群会报告 `auto: true`，并可能在等待一段时间后自行扩缩容。例如，两个空闲节点仍在运行时，集群可能已建议缩减至一个节点。Wing 仅读取快照，体检评分保持不变。

| `reason` | 检查建议 |
| --- | --- |
| `capacity` 或 `workers` | 集群建议增加节点。检查房间与连接余量，或规则进程负载。 |
| `spare` 或 `steady` | 集群建议减少节点或保持目标节点数。 |
| `limit` | 需求已触及配置上限。检查上限及主机资源。 |
| `unavailable` 或 `draining` | 调整目标前，检查未就绪节点和仍在等待房间结束的节点。 |

遇到 `EGS_CAPACITY_UNCONFIGURED` 时检查受信进程的环境变量。遇到 `EGS_CAPACITY_UNAVAILABLE` 时检查服务、端口、鉴权和运行中的节点。遇到 `EGS_CAPACITY_INVALID` 时核对集群响应版本和游戏类型。单个网关的报告不含集群汇总。

## 修改、比较与导出

1. 试玩时故意答错一次，然后停止预览。宿主会在指定的录制目录下保存一份私有 `.egs` 文件。
2. 在副本的 `game.json` 中，将 `config.lockOnWrong` 从 `false` 改为 `true`。答错的玩家现在必须等到下一题才能再抢答。修改后重启预览。
3. 用实际录制文件运行 `node "$adapter" --project "$workdir/quiz" compare <recording.egs>`。发现差异时，命令以非零状态退出并指出首次出现视图或判定差异的序号。普通回放核对原规则身份和完整状态，比较模式用当前规则处理同一组输入。
4. 运行体检，使用新目录导出。最后两条命令直接调用 EGS 程序，可脱离 Wing 独立执行。

~~~sh
node "$adapter" --project "$workdir/quiz" check --record "$workdir/simulation.egs"
node "$adapter" --project "$workdir/quiz" build --output "$workdir/deploy"
"$EGS_BIN" --project "$workdir/quiz" build --output "$workdir/independent"
"$EGS_BIN" --project "$workdir/independent" replay "$workdir/simulation.egs"
~~~

`new` 还可以用 `--description <text>` 替代 `--template`，从已支持的模板中选择玩法和配置。需要接入可选创作服务时，先用 `--features model-http` 构建，再设置 `EGS_AUTHOR_URL`、`EGS_AUTHOR_MODEL` 和服务需要的 `EGS_AUTHOR_KEY`。配置后，玩法描述会发送给该服务。不要在描述中填写凭据。

`check` 与 `preview --check` 会模拟一局、回放同一局、检查部署包公开文件，并将每个玩家席位和一名观众接入新部署包，验证断线重连。`sessions` 摘要会核对新连接是否恢复原对局。体检还会拒绝嵌套投影中已知的私有字段名，核实观众没有可用动作。工程副本将结果保存在 `.wing/health.json`，仓库模板保持不变。公开文件检查核对八个浏览器文件的完整路径和 SHA-256，并扫描源码映射、票据格式及部分私有规则特征。自定义数据和玩法特有的泄漏风险需要另行复核。请通过 EGS 提供游戏服务，完整部署目录、规则和清单应保持私有。

## 在 Wing 试玩八人外部示例《星桥》

停止上一次预览。从仓库根目录运行以下命令，沿用前面的变量。[安装器](../examples/tiles/install.mjs)读取新建的八人冒险副本，写入另一个工程目录，保留原始模板。

~~~sh
node "$adapter" new "$workdir/seed" --template quest --players 8 --min-players 8
node GameServer/examples/tiles/install.mjs "$workdir/seed" "$workdir/tiles"
node "$adapter" --project "$workdir/tiles" preview --check --no-hold
~~~

1. 点击**打开联机舞台**，先看 p1、p2 和只读观众三个画面。传入 `--no-hold` 后，p3 到 p8 显示**未代持**，舞台提示本地还缺 6 席。由 p1 尝试开局，服务器会返回 `NEED_PLAYERS`，画面提示开局人数不足。观众不计入开局人数。
2. 在**其他玩家视角**中选择 8 号，p8 会显示**已切换至舞台**。点击 **1、2 号和观众** 返回三画面，隐藏的席位保持连接。依次打开 p3 到 p7，等每席连上后回到 p1 开局。舞台根据本机打开的视角和代持席位提示缺口，实际在线人数由服务器判断。
3. 按 Ctrl+C 停止。去掉 `--no-hold` 再次预览，p3 到 p8 默认显示**本地代持**。打开某个席位的视角时，该席位的代持客户端退出。`--check` 会先在独立房间内接入全部席位，体检结束后关闭该房间，再开始试玩。

使用 Wing MCP 时，将可信副本放在 `EGS_WORKSPACE` 下，启动时在 `EGS_PROJECTS` 登记目录名。先运行 `wing_egs_inspect` 和 `wing_egs_check`，再向 `wing_egs_preview` 传入 `{"projectId":"tiles","holdSeats":false}`。省略布尔字段时默认代持。在本机打开 `launchUrl`，用返回的 `sessionId` 调用 `wing_egs_stop` 停止。预览工具不能指定玩家或代发游戏命令。只在本机运行可信工程，外部规则不得接入共享宿主进程。

本例的 `inspect.turnActionV1` 声明用 `place` 替换 `choose`。Wing 根据 v1 限制和 `publicContract.actions` 核对动作名、字段名及整数范围，体检仅从当前出手席位的 `view.choices` 中选择一个合法值。例如格子 0 可选时，发送 `{"type":"place","payload":{"cell":0}}`。只有当前席位收到选项，轮到机器人时同样如此。座位、时序和权限由服务器确定。共 16 步，每人出手两次。标准冒险继续使用 `choose`。

## 创建回合制冒险

停止上一次预览。可使用内置冒险模板，也可直接传入 JSON 场景图。冒险支持 2 到 16 人，默认两人，按个人计分（`teamCount: 0`）。

~~~sh
node "$adapter" new "$workdir/quest" --template quest --players 5 --min-players 2
design='{"title":"Island","targetScore":7,"turnLimit":12,"energy":2,"palette":"ocean","strategy":"greedy","scenes":[{"name":"Port","moves":[{"label":"Sail","energy":-1,"points":2,"next":0},{"label":"Rest","energy":1,"points":1,"next":0}]}]}'
node "$adapter" new "$workdir/island" --design "$design" --players 3
node "$adapter" --project "$workdir/island" preview --check
~~~

由 1 号玩家开局，依次为各个玩家选择行动。轮到 3 号玩家时，在席位菜单中切换视角。只有当前玩家能收到可用选项。当 `view.actions` 包含 `choose` 时，从 `view.choices` 中选取一项，调用 `room.sendCommand('choose', { choice: option.choice })`。`label`、`points` 和 `energy` 分别表示行动名称、得分和体力变化。不可用的选项会被移除，余下选项保留原始编号。玩家只能看到自己的体力。观众收到的 `energy` 为 `null`，选项列表为空。

`--template`、`--description`、`--design` 和 `--brief` 至多选一项。本地设计最多 4096 个 UTF-8 字节。场景共 1 到 8 个，名称各异，从第 0 幕沿 `next` 必须能到达每一幕。每幕提供 2 到 4 个名称不同的行动，其中至少一个不消耗体力。也可以改用 `--brief '设计一条海岸邮路'` 生成冒险。这需要前述创作模型配置，简报（最多 2048 个 UTF-8 字节）将发送给该服务。所有输入都应避免填写凭据。

### 查看每席能行动几次

`--template quest` 新建的官方冒险默认设置 `config.fullRounds: true`，省略 `turnLimit`。上例的五席房间只需两人即可开局，全局共有 15 步。EGS 计算时计入机器人占用的玩家席位，排除观众。重连不会改变预算。有人先达到目标分数时，对局仍会提前结束。

使用 Wing MCP 时，向 `wing_egs_create` 传入 `template: "quest"`、`design` 对象或 `brief`，字段约束见 `tools/list`。在 `--design` 或 MCP 的 `design` 中，`fullRounds` 和 `turnLimit` 都可以省略，均不接受 `null`。命令行 `new` 和 MCP 的 `wing_egs_create`、`wing_egs_inspect`、`wing_egs_plan` 都在结果顶层返回 `turnBudget`。上例的值为 `{"mode":"automatic","turnLimit":15,"perSeat":[3,3,3,3,3]}`。数组从 p1 起按席位排列，表示对局走到上限时每席的行动次数。

| 模式 | 总步数如何确定 |
| --- | --- |
| `automatic` | 开启完整轮次并省略总步数时，EGS 从 12 步起，选取第一个能被席位数整除的总步数。 |
| `explicit` | 开启完整轮次并指定总步数时，数值须在 2 到 128 之间且能被席位数整除。出错时 EGS 保留原输入。 |
| `fixed` | 设置 `fullRounds: false` 可固定全局总步数，范围为 2 到 128，默认 12。部分席位可能没有行动机会。 |
| `legacy` | 旧工程缺少 `config.fullRounds` 时沿用原配置。检查不会改写文件。 |

只有请求通过结构校验且 EGS 已知席位数时，Wing MCP 才能提示最近的合法总步数。仅传 `{"turnLimit":129}` 的补丁超出 MCP 上限 128，Wing 在读取房间布局前就会返回 `EGS_INVALID_ARGUMENT`。12 席开启完整轮次时，输入 128 可通过 MCP 结构校验，EGS 会建议 120 步。用命令行创建 12 席冒险时，设计中填写 129 步也会得到 120 步的建议。

要在三席冒险中试玩八步短局，将 `{"fullRounds":false,"turnLimit":8,"targetScore":5}` 作为 `patch` 传给 `wing_egs_plan`，可看到 `perSeat: [3,3,2]`。目标得分范围为 1 到 100。将相同补丁和返回的 `sourceId` 传给 `wing_egs_fork` 创建副本。

对副本运行 `wing_egs_check`。它与 `check`、`preview --check` 一样，使用 `egs inspect` 读取部署包的预算，核对实际席位数和所有玩家、观众视图中的 `view.turnLimit`，包括玩家重连后的视图。旧工程未显式设置 `turnLimit` 时，体检以一号玩家视图中的总步数为准。如果自定义规则的默认值与检查预估不同，体检报告会省略 `turnBudget`。

用返回的 `recordingId` 调用 `wing_egs_compare`，用新的 `outputId` 调用 `wing_egs_export`。录制和设计文件应保密。

## 试玩《萤火接力》

停止抢答预览后，沿用前面的终端变量。每次试验都使用独立的工程目录。

~~~sh
node "$adapter" new "$workdir/relay" --template firefly
node "$adapter" --project "$workdir/relay" preview --check
~~~

两名玩家连上后，由 1 号玩家开局并先手。双方轮流在各自视角点按数量或按数字键。默认规则下，依次点亮 2、3、2 只，1 号玩家点亮第七只并获胜。观众可看棋盘，没有操作按钮。玩家断线后，机器人可以接管空出的席位。重连后按当前回合和允许的数量继续操作。

| 设置 | 默认值 | 规则 |
| --- | --- | --- |
| `length` | `7` | 萤火虫总数为 5 到 48 只。 |
| `maxStep` | `3` | 每回合上限可设为 2 到 4 只。每次至少点亮 1 只，且不超过剩余数量。 |
| `noRepeat` | `false` | 开启后，点亮数量不能与上一步相同，只剩一只时除外。 |
| `misere` | `false` | 开启后，点亮最后一只的玩家输。 |

### 根据描述生成变体

未配置创作服务时，以下示例使用本地预设，选择紫色场景，并让机器人寻找可以获胜的走法。启用创作服务后，描述会发送给该服务。请勿在描述中填写凭据。

~~~sh
node "$adapter" new "$workdir/violet" --description 'Firefly, 11 lights, 4 per turn, no repeats. Violet theme. Winning bot.'
node --test "$workdir/violet/rules/tests/generated.test.mjs"
node "$adapter" --project "$workdir/violet" check
~~~

`new` 和 `wing_egs_create` 都返回 `game` 和 `check`，这个模板还返回 `design` 和 `writes`。场景配色可选 `lagoon` 或 `violet`，接管策略可选 `highest`、`lowest` 或 `winning`。`writes` 列出副本中按设计定制的五个文件，其中包含生成的测试。

- `game.json` 和 `rules/firefly.ts` 分别设置游戏参数与规则默认值。
- `rules/agents/firefly.ts` 选择机器人策略，`play/board.mjs` 选择白鹭场景配色。
- `rules/tests/generated.test.mjs` 检查规则默认值、机器人和场景是否符合设计。

### 通过 Wing MCP 调整规则

在独立的 [Wing MCP 工作区](../docs/agent-workflow.zh-CN.md)中，用 `{"projectId":"relay","template":"firefly"}` 调用 `wing_egs_create`。需要自定义设计时，用 `description` 替换 `template`。调用 `wing_egs_inspect` 查看工程契约。以下 `tools/call` 参数仅模拟变更，原工程保持不变。

~~~json
{
  "name": "wing_egs_plan",
  "arguments": {
    "projectId": "relay",
    "patch": { "length": 5, "maxStep": 4, "noRepeat": true, "misere": true }
  }
}
~~~

向 `wing_egs_fork` 传入相同参数，加上方案返回的 `sourceId` 和未使用的 `newProjectId`，例如 `reverse-relay`。本玩法只能通过补丁调整表中的四项设置。配色和机器人策略在创建时选择。对新工程运行 `wing_egs_check` 和 `wing_egs_preview`。打开启动页后依次点亮 1、2、1、1 只。最后只剩一只，2 号玩家可以连续点亮同样的数量，但按反向规则判负。用预览返回的 `sessionId` 调用 `wing_egs_stop`，将停止后得到的 `recordingId` 和新工程 ID 传给 `wing_egs_compare`，核对这场比赛的录制。

## 业务登录后授权一个席位

`dev` 和 Wing 预览使用一小时有效的固定票据进行本机试玩，均不提供续票服务。接入业务登录时，在可信 TLS 入口后运行 `serve`。浏览器游戏、HTTPS 和 WSS 路由使用同一主机和端口。转发 WebSocket 升级请求时保留对外的 Host 请求头，EGS 会据此检查浏览器的 Origin。

| 调用方 | 请求 | 结果 |
| --- | --- | --- |
| 受信业务后端 | 认证玩家后选定房间和获准使用的席位。调用 `POST /v1/grants`，携带 `Authorization: Bearer <EGS_ADMIN_KEY>`，JSON 请求体只包含 `{"roomId":"quiz_1","seat":"p1"}` 这两个字段。 | 响应为 `{roomId, game, seat, grant, expiresAt}`。授权有效期一小时，限定当前游戏、房间和席位。通过已认证的通道只向该玩家返回本人的数据。 |
| 浏览器或原生客户端 | 每次建立连接前，通过 HTTPS 调用 `POST /v1/session`，携带 `Authorization: Bearer <grant>`，不附带请求体和查询参数。 | 将 `{roomId, game, seat, ticket, expiresAt}` 与当前授权核对。每次签发新票，有效期最多 120 秒，且不晚于授权到期时间。 |
| 客户端 SDK | 通过 WSS 连接 `/v1/socket`，加入帧中的凭据只用入场票据。 | EGS 在入场时验票并发送该席位的视图。已连接期间无需定时换票。 |

每次请求只发送一个 Authorization 头。两个接口均返回 `Cache-Control: no-store`。到期时间按服务端时钟计算，单位为 Unix 秒。房间 ID 长度为 1 到 64 个字符，只能包含 ASCII 字母、数字、下划线或连字符。玩家人数设为 N 时，席位可选 `p1` 到 `pN` 以及 `spectator`。默认可选 `p1`、`p2` 和 `spectator`。账号登录和席位分配由业务方负责。两个服务地址均取自可信配置。授权凭据仅保留在内存中，不写入 URL 或日志。独立的管理接口 `POST /v1/rooms` 返回房间的全部邀请，完整响应应留在后端。单席位授权无需先调用这个接口。

## 脱离 Wing 使用 SDK

[模块](../client/index.mjs)和[类型声明](../client/index.d.mts)随本地工程提供。在仓库中，Node 和打包工具通过公开入口 `@egret/engine` 使用引擎。浏览器从 EGS 的 `/client/engine.mjs` 获取打包好的白鹭引擎模块。下例所在文件与 `client/` 目录同级。传入白鹭作用域、业务后端返回的登录结果和同步绘制函数。将示例主机替换为可信主机。

~~~js
import { createGameClient, createGameTicketProvider, RoomEvent } from './client/index.mjs';

export async function attachGame(scope, login, draw) {
  const { roomId, game, seat, grant } = login;
  const getTicket = createGameTicketProvider({
    url: 'https://game.example.invalid/v1/session', roomId, game, seat, grant
  });
  const client = scope.use(createGameClient({ url: 'wss://game.example.invalid/v1/socket' }));
  const room = await client.joinRoom({ roomId, game, getTicket });
  const off = room.on(RoomEvent.CHANGE, event => {
    draw(event.payload.view);
  });
  draw(room.snapshot.view);
  return { room, off };
}
~~~

浏览器换票时不发送 Cookie 和来源页地址，拒绝重定向，并核对每次响应中的游戏名、房间和席位。自定义 `getTicket(signal)` 应返回以票据字符串兑现的 Promise，并响应取消信号。本机预览时，使用以 `/v1/socket` 结尾的回环 `ws:` 地址，通过 `client.joinRoom({ roomId, game, ticket })` 传入一张邀请。`ticket` 和 `getTicket` 必须二选一。[白鹭场景与 RSDK](../docs/agent-workflow.zh-CN.md)也遵循这一约定。

`joinRoom` 收到首份不可变快照后完成。读取首份快照，并订阅后续变化。`off()` 只取消这次监听，可重复调用。`GameRoom` 继承白鹭的 `EventDispatcher`。事件描述符 `RoomEvent.CHANGE`、`STATE_CHANGE`、`RECEIPT` 和 `ERROR` 分别传递快照、状态字符串、回执和 `EgretError`。监听器同步执行，支持 `priority`、`once` 和 `signal`。释放作用域时，客户端及其房间一并释放。未使用作用域时，应主动调用 `client.dispose()`。

按 `room.snapshot.view.actions` 启用控件。允许对应操作后，可调用 `room.sendCommand('start')`、`room.sendCommand('buzz')`、`room.sendCommand('answer', { choice: 0 })` 或 `room.sendCommand('move', { x: 1, y: 0 })`。抢答选项的下标从零开始。移动向量的每个分量可取 −1、0 或 1，松开时两轴都发零。在《萤火接力》中，只有 `actions` 包含 `light` 且 `view.choices` 包含 2 时，才可发送 `room.sendCommand('light', { count: 2 })`。`turn` 标明当前席位，`lit` 为已点亮的数量。观众只读。

## 暂停、恢复与重试

- **退到后台。** 调用 `room.pause()` 进入 `paused`，关闭连接、取消换票并停止自动重试。待确认命令会以带有 `commandId` 的 `ROOM_PAUSED` 错误结束。只有本客户端暂停，对局仍可继续。
- **回到前台。** 执行 `await room.resume()`，收到同一对局、同一席位的有效视图后再启用输入。并发调用共用一次恢复过程。恢复时若收到旧代次或同代次内更小的序号，会触发 `ROOM_STALE_SNAPSHOT`。新代次可从较早的序号恢复。手动断开和重连可用 `room.disconnect()` 和 `room.reconnect()`。暂停时调用 `reconnect()` 会触发 `ROOM_PAUSED`。
- **网络中断。** 连接中断、`ROOM_UNAVAILABLE`、请求失败或换票返回 408、429、5xx 时，按指数退避重试，间隔从 200 毫秒起，最长 2 秒。每次加入或恢复共用一个 `reconnectTimeoutMs` 总时限，默认 10 秒，含换票时间。每次尝试都会重新调用 `getTicket`，固定邀请模式则复用原票据。遇到 `ROOM_CONNECT_TIMEOUT` 时可提供手动重试入口。
- **访问被拒。** 授权过期、返回 401 或 403、会话数据无效都会触发 `INVALID_TICKET` 并停止重试。核对配置，通过已认证的业务后端重新取得授权后再加入。遇到 `SESSION_REPLACED` 表示另一条连接已接管该席位，由玩家决定是否取回控制权。
- **回执丢失。** 每条命令等待回执的时限为 `commandTimeoutMs`，默认 5 秒。超时或中断时结果可能未知。保留错误中的 `commandId`，等原房间就绪且操作仍有必要时，再调用 `room.retryCommand(commandId)` 重发原始字节。客户端最多保留 32 条未确认命令，直到收到回执、超出容量被淘汰或房间释放。客户端不会自动重发。`accepted: false` 表示服务端已明确拒绝该命令。

## 协议 v1

| 方向 | 字段与行为 |
| --- | --- |
| 加入 | 首个文本帧包含 `version: 1`、`type: 'join'`、`roomId`、`game` 和 `ticket`。宿主分配席位。 |
| 视图 | `type: 'view'` 提供 `roomId`、`matchId`、`game`、`seat`、`epoch`、`seq`、`serverNowMs`、`connectionId` 和该席位可见的 `view`。每条通过认证的连接会获得新的命令 ID 前缀。前缀不授予席位访问权。倒计时按发送时的服务端当前时间计算，重连时也一样。客户端丢弃旧任期和过时帧。 |
| 命令 | SDK 在动作 `type`、`payload` 之外补入 `roomId`、`matchId`、`commandId`、`epoch` 和 `turnOrTick`。自定义命令 ID 长度为 1 到 64 个字符，只能包含 ASCII 字母、数字、下划线或连字符。每个新意图使用新 ID。 |
| 结果 | `type: 'receipt'` 携带 `commandId`、`accepted`、`seq` 和 `epoch`，拒绝时附带错误码。连接错误使用 `type: 'error'` 和 `error`。 |

所有帧均携带 `version: 1`。计数器 `seq`、`epoch` 和 `turnOrTick` 使用十进制字符串。客户端按 UTF-8 字节限制 JSON 大小，发送上限为 16 KiB，接收上限为 64 KiB。

## 验收

按照前文完成 SDK 和 EGS 构建。运行测试前，将 `EGS_BROWSER` 设为本机 Chromium 系浏览器的可执行文件路径，以包含 MCP 浏览器检查。要保留截图，可将 `EGS_EVIDENCE` 指向已有私有目录。浏览器测试使用无头实例，退出时关闭测试会话。

~~~sh
node --test GameServer/tests/session.test.mjs GameServer/client/tests/*.test.mjs GameServer/play/tests/*.test.mjs GameServer/wing/tests/*.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023 GameServer/client/tests/public-api.mts
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023,DOM GameServer/client/tests/browser-types.mts GameServer/client/tests/scene-api.mts GameServer/client/tests/native-api.mts
node --test --test-concurrency=1 GameServer/tests/browser.mjs GameServer/wing/tests/browser.mjs GameServer/client/tests/scene-browser.mjs
~~~

单独验证八人试玩时，可依次运行适配器回归、普通冒险的两种代持模式，以及《星桥》从浏览器试玩到独立构建的验收。

~~~sh
node --test --test-concurrency=1 --test-name-pattern 'v1 identifiers|external eight-seat|Wing CLI --no-hold|leave extra seats|headless seats|without holders' GameServer/wing/tests/check.test.mjs GameServer/wing/tests/cli.test.mjs GameServer/wing/tests/mcp.test.mjs GameServer/wing/tests/multi-stage.test.mjs
node --test --test-name-pattern 'Wing shows eight Quest' GameServer/wing/tests/browser.mjs
node --test --test-name-pattern 'eight-seat placement game' GameServer/wing/tests/browser.mjs
~~~

Node 测试覆盖传输、操作控件、副本隔离、回放分歧、公开文件拒绝和真实本地服务。浏览器测试通过本地服务验证四个模板，检查三块白鹭画布、重连和视角切换。12 人抢答测试检查 12 号玩家在抢答后切走、返回作答，核对观众无法看到该玩家的选择。三人冒险检查前面的选项不可用时，后续行动能否保留原始编号。《萤火接力》还在 Chromium 中测试键盘与触控输入，并回放通过 Wing MCP 预览录制的反向对局。设备性能与正式部署仍需单独验证。
