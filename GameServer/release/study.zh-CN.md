# 复核 EGS 外部试用

[English](study.md) | 简体中文 · [M4](../MILESTONES.zh-CN.md#m4) · [设计目标](../docs/design.zh-CN.md#建议的量化验收线)

[study.mjs](study.mjs) 在本地核对一次申报的试用结果。它无法证明参与者身份、独立性或记录真实性。复核人员还须查验原始观察记录和可信的打包回执。任何输出都不授权发布。请勿将内部演练或[合成测试用例](../tests/study.test.mjs)计入试用。

## 采集观察记录

1. 邀请五名未参与 EGS 开发的 TypeScript 开发者。为每人随机分配 16 位小写十六进制 ID，与账号无关。文档所列环境就绪后同时启动两个计时器，下载耗时单列。双窗口完成首局时停第一个计时器，随后改动一条规则并通过测试时停第二个。保留失败和超时记录。
2. 由一名外部开发者从干净环境创建、修改自己的游戏，完成部署、升级、恢复和回退。记录全程的版本、操作与观察结果。可以由前述五人之一完成。不同参与者的部分成功不能拼成一次成功。
3. 对十份[生成说明](../tests/generation.test.mjs)固定同一模型版本和预算。人工逐份核对原意，包括失败项。分别记录[离线测试与模型试验](../docs/compute-and-models.zh-CN.md)。

## 准备私有目录

使用 [kit.mjs](kit.mjs) 生成的原始 `source.tar.gz` 和可信的 `kit.json`，另行确认来源。所有记录存放在 Git 仓库之外。各份观察日志应简短、独立、匿名，不含姓名、凭据、地址、个人路径或原始对话。保留测试条件、版本标识、失败和评审结论。每个 `record` 填写对应日志原始字节的小写 SHA-256。

### 保存模型实际生成的内容

从与打包提交一致的干净、完整 Git 工作区根目录开始，先安装锁定版本的 TypeScript 编译器。将 `STUDY` 设为存放 `kit.json` 和 `source.tar.gz` 的私有目录绝对路径。即使已构建发布版 CLI，也要在此重新构建启用模型的调试版并重设 `EGS_BIN`。[本机模型驱动](../tests/author-local.mjs)将输出目录和本机模型摘要传给测试进程。请使用专用模型服务端口。

重新构建前，先结束正在使用该文件的 Wing MCP 会话。在 macOS 实测中，第二次 Cargo 构建替换了可执行文件，SHA-256 保持不变。Wing 在下一次预览时返回 `EGS_INVALID_PATH`。构建完成后新建会话，预览恢复正常。并行运行时，请让各进程分别使用独立、固定的 CLI 副本。

~~~sh
set -eu
unset CARGO_TARGET_DIR
cargo build --locked --manifest-path GameServer/Cargo.toml --features model-http
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
cd GameServer
EGS_REVIEW_OUTPUT="$STUDY/generation" node tests/author-local.mjs 11434
~~~

输出目录必须是新目录。采集前后，测试程序都核对工作区是否干净、HEAD 是否与打包提交一致、压缩包原始字节是否匹配打包回执。格式 2 清单同时绑定提交和压缩包 SHA-256。更换包后须重新采集。使用其他模型时，私下配置已有创作模型接口，设 `EGS_EVALUATE_AUTHOR=1`，将 `EGS_AUTHOR_MODEL_SHA256` 设为固定版本的小写摘要，带相同的输出选项运行 `node --test tests/generation.test.mjs`。离线采集会被标记，复核工具拒绝将其计入试用。

每题清理前保留已生成的 `game.json`、`play/board.mjs`、TypeScript 规则和生成的规则测试文件的原始字节。`generation/manifest.json` 记录相对路径、字节数、摘要和测试结果，包括失败项，不含服务商消息、命令输出和凭据。评审者逐题对照编号目录和原说明。未生成任何文件时，原意复核应记为失败。每次尝试单独保留。该驱动本身不自动修复。

### 记录结果

创建 UTF-8 编码的 `study.json` 对象，仅填写下列字段。每份 JSON 文件最大 64 KiB。

| 对象 | 必填字段 |
| --- | --- |
| 根对象 | `format` 为 1，`source` 为 `external-ts`，`commit` 和 `sha256` 来自打包回执，另含 `participants`、`deployments`、`generation` |
| 五条 `participants` | `id`、`downloadMs`、`firstGameMs`、`ruleTestMs` 和对应 `<id>-timing.log` 的 `record`。使用整数毫秒。两个完成时间均从同一起点累计，排除下载。未完成填 `null`。 |
| `deployments` 数组 | 每名开发者一条，包含 `id`、对应 `<id>-deployment.log` 的 `record` 和布尔值 `clean`、`create`、`edit`、`deploy`、`upgrade`、`recover`、`rollback`。尚未开始时填空数组。 |
| `generation` | `source` 为 `model-human`，公开模型标识 `model`，版本摘要 `modelSha256`，生成测试文件的原始字节摘要 `suiteSha256`，每次请求 `budgetTokens` 为 160，对应 `generation/manifest.json` 的 `record`，以及 `results` |
| 十条有序的 `results` | `brief` 从 1 到 10，`repairs` 从 0 到 2，布尔值 `automated` 表示编译、联机和独立用例是否全部通过，`intent` 表示人工核对原意的结果（`true`、`false` 或待审的 `null`） |

## 复核报告

在对应源码树根目录使用 Node.js 26.7.0 运行。将 `STUDY` 设为私有目录。

~~~sh
node GameServer/release/study.mjs "$STUDY"
~~~

工具比对包、测试文件和生成文件的摘要，对照清单核对申报的模型标识、版本摘要及结果，无法解读日志内容。退出码 0 要求至少四人各自在 10 和 30 分钟内完成两项目标，一人完成部署全流程，十题均已人工复核，至少八题同时通过自动检查和原意评审。输出单列自动通过数，以及不含 ID 的下载时间。退出码 1 表示未达标或尚待复核，2 表示数据无效或无法读取。
