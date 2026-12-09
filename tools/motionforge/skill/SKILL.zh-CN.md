---
name: motionforge
description: Use when a 2D game character needs skeletal animation — cutting one illustration into parts, rigging weighted meshes, writing the clips the game needs, and checking them — producing Spine 4.3 (or 4.1) data with a preview and QA evidence. 适用于 2D 角色拆图、补画、网格蒙皮、按项目需要制作骨骼动作及验收。
---

# MotionForge 角色骨骼动画

把角色原画和游戏需求做成可编辑的部件、带加权网格的骨架以及游戏需要的动作，并交付运行时文件、预览和验收证据。默认输出 Spine JSON 4.3；需要 4.1 的运行时可加 `--spine 4.1`。该版本的官方 Spine 运行时是基准：每次构建都会用它加载并播放输出，只有通过后候选才能发布。MotionForge 本身只需要 Node 20 或更新版本，无需安装依赖包；构建时用 `--spine-runtime` 提供官方运行时——目标版本的 `@esotericsoftware/spine-core` 包，或来自正版 Spine 发行包的 Spine Web Player 脚本，例如 `spine-player-4.1.56.min.js`——除非构建所在位置已安装该版本的 spine-core。

在本目录运行命令：`node scripts/bin/motionforge.mjs <命令>`。

## 1. 阅读需求和原画

1. 阅读需求、设计说明和角色原画。记下视角、游戏需要的每段动作及其触发时机、哪些循环、哪些回到待机、必须固定的接触点，以及玩法要监听的时刻（命中、落脚、释放）。动作的名称和数量来自游戏，绝不来自固定列表。
2. 研究轮廓和透明度：关节、左右肢体、遮挡关系、独立表情，以及头发、衣物和会摆动的物品。有多个视角时，选一个作为静止姿势，其他作参考。
3. 创建任务：`node scripts/bin/motionforge.mjs new --name hero --art art.png --brief brief.md --output job`。原画和需求会复制到 `job/source/`，Word 需求会转成 `requirements.md`。

有玩法说明或参考动作时，阅读[玩法与缺图](references/gameplay-and-art.zh-CN.md)。

## 2. 部件、遮挡补画与绑定

阅读[美术与绑定](references/art-plan.zh-CN.md)。按角色实际轮廓编写 `cut-plan.json`，或在 `job.json` 中用 `partsManifest` 指向已分开的部件。

- 每个可见像素只属于一个部件；每个活动部件都有选区、支点、父级和绘制顺序中的位置。颜色判断是你写的规则（`{"r": [117, 255], "r-g": [15, 255]}`），从不内置。
- 沿袖口、衣领、下摆等自然遮挡切开，不要横切裸露皮肤或连续材质；用 `joint_anchor` 固定接缝；用 `exclusiveRegions` 标出只允许一个部件拥有的区域。
- 连续的小臂设置 `role: "forearm"`，并在手腕处加 `mesh_joint`；构建会测量它的宽度并调整权重。
- 推算每个极限姿势会露出什么。简单边缘用相邻像素延伸（`underlaps` 的 `pixels`）；被遮住的五官、另一种手型和表情用独立的 RGBA 补画或生成（`underlaps.patch`、`variants`）。

## 3. 动作与检查

阅读[动作](references/motion.zh-CN.md)。编写 `motion-brief.json`：游戏需要的每段动作一条，用语义名或骨骼上的关键姿势表示——预备、发力、跟随、回稳——可带缓动、事件和附件切换。预设（`node scripts/bin/motionforge.mjs presets`）只是可以参考的起点，不是可选菜单。需要完全控制时，直接在 `motion-plan.json` 中编写 Spine 时间轴。

构建：`node scripts/bin/motionforge.mjs build job`（加 `--output job/build-2` 可保留上一次的候选，加 `--spine 4.1` 输出 4.1）。

然后阅读[检查与交付](references/qa-and-delivery.zh-CN.md)：

1. 阅读 `build-report.json`、`qa/runtime.json` 和 `qa/geometry.json`：官方 Spine 运行时加载了骨架，播放每段动作时几何有限、没有翻转，事件符合预期；静止姿势与原画逐像素一致；30 Hz 和 60 Hz 下没有加权三角形翻转或塌陷；动作按需求的要求起止；小臂宽度保持。修改部件、权重或关键帧后重新构建。
2. 打开 `preview/index.html`。以正常速度和慢速播放每段动作，逐帧查看极限姿势及其前后帧，在关节处打开网格叠加，保存截帧作为证据。
3. 把看到的情况连同截图写进 `qa/visual-review.json`。没能看到的项目保留 `pending`。
4. 正式交付前运行 `node scripts/bin/motionforge.mjs release-check job/build`。

交付 `runtime/`、`editor/`、`art/`、`preview/` 和 `qa/`，并保留任务中的计划文件和补画，供下一轮修改使用。目标引擎方面，阅读[引擎与版本](references/engines.zh-CN.md)。
