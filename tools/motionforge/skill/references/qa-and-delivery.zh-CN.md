# 检查与交付

## 技术检查（自动）

| 检查 | 证据 |
| --- | --- |
| 官方运行时 | `qa/runtime.json`：输出版本对应的官方 Spine 运行时加载骨架，并以 30 Hz 采样每段动作——没有加载错误，没有非有限或翻转的三角形，附件和事件符合预期。MotionForge 的预览与它的差异必须在角色尺寸的 1 % 以内。没有该运行时时，候选保持待定，不能发布；之后可用 `motionforge runtime-check <候选> --spine-runtime <运行时>` 补做检查，无需重新构建。 |
| 静止姿势 | 部件合成后的每个可见 RGB 值和每个透明度值都与原图相同。不一致时会写明有多少像素不同、第一个不同的像素，以及覆盖它的部件。 |
| 网格几何 | `qa/geometry.json`：用 MotionForge 自己的求值器以 30 Hz 和 60 Hz 采样每段动作——没有非有限顶点，没有加权三角形翻转或塌陷；对必须从静止姿势开始或结束的动作，给出起止点与待机第一帧的距离。 |
| 小臂宽度 | `qa/forearm-width.json`：每个横截面相对静止宽度的最大变化，以及尝试过的袖口权重。 |
| 关键帧 | `qa/keyframes.json`：每条轨道的关键帧和曲线数量；标出密集、间隔均匀且没有曲线的轨道。 |

任何一项检查失败都会停止构建。失败信息的前几行写明动作、时间和部件，后面附详细数据。修改计划后构建到新的目录。

## 视觉审查（人工）

打开 `preview/official.html`：由检查该骨架的官方运行时离线播放，带动作按钮、速度和循环开关。运行时有浏览器版本时才会生成这个页面——Spine Core 4.3 或更新版本，或 Spine Web Player 脚本。`preview/index.html` 用 MotionForge 自己的求值器播放，另外提供网格叠加、镜像和逐帧查看。没有浏览器时，`motionforge frames <候选> [--clip <名称>] [--frames 5] [--mesh]` 会把各段动作的帧作为 PNG 图片写进 `qa/`。

| 项目 | 查看内容 |
| --- | --- |
| `silhouette` | 静止姿势和每段动作极限姿势下的轮廓与画风。 |
| `joins` | 肩、肘、膝、髋和颈部在完整弯曲过程中：没有缝隙，没有重叠出现两份的部件。使用网格叠加。 |
| `overlap` | 头发、四肢和衣物的前后顺序正确，没有穿插。 |
| `timing` | 预备、动作、跟随；放慢到 0.25 倍查看。 |
| `continuity` | 循环动作连续播放两遍；每段单次动作接回待机、彼此衔接；着地的脚保持不动。 |

把截图保存在候选的 `qa/` 下（预览中的 **Save frame**，或 `motionforge frames`），并在 `qa/visual-review.json` 中记录每一项：

```json
{ "status": "pass", "runtimeSha256": { "...": "copied from build-report.json" },
  "checks": { "joins": { "status": "pass", "note": "elbow at strike 0.42 s clean" }, "...": {} },
  "captures": [{ "clip": "strike", "time": 0.42, "file": "qa/strike-apex.png" }] }
```

视觉审查由人签字确认。自己没看到的项目绝不标记；没能看到的项目保留 `pending`，无法查看画面的 Agent 要如实说明。只有输出版本的官方运行时检查已通过、所有项目通过、截图存在于候选中、运行时文件与检查时逐字节一致，`release-check` 才会通过。

## 交付

`runtime/`（骨架 JSON、图集、图集页）、`editor/`（供 Spine Editor 使用的骨架和部件图片）、`art/`（部件图片、清单、分层 `.ora`）、`preview/`、`qa/`、`build-report.json` 和 `motion-plan.json`。`preview/official/` 中是页面加载的官方运行时及其许可证：它是构建时提供的正版副本，仅供持有 Spine 授权的人使用。保留任务中的 `cut-plan.json`、`motion-brief.json` 和补画，供下一次修改使用。目标引擎和设备只能以它们自己的测试为准。
