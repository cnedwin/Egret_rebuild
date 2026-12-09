# MotionForge：从角色原画制作 2D 骨骼动画

[English](../../en/docs/motionforge.md) | 简体中文

Egret Engine 7 通过 `@egret/spine` 播放 Spine 骨骼，但制作骨骼动画一直离不开 Spine Editor。MotionForge 补上了这一环：输入一张角色原画和游戏需要的动作，输出拆分好的部件（含补画的遮挡区域）、带加权网格的骨架、关键帧动作、预览和验收材料，格式为 Spine JSON，默认 4.3，可选 4.1。MotionForge 位于 `tools/motionforge/`，只需要 Node 20 或更新版本。同一份源码有三种用法：在本仓库中运行 `node tools/motionforge/bin/motionforge.mjs`；在 Egret Wing 中为选择了骨骼动画的主角绘制、绑定并播放；用 `node tools/motionforge/export.mjs` 打包为 Codex 插件和 WorkBuddy Skill，脱离引擎独立使用。

## 来源与权利

MotionForge 最初是为客户编写的 Python Skill（0.3.0 版，依赖 Pillow 和 NumPy），输出 Spine 4.1。代码归项目所有者所有，在本仓库以 Apache-2.0 发布。客户的演示美术不在仓库中；仓库里的示例角色是原创的，由 MotionForge 自己的程序化模块绘制。当前版本（0.4.0）是借助 AI 完成的 Node 移植。它保留了原有的流程、计划文件格式和检查，并做了以下改变：动作按项目需要编写，不再固定为四段；原先针对某个角色皮肤和衣服颜色写死的规则，改为写在计划中的颜色规则；程序化的眼睛和嘴部变形改为使用替换贴图；预览和检查改用 MotionForge 自己的求值器，不再依赖 Spine Web Player。

## 流程

1. **任务**：`motionforge new` 保存原画和需求说明；Word 文档会转成 `requirements.md`。
2. **部件**：拆图计划用多边形、矩形、遮罩或颜色追踪把每个可见像素分给一个部件；被遮挡的区域用相邻像素延伸或独立的补画填充；所有部件必须逐像素还原原画。也可以在清单中直接提供已分开的部件。
3. **骨架**：每个部件对应一根骨骼和一张加权网格，在关节附近向父骨骼过渡。连续的小臂可以在手腕处带一根末端骨，其他部件（例如手持物品）可以挂在这类末端骨上。部件打包进 2048 像素的图集页，边缘向外复制以防采样串色。
4. **动作**：动作需求列出游戏需要的每段动作，用角色语义名或骨骼名上的关键姿势表示，可带缓动、事件和附件切换；循环动作首尾闭合，单次动作回到静止姿势或停在最后一帧。每个通道编译为独立的 Spine 时间轴，使用不会过冲的 Bézier 切线。预设只是可以复制修改的起点数据，不限定能做什么；也可以直接编写 Spine 时间轴。
5. **检查**：使用 MotionForge 的求值器完成：静止姿势与原画逐像素一致；以 30 Hz 和 60 Hz 采样每段动作，所有加权三角形既不翻转也不塌陷；按需求检查动作起止是否回到静止姿势；检查小臂宽度，不通过时先尝试调整袖口权重。任何一项失败都会停止构建。
6. **审查**：自包含的 `preview/index.html` 可离线播放，带网格叠加和截帧功能；`qa/visual-review.json` 记录人工检查结果；只有所有项目通过、截图齐全、运行时文件与检查时一致，`release-check` 才会通过。

## 自研求值器与播放器

官方 Spine 运行时按使用产品的每位用户授权，因此 MotionForge 不依赖它。`lib/pose.mjs` 和 `lib/atlas.mjs` 独立实现了 MotionForge 所写子集的求值，没有参考任何 Spine 运行时源码：普通继承的骨骼、区域和加权网格附件、旋转/平移/缩放/切变时间轴（含单通道形式）、附件和颜色切换、网格变形关键帧、绘制顺序、事件以及交叉淡入淡出。子集以外的内容会被拒绝并指出名称。仓库测试在手工构造的骨架上与 Spine Core 4.3.13 对比：骨骼矩阵误差在 7.3e-6 以内，顶点误差在 1.5e-5 以内，UV、绘制顺序、附件和事件完全一致；Bézier 关键帧最多相差约每段数值范围的 1%，原因是 Spine 运行时用折线近似曲线，而 MotionForge 精确求解。

`tools/motionforge/player.mjs` 在 Egret 7 游戏中通过 `Mesh2D` 播放骨架：y 轴只翻转一次，按名称选择动作，支持交叉淡入淡出和事件。引擎模块由调用方传入，因此不需要构建。持有 Spine 授权的用户也可以通过 `@egret/spine` 加载 4.3 输出，仓库中有一项测试正是这样做的。

## Egret Wing

当 2D 游戏需要骨骼动画时，Wing 按需求说明中的颜色（配置了 AI 时由 AI 生成配色）绘制 MotionForge 的原创角色。动作是 Wing 运行时会播放的 `idle`、`move`、`attack`、`hit`，加上游戏指定的其他动作；动作名按词义对应到一类动作，无法对应时生成一个手势。几何检查不通过时 Wing 不写入任何文件。游戏中由 MotionForge 的播放器播放。原先生成器输出的 4.1 格式 Egret 自己的 Spine 运行时无法加载，现已替换；已有项目保留原来的骨架和播放方式。打包后的 Wing 没有 `tools/` 目录，因此 `node tools/motionforge/sync-wing.mjs` 会把库复制到 `Wing/server/motionforge/`，并生成 `Wing/public/runtime/motionforge-player.mjs`；仓库测试要求两者与源码完全一致。

## Codex 插件与 WorkBuddy Skill

`node tools/motionforge/export.mjs --output <目录>` 根据 `tools/motionforge/skill/` 和脚本生成两个压缩包：`motionforge-codex-plugin.zip`（`plugin.json` 和 `skills/motionforge/`），以及 `motionforge-workbuddy-skill.zip`（同一个 Skill，加上 WorkBuddy 的显示字段，引用路径改为 `@` 形式）。两者都附带 Apache-2.0 许可证，只需 Node 即可运行；测试会解压 Codex 包并运行其中的脚本。

## 验证

2026-12-09，Windows 11 x64，Node 26.7.0：

- MotionForge 的 92 项测试全部通过，覆盖编解码、栅格操作、求值器与 Spine Core 的对比、动作需求、骨架、拆图和检查、从 `new` 到 `release-check` 的完整任务（含旧的第 1 版任务）、预览脚本、两个压缩包以及 Wing 副本。
- 构建出的示例骨架与 Spine Core 4.3.13 的差异在 0.5 个世界单位以内（含 Bézier 关键帧），并能通过 `@egret/spine` 播放。
- `node tools/motionforge/verify-browser.mjs` 使用已安装的 Edge 158.0.4370.61 和 Playwright 1.62.1，通过 Egret 的 WebGL2 和 WebGPU Host（NVIDIA Blackwell 适配器）播放示例角色：两条路径上静止姿势的 200 个采样点全部与原画一致；摆出姿势后刀刃的 40 个采样点全部落在求值器给出的位置（y 轴朝下）；期望刀刃仍在静止位置的对照 40 个点中 0 个匹配；`hit` 事件只触发一次。记录见 `verification/devices/motionforge-player-20261209.json`。
- Wing 的角色生成、导出和端到端测试通过。

尚未验证：其他画师角色的绑定效果、真人对动作质量的审查、手机和其他设备、Safari 和 Firefox、大量角色同屏时的性能，以及 Spine Editor 打开 `editor/` 输出的情况。
