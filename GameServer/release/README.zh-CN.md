# EGS 源码套件与升级

[English](README.md) | 简体中文 · [EGS](../README.zh-CN.md) · [外部验收](study.zh-CN.md) · [0.4 存储迁移](../docs/stability.zh-CN.md)

源码预览套件包含 Rust CLI、可编辑游戏、锁定版本的白鹭 2D 浏览器模块、运行时源码、许可文件和部署示例。Wing、RSDK、生成工程编译检查和可选浏览器测试使用完整仓库。请勿将本地压缩包、构建产物、邀请、试用数据和录制文件放入 Git 或 CI 附件。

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
| 运行时 | 默认 TypeScript 规则需要 Node。模型 HTTP、WASM、大厅和扩展均为可选项。大厅状态保存在单个进程中，单独运行配套测试。 |

1. 在目标工程中执行 `egs inspect`、`egs test --games 2` 和 `egs build --output <new-directory>`。录制文件私下保存。先用原版本回放，再对比改动副本。
2. 按[部署说明](../deploy/README.zh-CN.md)在单独端点运行候选版本。检查 `/healthz` 后，用临时房间验证操作、重连和结算。仅将新房间 ID 路由到候选版本。
3. 回退时将新房间切回旧版本。两套服务均保留至各自房间结束。用原始规则和种子恢复已有房间。分别核对[房间恢复](../deploy/verification.zh-CN.md)和[数据库提升](../deploy/postgres-failover.zh-CN.md)，对投递状态不明的外部任务按稳定业务键进行核对。

## 源码审查与漏洞反馈

2026 年 12 月 12 日复核时，两份锁文件均与[依赖清单](../docs/dependencies.zh-CN.md)一致。281 个不同的注册表归档均与锁文件摘要匹配，均有许可声明。原创示例采用 Apache-2.0。保留 LICENSE、NOTICE 和第三方许可。套件不包含模型权重、编译后的 Rust 服务器、Node 可执行文件或数据库镜像。二进制分发需按目标单独审查。

请[私下报告漏洞](https://github.com/cnedwin/Egret_rebuild/security/advisories/new)，说明组件、提交号、平台、影响和最小脱敏复现步骤。公开问题中请勿附带凭据、用户数据或私有录制。普通改动请参阅[贡献说明](https://github.com/cnedwin/Egret_rebuild/blob/main/CONTRIBUTING.zh-CN.md)。
