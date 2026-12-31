# EGS 源码套件与升级

[English](README.md) | 简体中文 · [EGS](../README.zh-CN.md) · [外部验收](study.zh-CN.md) · [0.4 存储迁移](../docs/stability.zh-CN.md)

0.8.5 源码套件包含 Rust CLI、可编辑游戏、锁定版本的白鹭 2D 浏览器模块、运行时源码、许可文件和部署示例。Wing、RSDK、生成工程编译检查和可选浏览器测试使用完整仓库。请勿将本地压缩包、构建产物、邀请、试用数据和录制文件放入 Git 或 CI 附件。

## 安装 0.8.5

同一桌号可连续开局，旧场次授权失效，服务端裁判无需占用玩家席位。节点池可跨主机分配新房间，运维控制台可查看集群余量，客户端可通过预设的备用入口重连。 [连续开局示例](../examples/table-rotation/README.zh-CN.md) · [部署与恢复](../deploy/README.zh-CN.md) · [共享地图](../docs/world.zh-CN.md)

EGS 0.8.5 的 npm 和 GitHub Packages 客户端都固定依赖 `@egret/engine@7.7.0`。新工程使用同版 2D 模块。游戏和客户端共用一份 7.7.0 引擎，无需为 EGS 设置 `overrides`。请先核对[发行版本](https://github.com/cnedwin/Egret_rebuild/releases)和所选渠道中的包。安装客户端需要访问公共 npm。

新工程的 `client/engine.mjs` 使用 Studio 预设，不含可选的 `@egret/engine/display` 和 `@egret/engine/preparation`。npm 工程如需这些功能，请从游戏和客户端共用的 `@egret/engine@7.7.0` 显式导入相应入口，避免加载第二份引擎。

Wing 1.9.0 模板使用引擎 7.6.0，配套 [EGS 0.8.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.4) 和 [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1)。引擎 7.5.0 工程请保留 [EGS 0.8.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.3) 和 RSDK 1.3.0。引擎 7.4.0 工程请保留 [EGS 0.8.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.2) 和 RSDK 1.2.1。引擎 7.3.2 配套 [EGS 0.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.1) 和 RSDK 1.2.0。引擎 7.3.1 配套 [EGS 0.8.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.0)。

**暂时保留 0.8.4 客户端时。** 已发布的 0.8.4 客户端依赖引擎 7.6.0。如果游戏已升级到 7.7.0，请在安装前将以下设置写入工程的 `package.json`。使用 GitHub Packages 时，把两处包名改为 `@cnedwin/egret-egs-client`。

~~~json
{
  "dependencies": {
    "@egret/egs-client": "0.8.4",
    "@egret/engine": "7.7.0"
  },
  "overrides": {
    "@egret/egs-client": { "@egret/engine": "$@egret/engine" }
  }
}
~~~

运行 `npm ls @egret/engine` 应只看到 7.7.0。升级到 0.8.5 客户端时，删除上面为旧客户端添加的覆盖项，保留其他依赖设置。

用引擎 7.7.0 构建移动应用时，请使用 [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1)。RSDK 1.3.1 要求引擎 7.6.0，RSDK 1.3.0 要求 7.5.0。

Wing 1.9.0 的 Windows 完整安装包内置 EGS 0.8.4，Wing 1.8.1 内置 0.8.3。应用内更新保留原有宿主。要在 Wing 中测试 0.8.5，请把 `EGS_BIN` 设为 0.8.5 可执行文件的绝对路径，把 `EGS_PROJECT` 设为含 `game.json` 的同版工程目录的绝对路径。Wing 1.5.1 用户请在独立终端运行 CLI。

从同一渠道安装 CLI 和客户端。Rust 宿主和 CLI 使用 Node.js 26.7.0。第一次执行需要服务端的命令时，CLI 会用 Rust 1.100.0、Cargo 和本机链接器编译锁定版本的源码。需能访问依赖仓库，或提前备好 Cargo 缓存。用户缓存按系统、架构与源提交区分，只保留生成的可执行文件。Windows 首次编译改用较短的临时路径，保留原有的可执行文件缓存布局。查看版本无需 Cargo。仅连接已有服务的游戏可以单独安装客户端。

建项前运行 `egs capabilities`。设置 `EGS_NPM_MODEL_HTTP=1` 选用模型网络客户端，同一系统、架构和源码版本会单独缓存这一构建。取消设置或改为 `0` 可恢复使用原离线缓存。查看 `--version` 无法确认编译特性。参见[配置与显式探测](../docs/compute-and-models.zh-CN.md)。

- **发行归档。** 将七个附件下载到空目录，核对 `egs-release.json` 的本地 SHA-256 与 GitHub 记录，并对照标签确认 `sourceCommit`。运行 `shasum -a 256 -c SHA256SUMS`。在新工程中用 `egret-egs-0.8.5.tgz` 和 `egret-egs-client-0.8.5.tgz` 的路径替换下方安装命令里的两个包名。EGS 0.8.5 客户端固定依赖 `@egret/engine` 7.7.0。其他构建请查看客户端 `package.json` 中的 `dependencies["@egret/engine"]`。若需要直接用源码构建，可将 `egret-egs-0.8.5-source.tar.gz` 解压到空目录，按下文的 Cargo 步骤编译。清单中的 `engine.sourceCommit` 是引擎提交，`engine.moduleSha256` 用于核对新工程的 `client/engine.mjs`。
- **npm。** 两个包都可用后，在空目录中执行以下命令。预期版本为 0.8.5，团队获胜两局，两个导出值均为函数，最后一行输出 `true`。
- **GitHub Packages。** 使用有权读取包的账户，只将 `@cnedwin` 映射到 `https://npm.pkg.github.com`。改用 `@cnedwin/egret-egs@0.8.5` 和 `@cnedwin/egret-egs-client@0.8.5`，同步调整导入路径。凭据放在工程外。

~~~sh
npm init -y
npm install --ignore-scripts --save-exact @egret/egs@0.8.5 @egret/egs-client@0.8.5
npm ls @egret/engine
./node_modules/.bin/egs --version
./node_modules/.bin/egs new sample --template dribble
./node_modules/.bin/egs --project sample test --games 2
node --input-type=module -e 'import { createGameClient } from "@egret/egs-client"; import { createAppleGameCloud } from "@egret/egs-client/cloud-native"; console.log(typeof createGameClient, typeof createAppleGameCloud)'
node --input-type=module -e 'import { openWorld, openChat, maintainWorld } from "@egret/egs-client/world"; import { joinWorldMedia } from "@egret/egs-client/agora"; console.log([openWorld, openChat, maintainWorld, joinWorldMedia].every(fn => typeof fn === "function"))'
~~~

安装完成后，在同一目录中运行包内的八人示例。命令将创建两个新目录和一份私有录像，复跑时请换用新路径。 示例采用公共 npm 路径。使用 GitHub Packages 时，将下面的示例安装命令改为 `node node_modules/@cnedwin/egret-egs/source/GameServer/examples/tiles/install.mjs seed table`，其余命令不变。

~~~sh
./node_modules/.bin/egs new seed --template quest --players 8 --min-players 8
node node_modules/@egret/egs/source/GameServer/examples/tiles/install.mjs seed table
./node_modules/.bin/egs --project table inspect
node --test table/rules/tests/rules.test.mjs
./node_modules/.bin/egs --project table test --games 1 --record solo.egs
./node_modules/.bin/egs --project table replay solo.egs
~~~

房间接口从客户端根入口导入，白鹭场景使用 `/scene`，玩家服务使用 `/cloud`，RSDK 网络适配使用 `/native` 或 `/cloud-native`。独立 Android 和 iOS 套件请将客户端文件放入游戏工程，按[原生接入说明](../docs/agent-workflow.zh-CN.md#使用-rsdk-网络层)使用相对路径导入。Wing 和原生工程接入见[客户端指南](../docs/agent-workflow.zh-CN.md)。

## 可选的 Apple 服务

RSDK 工程按需启用 Apple 登录或 StoreKit 能力。客户端从 `/cloud-native` 入口导入 `createAppleGameCloud`，使用现有网络适配器。只有示例大厅需要单独构建可选功能。在解压后的源码套件根目录运行以下命令。

~~~sh
cargo build --locked --manifest-path GameServer/Cargo.toml --features apple-services --example lobby
~~~

按照[大厅配置指南](../examples/lobby/README.zh-CN.md)设置玩家绑定、应用标识和密钥。StoreKit 需要 PostgreSQL。将沙盒订单和生产订单分别存入独立命名空间。更改共享大厅的 Apple 登录配置前，请先排空所有副本并统一迁移。安装客户端不会启用支付。

## 从 0.8.0 至 0.8.4 升级

仅升级客户端时，可以继续使用 0.8.4 服务端。协议仍为 1，数据库结构不变。部署清单会核对 EGS 的精确版本。若升级服务端，请用 0.8.5 将可编辑工程重新构建到新目录，保留原有部署和清单。先让新开房间使用新版，已有房间及重连仍由原进程处理。如需回退，请停止在新版上开房，待对局结束后切回原入口。

重新构建会保留工程的 `client/` 文件。请用 0.8.5 在新目录创建同模板工程，逐个比对文件，保留本地修改。从 0.8.4 升级时，手动合入 `GameClient.mjs` 的重连修复。若原客户端为 0.8.3 或更早版本，请一起更新 `GameClient.mjs`、`scene.mjs` 和 `scene.d.mts`，新版场景脚本需要新版客户端提供的函数。升级到引擎 7.7.0 时一并更新 `engine.mjs`。

自定义连接在处理断线或协议错误时，可能在旧连接的 `close()` 返回前就已恢复房间并收到新连接的首帧。0.8.5 会保留这条已就绪的新连接，避免旧连接的清理逻辑把房间标记为断开或再次发起重连。

退出房间、加入失败或绘制出错时，场景会释放该房间的专用客户端。首帧处理期间关闭房间，入房或重连会以 `ROOM_DISPOSED` 结束。若重连时暂停房间，`resume()` 会报告 `ROOM_PAUSED`。若交接时房间没有就绪的连接，或重连尝试被另一条连接取代，请处理 `ROOM_DISCONNECTED`。

如果游戏直接依赖 `@egret/engine`，请同时升级游戏引擎和客户端。运行 `npm ls @egret/engine @egret/runtime @egret/contracts`，确认游戏和客户端共用 7.7.0。混用 7.6.0 和 7.7.0 时，向 `joinGameRoom` 传入场景或 `Scope` 可能报 `TS2345` 或 `TS2322`，事件的 `instanceof` 检查也可能失败。

## 从 0.7.x 升级

协议仍为第 1 版。先备份数据库，将可编辑工程构建到新目录。新房间逐步切换，旧局及其重连继续使用原进程、密钥和数据库，排空前不要停服。回滚时先停止在 0.8.5 上开新房，待对局结束后再恢复原入口。

本地开发仍可使用 `egs dev`，无需安装 Linux 或数据库。单机内存模式可使用[房间代次](../docs/table-generations.zh-CN.md)。跨主机请使用专用 PostgreSQL 数据库和加密私网，按[部署指南](../deploy/README.zh-CN.md)为各主机准备相同的游戏构建与签名密钥、各自的管理密钥。Linux 离线包由源码套件另行构建。

默认保持自定义规则隔离。仅为审查过的无状态规则启用共享进程池。四席回合制模式需显式启用。准入上限仅用于保护服务，独立服务器上的持续容量仍待验收。 参阅[测试口径](../docs/density.zh-CN.md)。

## 从 0.6.x、0.5.x 或 0.4 升级

**从 [0.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.6.0) 升级。** 房间接口不变。`egs world` 和 `egs chat` 独立启动。先阅读[地图部署指南](../docs/world.zh-CN.md)，再按需启用世界持久化。声网 Web SDK 由游戏提供，签发凭据与投递战果的模块只在可信后端运行。

**从 [0.5.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.5.1) 升级。** 旧 Quest 工程不加标记即可保留原步数。使用 `turnActionV1` 时，请配套使用 0.8.5 的宿主、规则和 Wing 适配器。旧大厅没有 `getRoomDetails` 对应路由。客户端收到 `CLOUD_NOT_FOUND` 时保留当前会话，先核对大厅版本，避免重复写入。通过代理接入浏览器前检查[实时大厅的来源策略](../docs/live-lobby.zh-CN.md)。

用 0.8.5 从可编辑工程重新构建到新目录。部署清单记录了 EGS 版本，直接加载 0.7.x、0.6.x、0.5.x 或 0.4 的部署目录会导致校验失败。保留原清单和旧服务，直至已有房间结束。原房间表结构保持兼容，跨主机功能会建立额外的表。共享大厅默认沿用原签名，所有副本应使用一致的[容量配置](../docs/live-lobby.zh-CN.md)。变更共享限额前先安排迁移。

- **数据库会话。** 设置了 `EGS_DATABASE_URL` 的节点最多保持六个 PostgreSQL 会话，此前为四个：房间执行器四个，准入一个，节点维护一个。节点池路由器使用一个准入会话，`egs export-replay` 使用自己的会话。按使用该数据库的全部节点（无论版本）计算会话数，规划 `max_connections`。[部署指南](../deploy/README.zh-CN.md)说明了这些会话和首次启动时的表结构安装。
- **规则。** 0.4.3 及更早版本创建的工程保留原有的 `worker.mjs`。其中未修改的内置规则仍共享规则进程池，规则抛出异常时房间仍会挂起。若要让这类玩家命令得到 `RULES_FAILED` 拒绝回执，请将 0.8.5 源码中的 `GameServer/worker.mjs` 复制到可编辑工程并重新构建。规则哈希和构建哈希随之改变，用原部署包开始的房间须由原部署包完成。详见[稳定性说明](../docs/stability.zh-CN.md)。
- **客户端。** 0.4 客户端无需修改即可继续使用。通信协议不变，`RULES_FAILED` 作为普通拒绝回执送达。每个玩家席位最多同时有八条命令等待回执，房间内全部观众共用十六条。超出后服务端暂停读取该连接，直到先前的命令得到回执。两个版本互认对方签发的凭据，详见下文的兼容性与部署说明。
- **容量报告。** `connections` 现在只统计已准入的连接。凭据验证通过前，连接在该统计之外等待，最长两秒；等待预算为每个节点 64 个，节点池路由器按每个允许的节点 64 个计算。

使用 `egs fleet` 在同一台机器上启动游戏进程。用 `egs capacity --json` 查看余量，用 `egs scale --nodes 2 --json` 调整进程数。启动前请阅读[本机节点池](../deploy/README.zh-CN.md)，分别设置游戏和管理密钥。按需求扩缩可用 `--auto`，受支持的 Linux 主机可用 `--adaptive` 增加资源检查。

## 预演、发布与恢复

在干净的仓库中核对两个 Cargo 文件的版本，运行[服务端测试](../../.github/workflows/game-server.yml)，按正式流程预演。

~~~sh
out="$(mktemp -d)/release"
node GameServer/release/pack.mjs --version 0.8.5 --out "$out"
(cd "$out" && shasum -a 256 -c SHA256SUMS)
node tools/publish-registry.mjs --product egs --release "$out" --dry-run
~~~

1. 在完整仓库中安装 Wing 的锁定依赖。下载正式引擎的 `release.json`、`egret-browser.zip` 和 `egret-contracts`、`egret-runtime`、`egret-engine` 三个同版 GitHub 归档。运行 `node GameServer/release/verify-studio.mjs <下载目录>`，验证五个附件，再用其中三个包重建 Studio 模块，与 `GameServer/vendor/egret2d.mjs` 逐字节比对。打包工具会核对模块版本和摘要，标签工作流还会核对引擎源提交与正式发行附件并再次重建模块。PR 和主线检查通过后，给审查过的主线提交打上 `egs-v0.8.5` 标签。[发布工作流](../../.github/workflows/egs-release.yml)从已提交的文件构建，在新目录分别测试两套包并验证源码构建。只有标签能触发 GitHub 附件和 GitHub Packages 发布。后者会核对包名、版本、所属仓库和完整性，另需确认可见性。
2. 下载发行版并校验全部七个附件。核对两个包各自的 npm 可信发布者配置，仓库为 `cnedwin/Egret_rebuild`，工作流为 `npm-publish.yml`，环境为 `npm`，允许发布与管理 dist-tag。
3. 从 main 运行 [npm 工作流](../../.github/workflows/npm-publish.yml)，传入 `tag`、完整的 `source_commit` 和 GitHub 附件 `egs-release.json` 摘要的 64 个十六进制字符 `manifest_sha256`。新版本保持 `tags_only=false`，由 GitHub Actions 使用 OIDC 发布。仅在两包均已发布且字节匹配时选择 `tags_only=true`。工作流核验归档，按包名安装并运行示例，再同步 `next`。运行 `node tools/check-npm-next.mjs --plan egs-v0.8.5` 核对两个包。完成全新安装后，执行 `npm audit signatures` 并核对两包的来源证明、工作流运行编号和归档摘要。
4. 中断后逐项对比已发布的摘要，按原标签重跑失败任务，保留内容一致的包。若字节不同、发行附件不全或已有更新的正式版，请停止并调查，再决定是否递增补丁版本。已发布的标签不得移动。私下归档提交、附件摘要、注册表完整性和测试结果。

## 从指定提交构建

在可信工作区准备 Git、tar、Node.js 26.7.0、Rust 1.100.0、Cargo 和本机链接器。以下 POSIX 命令从仓库根目录执行。[套件工具](kit.mjs)打包 HEAD 中已提交的文件，拒绝链接和意外文件类型，逐个比对解压后的字节与 Git 对象，不覆盖已有压缩包。请通过可信渠道提供提交号和压缩包摘要。与文件同源且未经验证的摘要不能证明来源。

~~~sh
set -eu
STUDY="$(mktemp -d)"
export STUDY
node GameServer/release/kit.mjs "$STUDY/source.tar.gz" > "$STUDY/kit.json"
node -e 'const f=require("node:fs"), d=process.env.STUDY, k=JSON.parse(f.readFileSync(d+"/kit.json")); require("node:assert/strict").equal(require("node:crypto").createHash("sha256").update(f.readFileSync(d+"/source.tar.gz")).digest("hex"), k.sha256)'
mkdir "$STUDY/clean"
tar -xzf "$STUDY/source.tar.gz" -C "$STUDY/clean"
~~~

每次使用新目录。若使用下载的套件，解压前先核对可信提交号和摘要。本地直接构建 CLI 即可使用。仅在本机缓存已备齐时使用 Cargo 的 `--offline` 选项。以下路径要求未设置 `CARGO_TARGET_DIR`。

~~~sh
unset EGS_SECRET EGS_ADMIN_KEY EGS_DATABASE_URL EGS_BOT_URL EGS_BOT_SEAT EGS_AUTHOR_URL
cd "$STUDY/clean"
cargo build --release --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$PWD/work/cargo-target/release/egs"
"$EGS_BIN" --version
node --test GameServer/rules/tests/*.test.mjs GameServer/tests/agent.test.mjs GameServer/tests/fork.test.mjs GameServer/tests/project.test.mjs GameServer/tests/network.test.mjs
lab="$STUDY"
"$EGS_BIN" new "$lab/quiz" --template buzzer
"$EGS_BIN" --project "$lab/quiz" dev --port 0 --record-dir "$lab/replays"
~~~

分别在两个标签页打开玩家专用地址。打完一局后关闭两个标签页，用 Ctrl+C 停止服务。按[修改与回放说明](../README.zh-CN.md)改动规则，按[试用流程](study.zh-CN.md)记录上手情况。自动化耗时与人工上手计时分别记录。

## 兼容性与部署

| 范围 | 升级前核对 |
| --- | --- |
| 工程与部署包 | 保留第 1 版游戏配置与完整私有清单。每个版本使用新输出目录。原始源码、可执行文件、规则、种子和摘要一同保留。 |
| 会话 | 使用第 1 版协议和随版本提供的 SDK。密钥更换后放弃旧凭据并重新认证。保留现有房间所用的旧版本。 |
| 持久化 | 本地演练使用 PostgreSQL 16.16。比对[数据库结构](../storage/schema.sql)，在可丢弃副本上演练备份和恢复。当前版本不会自动降级不兼容的数据库结构。 |
| 运行时 | 默认 TypeScript 规则需要 Node。模型 HTTP、WASM、大厅和扩展均为可选项。入场状态默认保存在单个进程中，请另测[共享大厅](../docs/live-lobby.zh-CN.md)。 |

1. 在目标工程中执行 `egs inspect`、`egs test --games 2` 和 `egs build --output <new-directory>`。录制文件私下保存。先用原版本回放，再对比改动副本。
2. 按[部署说明](../deploy/README.zh-CN.md)在单独端点运行候选版本。检查 `/healthz` 后，用临时房间验证操作、重连和结算。仅将新房间 ID 路由到候选版本。
3. 回退时将新房间切回旧版本。两套服务均保留至各自房间结束。用原始规则和种子恢复已有房间。分别核对[房间恢复](../deploy/verification.zh-CN.md)和[数据库提升](../deploy/postgres-failover.zh-CN.md)，对投递状态不明的外部任务按稳定业务键进行核对。

配置了房型的主机签发的授权和票据在签名前写明房型，例如 `p2.<expiry>.<nonce>.l4-2-0.<signature>`，并在读取存储之前校验这些凭据。客户端将凭据视为不透明字符串。0.4.3 节点忽略这个附加字段，因此升级和回退期间两个版本互认对方签发的凭据。没有该字段的 0.4.3 凭据先按主机房型校验。未过期的这种格式凭据未通过该校验时（例如房间为其他房型，或凭据系伪造），再做一次不排队的存储读取；该读取无法开始或完成时请求得到 503，客户端随后重试。这类凭据在签发后一小时内过期。

## 源码审查与漏洞反馈

2026 年 12 月 12 日复核时，两份锁文件均与[依赖清单](../docs/dependencies.zh-CN.md)一致。281 个不同的注册表归档均与锁文件摘要匹配，均有许可声明。原创示例采用 Apache-2.0。保留 LICENSE、NOTICE 和第三方许可。套件不包含模型权重、编译后的 Rust 服务器、Node 可执行文件或数据库镜像。二进制分发需按目标单独审查。

请[私下报告漏洞](https://github.com/cnedwin/Egret_rebuild/security/advisories/new)，说明组件、提交号、平台、影响和最小脱敏复现步骤。公开问题中请勿附带凭据、用户数据或私有录制。普通改动请参阅[贡献说明](https://github.com/cnedwin/Egret_rebuild/blob/main/CONTRIBUTING.zh-CN.md)。
