# World3D 角色着色：皮肤、头发、眼睛与丝绸

[English](../../en/docs/world3d-characters.md) | 简体中文

[World3D](world3d.md) 有四种给近处人物用的材质：光能透进去的皮肤、用面片做的头发、隔着角膜看的眼睛，还有丝绸。每一种都用一个数 `stylization` 从写实过渡到手绘的样子。它们适合大型写实开放世界里的主要角色；只占几个像素的远处人物用标准材质就够。没用到它们的场景，画法和以前一样。

## 最短的用法

```js
import {
  createCharacterHead3D,
  createEyeMaterial3D,
  createHairMaterial3D,
  createSilkMaterial3D,
  createSkinMaterial3D
} from '@egret/engine/world3d';

const face = createSkinMaterial3D({ map: skin, normalMap: pores, roughness: 0.48, thickness: 0.04, curvature: 200, thicknessMap, faceShadowMap });
const hair = createHairMaterial3D({ map: strands, strandMap });
const eyes = createEyeMaterial3D({ map: iris });
const robe = createSilkMaterial3D({ map: pattern, side: 'double' });

const head = createCharacterHead3D(bones.head, { materials: [face, hair, eyes] });
// `show` 的 `mixers` 会在这之后才推进动画，所以动画也在这里推进。
app.show(scene, camera, {
  onUpdate: dt => {
    mixer.update(dt);
    head.update(); // 动画之后、画场景之前
  }
});

for (const material of [face, hair, eyes, robe]) material.stylization = 0.6;
```

这些材质和别的材质一样放在 `Mesh3D` 上，骨骼、变形目标和影子照常可用。标准材质的字段都有效：`color`、`map`、`normalMap`、`roughness`、`occlusionMap` 等。每一种特有的参数在创建时给，以后用 `material.set(name, value)` 改，用 `material.get(name)` 读，用 `material.setMap(name, texture)` 换贴图。`set` 不产生垃圾，可以每帧调用。名字写错或数值超出范围会抛出 `WORLD3D_INPUT_INVALID`，并说明允许什么。

## 从写实到手绘

`stylization` 不写就是 0。中间的值把两种样子平滑地混在一起，不会突然跳变。到 1 时，光分成明暗两块，暗部带颜色，表面转过去的地方描一道细线，受光的边缘发亮。

| 名字 | 作用 | 皮肤的默认值 |
| --- | --- | --- |
| `shadowColor` | 暗部的颜色 | `[1, 0.8, 0.8]` |
| `shadowEdge` | 一处要多亮才算亮部 | 0.42 |
| `shadowSoftness` | 明暗交界宽度的一半 | 0.06 |
| `contour`、`contourColor` | 描线 | 0.35 |
| `rim`、`rimWidth`、`rimColor` | 边缘的亮光 | 0.35、0.3 |

`stylization: 0` 时这些都不出现。同一个人的所有材质要用同一个数，不然手绘的脸会接在写实的脖子上。

## 皮肤

光在皮肤下面散开 `scatterDistance` 米，红光散得最远，所以弯曲处的明暗交界会变软、带一点红。`curvature` 是表面半径（米）的倒数：胸口约 10，手臂约 60，手指约 130。`thickness` 以米计，让背后的光透过耳朵和手指；默认 0，不透光。一张 `thicknessMap` 同时控制两者：红乘以 `thickness`，绿乘以 `curvature`。长度都以米计，场景用别的单位时要换算。

`faceShadowMap` 用美术画好的脸部阴影代替自动算出的阴影。红色记录每个点的界限：水平方向的光朝头部自己的 +X 那边转过多大角度，这个点就进入暗部，数值是 (1 − cos 角度) / 2；绿色是朝 −X 那边的同一件事；蓝色是这张图在哪里有效。它随 `stylization` 增大而逐渐接管，并且需要 `createCharacterHead3D`。光从头顶正上方或正下方来时不分左右，这张图会让位给自动画出的阴影。

## 头发

头发由画着发丝的面片组成，按 `map` 的透明度裁剪。发丝沿贴图坐标的 v 方向走，也可以由 `directionMap` 指定。**几何体要带切线**，不然高光里会看出一块块三角形。高光有两道，一道白色，一道带头发自己的颜色，后一道的强度是 `secondary`，默认 0.3 相当于真实的发丝；背后来光时发丝边缘会亮。

`strandMap` 把高光打散：红色让每根发丝的高光前后错开，0.5 表示不动；绿色表示这根发丝露在外面多少。`flatten` 把整个头当成一个球来受光，面片就不显眼了；它需要 `createCharacterHead3D`。

发丝边缘有两种处理，自动选择：

- 没有时间抗锯齿时，把透明度摊到每个像素的四个采样上。请保持 `antialias` 或 `postProcess.msaa` 打开。
- 有时间抗锯齿时，边缘像素用每帧都变的细颗粒取舍，多帧合起来就是柔软的头发。`dither: true` 在没有时间抗锯齿时也画颗粒，而且固定不变，只有自己另外做滤波时才用得上。

两种情况下影子都保持干净的裁剪。

## 眼睛

这种材质要求每只眼睛是一个单独的球，虹膜画在 `map` 上，圆心在 `irisX`、`irisY`，半径是 `irisRadius`，都用贴图坐标。视线经过角膜会弯折，落在更深处的虹膜上，所以转头时瞳孔会跟着移动。`pupil` 放大瞳孔，`limbus` 是虹膜外的深色圈，`caustic` 是灯对面聚起来的光，`lidShadow` 是上眼皮的影子，`catchlight` 是两块小小的窗户倒影，在暗处也让眼睛有神。

## 丝绸

`anisotropy` 把高光沿着垂直于丝线的方向拉长，`threadAngle` 是丝线的角度，下面还有一层柔和的 `sheen`。`secondColor` 和 `changeable` 做出随视角变色的闪缎。`luster` 是丝线反光的强弱，`translucency` 让光透过薄纱。`threadMap` 的红、绿决定丝线方向，蓝色缩放绒光和丝光，刺绣可以单独发亮。几何体没有切线也能用。

## 每个人一个头

`createCharacterHead3D(object, { materials, center, forward, up })` 告诉材质头在哪里、朝哪边。`object` 是头部的骨头或网格；`center` 是头的中心，`forward` 是脸的朝向，都用 `object` 自己的坐标。每帧摆好姿势后调用一次 `update()`。一份材质只属于一个头，下一个人用 `material.clone()`。克隆出来的材质共用贴图和着色程序。

## 关掉，以及用不了的地方

`material.enabled = false` 改画底下的标准材质，设置都保留。第一次切换会用到另一个着色程序：加载时在两种状态下各调用一次 `renderer.preparePipelines(scene, camera)`，就不会卡顿。

这些着色只在 WebGPU 上运行。WebGL2 和用原生方式绘制的打包游戏会显示底下的标准材质，颜色、贴图、粗糙度和绒光都一样，但没有皮肤散射、手绘效果和头发透光。画过一帧后看 `renderer.info.features`：`characterSkin`、`characterHair`、`characterEye`、`characterSilk` 会写着 `active` 或 `unavailable`。需要到处都一样的游戏，可以用两个后端都支持的[卡通材质](world3d.md#风格化与自定义材质)。

`disposeSubtree3D` 会连同 `material.maps` 里的贴图一起释放。保存场景时不会存这些材质特有的部分，读回来以后请在代码里重新创建。

## 近景的影子

影子贴图的 `bias` 是它深度范围的一个比例。太阳按几百米设置时，这个比例比一个头还厚，背后的光会从额头透出来。拍近景时，把 `shadow.far` 收到几米，把 `shadow.cascadeDistance` 收到镜头看得到的范围：

```js
Object.assign(sun.shadow, { far: 3, cascadeDistance: 2.5, bias: 0.0004, normalBias: 0.003 });
```

## 耗时

这是 Apple M4 Pro 上 WebGPU 所有绘制步骤合计的显卡时间，场景按画布大小绘制，取 40 到 60 帧的中位数，量了两到三轮。请比较两列的差别；各步骤会重叠，所以它们不等于一帧的时间。

| 例子里的场景 | 画布 | 标准材质 | 角色材质 | 差别 |
| --- | --- | --- | --- | --- |
| 一个人，占半屏 | 2560 × 1440 | 2.2 到 2.4 毫秒 | 2.8 到 2.9 毫秒 | 0.5 到 0.7 毫秒 |
| 十二个人 | 2560 × 1440 | 3.0 毫秒 | 3.5 毫秒 | 0.5 毫秒 |
| 一个人，占半屏 | 1920 × 1080 | 2.0 毫秒 | 2.4 毫秒 | 0.4 到 0.5 毫秒 |
| 十二个人 | 1920 × 1080 | 2.6 到 2.7 毫秒 | 3.0 毫秒 | 0.3 到 0.4 毫秒 |

2560 × 1440 下一个人，单独打开时皮肤约多 0.3 毫秒，头发和丝绸各 0.2 毫秒，眼睛 0.1 毫秒，误差 0.07 毫秒；一起打开比这几项相加要少。手绘和写实一样快。人物占屏幕越多，花的时间越多。

设了 `thickness` 的皮肤和头发，在暗处会再查一次太阳的影子。头发的面片一层叠一层，远处的人可以少放一些。

## 看例子

`examples/open-world/characters.mjs` 有一个占满半屏的人，还有一个十二人的场景，每人 256 根骨头，每个顶点受四根骨头影响。开关可以打开或关闭材质、换成手绘、让光从背后来，或者把五档 `stylization` 并排摆出来。所有形状和贴图都由代码生成。

## 没有验证的

上面的数字来自一台 Apple M4 Pro 上的 Microsoft Edge。Windows 显卡、手机、Safari 和 Firefox 没有试过。眼睛里的折射没有和光线追踪的画面比较过。
