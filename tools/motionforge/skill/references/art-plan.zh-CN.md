# 美术与绑定

## 静止姿势与坐标

`source/character.png` 是透明背景上的静止姿势，也是所有检查对比的基准；没有透明像素的原画会被 `new` 拒绝。坐标是从左上角开始的图像像素，x 向右，y 向下。构建出的骨架使用 Spine 的单位：y 向上，根骨位于画布底部中央。

## 拆图计划

`cut-plan.json` 把每个可见像素分给一个部件，并给出支点和绘制顺序。`parts` 按顺序生效；第一个部件接收所有没有被后面部件选走的像素，因此它自己没有选区。`drawOrder` 从后往前排列，每个部件出现一次。

```json
{
  "size": [320, 420],
  "parts": [
    { "name": "torso", "parent": null, "pivot": [160, 322] },
    { "name": "head", "parent": "torso", "pivot": [160, 218], "polygon": [[96, 92], [224, 92], [226, 222], [94, 222]] },
    { "name": "arm_front", "parent": "torso", "pivot": [192, 240], "rectangles": [[176, 226, 224, 326]],
      "role": "forearm", "mesh_joint": { "name": "front_hand", "pivot": [206, 300], "towards": [209, 318], "transition": 12, "grid": 8 } }
  ],
  "drawOrder": ["torso", "head", "arm_front"],
  "underlaps": [{ "name": "torso", "coveredBy": ["arm_front"], "area": [180, 230, 200, 300], "pixels": 6 }]
}
```

| 字段 | 用途 |
| --- | --- |
| `name`、`parent`、`pivot` | 小写 ASCII 名称。`parent` 是另一个部件、另一个部件的末端骨，或表示根的 `null`。支点使用原图像素坐标。 |
| `polygon`、`rectangles`、`mask` | 后续部件选取的像素，可以叠加。`mask` 是计划文件旁边的全画布黑白 PNG，白色为选中。多边形顶点是 `[x, y]` 像素中心；分成几块的部件可以给出多个多边形的列表。多边形或矩形会选走其中的所有像素，不论颜色：部件相接处请用 `traces` 和 `reject` 按颜色选取。 |
| `excludeRectangles`、`within` | 把像素重新排除，或把选取限制在之前某个部件已拥有的像素内。 |
| `traces` | 与种子点相连、符合颜色规则的像素，并闭合小缝隙。追踪只会把找到的像素加入部件已选取的范围，不会清除它们；`excludeRectangles` 在其他所有选取（含追踪）之后再排除像素：`{"area": [l, t, r, b], "seed": [x, y], "color": {...}, "close": 5, "rightLimit": [[y, x], …]}`。 |
| `reject` | 从选取中去掉符合颜色规则的像素：`{"area"?: [...], "color": {...}}`。 |
| 颜色规则 | `{"r": [最小, 最大], "g": …, "b": …, "a": …, "r-g": [最小, 最大], …}`，是 0–255 通道或通道差值上的闭区间，所有区间都必须满足。 |
| `joint_radius` | 关节向父骨骼过渡的原图像素半径。根据关节大小和弯曲程度调整。 |
| `binding` | 硬壳、护甲片和机械连杆用 `"rigid"`：整个部件跟随一根骨骼。默认为加权网格。 |
| `joint_anchor` | 按接缝分配权重：接缝线的 `start`、`end`，以及像素距离 `fade: [固定, 完全跟随]`。靠近接缝跟随父骨骼，远离接缝跟随部件骨骼。 |
| `mesh_joint` | 连续图片中的末端骨，例如手腕：`name`、`pivot`、`towards`（更远处的一点）、原图像素下的 `transition` 和 `grid`。其他部件可以挂在它上面。对折叠的肢体，`maskTransition: {"axis": "y", "start": …, "end": …}` 让它的影响沿某个轴逐渐出现。 |
| `ground_pin` | 根部件上的 `[开始Y, 固定Y]`：`固定Y` 以下保持不动，向上过渡到 `开始Y`。 |
| `underlaps` | 部件被上层部件（`coveredBy`）遮住时的隐藏美术。`pixels` 把边缘延伸进隐藏区域；`donorColor` 只延伸某种颜色的像素；`preserveSource` 保留被遮住的原图像素；`patch` 放入与区域同尺寸的 RGBA 补画。 |
| `anchoredEdges` | 活动部件中紧挨锚定部件的不透明像素归锚定部件所有：`{"moving", "anchor", "area", "pixels", "color"?}`。 |
| `fadeJoin` | 在部件与另一部件相接处柔化边缘透明度：`{"name", "area", "pixels"}`。 |
| `variants` | 整张替换图片——表情、手型、角度：`{"grin": {"file": "paint/grin.png", "left": 140, "top": 150}}`。 |
| `cropBounds` | 固定的裁切范围，必须包含部件的全部可见像素。 |
| `exclusiveRegions` | 顶层字段：`[{"part", "area"}]`，只允许该部件绘制的区域，包括被遮住的像素。 |

### 接缝与活动轮廓

裸露的皮肤和连续的材质保持在同一张活动图片中。沿袖口、衣领、下摆等遮挡处切开，用 `joint_anchor` 固定接缝；补画留在接缝内侧。试播每个动作的两端，放大检查袖口、肘部和头发，出现残影时单独查看各图层。

标记为 `role: "forearm"` 的连续小臂，会在肘部支点和手腕末端骨之间根据透明度至少测量三个横截面。构建会在每段动作中以 30 Hz 和 60 Hz 检查它们的宽度（默认允许变化 8 %；可在 `job.json` 中用 `forearmWidthChecks` 调整，设 `"autoFit": false` 则按原有权重检查）；不通过时会先尝试调整袖口权重，仍不通过才放弃。

带关节的网格只保留附近有像素的单元，因此检查覆盖的就是实际绘制的内容。

### 查看拆图结果

`motionforge cut job` 只拆分部件、不构建动作，写出 `job/cut/`：部件图片和清单、在原画上用各自颜色标出每个部件的 `ownership.png`，以及 `cut-report.json`。其中的 `islands` 是部件中脱离主体的像素群，附有大小和位置；它们大多属于相邻部件，部件一动就会变成碎点或细条。修改计划后重新拆图，直到叠加图干净为止。

## 已分开的部件

`new --parts <清单>` 会把清单及其中的 PNG 复制到 `job/parts/`，并在 `job.json` 中用 `partsManifest` 指向它。清单的 `parts` 从后往前排列，每项包含 `name`、`file`、`left`、`top`、`width`、`height`、`pivot` 和 `parent`，可选 `joint_radius`、`joint_anchor`、`mesh_joint`、`ground_pin`、`binding`、`role` 和 `variants`。清单的 `width`、`height` 与静止姿势相同。所有部件必须精确还原静止姿势：导出每个图层时不要带混合模式或图层效果，`left` 和 `top` 填该图层在画布上的偏移，例如把每个图层按画布大小导出并记录各自的裁切位置。不一致时会写明有多少像素不同、第一个不同的像素，以及覆盖它的部件。已知父级的部件可以省略 `pivot`：系统会取它与父级共有像素的中心作为建议支点，并在 `build-report.json` 的 `proposedJoints` 中列出——请通过试播检查肩、肘和髋。

`job.json` 中的 `scale` 会让最大的部件放得进 2048 像素的图集页；部件较小时可以调大以获得更多细节。分层 OpenRaster 文件和部件图片保持原始分辨率。
