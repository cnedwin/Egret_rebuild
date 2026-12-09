---
name: motionforge
description: Use when a 2D game character needs skeletal animation — cutting one illustration into parts, rigging weighted meshes, writing the clips the game needs, and checking them — producing Spine 4.3 (or 4.1) data with a preview and QA evidence. 适用于 2D 角色拆图、补画、网格蒙皮、按项目需要制作骨骼动作及验收。
---

# MotionForge 角色骨骼动画

把角色原画和游戏需求做成可编辑的部件、带加权网格的骨架以及游戏需要的动作，并交付运行时文件、预览和验收证据。默认输出 Spine JSON 4.3；需要 4.1 的运行时可加 `--spine 4.1`。该版本的官方 Spine 运行时是基准：每次构建都会用它加载并播放输出，只有通过后候选才能发布。

MotionForge 需要 Node 20 或更新版本，无需安装依赖包。原画必须是透明背景的 PNG；有背景的先去掉。官方运行时有两种提供方式：在工作目录安装目标版本的 `@esotericsoftware/spine-core`（`npm install @esotericsoftware/spine-core@4.3.13`），或在构建时用 `--spine-runtime` 指定——spine-core 包目录，或来自正版 Spine 发行包、文件名带版本号的 Spine Web Player 脚本，例如 `spine-player-4.1.56.min.js`。指定的运行时必须可用，否则构建会停止。

从项目目录用完整路径运行脚本，任务放在项目里，不要放在本目录：`node <本目录>/scripts/bin/motionforge.mjs <命令>`，下文简写为 `motionforge`。

## 1. 阅读需求和原画

1. 阅读需求、设计说明和角色原画。记下视角、游戏需要的每段动作及其触发时机、哪些循环、哪些回到待机、必须固定的接触点，以及玩法要监听的时刻（命中、落脚、释放）。动作的名称和数量来自游戏，绝不来自固定列表。
2. 研究轮廓和透明度：关节、左右肢体、遮挡关系、独立表情，以及头发、衣物和会摆动的物品。有多个视角时，选一个作为静止姿势，其他作参考。
3. 创建任务：`motionforge new --name hero --art art.png --brief brief.md --output job`。原画和需求会复制到 `job/source/`，Word 需求会转成 `requirements.md`。已有分层部件时加 `--parts layers/manifest.json`，清单和其中的 PNG 会复制到 `job/parts/`。游戏的待机动作默认叫 `idle`，用 `--idle <名称>` 可改用其他名称。

有玩法说明或参考动作时，阅读[玩法与缺图](references/gameplay-and-art.zh-CN.md)。

## 2. 部件、遮挡补画与绑定

阅读[美术与绑定](references/art-plan.zh-CN.md)。按角色实际轮廓编写 `cut-plan.json`，或使用已分开的部件。

- 每个可见像素只属于一个部件；每个活动部件都有选区、支点、父级和绘制顺序中的位置。颜色判断是你写的规则（`{"r": [117, 255], "r-g": [15, 255]}`），从不内置。
- 沿袖口、衣领、下摆等自然遮挡切开，不要横切裸露皮肤或连续材质；用 `joint_anchor` 固定接缝；用 `exclusiveRegions` 标出只允许一个部件拥有的区域。
- 连续的小臂设置 `role: "forearm"`，并在手腕处加 `mesh_joint`；构建会测量它的宽度并调整权重。
- 推算每个极限姿势会露出什么。简单边缘用相邻像素延伸（`underlaps` 的 `pixels`）；被遮住的五官、另一种手型和表情用独立的 RGBA 补画或生成（`underlaps.patch`、`variants`）。
- 编写动作之前先运行 `motionforge cut job`。它会写出各部件和 `ownership.png`——原画上每个部件用各自的颜色标出——并列出部件中脱离主体的像素孤岛，这些像素通常属于相邻部件。修改拆图计划，直到每个部件都干净。

## 3. 动作与检查

阅读[动作](references/motion.zh-CN.md)。编写 `motion-brief.json`：游戏需要的每段动作一条，用语义名或骨骼上的关键姿势表示——预备、发力、跟随、回稳——可带缓动、事件和附件切换。预设（`motionforge presets` 会列出每个预设及其作用）只是可以参考的起点，不是可选菜单。需要完全控制时，把 Spine 时间轴写进任务中的 `motion-plan.json`，构建会用它代替动作需求。

构建：`motionforge build job`。构建不会覆盖上一次的候选，下一次请加 `--output job/build-2`。加 `--spine 4.1` 输出 4.1。没有运行时就先构建出来的候选，之后可用 `motionforge runtime-check job/build --spine-runtime <运行时>` 补做检查。

然后阅读[检查与交付](references/qa-and-delivery.zh-CN.md)：

1. 阅读 `build-report.json`、`qa/runtime.json` 和 `qa/geometry.json`：官方 Spine 运行时加载了骨架，播放每段动作时几何有限、没有翻转，事件符合预期；静止姿势与原画逐像素一致；30 Hz 和 60 Hz 下没有加权三角形翻转或塌陷；动作按需求的要求起止；小臂宽度保持。失败信息的前几行会写明动作、时间和部件：修改部件、权重或关键帧后重新构建。
2. 打开 `preview/official.html`，由检查该骨架的官方运行时播放。以正常速度和慢速播放每段动作。`preview/index.html` 另外提供网格叠加和逐帧查看。没有浏览器时，`motionforge frames job/build [--clip <名称>] [--mesh]` 会把各段动作的帧作为 PNG 图片写进 `qa/`。
3. 把看到的情况写进 `qa/visual-review.json`，截图用它在候选中的路径表示，例如 `qa/frames-greet.png`。视觉审查由人签字确认：自己没看到的项目绝不标记，保留 `pending`。
4. 正式交付前运行 `motionforge release-check job/build`。

交付 `runtime/`、`editor/`、`art/`、`preview/` 和 `qa/`，并保留任务中的计划文件和补画，供下一轮修改使用。目标引擎和 Spine Editor 方面，阅读[引擎与版本](references/engines.zh-CN.md)。
