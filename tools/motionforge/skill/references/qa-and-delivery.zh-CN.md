# 检查与交付

## 技术检查（自动）

| 检查 | 证据 |
| --- | --- |
| 官方运行时 | `qa/runtime.json`：输出版本对应的官方 Spine 运行时加载骨架，并以 30 Hz 采样每段动作——没有加载错误，没有非有限或翻转的三角形，附件和事件符合预期。MotionForge 的预览与它的差异必须在角色尺寸的 1 % 以内。没有该运行时时，候选保持待定，不能发布。 |
| 静止姿势 | 部件合成后的每个可见 RGB 值和每个透明度值都与原图相同。 |
| 网格几何 | `qa/geometry.json`：用 MotionForge 自己的求值器以 30 Hz 和 60 Hz 采样每段动作——没有非有限顶点，没有加权三角形翻转或塌陷；对必须从静止姿势开始或结束的动作，给出起止点与待机第一帧的距离。 |
| 小臂宽度 | `qa/forearm-width.json`：每个横截面相对静止宽度的最大变化，以及尝试过的袖口权重。 |
| 关键帧 | `qa/keyframes.json`：每条轨道的关键帧和曲线数量；标出密集、间隔均匀且没有曲线的轨道。 |

检查失败时构建会停止，并给出动作、时间、插槽和三角形。修改计划后重新构建到新的目录。

## 视觉审查（人工）

打开 `preview/index.html`——它可以离线播放，不需要安装运行时。检查以下项目：

| 项目 | 看什么 |
| --- | --- |
| `silhouette` | 静止姿势和每段动作极限姿势下的轮廓与风格。 |
| `joins` | 肩、肘、膝、髋和颈完整弯曲时：没有缝隙，没有重复部件。使用网格叠加。 |
| `overlap` | 头发、四肢和衣物的前后顺序正确，没有穿插。 |
| `timing` | 预备、发力、跟随；用 0.25 倍速查看。 |
| `continuity` | 循环播放两遍；每段单次动作接入待机、彼此衔接；着地的脚不动。 |

用 **Save frame** 保存截帧，放到候选目录的 `qa/` 下，并在 `qa/visual-review.json` 中记录每个项目：

```json
{ "status": "pass", "runtimeSha256": { "...": "copied from build-report.json" },
  "checks": { "joins": { "status": "pass", "note": "elbow at strike 0.42 s clean" }, "...": {} },
  "captures": [{ "clip": "strike", "time": 0.42, "file": "qa/strike-apex.png" }] }
```

没能看到的项目保留 `pending`。只有输出版本的官方运行时检查已通过、所有项目都通过、截图存在、运行时文件与检查时逐字节一致，`release-check` 才会通过。

## 交付

`runtime/`（骨架 JSON、图集、图集页）、`editor/`（供有授权的 Spine Editor 使用的骨架和部件图片）、`art/`（部件图片、清单和分层 `.ora`）、`preview/`、`qa/`、`build-report.json` 和 `motion-plan.json`。保留任务中的 `cut-plan.json`、`motion-brief.json` 和补画，供下一次修改。目标引擎和设备上的验收以各自的实际测试为准。
