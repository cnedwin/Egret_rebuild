# 工台取景、道具放样与手部接触检查

[English](../../en/docs/world3d-workbench.md) | 简体中文

用 [World3D](world3d.md) 把工件和漆箧一起放进卷页旁的画面，或用一组截面做出道具。[角色工坊](world3d-assembly.md)示例还能测量手、袖口和道具之间的距离。三个示例可以各自运行。

构建引擎后运行 `node tools/serve-example.mjs`，在这个服务上打开下文的地址。用 `backend=webgl2` 或 `backend=webgpu` 对照同一机位。

## 给卷页留出空间

打开 `/examples/open-world/lab.html?name=camera-fit&width=1280&height=720&time=0`，在地址末尾加上 `&off=case`。此时工件仍然完整，打开的漆箧却有一部分落在可见区域之外。恢复漆箧入镜，再用 `&on=left` 把卷页换到左边。还可以试试 1280 × 800 和 1464 × 600。样例在箧脚、托板和翻盖上共取了 20 个点，下面的简例只额外指定两个点。

```js
import * as W from '@egret/engine/world3d';

const camera = W.createPerspectiveCamera3D({ fov: 44, aspect: 16 / 9, near: 0.09, far: 950 });
const shot = W.fitCamera3D(camera, {
  bounds: [21.27, 2.48, 26.12, 22.51, 4.07, 26.55],
  points: [[23.202, 2.339, 26.6055], [23.063, 2, 26.574]],
  direction: [0, -0.128, -1],
  visible: [-0.99, -0.995, -0.105, 0.99],
  padding: 0.035,
  maxDistance: 5
});
if (shot.fits) {
  camera.setPosition(...shot.position).lookAt(...shot.target);
  camera.updateViewMatrices();
} else {
  console.log(shot.reasons, shot.clipped);
}
```

`fitCamera3D(camera, options)` 读取投影参数和缩放，保留相机的现有姿态。`CameraFitOptions3D` 中的世界包围盒依次写最小 XYZ、最大 XYZ。额外指定的点也用世界坐标。方向从相机指向主体。目标点在经过包围盒中心且垂直于该方向的平面内移动。如果指定 `up`，调用 `lookAt` 时也要传入同一个向上方向。简例把世界姿态应用于没有父节点的相机。

矩形使用与 `worldToScreenPoint` 相同的标准化设备坐标，顺序为 `[左, 下, 右, 上]`，范围为 −1 到 1，Y 轴向上。以左上角为原点的像素坐标换算成 `[2*x/width - 1, 1 - 2*y/height]`。可选的 `padding` 让每条边按标准化坐标向内收。如果四边要留相同的像素数，先在像素矩形上扣除边距，再做换算。

即使空间不足，`CameraFit3D` 也给出建议位置、目标点和距离。用 `&on=limit` 观察样例在距离受限时的机位。应用可以保留原构图，读取以下结果。

| 结果 | 检查方法 |
| --- | --- |
| `reasons` | `empty` 表示可用面积为零。`maxDistance` 或 `far` 会限制相机后退。固定缩放的正交相机还可能受 `width` 或 `height` 限制。 |
| `clipped` | 每条 `CameraClip3D` 列出越过的边界或深度限制。对于 `point`，`index` 指向输入点列表。对于 `corner`，位值 1、2、4 分别选择包围盒 X、Y、Z 的较大端。 |

`minDistance` 和 `maxDistance` 限制相机到目标点的距离。给矩阵舍入留一点余量。输入格式错误或使用自定义投影时会抛出 `WORLD3D_INPUT_INVALID`。镜头过渡和场景遮挡检查由应用处理。

## 用截面做道具

打开 `/examples/open-world/lab.html?name=loft`。粮袋在扎口处弯曲，陶罐在罐沿向内折返，船身有明显折舷。三个闭合模型分别使用 104、476、356 个三角形，共用一份带索引的几何体和一个材质。

用 `createLoftGeometry3D(sections, options)` 创建单个几何体。合并部件时，`appendLoft3D(builder, sections, options, part)` 将变换后的副本加入构建器，并释放临时几何体。默认保留顶点颜色，在材质上打开 `vertexColors` 即可显示。

```js
import * as W from '@egret/engine/world3d';

const rings = [
  { center: [0, 0, 0], radius: [0.2, 0.15], color: 0xa47548 },
  { center: [0, 0.25, 0], radius: [0.26, 0.2], color: 0xdcb570 },
  { center: [0.06, 0.5, 0], radius: 0.05, color: 0x674323, hard: true },
  { center: [0.07, 0.55, 0], radius: 0.09, color: 0xc38f56 }
];
const builder = W.createGeometryBuilder3D();
for (const x of [-0.3, 0.3]) {
  W.appendLoft3D(builder, rings, { segments: 9 }, { position: [x, 0, 0] });
}
const pair = new W.Mesh3D(builder.build(), W.createStandardMaterial3D({ vertexColors: true }));
```

每个 `LoftSection3D` 给出三维中心，再选用正数 `radius`（一个半径或两个半轴长），或用二维点按逆时针排列成不自交的 `contour`。末尾不用重复起点。相邻截面按索引一一对应。整圈用 `color` 设色，逐点设色用 `colors`。在中间一圈设置 `hard` 可以沿该圈分开两侧法线。

`LoftGeometryOptions3D` 的 `axis` 默认为 Y。沿 X、Y、Z 放样时，轮廓的局部坐标轴依次为 (Y, Z)、(X, −Z)、(X, Y)。末圈中心在指定轴上的坐标必须大于首圈。中间允许折返，需检查生成的表面是否自交。

- 使用 2–2048 圈，每圈 3–256 个点，输入总计最多 65,536 个点。`segments` 默认取首个自定义轮廓的点数，没有时取 16。所有轮廓的点数必须一致。
- `hardCorners` 接受纵向折边的点索引列表或 `'all'`。`caps` 可选 `'start'`、`'end'`、`'both'`（默认）或 `'none'`。侧面 U 在第零个点接缝，V 默认从 0 到 1 等分，也可以逐圈指定 `v`。

## 角色摆好姿势后检查接触

打开 `/examples/open-world/lab.html?name=contact&time=2.56667`。加上 `&on=inset`，把 `tube` 动作第 17 帧的一个袖缘顶点向内移。`tube-cuff` 应只在这一帧报错。用 `&on=wide` 看全身，用 `&off=check` 暂停测量。在 `window.lab.ready` 完成后调用 `window.lab.context.contactReport()` 查看结果。

检查工具位于 `examples/open-world/atelier/contact.mjs`。在仓库根目录以模块方式运行以下示例，可以检查四段动作，每段 30 个姿势。

```js
import * as W from '@egret/engine/world3d';
import { createContactStudy } from './examples/open-world/atelier/contact-study.mjs';

const study = createContactStudy(W, { debug: false });
try {
  for (let step; (step = study.pose()); ) study.check.sample(step);
  for (const row of study.check.report()) {
    console.log(row.id, row.status, row.samples, row.worst?.frame, row.worst?.gap);
  }
} finally {
  study.dispose();
}
```

检查其他姿势时，从这个示例模块调用 `createContactCheck(W, { points, rules, debugRoot })`。为测量点指定节点和可选的局部偏移，或指定使用工坊四权重蒙皮的网格与顶点索引。动画和逆向运动学更新完成后，每个姿势调用一次 `sample({ action, frame, time })`。时间按动作内的秒数计，采样区间为 `[start, end)`。

每条规则指定 `a`、`b` 两个点。间隙等于两点距离减去 `radius`，默认用世界单位，指定 `space` 后改用该节点的局部单位。`xy` 测量平面距离，`x`、`y`、`z` 测量 A 减 B 的有符号分量。允许的间隙为 `[min - overlap, max]`。`contact` 单独统计靠近的帧数，缺帧会中断连续记录。

用 `report()` 读取采样数、违规次数、最长连续接触和余量最小的帧。没有样本的规则标为 `untested`。新一轮用 `reset()` 清空记录，结束时用 `dispose()` 释放调试标记。测量只覆盖选定的点，其他部位的相交、遮挡和衣料运动仍需看画面。
