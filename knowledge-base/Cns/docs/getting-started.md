# 上手与贡献指南

[English](../../en/docs/getting-started.md) | 中文

本页介绍如何从源码构建引擎、运行示例和提交改动。想先做一款游戏，可以[下载可编辑示例](release-archives.md)，或从[首页](https://github.com/cnedwin/Egret_rebuild/blob/main/README.zh-CN.md#快速上手)安装 Wing，用模板开始。

使用 Node.js 26.7.0 时，可通过 [`create-egret`](https://www.npmjs.com/package/create-egret/v/7.2.7) 直接建项。运行 `npm create egret@7.2.7 my-game` 创建弹板游戏，或运行 `npm create egret@7.2.7 my-game -- --3d` 创建 3D 滚球游戏。进入 `my-game`，执行 `npm install` 和 `npm start`，再从该目录使用[离线指南](agent-guide.md#不使用-wing-的离线项目)。制作游戏无需先检出下面的引擎源码。

## 准备环境

安装 Node **26.7.0**、pnpm **11.25.0**、Git 和 PowerShell **7.6.5**。TypeScript **7.0.2** 由锁文件安装，无需全局编译器。Windows 是完整开发/合并环境；Linux/macOS CI 只执行明确列出的平台无关 CPU 集合，不代表其浏览器或完整发布工具链通过。

选择 Node 后，如需安装包管理器，可运行 `npm install --global pnpm@11.25.0 --ignore-scripts`。这条可选命令会修改全局 pnpm 安装；也支持单独安装的固定版本 pnpm。将仓库克隆到自选目录后运行：

```text
node --version
pnpm --version
node tools/doctor.mjs --preinstall
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

打开服务器输出的本地地址。服务器只监听 127.0.0.1，仅提供示例和其声明的模块/素材；用 Ctrl+C 停止。安装需要访问包仓库，禁用生命周期脚本并使用冻结锁文件。重复准备保留源码改动，只安装依赖、构建产物和设置仓库本地 hooks，不替换全局 Node 或 PowerShell。已有不同 hooksPath 时报告问题，不覆盖。

Doctor 只读，报告实际父子进程 Node 版本、所需工具和本地包归属。终端可能显示正确 Node，但 pnpm 包装器仍启动旧版：应检查包装器，在 Node 26.7.0 下安装或选择 pnpm；不要跳过版本检查或修改旧证据。依赖缺失时运行 setup；端口占用可用 `pnpm example:browser --port 4174` 更换。

## 首次看到画面

默认响应式预览包含资源角色、独立触点区域、托管 UI 和多语言段落。点按角色、换装、暂停或单步动画；面板控件可选择 WebGL2 或 WebGPU。窄屏面板真实重排，像素密度有明确上限。固定入口链接保留原有验收页面；桌面模拟不能证明手机性能。

首次修改可调整 `examples/mobile/index.html` 的可见标题，刷新并确认只有标题变化。实际贡献应提交有用、范围明确的改进，而非任意演示改动。阅读文档保持中英文配对目录，关键代码注释使用英文。

## 首次贡献

1. 浏览[开放议题](https://github.com/cnedwin/Egret_rebuild/issues)，核对[公开看板](https://github.com/users/cnedwin/projects/2)和[里程碑](https://github.com/cnedwin/Egret_rebuild/milestones)。认领 `good first issue` 前，确认从哪里开始、预期改动、验证命令和评审人。
2. Fork 后创建分支，完成集中修改。欢迎问题报告、复现样例、翻译和设备测试。
3. 迭代时运行 `pnpm check:quick`，完成构建、实际包边界、上手工具及无界面示例检查；它不是合并门禁。
4. 提交草稿 PR，说明问题、行为、验证、兼容和来源/AI 辅助。可使用中英文任一语言；维护方协助双语与当前账本，历史证据不重新生成。
5. 公开交付及主干合并前，完成 `pnpm check:merge`、双语评审和受影响的真实浏览器验证。推送钩子检查干净已提交快照及公开结构，完整引擎检查继续作为受保护合并要求。

推送钩子运行 `node tools/check-push.mjs --committed`。其中的九宫格位图类型检查（NS1）依据 macOS（`darwin/arm64`）和 Windows（`win32/x64`）各自的记录，核对 TypeScript 7.0.2 原生编译器可执行文件及其包元数据的字节数和 SHA-256。两端运行同一个正例，41 条常规诊断和 26 条导入诊断都须逐条匹配文件、行、列、错误码和完整消息。合并所需的受保护 Windows CI 检查保持不变。

## 评审与当前边界

Edwin（`@cnedwin`）是当前集成联系人。CODEOWNERS 用于路由评审请求，不代表独立批准。AI 评审与人工审批分别标注；缺少独立技术评审的核心变更保持待审。维护方按实际能力分流，延期时记录阻碍和下一步，不承诺尚无人承担的响应时限。

贡献者可在 PR 中请求翻译或元数据协助，补齐后的最终集成树必须重新检查。公开 CI 不授予仓库写权限；首次 fork 贡献可能需要维护者批准运行。必需 job 缺失、失败或取消时，最终 `M0 / merge-ready` 不得通过。

当前账本生成、依赖感知本地反馈及当前/资源/历史 Node 26 流程已在声明范围可用。完整合并检查仍须执行。设备与素材验收仍需指定硬件和获授权的素材。参见 [M0 记录](m0-community-foundations.md)及 [M1 工程准入](m1-rendering-resource-plan.md)。

[议题 #52](https://github.com/cnedwin/Egret_rebuild/issues/52) 跟踪独立新贡献者的首次演练，其中记录了技术演练和通过 [#76](https://github.com/cnedwin/Egret_rebuild/pull/76) 合入的文档修正。要评估新贡献者的真实上手体验，仍需由首次参与项目的独立贡献者按公开说明使用自己的 fork，亲自完成流程并反馈结果。

## 完整演练首次贡献

实际贡献使用自己的 fork：在 GitHub 选择 Fork，复制该 fork 的克隆地址，克隆后创建如 `docs/onboarding-note` 的分支。修改前记录 `git rev-parse HEAD`。PR 的 base 指向上游仓库，head 指向自己的 fork/分支，不直接推送上游 main。维护者账户下的本地克隆不能验证外部 fork 首次运行的批准流程。

完成环境配置并试运行示例后，按下表将结果记录在草稿 PR 或相关的开放议题中。

| 步骤 | 记录与预期结果 |
| --- | --- |
| 环境 | 系统、Node/pnpm/PowerShell/Git 版本及 doctor 的父子 Node，移除个人路径 |
| 安装 | 基线提交、依赖缓存是否为空、退出结果、下载及安装耗时，无手工包别名 |
| 运行 | 资源 Ready、画面 Completed、交互 Ready；两个角色、固定文字、成功换装与 0.125 秒单步 |
| 修改 | 只改本地标题，刷新观察；重复安装保留改动；实际 PR 应提交有用修正 |
| 检查 | 分别记录快速和完整合并结果，保留首次失败及修复，不只写最终成功 |
| 提交与评审 | fork/head/base、PR/CI 链接、批准等待、评审角色和集成结果；区分 AI 与人工评审 |

后续演练的暂定流程目标为：已准备工具的 Windows 机器上安装五分钟、快速检查一分钟、完整合并 job 三十分钟。下载、初始工具安装、用户操作及评审排队分别记录；这是排查阈值，不是速度保证，也不允许省略检查。没有人员覆盖时不承诺评审响应期限。

## 贡献元数据与浏览器检查

修改已有文件时只改内容，不手改共享哈希。新增文件使用独立命名的 `contributions/<change-name>.json`：包含 `schemaVersion: 1`、由 `path`/`originRole` 组成的 `files` 数组（关键代码加 `criticalComment: true`），以及新增阅读文档的 `documents` 数组，配对格式为 `{en, zh}`。两种语言的路径均须在 files 中声明。使用完整仓库相对路径，说明作者、许可证、参考来源和 AI 辅助。现有 `contributions/m0-tooling.json` 可供参考结构，不应照抄其来源声明。每项贡献使用独立文件名，不修改其他贡献的声明。

新增的实际编译器观察使用贡献声明中的可选 `frozenInputs` 数组。每行只能包含 `path`、`bytes`、`sha256` 和 `originRole`，仅接纳 `tests/types/<name>-diagnostic-expectations.json`。登记前须独立评审真实、未抑制的编译器输出。声明的原始字节身份必须一致；文件须不存在于所选基线，或已在该基线以相同身份和来源说明登记。后续内容或身份变化会被拒绝。既有证据、法律原件及其他受保护范围继续排除。此流程只登记新的观察，不重新生成历史诊断，也不证明诊断含义。

普通完整 prepush 从与 origin/main 的 Git 合并基点只读推导当前发布元数据，贡献者无需手改 localization.json、source-origin.json 或 documentation-layout.json。保持 origin/main 可用且及时更新；使用 fork 时，添加并获取上游仓库，将 EGRET_METADATA_BASE 设为确切目标基线提交进行验证。单语草稿可以讨论，但推送 hook 仍要求最终阅读文档配对；需要翻译协助时应在交付前提出。

改动不携带这三份账本。合并之前，CI 运行与 `node tools/prepush.mjs --integrated` 相同的检查：

```text
node tools/contribution-metadata.mjs --merge --base <base-commit>
```

它要求每份账本都与基线中的完全一致。然后它从上一次账本刷新开始规划元数据，所以自那以后改动过的每个文件都必须已声明，每对阅读文档都必须完整，但什么都不写入。若 prepush 默认合并基点不同，运行时将 EGRET_METADATA_BASE 设为基线提交。CI 使用 PR 基线 SHA，不回写贡献者分支。

账本在合并之后刷新，由一个不携带其他任何内容的改动完成。在从当前 main 拉出的分支上运行：

```text
node tools/contribution-metadata.mjs --since-ledgers --write
node tools/contribution-metadata.mjs --merge
```

第一条命令找到 main 第一父提交线上最近一次改动账本的提交，规划自那以后的全部变化，并写入三份账本。第二条命令确认这次刷新是完整的：只要改动携带了账本，就必须恰好是这样一次完整刷新。如果刷新合并之前 main 又前进了，就重新生成。每次合并到 main 之后，CI 会报告自上次刷新以来有多少文件发生了变化。

两次刷新之间，main 上的账本描述的是较早的状态。合并检查不把它们当作当前状态来读：它们根据上一次刷新和现有文件自行推导当前清单。生成器只更新当前派生字段及已声明新增项，保留无关旧来源行和全部历史对象。删除、重命名、已有来源声明及历史/结构变更需单独评审迁移。哈希继续按原始字节计算；生成不证明翻译质量、来源权利或行为正确。

当前浏览器检查在独立工具目录安装同一版本的 `playwright` 与 `playwright-core`，版本为 **1.62.1 或更新的 1.x 版本**，并使用 Windows x64、Node **26.7.0 或更新的 26.x 版本**及已安装的 Edge。这些是 `tools/browser-tool-matrix.json` 所列的最低版本：能完成任务的更新版本可以使用，更旧的版本或其他主版本会被拒绝，每份结果记录实际运行的版本。`.node-version` 保留仓库的默认 Node。产品依赖仍精确固定：锁文件、`packageManager`、TypeScript 版本和引擎的 `robust-predicates`。

```text
node tools/browser-verify.mjs --suite shared-webgpu --playwright <absolute-installed-playwright-package> --output <absolute-fresh-directory-outside-repository>
```

`shared-webgpu` 和 `shared-webgl2` 还可在配有 Apple GPU 和 Edge 的 macOS arm64 上使用同一命令。两种平台均须完成 30 个场景、11 组基线、故障注入和恢复检查，采用相同的产物指纹校验。Mac 上还要逐次确认 Apple Metal 适配器或渲染器身份。结果单独记录运行环境，Mac 的证据只覆盖实测的 Mac。其他套件仍要求 Windows x64。没有硬件适配器的托管虚拟机无法通过像素验收。

包装器提供 `tools/browser-tool-matrix.json` 中的 `shared-webgpu`、`shared-webgl2`、`resource-recovery` 与 `shader-variants`。`shared-webgl2` 在共享 WebGL2 Host 与 World3D WebGL2 渲染器上运行同样的三十个用例和十一个反例，见 [WebGL2 执行器契约](webgl2-executor-contract.md#复现有限像素矩阵)。固定前台计划见[恢复契约](resource-recovery-contract.md)。[着色器变体普查](shader-variant-census.md)在 WebGPU 和 WebGL2 上编译引擎能够生成的每个着色器变体；改动着色器生成器后请运行它。[证据通道](evidence-lane.md)说明精确字节历史记录的适用条件。变更涉及 World3D 或画布原生输入时，分别使用[3D 验证器](world3d.md#示例与检查)与[文字输入示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/text-input/README.zh-CN.md)。桌面浏览器结果仅覆盖记录的后端、场景与设备。

## 按风险选择本地反馈

```text
node tools/check-incremental.mjs --base origin/main --explain
node tools/check-incremental.mjs --base origin/main
```

第一条命令只输出路径、理由和所选检查，不执行验证。使用 fork 时先获取 upstream，再选择它的目标引用。基线必须解析为 HEAD 的祖先，缺失或无关引用会失败；省略 --base 时使用 HEAD 与 origin/main 的合并基点。已提交、暂存、未暂存及未被忽略的未跟踪输入均参与选择。

仅修改现有阅读文档时选择文档反馈。现有包的 TypeScript 修改可使用[依赖感知的本地检查](dependency-aware-checks.md)：完整构建及通用依赖边界后按包影响执行选中/共享行为测试。新增、未知、配置、测试、工具修改或过期清单执行全部顶层行为测试，不递归执行完整 prepush。完整源码/类型/公开内容验收保留在合并 CI，本地成功不等于里程碑验收。

pnpm check:quick 仍可用于构建、依赖边界和上手工具反馈。两种本地反馈均不替代完整的已提交推送 hook、集成合并检查、受影响浏览器验收及独立来源/双语评审。本地 PASS 不是合并凭据。

示例未就绪时报告后端、失败步骤和脱敏诊断。缺少真人参与、手机、小游戏宿主或字体工作负载时，在 [M0 结果记录](m0-community-foundations.md)中保留未执行状态。

纹理、序列帧和 SpriteSheet 变更使用[当前历史验证范围流程](historical-browser-workflow.md)。新人先提供环境/无窗口结果；原始评审证据和外部进程退出验证由维护者协助准备。

维护者可以通过[检查维护流程](check-maintenance.md)生成基线原始差异和保守的清单候选。提案始终待评审，不替代当前源码准入或完整门禁。

默认[响应式预览](mobile-examples.md)提供角色选择、多触点区域、窄屏／宽屏面板与 DPR 适配，固定验收入口通过明确链接继续保留。

## Windows CI 失败

Windows 作业停止时，按[失败治理规范](windows-ci-governance.md)处理：原记录保存在私有目录，确认实际候选与停止点，复用未变的成功证据，并为既有根因类别记录一项预防决定。关联 Skill 提供离线记录工具，不会重试或授权发布。
