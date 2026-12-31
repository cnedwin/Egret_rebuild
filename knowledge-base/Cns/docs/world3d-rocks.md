# World3D 岩石

[English](../../en/docs/world3d-rocks.md) | 简体中文

用 `createRockGeometry3D` 生成岩石形状，用 `createRockMaterial3D` 表现表面细节。已知落点时用 `fitRock3D` 贴合地形，需要成片分布时用 `createRockPlan3D`。四者都从 [World3D](world3d.md) 入口导入。CPU 生成共享原型、计算落点，GPU 绘制实例并为可见表面着色。

## 沿岸摆放共享同一原型的岩石

下面的示例在 16 × 16 米的斜坡上摆放砂岩。地面和[水面](world3d-water.md)需单独绘制。要匹配示例中的地形，沿 +Z 每前进一米，地面升高 8 厘米。把实例批次放在场景原点，保持无旋转、单位缩放。

```js
import {
  Scene3D, InstancedMesh3D, createAmbientLight3D, createDirectionalLight3D,
  createRockGeometry3D, createRockMaterial3D, createRockPlan3D
} from '@egret/engine/world3d';

const scene = new Scene3D();
scene.addChild(createAmbientLight3D({ intensity: 0.35 }));
scene.addChild(createDirectionalLight3D({ intensity: 1.6 }));

const size = [1.2, 0.7, 0.9];
const plan = createRockPlan3D({
  seed: 81, version: 'v1', layer: 'bank', cellCm: 120,
  rocks: [{ kind: 'sandstone', size, weight: 1, spacingCm: 175 }],
  sample: (xCm, zCm) => ({ heightCm: Math.round(zCm * 0.08), density: 650 })
});
const points = plan.region(-8, -8, 16, 16);
const geometry = createRockGeometry3D({ kind: 'sandstone', seed: 147, detail: 2 });
const material = createRockMaterial3D({
  kind: 'sandstone', color: 0xc2a17c, waterLevel: 0, wetBand: 0.23, moss: 0.2
});
const box = geometry.boundingBox;
const scale = size.map((length, i) => length / (box[i + 3] - box[i]));
const rocks = scene.addChild(new InstancedMesh3D(geometry, material, points.length));
points.forEach((point, i) => {
  rocks.setTransformAt(i, point.position, point.rotation, scale.map(s => s * point.scale));
  rocks.setColorAt(i, ...point.tint);
});

function releaseBank() {
  rocks.removeFromParent();
  geometry.dispose();
  material.dispose();
}
```

`size` 表示模型在局部坐标下的完整宽、高、深，单位为米。原型的包围盒中心在原点，最远的顶点距原点一个单位，三个轴的跨度都可能小于二。用各轴实际跨度作除数，能让模型与落点计算使用的尺寸吻合。`point.scale` 只乘一次。若直接把标称尺寸的一半作为单位半径模型的缩放，埋深较小时岩石可能悬空。

每次调用几何或材质创建函数都会生成新资源。可以让多个批次共享资源，等所有使用方都不再需要时再调用 `releaseBank()`。有多类岩石时，按种类、原型和细节档位分组。用 `point.variant` 从少量固定种子中选择原型，例如 `seeds[point.variant % seeds.length]`。

## 选择几何和材质细节

| `kind` | 形状 | `detail` 为 0 / 1 / 2 / 3 时每个实例的三角形数 |
| --- | --- | --- |
| `basalt` | 玄武岩，六面柱状，端面倾斜，边角有缺口 | 36 / 144 / 576 / 2304 |
| `sandstone` | 砂岩，层理倾斜，较软的岩层向内凹陷 | 48 / 192 / 768 / 3072 |
| `cobble` | 圆石，轮廓圆润，法线平滑 | 48 / 192 / 768 / 3072 |
| `granite` | 花岗岩，有断面和矿脉 | 48 / 192 / 768 / 3072 |

几何默认使用 `granite`、无符号 32 位种子 `seed: 1` 和 `detail: 2`。封闭的索引网格带有位置、按面积加权的法线和线性 RGB 乘色。不同细节档位保持同一种子。粗模切换时轮廓仍可能变化，尤其是 0 档与 1 档之间。根据实际机位选择切换距离，检查轮廓与阴影。大范围场景可参考[按距离选择细节的实例](world3d-mass-instances.md)。

岩石使用标准材质，默认启用顶点色。材质有独立的无符号 32 位种子 `seed`，默认为 0。纹理按物体空间生成，跟随实例移动和转动。`scale` 控制每个局部单位的纹理密度，范围为 0.0001 到 1000，默认 1。`strength`、`bump`、`moss` 分别控制颜色变化、凹凸和苔藓覆盖，范围均为 0 到 1，默认值依次为 0.8、0.55、0。苔藓偏向朝上的表面。可选的 `waterLevel` 是固定的世界 Y 坐标，湿润带高度 `wetBand` 默认 0.22 米，不跟随每一道波浪。这些效果无需 UV。若另加需要 UV 的贴图，请为网格补充相应的纹理坐标。

## 让指定位置的岩石贴合地形

```js
import { fitRock3D } from '@egret/engine/world3d';

const pose = fitRock3D({
  x: -2, z: 3, size: [1.2, 0.7, 0.9], yaw: Math.PI / 5,
  maxTilt: Math.PI / 8, burial: 0.32,
  heightAt: (x, z) => z * 0.08
});
```

把 `pose.position` 和 `pose.rotation`（按 XYZW 排列的四元数）传给 `setTransformAt`。`heightAt` 的输入和输出都以米计。先沿旋转后的占地范围采样四点估计坡度，再取五个支撑点确定倾斜后的位置。`yaw` 以弧度计，默认 0。两种落点接口都接受 `maxTilt` 和 `burial`。最大倾角 `maxTilt` 范围为 0 到 π/2，默认 π/6。埋入比例 `burial` 范围为 0 到 1，默认在平地上埋入完整高度的 0.3。悬崖、凹坑和叠放的岩石需单独检查。贴地计算只采样高度场，不求解网格碰撞。

## 查询稳定的落点

- 指定一到四种不同的岩石。`cellCm` 为 10 到 100000 厘米。`spacingCm` 必须是正整数，最多跨四格，且不超过 100000 厘米。两个落点之间取两者要求的较大间距。选择间距时要考虑缩放后的最大占地范围。
- `sample(xCm, zCm)` 接收整数厘米坐标。返回整数高度 `heightCm` 和以千分数表示的整数密度 `density`，密度为 0 到 1000。每条规则的 `weight` 为 1 到 10000 的整数。可选的 `habitat` 把采样中的整数字段映射到 `[低值, 峰值, 高值]` 适宜度区间。
- 返回 `null` 表示此处禁止摆放。支撑点不合适时保留空位。地形数据尚未就绪时返回 `undefined`，这与 `heightAt` 缺少采样值一样，都会抛出 `RockTerrainUnavailable3D`，其中的坐标以米计。加载地形后重试。查询范围之外的邻格和支撑点也要准备数据。
- `region(x, z, width, depth)` 不含上界。`tile(i, j, size)` 使用地块索引，默认边长 128 米。`query(x, z, radius)` 包含圆周。这些距离以米计，取整到厘米。一次查询含邻格在内最多覆盖 262144 格。
- 保持采样结果可复现。`at(id)` 查找已接受的落点，标识无效或落点不存在时返回 `undefined`。用 `rock:seed:version:layer:i:j:0` 作为存档变更的键。地形、规则或网格改变时更新 `version`。`version` 和 `layer` 都可使用 1 到 48 个 ASCII 字母、数字、连字符或下划线。

## 在林岸礁石样例中对照

打开 `/examples/open-world/lab.html?name=rock-cove&backend=webgpu&time=2&on=ledge`，切换 `rocks` 或在地址后加 `&off=rocks` 查看原始形状。保持机位和时间不变，再用 `backend=webgl2` 对照。样例保留原始水平落点，调用 `fitRock3D` 贴地，并按固定机位选择细节档位。开关同时改变放置高度、形状、着色和阴影。确定性能预算前，请分别测量这些开销。
