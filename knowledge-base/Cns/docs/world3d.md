# World3D 场景图与渲染器

[English](../../en/docs/world3d.md) | 简体中文

## 目的与范围

World3D 是白鹭的可选保留式 3D 场景图。应用构建由相机、灯光和网格组成的树，可在帧间自由修改，再交给渲染器绘制。

[工台示例](world3d-workbench.md)介绍如何在卷页旁取景、连接截面制作道具，以及在动画更新后检查手的位置。

模块提供三个显式入口。默认 Engine、Canvas 和共享 2D 入口不会加载其中任何内容。

| 入口 | 内容 |
| --- | --- |
| `@egret/engine/world3d` | 不依赖 DOM 的核心：数学、场景图、几何、材质、纹理、灯光、相机、动画、拾取、粒子、辅助对象和 glTF 读取器 |
| `@egret/engine/webgl2/world3d` | WebGL2 渲染器、轨道控制器、浏览器加载器、Engine 时钟绑定和精简宿主 |
| `@egret/engine/webgpu/world3d` | WebGPU 渲染器，以及相同的控制器、加载器、绑定和宿主 |

设计参考了 Three.js 公开文档中的概念：带惰性世界矩阵的可变场景图、按最少状态切换排序的逐帧渲染列表、按需编译的材质变体，以及混合动画动作的混合器。实现为第一方独立编写，未复制或改写 Three.js 源码。命名遵循白鹭惯例：工厂函数、`3D` 后缀、明确的所有权与销毁。

## 约定

- 右手坐标系，+Y 向上。相机和灯光沿自身 -Z 轴朝向。矩阵为列主序 `Float32Array(16)`。
- 角度使用弧度；透视视场角例外，为垂直方向、单位为度。
- 颜色为线性 RGB。工厂函数也接受 `0xRRGGBB` 形式的 sRGB 数值并自动转换。渲染器在输出时编码为 sRGB。
- 纹理坐标 V = 0 对应存储的第一行。内置基础几何体的 V 轴向上，因此 `loadTexture3D` 默认翻转行；glTF 纹理不翻转。
- 错误为带稳定 `code` 的 `World3DError`，例如 `WORLD3D_INPUT_INVALID`、`WORLD3D_BUDGET`、`WORLD3D_DISPOSED`、`WORLD3D_GLTF_INVALID`、`WORLD3D_GLTF_UNSUPPORTED` 和 `WORLD3D_CONTEXT_UNAVAILABLE`。

## 哪个入口有什么

`@egret/engine/world3d` 包含场景、几何体、材质、物理、导航、地形，以及其他一切不需要页面的部分。后端入口 `@egret/engine/webgl2/world3d` 和 `@egret/engine/webgpu/world3d` 包含以上全部，外加需要页面、画布或 GPU 的部分。从核心入口导入下面这些会报"缺少导出"：

| 只在后端入口里 | |
|---|---|
| 渲染器与应用 | `createWebGL2Renderer3D` / `createWebGPURenderer3D`、`createWorld3DApp`、`createWorld3DHost`、`createWorld3DView`、`startWorld3DLoop`、`pickWorld3DBackend`、`pickWorld3DQuality`、`isSoftwareRendered3D`、`createDynamicResolution3D`、`createWorld3DStats` |
| 叠加在画面上 | `createWorld3DOverlay`、`createScreenMarkers3D` |
| 后处理 | `createAtmosphere3D`、`createCustomPost3D`、`createPostProcessSettings3D` |
| 控制器 | `createOrbitControls3D`、`createFlyControls3D`、`createFollowControls3D`、`createTransformControls3D` |
| 声音 | `createAudioListener3D`、`createPositionalAudio3D` |
| 从页面加载 | `loadTexture3D`、`loadCubeTexture3D`、`loadGltfFromUrl3D`、`captureCubeTexture3D`、`registerWorld3DAssets` |
| `play3d` | 只在 WebGL2 入口 |

## 场景图

`Object3D` 用类型化数组保存位置、单位四元数和缩放，提供 `setPosition`、`setRotation`、`setQuaternion`、`setScale`、`rotateOnAxis`、`lookAt` 和 `setMatrix`。直接写入数组后需要调用 `markTransformDirty()`。局部和世界矩阵只对脏节点及其后代重新计算，静态子树每帧没有开销。

层级沿用熟悉的白鹭名称 `addChild`、`addChildAt`、`removeChild`、`removeChildren`、`getChildAt` 和 `numChildren`。节点只有一个父节点，加入其他父节点即为移动。成环、把场景作为子节点以及超过 256 层的深度会被拒绝。`clone()` 复制子树，几何和材质按引用共享。蒙皮网格的骨骼若随它一起被复制，副本就由复制出的骨骼驱动，这些骨骼与源共用逆绑定矩阵，因此克隆出的角色站在自己的位置并独立播放动画；不在被复制子树中的骨骼保持原样。

`Scene3D` 是根节点，包含背景（颜色、立方体纹理或无）、用于基于图像照明的可选环境立方体，以及可选的线性或指数雾。线性雾在 `near` 与 `far` 之间按 smoothstep 曲线渐入；指数雾覆盖颜色的 `1 - exp(-(density × distance)²)`，即平方指数。

## 几何、材质与纹理

`Geometry3D` 保存具名的 `Attribute3D` 数组（`position`、`normal`、`tangent`、`uv`、`uv1`、`color`、`joints`、`weights`）、可选索引、材质分组和变形目标。拓扑支持三角形、线段、线带和点。每个索引都必须指向一个顶点，因此应先设置位置再设置索引；没有位置的几何体不接受索引。`Uint16Array` 或 `Uint32Array` 索引按原样保存，列表在 65535 个顶点以内存为 16 位，超过时存为 32 位。顶点超过 65535 个时，16 位索引不能含 65535：WebGL2 总是、WebGPU 在条带拓扑中把这个值当作图元重启，而不读取顶点。合并的几何体和批次按合并后的顶点数选择索引宽度，因此超过 65535 个顶点的合并使用 32 位索引。glTF 图元保留 32 位索引；8 位和 16 位索引在图元超过 65535 个顶点时改用 32 位。包围盒和包围球带缓存，并保守地包含变形目标。`computeNormals()` 和 `computeTangents()` 可补齐缺失数据。切线的 w 是所在顶点的手性。纹理在接缝处镜像时，两侧共用的顶点会被复制，使每一侧保留自己的切线空间；几何体因此多出顶点，其属性、变形目标和索引都换成新数组。模型矩阵含镜像（例如负缩放）时，两个渲染器都会翻转手性，镜像副本上的法线贴图仍按纹理所示的方向偏折光照。

`createGeometry3D` 检查写入后的浮点数，覆盖位置、UV、颜色和显式法线。显式切线通过 `geometry.setAttribute('tangent', new Attribute3D(data, 4))` 设置。分量出现非有限值时会抛出 `WORLD3D_INPUT_INVALID`，包括 `1e100` 这类转成 Float32 时溢出的数值。`error.detail` 给出属性名、顶点和分量，编号从零开始。底层属性和变形增量也受检查。

三角形列表每三个元素一组，线段列表每两个一组。有索引时按索引数计算，否则按顶点数计算。点和线带没有整除要求。空绘制、顶点重复但完整的退化三角形仍然有效。残缺图元会报告尾部的首个索引或顶点。例如 `[0, 1, 2, 0]` 即使显式提供法线，也会在索引位置 3 报错。分步组装时先设置拓扑，再设置索引。四个顶点可以等待六个索引，但不能直接当作两个无索引三角形绘制。计算法线和切线时会在替换结果前复查所需数组。

原地修改借用的数组后调用 `attribute.touch()`，修改位置时还要调用 `geometry.invalidateBounds()`。若 touch 失败，版本号不变，本次修改涉及的几何体会停止绘制，共享该属性的网格也一样。修复数据后再次调用 touch 即可。引擎无法撤销调用方已写入数组的值。如需替换失败时仍可绘制旧网格，请先构造独立的新属性，再交给 `setAttribute`。静态绘制不会反复扫描顶点数组。

属性的顶点数在构造时确定。可变长度缓冲区改变了数组长度时，请换用新属性或重新设置索引。改变可见范围时用 `setIndex`。旧版 JavaScript 裁剪代码在 `touch()` 前切换索引视图时，仍可使用原容量内、元素宽度不变的视图。不要将这种可切换的索引对象同时用作顶点属性。索引范围和图元完整性仍需通过检查。每次布局发生变化后，绘制前会按当前位置顶点数核对内置属性的顶点数和变形数据的长度。可分步替换数据，在绘制前重新计算法线。自定义属性保留自己的布局规则。原地编辑变形数据后，请对每个使用它的几何体调用 `setMorphTargets`。若替换失败，共享该缓冲区的网格会在绘制前复核已安装的变形数据。GLB 导出仍会报告过时的变形长度，写入零位移目标以保留权重顺序。

单面的表面无论被什么镜像，显示的都是同一面：节点、实例、人群成员或骨骼都一样。如果一次绘制中只有部分实例或骨骼把单面材质镜像，就没有一个正面方向适合全部三角形。此时两面都会绘制，再由着色器舍去其中一面，开销比剔除略大。在意这点开销时，把镜像的副本放进单独的 `InstancedMesh3D`。第一次这样绘制还需要一个单独的着色器程序；为了不在游玩途中停顿，请预先用绘制方式相同的对象做准备。对于实例或人群，用类、几何体和材质都相同的网格，其中放一个普通实例和一个镜像实例；真正的网格带逐实例颜色时，它也要带；真正的网格处在镜像的节点下时，它也要放在镜像的节点下。对于骨骼，用这个蒙皮网格本身或它的副本，并把一根骨骼摆成镜像。厚度缩放为 0 的部分按未镜像处理，光照与同样位置的平面卡片一致。

基础几何体工厂包括立方体、平面、球、圆柱、圆锥、圆环、胶囊和四边形。辅助函数可创建网格线、坐标轴和包围盒边线几何。

`Material3D` 是带 `shading` 模型的单一类：无光照、Lambert、Blinn-Phong 或金属度-粗糙度标准材质。它包含基础色与不透明度、基础色贴图、法线、金属度-粗糙度、遮蔽和自发光贴图，以及面向、Alpha 模式（不透明、遮罩、混合）、混合方式、深度测试与写入、顶点色、平直着色、线框和多边形偏移。标量和颜色修改在下一帧生效。增加贴图或改变 Alpha 模式等会影响着色器特性的修改，需要调用 `touch()`。两个后端对 `depthTest: false` 的理解都与 WebGL2 相同：绘制该材质时既不做深度测试也不写入深度，与 `depthWrite` 的值无关。阴影贴图不读取这两个标志，投射者在阴影贴图中始终进行深度测试并写入深度。7.3 之前，WebGPU 仍会为这样的材质写入深度，而 WebGL2 允许它在阴影贴图中关闭深度测试，使它投射不出阴影。

`normalMap` 的绿色通道指向 `v` 增加的方向。图片上传时翻转（`loadTexture3D` 就是这样）后，内置形状的 `v` 朝图片上方，因此适合绿色指向图片上方的贴图，多数工具都这样输出。`invertNormalMapY: true` 会翻转绿色通道，适用于两种情况：绿色指向图片下方的贴图（DirectX 风格）；或贴图的绿色指向上方，但坐标的 `v` 朝下。几何体带切线时，绿色的方向由切线的手性决定，这个选项同样会把它翻转。切线不会跟着基础贴图的变换转动：基础贴图有旋转或负的重复值时，不要给几何体加切线。方向不对时，光从上方照来，凸起看起来像凹坑。从表面的背面看，凸起就是凹坑。

`alphaMode: 'mask'` 的材质在 alpha 低于 `alphaCutoff` 处被裁掉。颜色通道为多重采样时（即开启 `antialias` 的画布，这是默认值，以及开启 `postProcess.msaa` 的后处理场景），两个渲染器都以 alpha to coverage 绘制这一裁剪：边缘在裁剪阈值附近展开到约一个像素宽，通道按这一比例覆盖每个像素的采样点，因此树叶和栅栏得到平滑的边缘，而不是锯齿。形状内部深处和外部远处的结果与原来的硬裁剪相同。材质只通过透明模式及其阈值表达透明测试，它们说明表面在哪里结束，而不说明边缘如何绘制，因此这一做法自动用于所有遮罩材质，不另设选项。阴影贴图、深度通道、渲染目标和其他单采样通道保持硬裁剪。边缘像素写入的颜色以覆盖比例作为 alpha，这只在以 `alpha: true` 创建的画布上可见。

`Texture3D` 封装自有 RGBA8 像素或不透明的宿主图像，带环绕、过滤、多级渐远、色彩空间、各向异性和 UV 变换。`CubeTexture3D` 接受六个面。`RenderTarget3D` 是离屏颜色目标，其 `texture` 可用作材质贴图。一个通道不能读取它正在绘制的目标：WebGPU 会拒绝整个通道，WebGL2 会把这次绘制当作反馈环拒绝。因此渲染器绘制某个目标时，采样该目标的材质改为读取透明黑色，这一帧的所有通道都是如此，包括阴影和深度通道；绘制到画布或其他目标时，同一材质照常读取该目标。显示自身相机画面的屏幕因此仍能绘制，只是在那幅画面中显示为黑色。在 WebGPU 上，渲染目标各行的上下顺序与图片相反；目标放在材质的哪个槽位，渲染器都会按正确的方向读取。`createGradientCubeTexture3D(zenith, horizon, ground)` 用三个 sRGB 颜色生成程序化天空，颜色以字节（0 到 255）给出；九个数都不超过 1 时按小数（0 到 1）理解。过去小数会被当成字节，天空几乎是黑的——《茶马古道》在软件渲染下看到的黑色天空盒就是这个原因，不是渲染器的问题。

几何、材质、纹理和渲染目标都是带 `version` 和终结性 `dispose()` 的资源。渲染器依据版本刷新 GPU 副本，并在资源销毁时退役这些副本。核心从不引用后端。

`disposeSubtree3D(root, {keep, detach})` 销毁一个场景或子树拥有的资源，并把它从父节点移除；`detach: false` 时保留在原位。子树拥有其网格使用的几何体和材质、这些材质持有的纹理，以及（若它是场景）它的背景、环境和覆盖材质，除非子树之外也有东西使用同一资源：它所在场景图中子树以外的节点，或 `keep` 中列出的任何对象。共享资源保持不变。引擎看不到游戏在所有场景图之外持有的引用，例如用来克隆的模型或留作后用的材质；请把它们列入 `keep`。渲染目标的纹理仍归其目标所有，所有精灵共用的四边形保留，地形、水面等自行创建了资源的节点通过它们自己的 `dispose()` 释放。调用返回它销毁的几何体、材质和纹理。

### 面部、发片、布料与湿润地表

`createMaterialPreset3D` 创建标准物理材质。传入颜色贴图，有线性法线贴图时也可以一起使用。四套预设沿用 WebGL2 和 WebGPU 的光照路径，工厂本身不创建纹理或额外的渲染通道。

```ts
const face = createMaterialPreset3D('skin', { map: faceColor, normalMap: pores })
const locks = createMaterialPreset3D('hair', { map: strandCards })
const robe = createMaterialPreset3D('cloth', { map: dye, normalMap: weave })
const path = createMaterialPreset3D('wetGround', {
  map: stone, normalMap: cracks, wetness: 0.78
})
renderer.toneMapping = 'aces'
```

- `skin` 降低法线和遮蔽强度，保留原有肤色，用宽高光表现面部，不添加清漆层。
- `hair` 给双面发片加上略冷的边缘光泽，并用写入深度的透明度蒙版处理交叠，默认裁剪阈值为 0.42。整块头发网格可传入 `alphaMode: 'opaque'` 和 `side: 'front'`。
- `cloth` 在粗糙的底层上叠加偏暖的宽幅光泽。将织纹放在法线贴图里，让它随衣服运动。
- `wetGround` 接受 0 到 1 的 `wetness`，默认为 1。水量越高，漫反射颜色越深，细小起伏越柔和，反射越清晰。可把已有的平面反射纹理传给 `reflectionMap`。干燥时跳过镜面纹理。

标准材质参数可以覆盖默认值。这些预设利用现有光照模型近似高光效果，不模拟次表面散射或单根发丝。近景特写可以在帧预算允许时启用已有的后处理链。先校准曝光，再添加泛光，避免丢失面部层次。

镜头附近的人物可以用[角色材质](world3d-characters.md)：皮肤下的透光、沿发丝的高光、隔着角膜的眼睛，还有手绘风格。

## 灯光与阴影

环境光和半球光提供间接光。平行光、点光源和聚光灯为精确光源。一帧最多使用四个平行光、八个点光源和四个聚光灯。点光源或聚光灯点亮的数量超过上限时，每帧保留对相机最重要的几盏：先保留能照到相机所见之处的灯，再按强度除以一加距离平方取最亮的。点光源在 `range` 覆盖相机时算作照得到；聚光灯在其光锥（截止于 `range`）与相机视锥相交时算作照得到，检测用包围光锥的最小球，因此位于相机后方、背向视野照射的聚光灯，会把位置让给从远处照亮视野的聚光灯。没有设置范围或投射阴影的灯总是算作照得到。保留下来的灯仍按场景顺序排列。八盏之外的点光源，按同样的重要程度再取最多 256 盏，改为按屏幕分块照明（分块前向光照）：每帧为视口的每个分块列出范围覆盖它的灯，像素只累加这些灯。它们和那八盏一样提供漫反射和高光，但不投射阴影，因此分块照明的灯需要设置 `range`。`renderer.info.lightsTiled` 记录这些灯的数量；设置 `renderer.tiledLights = false` 则改为舍去。`renderer.info.lightsDropped` 记录被舍去的灯数。灯被舍去或重新保留时是立即切换的，灯很多的场景在会看出来的地方应按距离渐变强度。超出的平行光仍按遍历顺序忽略。

标准材质按粗糙度和观察角度反射 `scene.environment`。没有环境贴图时，它改为通过同一近似反射环境光和半球光：环境光，加上反射方向朝上时半球光的天空色、朝下时的地面色。金属没有漫反射颜色，否则只会显示直接光源的高光，在仅有环境光时显得发黑或平淡；非金属会多出一层朝掠射角增强的微弱光泽。材质的 `environmentIntensity` 像缩放环境贴图一样缩放这一反射，设为 0 即可关闭。有环境贴图时，场景的绘制与原来相同。

平行光和聚光灯可以投射阴影。最多四个阴影灯光共用一张深度图集，各占四分之一，并用 3x3 比较核过滤。图集边长由渲染器的画质决定。`shadow.mapSize` 是灯光在其四分之一区域一角绘制所用图块的边长（以纹素计）：默认值 0 占满这四分之一，正值向下取整为整纹素并以四分之一为上限，因此较小的图块绘制量更少、阴影更柔。点光源的四个面、分级灯光的每一级都使用它。过滤半径仍以纹素计，每个采样点都至少保持在图块内半个纹素处，因此灯光不会读到相邻图块的深度。`light.shadow` 设置体积、偏移、法线偏移和过滤半径。网格通过 `castShadow` 和 `receiveShadow` 选择参与。平行光把 `shadow.cascades` 设为 2 到 4 时，阴影按到相机的距离分级。每一级占用图集的一格，覆盖视野中的一段，最远到 `shadow.cascadeDistance`；`shadow.cascadeLambda` 让分割距离在均匀（0）与对数（1）之间变化。各级的体积是对齐到整纹素的包围球，相机移动或转动时阴影边缘保持稳定，相邻两级在接缝处混合。每个场景只有一个灯光分级，它的各级计入图集的四格。

### 用较简单的模型投影

投影物体落在阴影的哪几级里，阴影贴图就把它的全部三角形各画一遍。因此精细的人物往往先把阴影拖慢，画面本身反而还不慢。可以让一个较简单的网格替它投影：网格的 `layers` 不在相机的 `layerMask` 里时，不会被画出来，但仍会投影。把精细网格的 `castShadow` 关掉，再把简单网格绑到同一副骨架上：

```ts
const SHADOW_ONLY = 1 << 30
body.castShadow = false
figure.addChild(simpleBody)
simpleBody.bind(body.skeleton!, body.bindMatrix)
simpleBody.layers = SHADOW_ONLY
simpleBody.castShadow = true
simpleBody.pickable = false
camera.layerMask &= ~SHADOW_ONLY
```

- 每个相机都有自己的 `layerMask`。镜子、小地图等其他相机也要去掉这一位，调用 `captureCubeTexture3D` 时传入 `layerMask`。`Water3D` 会跟随正在绘制它的相机。
- 超出 `cullDistance` 的网格既不画也不投影。简单网格的这个距离，按影子可以消失的远近来设。
- 射线会碰到每一层的网格，所以示例里设了 `pickable = false`。
- 简单网格的表面要略微收在精细网格里面。凸出来的地方，会在精细网格上留下暗斑。

在 Apple M4 Pro 上以 2560 × 1440 绘制十二个人物，每人 12 万个三角形，换成 2.4 万个三角形的网格投影后，一帧的三角形从 899 万降到 437 万。打开环境光遮蔽时，WebGPU 一帧从 6.6 毫秒降到 5.6 毫秒，WebGL2 从 9.5 毫秒降到 9.4 毫秒；关闭时分别从 5.5 毫秒降到 5.2 毫秒、从 7.4 毫秒降到 6.7 毫秒。两张画面平均相差 0.1 级（满级 255）。

树木、石头等大量不动的物件会自己挑用哪个模型投影，见[海量物件与替身图](world3d-mass-instances.md)。

### 地面接触软阴影

手机上绘制一群角色时，将 `new ContactShadows3D(capacity, color)` 加入场景一次。所有可见接触点共用一次透明实例绘制，关闭阴影贴图后依然可用。每个软边椭圆贴合一个平面。调用方以批次局部坐标传入角色脚下的地面位置和朝上的法线。若脚下悬空没有承影面，就跳过该点。批次本身不查询光源或地形。

```ts
const shadows = scene.addChild(new ContactShadows3D(64))
function showFeet(renderHeight: number) {
  shadows.beginFrame(camera, renderHeight)
  for (const foot of feet) {
    shadows.addContact(foot.x, foot.groundY, foot.z, {
      radiusX: 0.13, radiusZ: 0.23, normal: foot.normal, yaw: foot.yaw,
      height: Math.max(0, foot.y - foot.groundY), maxHeight: 0.6
    })
  }
}
```

移动批次和相机之后调用 `beginFrame(camera, renderHeight, minRadiusPixels = 1)`。传入场景实际渲染目标的像素高度，阴影预算就会跟随动态分辨率。投影半径按地面椭圆的较长半轴和中心深度估算。从两倍阈值缩小到阈值时，阴影会平滑淡出。多个独立相机共用接触点时，可改用 `clear()` 复用缓冲区并关闭按视图筛选。

`addContact` 跳过接触点时返回 false。抬脚时椭圆变宽，不透明度按剩余高度比例的平方衰减，到 `maxHeight` 时完全消失。可用 `lift` 沿法线略微抬高平面来防止闪烁。应为可见接触点预留足够容量，超出容量继续添加会抛出 `WORLD3D_BUDGET`。从父节点移除批次后，调用 `dispose()` 释放几何、纹理和材质。

## 网格、实例化、蒙皮与变形

`Mesh3D` 把几何与一个材质或按分组的多个材质组合。`InstancedMesh3D` 用逐实例矩阵和可选的 RGB 或 RGBA 颜色多次绘制同一几何。`Sprite3D` 是始终朝向相机的四边形。

`InstancedMesh3D` 的 `count` 决定实例数组开头有多少项参与绘制，改变它会刷新整批实例的裁剪包围体。`count` 是普通字段，写入什么就保存什么，子类也可以重新声明它。绘制、裁剪包围体、拾取和保存场景都把它当作 0 到 `capacity` 之间的整数：更大的值（包括 `Infinity`）按 `capacity` 计，小数取整数部分，负数或 `NaN` 按 0 计。它们也只计到网格当前实例颜色数组容纳的最后一行：调用方赋给 `instanceColors` 的数组不足 `count` 行时，WebGL2、WebGPU 和运行时 SDK 的原生播放器都只绘制这些行，包围体、拾取和保存场景也按同样的行数计算。缓冲区按全部容量分配。WebGL2 创建时填充整个缓冲区，按流跟踪已上传范围。WebGPU 首次只写活跃行，新增可见行可直接追加，无需重新分配。在已上传且未修改的范围内先缩小再扩大可以复用原数据。

用 `setMatrixAt` 或 `setTransformAt` 修改变换，用 `setColorAt` 修改颜色。布局已驻留时，WebGPU 只写普通实例中变化的字段，矩阵写 64 字节，RGB 写 12 字节，RGBA 写 16 字节。重复修改同一字段只写一次。`count` 范围以外的修改在对应行可见时生效。每个渲染器独立跟踪每个网格最近 64 次设置操作。超过记录范围、替换底层数组或改变布局时，可能需要重传整个活跃范围。**直接编辑数组后要递增 `instanceVersion`**，即使同时调用了设置方法也一样。这会同时标记矩阵和颜色，渲染器也会重新查找哪些实例是镜像的。压缩后的蒙皮人群仍一起更新变换、颜色和动画。

石门关阈值复现在 Edge 158.0.4370.33、RTX 5090 Laptop、ANGLE D3D11 上分别让两种标准材质的可见普通网格从 7 个增至 8 个。提交 `450bb9e` 上，传普通网格预热只用 0.2 ms，但首次合批提交仍需 486.3 ms，并同步查询两次链接状态。启用合批变体预热后，准备耗时 248.1 ms，首绘提交 1.0 ms，绘制期间零次查询；同一修复版本不预热的首绘为 506.0 ms。两个实例化程序都仍在编译时，用已就绪的普通程序提交耗时 0.7 ms。同卡屏蔽 KHR 扩展后，准备耗时 262.5 ms，首绘 0.9 ms。各组使用独立的新浏览器会话，耗时均为 CPU 墙钟时间。首帧及复绘的 640 × 360 RGBA 回读均与原版一致；仅关闭两个箱体的投影会改变浏览器画布截图中的 146 个像素。

在 Windows Edge 157、RTX 5090 Laptop GPU 上复跑《风雪山神庙》`61c83e67`，固定 WebGL2 高画质、960×600 输出。按 A/B/B/A 顺序运行四轮，每轮采集 480 个前台帧。原生绘制和缓冲上传通过另一次诊断采集计数。两组均只初始化一次 1,100 片雪花的颜色。矩阵每帧上传 70,400 字节，颜色从每帧 17,600 字节降到零。全帧测得的缓冲写入从 101,212 降到 83,612 字节（−17.4%）。两轮对照均保持约 99.6 次绘制和 589 万三角形，CPU 提交 p95 为 0.5 ms，浏览器帧间隔 p95 为 4.3 ms。反射回读逐像素一致。四个机位各至少有一对主画面逐像素一致，其余不同的哈希对也出现在同版本复跑中。

草块对照沿用同一份 15,100 株实例数据和相同引擎构建。按 12 米分成 48 批后，草的主颜色通道三角形减少 55.7%，全场三角形从每帧 589 万降到 576 万（−2.3%）。原生绘制从每帧 99.6 次升到 154.3 次，缓冲上传仍为 101,212 字节，浏览器帧间隔 p95 均为 4.3 ms。两对 CPU 提交 p95 分别从 0.6 降到 0.5 ms、从 0.5 升到 0.6 ms。反射回读一致，主画面有少量像素差异，因此保留原有单批次。

蒙皮使用 `Bone3D` 节点和带逆绑定矩阵的 `Skeleton3D`；每个顶点的四个影响在 GPU 上混合。变形目标保存位置和可选的法线增量；一次绘制混合权重最大的八个目标，设了 [`maxMorphInfluences`](world3d-morph-influences.md) 最多 32 个。

`Lod3D` 按相机距离显示其中一个子节点：`lod.addLevel(near, 0).addLevel(far, 120)`，由渲染器每帧选择。某一级可以是 `InstancedMesh3D`，所以一块地的树木可以近处一组精细的、远处一组简化的。远处只需消失的东西（例如草），给网格设 `cullDistance`：从相机到其包围球近侧超过这个距离，就既不绘制也不投影（实例网格按全部实例的包围球计算）。`serializeScene3D` 不会写入它。只有负责选择层级的相机会设置显示的层级：`choosesLevels = false` 的相机（例如小地图）和所有反射绘制都按自身距离绘制合适的层级，不改动主相机设定的 `visible` 和 `currentLevel`。

层级也可以改按组在屏幕上的大小选择，这样视野变窄或放大时，精细层级会在更远处保留：`lod.addScreenLevel(high, 1).addScreenLevel(mid, 0.25).addScreenLevel(low, 0.08)` 在组覆盖的视图高度比例不超过各自数值时显示对应层级。这一比例是以组原点为中心、半径为 `lod.radius`（组自身单位）的球的高度，除以视图在组所在距离处显示的高度；`radius` 为 undefined（默认）时，取以原点为中心、包住第一级网格的最小球。正交视图从任何距离看组的大小都相同，由视图高度和缩放决定。`lod.screenSizeFor(x, y, z, camera)` 给出相机在该位置时的比例，`levelFor` 和 `select` 的第四个参数是相机，渲染器会传入。一个组的层级要么全部按距离添加，要么全部按屏幕大小添加。`lod.hysteresis` 是每个阈值周围的一段区间，以阈值的比例表示，取 0 到 1，在区间内 `select` 保持上次显示的层级，因此停在阈值附近的组不会在两级之间闪烁：取 0.1 时，从 20 单位开始的层级在超过 21 时才切换过去，回到 19 以内才切换回来。屏幕层级默认取 0.1，距离层级默认不设区间，因此切换方式与原来完全相同；两种层级都可以设置任意区间。`levelFor` 给出不含区间的层级。克隆和保存的场景会保留比例、半径和区间。

成群的动画角色可以一次绘制。`bakeAnimationTexture3D(root, mesh, clips, {fps})` 把每个动画片段采样到骨架上，按帧保存蒙皮网格每根骨骼的矩阵以及前 16 个变形目标的权重；烘焙结束后骨架恢复原状。`createSkinnedInstancedMesh3D(geometry, material, baked, capacity)` 随后不用骨架就能绘制蒙皮几何体的多个副本。每个实例有自己的变换和颜色；`setClipAt(index, clip, {time, speed, loop, fade})` 设置片段，其中 `fade` 从正在播放的片段交叉淡入；`setBlendAt(index, clip, weight, {sync})` 可以再按权重混入第二个片段，比如从走到跑。`lookBone` 指定一根骨骼，`setBoneRotationAt(index, x, y, z, w)` 让它在每个实例上绕自己的关节转动，比如头部。每帧调用一次 `crowd.update(deltaSeconds)`。只有在能覆盖所有使用的蒙皮、变形目标和骨骼姿态时，才设置以实例原点为中心的正 `crowd.cullRadius`。`cullPadding` 扩大这个半径。有可靠半径且不投射阴影时，相机视锥可剔除实例。开启 `cullInstances` 可启用剔除。未提供姿态包围半径或投射阴影的人群保留全部实例。`count` 及其别名 `total` 都是活动实例数，`drawCount` 报告已准备绘制的数量。原始 `instanceMatrices` 和 `instanceColors` 保留实例编号顺序，`instanceAnimation` 保持原有四值布局。剔除时使用单独的绘制数组。顶点阶段在烘焙表中查找姿态，这张表在 WebGL2 上是浮点纹理，在 WebGPU 上是存储缓冲区；最多应用八个变形目标；阴影使用同样的姿态。一个实例最多混合两个片段，被转动的骨骼不会带动它下面的骨骼；烘焙实例不使用切线、顶点颜色和第二套纹理坐标；法线贴图的绿色通道仍保留切线规定的方向。两个后端都不使用它们，以便绘制出相同的人群；WebGPU 一次绘制的四个顶点缓冲区现在已经容得下它们（见“WebGPU 顶点缓冲区”）。两帧之间的姿态按矩阵逐个混合，在默认每秒 30 帧时足够准确，低帧率下的快速旋转会有偏差。克隆会保留正在进行的淡入。绘制列表按批次节点原点排序。


想让一个网格同时混合最多 32 个变形目标（说话的脸就需要），见[同时混合更多变形目标](world3d-morph-influences.md)。

## 动画

`createAnimationClip3D` 用轨道创建剪辑。轨道按名称指向节点，可驱动 `position`、`quaternion`、`scale` 或变形 `weights`，支持阶跃、线性和三次插值。`AnimationMixer3D` 为每个剪辑创建一个 `AnimationAction3D`。动作可循环、单次播放或往返，带权重和时间缩放，支持 `fadeIn`、`fadeOut` 和 `crossFadeTo`。同一属性上的并发动作按权重混合，四元数取最短路径。`restorePose()` 恢复绑定时记录的姿态。

`mixer.cullWhenNotDrawn = true` 时，如果混合器驱动的网格自上次更新以来都没有被任何渲染列表绘制（视图、反射或阴影贴图），就不写入姿态。时间、淡入淡出和 `onFinished` 照常推进，因此网格再次被绘制后的第一次更新会写入正确的姿态；`mixer.isCulled` 表示上次更新是否跳过了姿态。混合器在创建动作时于其根节点下查找这些网格：本身是目标或位于目标之下的网格，以及骨架含有这类骨骼的蒙皮网格。不驱动任何网格的混合器（例如只驱动相机或灯光）始终更新；与上次更新之间没有构建过渲染列表的更新也照常写入。该选项默认关闭。渲染列表用构建序号 `mesh.lastDrawnBuild` 标记它绘制的每个网格，序号由 `RenderList3D.builds` 在所有列表之间统一计数。
`retargetAnimationClip3D(clip, { source, target, bones, root, fps })` 把一套骨架的动画放到另一套上：把动作捕捉或买来的动画用在游戏自己的骨架上，或者把一个角色的走路用在体型不同的另一个角色上。两套骨架都以静止姿势传入。对每根目标骨骼，取其源骨骼在骨架空间中相对静止姿势的转动，叠加到目标骨骼自己的静止姿势上，所以骨骼朝向不同轴的两套骨架也能做出一样的动作。`bones` 把目标骨骼名对应到源骨骼名，默认对应两套骨架共有的名字。`root` 骨骼还带上位移，位移按两根根骨骼的高度比缩放，也可以用 `scale` 指定。结果是一个普通的动画片段，按 `fps`（默认 30）给出四元数关键帧，以及根骨骼的位置。它不会把脚固定在地面上，也不保持肢体长度；映射里没有的骨骼保持静止姿势。

### 上半身动作和时间点

让跑步动画持续播放，再叠加一次性动作。`setOverlay(['Spine'])` 在调用时选取该名称节点及其后代的轨道，将它们作为第二层混合到当前基础姿态上。腿部保持原有步态，上层权重减小时，手臂平滑回到此刻的摆臂姿态。上层多个动作按权重混合。不传列表调用 `setOverlay()` 可恢复普通混合。骨骼改变父节点后要再次调用，重新选择子树。

```ts
mixer.clipAction(runClip).play()
const gesture = mixer.clipAction(castClip).setOverlay(['Spine'])
gesture.loop = 'once'
gesture.reset().play().fadeIn(0.08)
function tick(dt: number) {
  mixer.update(dt)
  if (gesture.markerCrossings(0.24) > 0) showSpark()
}
```

`markerCrossings(seconds)` 统计最近一次更新中经过某个剪辑时间点的次数。混合器因剔除而跳过姿态更新时依然计数。不计本步起点，计入本步终点，正放和倒放均计数。循环播放时，零点和片尾对应同一道边界。往返播放时，折返点只计一次。推进混合器后读取，重复读取结果相同。跳转、停止或重置会清零。时间点必须在剪辑时长内，上例为 0.24 秒。

### 足底贴地与骨骼挂点

每条需要贴地的腿使用一个 `FootIK3D`。脚踝、膝、髋必须逐级直接相连，整条祖先链使用正值等比缩放。构造函数第二个可选参数是脚踝局部空间中的足底朝上轴，默认为 +Y。动作衔接沿用状态机，也可传入重定向后的片段。以下示例假设骨架以米为单位，已准备好物理世界、仅包含地面的掩码和角色当前在世界空间中的前向量。

```ts
const states = createAnimationStateMachine3D(mixer)
  .addState('stride', { clip: stride })
  .addState('land', { clip: landing, loop: false })
  .addTransition({ from: 'stride', to: 'land', conditions: [{ parameter: 'landed' }], duration: 0.08 })
  .addTransition({ from: 'land', to: 'stride', exitTime: 0.85, duration: 0.14 })
  .play('stride')
const socket = createBoneSocket3D(skeleton, 'Hand.R').setPosition(0, 0.04, 0)
socket.addChild(lantern)
const leg = new FootIK3D(ankle)
const origin = new Float32Array(3)
const down = [0, -1, 0]
function updatePose(dt: number, landed: boolean, plantWeight: number) {
  leg.restore()
  if (landed) states.trigger('landed')
  states.update(dt)
  ankle.getWorldPosition(origin)
  origin[1] = origin[1]! + 0.35
  const hit = world.raycast(origin, down, 0.75, groundMask)
  if (hit && hit.normal[1] > 0.65) {
    leg.apply(hit.point, {
      normal: hit.normal, soleHeight: 0.08, bend: forward, weight: plantWeight
    })
  }
}
```

每次采样动画前先调用 `restore()`，包括射线落空或脚正在抬起的帧，避免没有关键帧的关节累积修正。采样后，`apply` 以世界接触点沿地面法线加上足底高度作为脚踝目标，转动两段腿骨，让脚掌贴合坡面。默认沿用动画的屈膝方向，也可显式传入世界空间的膝盖朝向。摆腿时权重为 0，着地时逐渐升至 1。站稳后在静止地面上保持同一接触点可以防止滑步。目标超出可达范围时限制在腿长以内，不拉伸骨骼。超出范围或权重为 0 均返回 `false`。

`createBoneSocket3D` 按骨架中唯一的骨骼名称建立子节点，可以单独调节局部偏移。挂载物跟随最终姿态，不增加蒙皮关节。调用 `socket.removeFromParent()` 解下挂点，挂载物仍由调用方管理。

根运动、叠加层、注视、手扶兵器和飘动的头发，见[动画片段之上的角色动作](world3d-character-motion.md)。过场、脸部形状和口型，见[过场、表情和口型](world3d-cutscene.md)。

## 拾取

`Raycaster3D` 与子树求交，返回按距离排序的命中结果，包含世界坐标点、面索引、插值 UV 和实例索引。它先检测包围球，遵循材质面向和层掩码，并可在每个网格的首个命中处停止。三角形数达到 512 的几何体通过一棵包围盒层级来查找，它在第一次拾取时建立，位置或索引改变后重建，因此拾取密集网格只需几十次三角形测试，而不是每个三角形一次。`pickable = false` 的网格不参与拾取；拖尾和 GPU 粒子发射器默认如此，因为它们绘制出来的形状并不是自身的几何体。`setFromCamera` 由归一化设备坐标构造射线，射线从近平面出发。

## 粒子

`ParticleEmitter3D` 在 CPU 上用平坦数组模拟粒子，并作为一个实例化的朝向相机批次绘制。选项包括发射率、寿命、速度、锥形散布、重力、阻力、随寿命变化的大小与颜色、点、球或盒形生成体积、世界或局部模拟空间，以及用于确定性序列的种子。`burst(count)` 立即发射。单次更新步长上限为 0.25 秒。

## glTF

`loadGltf3D` 读取 `.glb` 字节或已解析的 `.gltf` 对象，返回场景、相机、动画和所创建的资源，并提供统一的 `dispose()`。支持网格、金属度-粗糙度和无光照材质、纹理变换、节点层级、蒙皮、变形目标、动画、相机、精确光源，以及 `EXT_mesh_gpu_instancing` 节点（读入为 `InstancedMesh3D`）。图像解码和外部缓冲加载由调用方注入，读取器因此不依赖 DOM。读取器接受根节点彼此独立的场景。遮蔽贴图和自发光贴图可以使用第 0 套或第 1 套纹理坐标（烘焙光照通常放在第 1 套）；它们会设置 `texture.channel`，手动指定的遮蔽或自发光贴图同样可以使用这个属性。基础色、法线和金属度-粗糙度贴图使用第 0 套。共享场景根节点或其他纹理坐标集会触发明确的错误诊断。单个访问器解码上限为 128 MiB，合计上限为 256 MiB。各节点和图元生成的实例变换矩阵共享每个资产 64 MiB 的预算。meshopt 由引擎内置解码。Draco 和 Basis 数据使用应用提供的适配器；没有可用解码器的必需扩展会以 `WORLD3D_GLTF_UNSUPPORTED` 拒绝。参见“压缩资源”。浏览器入口中的 `loadGltfFromUrl3D` 提供 fetch 和 `createImageBitmap`。

## 渲染器

两个渲染器都实现 `Renderer3D`：`render(scene, camera, target?)`、`setSize`、`resizeToDisplaySize`、`readRenderTargetPixels`、`toneMapping`、`exposure`、`shadowsEnabled`、`info` 和 `dispose()`。它们共用不依赖 DOM 的渲染列表、逐帧 uniform 块和阴影规划，因此绘制相同的通道：阴影图集、按材质和几何排序的不透明绘制、天空盒，然后是由远及近的混合绘制；同一网格的各个混合部分深度相同，按其起始索引的顺序绘制，与分组添加的顺序无关。

`createWebGL2Renderer3D(options)` 为同步创建，自行持有 WebGL2 上下文。它在上下文丢失并恢复后，根据 CPU 场景重建 GPU 状态。

`createWebGPURenderer3D(options)` 为异步创建。它申请设备，或借用 `options.device`。设备丢失通过 `onDeviceLost` 通知，此后不再绘制，直到 `renderer.restoreDevice(device?)` 为渲染器提供另一个设备：传入的设备由调用方保留所有权；不传时按创建时的方式向浏览器申请，由渲染器持有。画布、设置和场景保持不变；所有 GPU 对象在绘制时根据场景对象重新创建，渲染目标从空白开始。`renderer.device` 给出当前使用的设备，`isDeviceLost` 给出状态。`createWorld3DApp` 会自动调用它。点拓扑绘制单像素点，渲染目标必须带深度。

输出经过色调映射（`none`、`reinhard` 或 `aces`）并编码为 sRGB。普通及预乘的源覆盖混合在 sRGB 渲染目标中存放按 Alpha 加权的线性 RGB，Alpha 保持线性。RGBA8 原始回读保留该编码。目标用作材质基础颜色贴图时，着色前会还原非预乘线性 RGB。`blending: 'premultiplied'` 接收普通的材质颜色和透明度，由着色器执行预乘。加法与乘法混合保留目标 Alpha。混合只在混合通道中生效，所以创建材质时 `blending` 不是 `normal` 的，`alphaMode` 默认为 `'blend'`；需要别的模式时显式传入 `alphaMode`。后续还要参与源覆盖合成的透明目标应使用普通或预乘的源覆盖混合。

两个渲染器都会自动把重复的网格合并成实例化绘制。排序之后，连续至少八个共享几何体、材质、层以及是否接收阴影的普通网格只绘制一次，各成员的世界矩阵作为实例；投射阴影的网格也按同样方式分组。场景中的网格本身不变，仍可逐个拾取；成员移动后下一帧即生效，只有成员发生变化时才重新上传实例数据。蒙皮、变形、镜像、混合和透射的网格，以及精灵和线框，仍然像以前一样单独绘制。合并后的网格与单独绘制时光照一致：两个后端都用摆放实例的整个矩阵（包括节点的矩阵）的逆转置变换法线，因此非均匀缩放的成员与单次绘制的着色相同；手动创建的 `InstancedMesh3D` 和原生运行时也是如此。`renderer.autoInstancing = false` 可以关闭它。当可见的绘制项与上一帧相同时，沿用上一帧的排序结果而不再排序。

### WebGL2 程序预准备

加载时调用 `preparePrograms`，准备交互即将用到的材质变体。传入将要绘制的网格及切换后的材质。每个请求按绘制路径相同的几何特征和着色器宏选定一个程序。网格包含多个材质组时，逐个传入需要准备的材质。自动实例化合批使用的变体可能与单独网格不同。

```ts
await renderer.preparePrograms([
  { mesh: roof, material: translucentRoof, receiveShadows: true, fog: true },
  { mesh: wall, material: wallMaterial, pass: 'shadow' }
]);
```

如果普通网格尚未创建，可用 `WebGL2PlainProgramVariant3D` 描述符传入真实几何体和材质，不再需要替身网格。可选的 `receiveShadow` 对应未来网格的同名属性（默认为 true）；不同的是，`receiveShadows` 描述视图有可用的阴影图。顶点属性、形变布局和图元类型取自几何体自身。预准备链接与普通网格绘制相同的程序，不创建节点、不上传几何、不绘制。例如延迟出现的公告板可共用已有四边形几何体，首次显示时才创建网格：

```ts
await renderer.preparePrograms([
  { geometry: quadGeometry, material: billboardMaterial, receiveShadow: false }
]);
// 真正需要时再创建：
const billboard = new Mesh3D(quadGeometry, billboardMaterial);
billboard.receiveShadow = false;
```

这种描述符仅用于无骨骼且无显式实例数据的普通网格。蒙皮、实例化、粒子及镜像对象选择继续使用原有网格描述符。`includeAutoInstancing` 只对提供真实网格的描述符生效，因为尚未创建的网格的绕序和合批资格未知。同一个描述符不能混用两种形式。几何体与材质均须为真实且尚未销毁的 World3D 对象。

如果转动镜头会让一组物体首次达到自动实例化阈值，可以同时准备普通和合批程序。每种几何特征和材质组合各传一个普通网格即可。下面的颜色请求用于有雾、带环境贴图且两个物体都接收阴影的视图。

```ts
await renderer.preparePrograms([
  { mesh: pine, material: pineMaterial, receiveShadows: true, fog: true, environment: true },
  { mesh: rock, material: rockMaterial, receiveShadows: true, fog: true, environment: true }
], { includeAutoInstancing: true });
```

先开启自动实例化，配置投影状态及目标输出。物体投射阴影时另传 `pass: 'shadow'`；使用深度预通道时另传 `pass: 'depth-prepass'`。此选项按各自通道的真实分组规则准备变体。省略该选项时，仍只准备请求中明确指定的变体。

`pass` 默认为 `'color'`。用 `fog`、`environment`、`receiveShadows`、`softDepth` 和 `transmission` 指定后续视图的条件。视图会生成阴影图且网格接收阴影时，设置 `receiveShadows`。渲染器根据当前设置和可选输出 `target` 选择色调映射与输出方式。开启后处理时，场景颜色使用内部线性 HDR 目标。`'shadow'` 和 `'depth-prepass'` 选择深度程序。后处理效果使用各自的程序。

对于动态创建的 `CustomShader3D` 特效，可使用未挂载到场景的网格和特效材质预准备。之后新建的网格、材质及着色器，只要 `shader.key`、适用的 GLSL 和绘制变体一致，就可以复用该程序。GLSL 改动后使用新键，各材质可独立设置 uniform。片元和法线钩子只影响颜色通道，顶点钩子也可以影响深度程序。

预准备会链接程序并初始化 uniform，期间不绘制场景或上传几何与纹理。相同缓存键的请求与渲染共用一次链接。支持 `KHR_parallel_shader_compile` 时，先等 `COMPLETION_STATUS_KHR` 完成，再读取链接状态和 uniform。不支持扩展时，准备阶段的链接状态查询可能阻塞。交互开始前等待准备完成。如果正式绘制与自动合批程序的准备重叠，已有匹配的普通程序时，渲染器会暂时按成员逐个绘制，直到合批程序就绪。此时绘制次数会增加。显式实例网格、自定义着色器或没有就绪等价程序的绘制仍可能同步完成链接检查。首绘仍可能发生几何和纹理上传。上下文恢复后需要重新准备。 [Khronos 扩展规范](https://registry.khronos.org/webgl/extensions/KHR_parallel_shader_compile/)

在 Windows Edge 157、RTX 5090 Laptop GPU（ANGLE D3D11）的固定三箱体场景中，首次切换到接收阴影的半透明材质时，帧回调间隔为 179.2 ms，`LINK_STATUS` 内耗时 182.0 ms。预准备同一变体后，切换帧为 4.1 ms，且没有新链接。准备耗时 179.3 ms，首次调用耗时 0.4 ms。等待期间没有绘制，最长帧回调间隔为 4.3 ms。参考画面与分别改变透明度、雾和接收阴影的三组对照，原版和准备版的 RGBA8 回读逐字节一致。本次为一次同机对照，记录浏览器帧回调间隔及 CPU 侧 API 时间。

同一硬件还复跑了 SnowTemple 的独立用例。它用一张程序生成的四边形和 `CustomShader3D` 片元钩子。预准备前，首次显示帧回调间隔为 87.4 ms，单独测得 `LINK_STATUS` 内耗时 88.6 ms。预准备后，首次显示帧回调间隔为 4.2 ms。准备阶段历时 79.4 ms，首次调用耗时 0.6 ms，零绘制，轮询完成状态 25 次。新建着色器、材质和网格复用了准备好的 GL 程序，首次显示时没有新链接，也没有查询链接状态。两次首次显示的 RGBA8 回读逐字节一致，仅绘制地面的对照画面像素不同。

### WebGL2 几何预准备

Wing 与 RSDK 可以在构建时[为静态 GLB 模型自动生成远景层级](world3d-offline-lod.md)。

关于在不同细节层级间共享缓冲、设置区域预算和在 Wing 中查看帧报告，参见[控制 World3D 加载与 GPU 内存](world3d-residency.md)。

加载阶段即将引入大量网格时，调用 `prepareGeometries`，将明确列出的尚未销毁的 `Geometry3D` 对象准备到普通绘制使用的同一 GPU 缓存。它按对象身份去重，包括多个网格共享的几何。

```ts
await renderer.prepareGeometries([roof.geometry, wall.geometry], {
  budgetMs: 4,
  maxPerSlice: 16,
  signal: loadingController.signal
});
```

列表最多 16,384 项，单批时间预算为 0.25–16 ms（默认 4），数量上限为 1–64 个几何（默认 16）。首批前和各批之间会主动让出主线程。预算按每次调用计算，控制 CPU 提交节奏而不保证帧耗时：单个几何的上传不可拆分，可能超过预算；并发调用各自计算预算。预准备覆盖顶点、索引及几何专用的形变存储，不包括着色程序链接、材质纹理、实例流或线框边数据。期间不绘制、不等待 GPU 完成；按需与 `preparePrograms` 配合。随后绘制复用常驻缓冲，预准备后版本改变的数据仍按正常流程更新。

使用 `AbortSignal` 可以取消，拒绝时为 `WORLD3D_RESOURCE_FAILED`（以 signal 的 reason 作为 cause）。渲染器或输入已销毁时拒绝为 `WORLD3D_DISPOSED`，上下文丢失或换代时为 `WORLD3D_CONTEXT_LOST`。已完成的条目仍留在普通几何缓存中，不要销毁场景仍要用的几何。上下文恢复后重新发起准备调用。

### WebGL2 应用帧统计

用 `measureFrame` 包裹一帧应用的同步渲染操作。`PlanarReflection3D` 自动标记镜像绘制。直接绘制到其他渲染目标会记为离屏视图。`frame.reflections.rendered` 统计成功的平面反射绘制，`frame.reflections.reused` 统计因更新间隔而复用上一张纹理的次数。复用帧不增加反射通道或绘制次数。

```ts
const frame = renderer.measureFrame(() => {
    reflection.render(renderer, scene, camera, plane);
    renderer.render(scene, camera);
}, {gpuTiming: true});
// 在浏览器后续轮次读取。
renderer.pollFrameTimings();
console.table(frame.passes);
```

总数汇总颜色、阴影、深度预通道、轮廓遮罩和后处理（`postprocess`）阶段。提交的三角形包含实例倍数和全屏绘制。阶段尺寸对应渲染附件，后处理记录最终输出尺寸。阴影阶段提供图集尺寸，以及每张阴影图或级联实际使用的边长。`renderer.info` 保留原有单次渲染的统计口径。`renderer.info.features` 按名字列出上一帧要求的可选部分，并说明每一项是已生效（`active`）、本设备不支持（`unavailable`）还是失败（`failed`）；后两种情况下，这一帧照常绘制，只是缺少该部分。

CPU 提交耗时包含渲染列表处理和驱动等待。分阶段 CPU 耗时只统计各阶段内部操作。GPU 计时需显式启用，查询异步完成。轮询后重新读取 `pass.gpuTime` 可获得结果或状态。缺少计时计数器时返回不支持。计时失效和上下文丢失的样本会被丢弃。采样有数量上限，且不会等待 GPU 完成。 [WebGL2 计时查询规范](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/)

WebGL2 的 `pass.gpuTime` 在就绪时表示原生查询边界之间的经过时间，可能包含队列或调度间隔。归因到具体渲染阶段前，要对齐同一帧的回调间隔和 CPU 提交耗时，并保留一组关闭 GPU 查询的对照。

Windows Edge 157 在 RTX 5090 Laptop GPU（ANGLE D3D11）上运行 `pointShadows` 和 `skinnedCrowd` 固定用例，画布分辨率为 640 × 400。两场景分别按正序和反序测量五种模式，每组 192 帧。五种模式分别为直接渲染、仅 CPU 统计、逐帧阶段 GPU 查询、每四帧一次的阶段 GPU 查询，以及独立的整次渲染 WebGL2 查询。共 3,840 个前台回调间隔均小于 6.5 ms，最大 4.9 ms。首次逐帧阶段查询中，点光源阴影场景和骨骼人群场景的阶段查询总和最高分别为 7.81 ms 和 9.14 ms。点光源场景的绘制次数相同，两次独立整帧查询的 p95 分别为 0.18 ms 和 4.16 ms。

另一次负对照在查询区间内完全不绘制。把绘制移到查询区间之外时，即使出现 8.2–8.5 ms 的回调间隔，空查询也至多返回 0.000224 ms。独立的无绘制窗口里，768 次空查询有 5 次达到或超过 3 ms，最高 81.30 ms，同组回调间隔最大 4.5 ms。单独一次查询尖峰不足以归因到阴影或主画面绘制。本轮没有采集驱动内部调度和实际呈现时间。 [固定用例](https://github.com/cnedwin/Egret_rebuild/blob/042231238489f9542eaca36966b49dc3bd33de92/tools/world3d/cases.mjs) · [受测版本](https://github.com/cnedwin/Egret_rebuild/commit/042231238489f9542eaca36966b49dc3bd33de92)

### 稳定的 WebGL2 画布呈现

在移动 Apple WebKit 宿主上，改变画布的 backing 像素尺寸后，WebGL2 可能仍然正常绘制，但浏览器合成画面却不再显示该画布。底层渲染器提供明确的选项：`createWebGL2Renderer3D({ canvas, presentationResize: 'stable' })`。现有底层调用者默认保持 `'direct'`。稳定模式允许首次成功呈现前调整画布尺寸，其后保持已显示画布的 backing 尺寸；后续 `setSize` 与 `resizeToDisplaySize` 改为调整 GPU 内部场景目标。输出保持画布所用的颜色编码，通过 GPU 纹理采样通道呈现，不进行 CPU 读回或同步等待 GPU 完成。主动传入的 `RenderTarget3D` 继续使用原有输出编码，不呈现到画布。

稳定模式以 `renderer.renderSize` 表示实际场景绘制尺寸，计算摄像机宽高比时不能直接使用画布 backing 的 `canvas.width` / `canvas.height`。普通 World3D 视图和应用会自动处理，其他渲染器可以回退到 `renderer.canvas`。恢复到原始 backing 尺寸会恢复直接绘制。改变宽高比时，内部目标以请求的宽高比绘制，再映射到画布当前的 CSS 区域。使用内部目标时，增加一个 GPU 目标和一个全屏呈现通道；CSS 尺寸变化可能拉伸固定的 backing。若初始 backing 像素数较低，后续画质请求更多像素也不会提高 backing 像素数；自适应场景尺寸亦不会减少原始 backing 的显存。仍需实机测量视觉清晰度、显存和帧耗时。

复现与浏览器检查：构建 SDK 后运行 `node tests/world3d/world3d-presentation-resize-browser.mjs <Playwright index.mjs 的绝对路径> <输出目录> webkit`。Windows Playwright WebKit 的 iPhone 15 Pro 浏览器配置（非 iOS 实机）中，将已经呈现的 393 × 659 backing 调整为 235 × 395，GL 中心像素读回仍为 RGB (227, 106, 54)，实际截图却显示页面背景 (19, 71, 90)。稳定呈现改变场景尺寸而不改呈现 backing，随后各尺寸的截图中心像素均与 GL 一致，包括 395 × 235 的横屏场景。此用例也检查后处理、透明、调用者的独立渲染目标、底层直接通道和 World3D 应用自适应尺寸。已修复自身调整尺寸缺陷的浏览器不必复现直接通道故障；受影响宿主可设置 `EGRET_EXPECT_WEBKIT_RESIZE_BLANK=1`。使用已安装的 Microsoft Edge / SwiftShader 进行 Chromium 对照时，直接与稳定通道均通过；同一用例设置 `EGRET_BROWSER_CHANNEL=msedge`，选择 `chromium` 即可复跑。回归用例测量实际绘制与合成像素，并不代表真 iPhone 帧性能。

### WebGPU 顶点缓冲区

WebGPU 管线最多读取 `maxVertexBuffers` 个顶点缓冲区（渲染器申请的设备上为 8 个）和 `maxVertexAttributes` 个属性（16 个）。无论几何体和网格带有哪些数据，World3D 的一次绘制最多读取四个缓冲区：

| 缓冲区 | 内容 | 读取者 |
| --- | --- | --- |
| 位置 | 只有 `position`，每个顶点 12 字节 | 所有绘制；阴影或深度通道只读取这个缓冲区，除非材质另有需要 |
| 表面（最多三个缓冲区） | 几何体所带的 `normal`、`uv`、`tangent`、`color` 和 `uv1`，每个顶点合计最多 60 字节 | 读取对应属性的绘制 |
| 蒙皮 | `joints` 和 `weights`，每个顶点 32 字节 | 蒙皮网格和烘焙人群 |
| 实例 | 每个实例的矩阵，其后是颜色和人群的烘焙动画，每个实例 64、80 或 128 字节 | 实例化网格 |

每条管线只列出它读取的属性及其在记录中的位置，着色器的 location 与顶点阶段原有的一致。读取最多的绘制是带全部表面属性和实例颜色的蒙皮 `InstancedMesh3D`，以及带实例颜色的烘焙人群，都读取 13 个属性。这类蒙皮实例化绘制过去每个属性占一个缓冲区，共需 9 或 10 个；Dawn 拒绝创建它的管线，整帧随之丢失。[着色器变体普查](shader-variant-census.md)现在能编译全部这些变体。

World3D 在四个缓冲区和 `maxVertexBuffers` 两者的较小值内，为位置和所需的蒙皮、实例数据预留槽位。表面属性中标为 `dynamic` 的优先独立存放，剩余槽位依次优先给 `color` 和 `normal`。最后一个槽位打包其余属性。因此蒙皮实例可以使用一条打包的表面流。创建管线前会核对实际读取的缓冲区数、属性数、着色器位置和 `maxVertexBufferArrayStride`。布局仍超出设备上限时抛出 `WORLD3D_BUDGET`。

修改属性后调用 `touch()`。原地修改索引属性后调用它的 `touch()`，两个后端也会重建线框材质绘制的边列表，与用 `setIndex` 替换索引或调用几何体的 `touch()` 一样。有三个表面槽位且无其他优先提示时，修改法线或顶点颜色只写对应属性。格式一致的独立 `Float32Array` 视图可以直接上传。打包流写入受影响的整组数据，在首次变化后或标为动态时保留 CPU 副本。整数转换和缺失分量仍按原规则处理，缺失分量补 0，缺失的第四分量补 1。不同槽位预算的绘制共享几何体时，最多会保留三种表面布局，增加内存占用。释放资源或更换设备时会释放旧缓冲区。

通过 `setAttribute` 给出的属性、通过 `setIndex` 给出的索引，无论版本号是多少，两个渲染器都会上传。新属性的版本号从头计数，可能与被替换的属性相同；WebGL2 以前只比较版本号，两者相同时会在 GPU 上沿用旧数据。

#### 增量上传测量

构建后运行 `node tools/bench-world3d-uploads.mjs`。在 Node 26.7.0 下，使用同一份基准脚本对比 `9fa96749` 与本次改动，场景含 1,048,576 个顶点和 262,144 个带颜色的实例。替身设备复制每次写入的数据。下表给出 31 次 CPU `render()` 耗时中位数和顶点缓冲区写入字节数（`vertexBytes`）。实例耗时包含包围体更新。首次渲染在两版中总写入量均为 124 MiB（七次测量）。耗时会波动，不能据此推算 GPU 帧耗时。

| 变化 | 基线 | 增量上传 |
| --- | --- | --- |
| 无变化 | 0.026 ms, 0 B | 0.022 ms, 0 B |
| `position` | 0.345 ms, 12 MiB | 0.338 ms, 12 MiB |
| `color` | 7.257 ms, 60 MiB | 0.476 ms, 16 MiB |
| `normal` | 6.751 ms, 60 MiB | 0.347 ms, 12 MiB |
| `uv` 和 `uv1` | 9.52 ms, 60 MiB | 4.811 ms, 32 MiB |
| `weights` | 4.187 ms, 32 MiB | 4.417 ms, 32 MiB |
| 全部属性 | 33.232 ms, 104 MiB | 20.297 ms, 104 MiB |
| 一个实例的矩阵 | 6.857 ms, 20 MiB | 2.228 ms, 64 B |
| 一个实例的 RGBA | 4.8 ms, 20 MiB | 2.207 ms, 16 B |

构建后运行 `node tools/world3d/verify-incremental-uploads.mjs --playwright <installed-module>`，参数指向本机 Playwright 包。独立的桌面 Edge 会话用本地场景检查了光照、顶点颜色、实例移动与改色、同版本属性替换。销毁测试设备后绘制暂停。通过 `restoreDevice()` 换用新设备，128 × 64 的 RGBA 图像共 32,768 字节全部一致，继续修改仍能正确渲染。该用例覆盖一台桌面设备上的受控设备丢失。

#### 增量上传前的历史对照

下表是较早的对照结果，在相同规模的场景、相同 Node 版本的替身设备上比较了每个属性独立存放和最初的四缓冲区布局，记录了全部表面属性打包在一起的开销。

| 变化 | 之前 | 之后 |
| --- | --- | --- |
| 首次渲染，全部数据流 | 41.6 ms，124 MiB | 81.8 ms，124 MiB |
| `position` | 0.33 ms，12 MiB | 0.34 ms，12 MiB |
| `normal` | 0.35 ms，12 MiB | 6.2 ms，60 MiB |
| `color` | 0.45 ms，16 MiB | 6.7 ms，60 MiB |
| `uv` 和 `uv1` | 0.45 ms，16 MiB | 9.1 ms，60 MiB |
| `weights` | 0.44 ms，16 MiB | 3.7 ms，32 MiB |
| 全部属性 | 9.5 ms，104 MiB | 32.0 ms，104 MiB |
| 一个实例的矩阵 | 2.3 ms，16 MiB | 7.0 ms，20 MiB |
| 一个实例的颜色 | 2.1 ms，4 MiB | 4.5 ms，20 MiB |

此前的实例测量包含约 2 ms 的包围体重算时间。这些 CPU 测量未覆盖 GPU 上传耗时和移动设备表现。


## 压缩资源

纹理源可以是块压缩的多级链：`{width, height, format, levels}`，`format` 为 `bc1`、`bc3`、`bc7`、`etc2-rgb8`、`etc2-rgba8` 或 `astc-4x4`。数据按存储的样子上传，在显存中保持压缩。`renderer.supportsCompressedFormat(format, colorSpace)` 报告设备是否接受某种格式的 `'srgb'` 或 `'linear'` 纹理，省略色彩空间时报告两者是否都接受；桌面 GPU 通常提供 BC，移动 GPU 提供 ETC2 和 ASTC。WebGL2 中 sRGB 的 BC1 和 BC3 需要单独的扩展，有些设备提供线性格式却缺少它。每一级是上一级的一半，最小为 1×1，并以完整的 4×4 块存储，2×2 或 1×1 的层级也占一个块。多级链可以提前结束，但层级数多于减半到 1×1 所得的链会以 `WORLD3D_INPUT_INVALID` 拒绝，字节数不对的层级同样被拒绝。WebGPU 以整块计算块压缩纹理的尺寸，因此边长不是 4 的倍数的基础层会向上取整。每一级按链中为它存储的块写入，块数由该级自身的尺寸计算，写入范围不超出纹理的对应层级；基础层取整使较小层级比链中存储的多出一个块时（例如 18 像素的边长在 5 像素那一级），多出的块保持为零。两个渲染器从同一个布局计算这些尺寸。仍有两处差异，7.3 不解决。WebGPU 对取整后的整张纹理采样，纹理坐标 0 到 1 覆盖取整后的基础层：18×18 的链按 20×20 个纹素绘制，内容只占每条边的 0.9，而 WebGL2 恰好按 18×18 绘制；需要两端采样一致时，请使用边长为 4 的倍数的基础层。此外，按 S3TC 和 BPTC 扩展的要求，WebGL2 拒绝边长不是 4 的倍数的 BC1、BC3 或 BC7 基础层，WebGPU 则向上取整后接受。

`parseKtx23D(bytes, options)` 读取 KTX2 容器。未压缩的 RGBA8 和上述块格式直接使用。显式提供的 `options.transcode` 优先处理超级压缩或未知格式，返回设备支持的像素或压缩链。未提供该回调时，读取器内置解开已知格式的 Zstandard 或 zlib 超级压缩，并在解码前校验每个纹理层级的实际字节数。Basis Universal 仍需要转码器。`loadTexture3D` 通过文件头识别 KTX2。`parseKtx2Cube3D(bytes)` 读取 KTX2 立方体贴图：RGBA8 或上述块格式，原样存储或采用 Zstandard、zlib 超级压缩。它按 +X、-X、+Y、-Y、+Z、-Z 的顺序返回六个面及其色彩空间，可直接用于 `new CubeTexture3D(faces, {colorSpace})`。RGBA8 面保留最大的层级，多级渐远由立方体纹理生成；块压缩面保留全部已存储层级，两个渲染器按原样上传；与二维纹理一样，应先通过 `supportsCompressedFormat` 确认支持。Basis Universal 立方体贴图会被拒绝，因为转码器钩子只返回一张图像而不是六个面；`parseKtx23D` 遇到立方体贴图时拒绝，并在错误中指明 `parseKtx2Cube3D`。

`EXT_meshopt_compression` 由引擎自行解码：`decodeMeshopt3D` 用 TypeScript 实现了顶点、三角形和索引序列三种编码，以及八面体、四元数和指数三种过滤器，这类文件不需要任何额外选项即可加载。如果提供了 `decodeMeshopt` 钩子，则改用钩子，例如在文件非常大时换成 WebAssembly 解码器。KTX2 读取器还会解开包在可读层级外面的 Zstandard 和 zlib 超级压缩（`decompressZstd3D` 和 `inflate3D` 也已导出，可另作他用）；不支持 Zstandard 字典。格式参考包括 [KTX 2.0 规范](https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html)、[EXT_meshopt_compression 位流规范](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_meshopt_compression)、[RFC 1950](https://www.rfc-editor.org/rfc/rfc1950)、[RFC 1951](https://www.rfc-editor.org/rfc/rfc1951) 和 [RFC 8878](https://www.rfc-editor.org/rfc/rfc8878)。

`KHR_draco_mesh_compression` 和 Basis Universal 纹理（`KHR_texture_basisu`）仍然需要官方的 WebAssembly 解码器，引擎不附带它们。应用自行加载解码模块，再用适配函数包装：`decodeDraco: createDracoDecoder3D(dracoModule)`，`transcodeKtx2: createBasisTranscoder3D(basisModule, (format, colorSpace) => renderer.supportsCompressedFormat(format, colorSpace))`。Basis 适配函数按纹理最终使用的色彩空间询问设备：调用 `parseKtx23D` 或 `loadTexture3D` 时用 `colorSpace` 指定的色彩空间，没有指定时用文件自己的。它选择设备在该色彩空间下支持的最佳压缩格式，都不支持时退回普通 RGBA。只有 Basis Universal 载荷（vkFormat 0）交给解码模块；用 Zstandard 或 zlib 包装的已知块格式或 RGBA8，按 `parseKtx23D` 不带转码器时的方式读取；交给适配函数的未知格式以 `WORLD3D_GLTF_UNSUPPORTED` 拒绝。这个适配函数与 [2D KTX2 图片](compressed-textures-2d.md)共用转码步骤。2026-12-19 在测试套件之外，于 Node 里用官方转码器 2.50 对有透明和无透明的 UASTC、ETC1S 文件各运行过一次：设备提供 ASTC、BC7 或 ETC2 时，分别得到 ASTC 4x4、BC7 或 ETC2（无透明为 RGB8，有透明为 RGBA8）；三者都不提供时，得到图片原尺寸的 RGBA，相对原图的 PSNR 为 31 到 40 dB。文件要求 Draco 而没有提供钩子时，以 `WORLD3D_GLTF_UNSUPPORTED` 拒绝。Draco 适配函数按官方模块的公开接口编写，目前只用替身模块测试过，还没有在真实模块上运行。

glTF 法线贴图的绿色指向图片上方，而 `v` 朝下。文件里的切线用手性表达这一点。网格没有切线时，读取器会打开 `invertNormalMapY`；如果有切线和没有切线的网格共用一个材质，读入后会变成两个材质。没有法线时，按 glTF 的要求忽略切线。这个选项只对当时的贴图有效，给材质换另一张贴图时要重新设置；由于 `v` 朝下，新贴图要用 `flipY: false` 载入。引擎 7.3.2 及更早版本会把没有切线的文件显示成凹凸颠倒；用这些版本的 `serializeScene3D` 保存的场景会一直如此，直到重新载入它的 glTF。

表面扩展 `KHR_materials_transmission`、`KHR_materials_ior`、`KHR_materials_volume`、`KHR_materials_clearcoat` 和 `KHR_materials_sheen` 按各自的数值系数读取；这些扩展可能附带的纹理不会被使用。

### 写出 .glb

`exportGlb3D(source, options)` 把一个几何体，或一个对象及其下的全部内容，写成 `.glb` 字节：`loadGltf3D` 能读的，它就能写。它同步执行，不需要浏览器或其他包，不改动模型，同一个模型得到相同的字节。

- **几何体**：位置、法线、切线、两套纹理坐标、顶点色和索引。只有一个材质的网格写成一个图元；带材质列表的网格，或单独写出的几何体，按分组各写一个。共享几何体及其材质的节点共享网格。只有材质绘制顶点色（`vertexColors`）时才写顶点色，因为其他读取器会绘制它读到的顶点色。平面着色的网格不写法线，glTF 就是这样表示的。
- **材质**：颜色、不透明度、金属度、粗糙度、自发光颜色及其强度、Alpha 模式与裁剪阈值、双面、无光照、法线强度、遮蔽强度、透射及其折射率和体积、清漆和绒光，通过读取器支持的 `KHR_materials_*` 扩展写出。
- **纹理**：基础色、法线、金属度-粗糙度、遮蔽和自发光贴图，包括环绕方式、过滤方式、纹理变换，以及遮蔽和自发光贴图的第二套坐标。渲染器用基础色贴图的变换移动第一套坐标上的所有贴图，所以这个变换会写到其中每张贴图上。文件里的旋转方向与其他 glTF 程序一致，和 `Texture3D.rotation` 相反，导出器和加载器会转换正负号。网格在文件里没有切线时，法线贴图的绿色通道会按需翻转，这要用到贴图的像素；有切线时，`invertNormalMapY` 写进切线。如果只有文件的字节，就原样写出并给出提示。平直着色的几何体如果合并了绿色方向相反的部分，会写成两个图元，法线贴图按两个方向各写一次。平滑着色并带法线贴图的网格里，切线长度为零的三角形会写成一个没有切线的图元。无论多少纹理使用同一张图，图只写一次。
- **蒙皮与变形目标**：关节、权重和逆绑定矩阵，网格的绑定矩阵已计入其中；变形目标及其名称，以及每个网格当前的权重。
- **动画片段**：由 `options.animations` 传入，因为对象并不知道自己的片段。轨道支持阶跃、线性和三次插值，作用于第一个同名节点。片段比关键帧更长时，最后的值保持到结尾。
- **节点**：名称、变换、相机、方向光、点光源和聚光灯，以及通过 `EXT_mesh_gpu_instancing` 写出的实例。节点保持写出时的姿势。

图像取自下列来源中第一个能提供它的：

1. `options.image(texture)`，每张图询问一次。它返回 PNG、JPEG 或 KTX2 文件的字节，原样写入；或返回 RGBA 像素 `{ width, height, data }`（例如 `getImageData` 的结果），写成 PNG。返回 `undefined` 则交给后两种来源。
2. 解码该图所用的文件：给 `loadGltf3D` 或 `loadGltfFromUrl3D` 传入 `keepImageBytes: true` 时保留。默认关闭，因为文件会和图像一起留在内存中。加载后像素被改动的图不再等于原文件，此时写出它的像素。
3. 由 `{ width, height, data }` 创建的纹理的像素，写成 PNG：256 色以内使用调色板，否则逐行选择过滤方式，按灰度或彩色、带或不带 Alpha 写出。对几乎无法压缩的数据，编码器在台式机上每一百万像素约需半秒。

`image` 给出的图，第一行就是 `texture.source` 的第一行。`loadTexture3D` 解码时会上下翻转文件的行，直接返回那个文件的字节会得到倒置的图：把 `texture.source` 画到画布上，返回画布的像素。画布不保留透明像素下的颜色，镂空贴图的边缘会因此变暗；这样的 glTF 请改用 `keepImageBytes` 保留原文件。`texture.flipY` 会作用于像素；文件的字节无法翻转，这样的贴图会被省略并列出。贴图的 `colorSpace` 与 glTF 为该位置规定的不同时，像素会被转换。

文件没有保存、或以其他形式保存的内容，都会告知 `options.onLoss(loss)`。`GlbLoss3D` 包含 `kind`（`node`、`mesh`、`attribute`、`morph`、`skin`、`material`、`texture` 或 `animation`）、对应内容的 `name`，以及可以直接显示的一句英文 `message`。其中包括：自定义着色器，卡通、Phong 和 matcap 光照，普通混合以外的混合方式，光照贴图，线和点，粒子、拖尾、雾等效果，`Lod3D` 的远处层级，其他名称的顶点数据，环境光和半球光，`userData`，核心无法读取且未提供的图像，以及隐藏的节点（`.glb` 会显示它们）。普通的标准材质模型不会产生任何一条。

glTF 不接受、但修正后不会丢失内容的数据会被修正：法线、切线和旋转归一化；权重缩放到总和为 1，若因此有变化则会告知。非有限数值、没有对应顶点的索引、没有对应骨骼的关节，以及类型错误的选项会以 `WORLD3D_INPUT_INVALID` 拒绝；超过 4 GiB 的文件以 `WORLD3D_BUDGET` 拒绝。

BC5 法线贴图、BC6H 光照图，以及按显存预算逐级加载的 4K 贴图，见 [World3D 的电脑显卡贴图](world3d-desktop-textures.md)。

## 资源与场景保存

`registerWorld3DAssets(engine.assets, options)` 注册 `GLTF_ASSET_3D`、`TEXTURE_ASSET_3D`、`CUBE_TEXTURE_ASSET_3D` 和 `SCENE_ASSET_3D` 的提供者。用 `engine.assets.acquire(createAssetRef(GLTF_ASSET_3D, url))` 获取。租约按引用计数：并发请求共用一次加载，取消会中止下载，最后一次释放会销毁该资源创建的全部面向 GPU 的对象。立方体纹理的 id 含有 `{face}`，依次替换为 `px`、`nx`、`py`、`ny`、`pz`、`nz`。

`serializeScene3D(root, options)` 把一棵子树写成可直接转为 JSON 的文档：变换、相机、灯光、网格、实例化网格、材质、几何体、骨架和细节层次组。共享的几何体和材质只保存一份。像素源或压缩源不超过 1 MiB 的纹理内嵌在文档里，并保留 UV 通道。其他纹理以 `options.textureKey` 返回的键保存，`deserializeScene3D(document, {resolveTexture})` 使用调用方解析出的纹理。粒子发射器和屏幕层按普通节点写出，并列在结果的 `skipped` 字段中。`userData` 只保留 JSON 值。`deserializeScene3D` 的结果拥有它创建的资源，通过 `dispose()` 释放。`geometryKey(geometry)` 让游戏能重新生成的几何体（例如代码拼出的帐篷）只按键名保存，不存全部顶点；加载时由 `resolveGeometry(key)` 交回，它仍属于游戏。找不到对应几何体的键会加载成空几何体，场景其余部分照常加载。灯光阴影图块的边长保存在其条目的 `shadowMapSize` 中。渲染器开始读取图块边长之前写出的文档，在 `shadow` 里带有从未被读取的默认值 1024；加载时忽略这个值，因此这类灯光保持当初绘制时的自动图块，在应用 `high` 画质的 4096 图集下也是如此。

## 后处理

`renderer.postProcess` 保存各项设置；`enabled` 为 true 之前不会执行任何处理。开启后，场景先以场景线性光绘制到半浮点目标，再由全屏处理链生成最终图像：双重滤波的泛光金字塔（`bloomThreshold`、`bloomKnee`、`bloomIntensity`、`bloomLevels`），带 `brightness`、`saturation`、`contrast` 和 `vignette` 的色调映射，以及可选的 FXAA。两个后端执行相同的处理，比较工具中的差异不超过一个 8 位色阶。

`toneMapped = false` 的材质不进入处理链。开启后处理时，这类绘制不写入半浮点场景，而是在处理链之后绘制到已完成的画面上，并按输出目标编码，与不开启后处理时一致：色调映射、泛光、调色、暗角、环境光遮蔽、景深和 FXAA 都不会作用于它。它仍使用这一帧的光照、雾和阴影，并与处理链所处理场景的深度比较，因此更近的实体几何仍会遮住它；位于它前方的半透明场景表面不会覆盖它。不做色调映射的绘制之间保持队列原有的顺序：先绘制不透明的，再按渲染顺序并从后向前绘制混合的。不做深度测试的不透明或透明裁剪绘制（例如 underlay 屏幕层）依靠绘制顺序位于后续内容之下，因此仍留在场景中，并经过处理链。WebGPU 直接用场景深度测试这些绘制；WebGL2 先用一个全屏通道把场景深度写入输出的深度缓冲，因此在 WebGL2 上，没有深度的渲染目标不会对它们做深度测试。画面中没有这类绘制时不会增加任何开销。

`postProcess.ssao` 根据场景深度加入屏幕空间环境光遮蔽，由 `ssaoRadius`（世界单位）、`ssaoIntensity` 和 `ssaoBias` 调节。`postProcess.outlineLayers` 为 `layers` 中带有这些位的每个对象描边，颜色和宽度（像素）由 `outlineColor`、`outlineThickness` 指定；描边会透过前景物体，并采用材质透明裁剪和自定义顶点位移前的基础轮廓。

`postProcess.dof` 模糊比 `dofFocus` 加减 `dofRange`（世界单位）更近或更远的部分，最大模糊半径为 `dofRadius` 像素。清晰的像素不向周围采样，因此对焦的物体在模糊背景前保持清晰的边缘。

`postProcess.custom = createCustomPost3D({key, glsl, wgsl, uniforms})` 在遮蔽和泛光之后、色调映射之前加入一个应用自定义的处理。它的函数 `customPost(color, uv)` 可以调用 `sceneColor(uv)` 和 `sceneDepth(uv)`（到相机平面的距离，世界单位），足以实现深度雾、接触阴影和边缘效果。十六个浮点数在 GLSL 中为 `uPostCustom[0..3]`，在 WGSL 中为 `params.custom[0..3]`。后处理结合采样点的屏幕坐标和逆投影矩阵重建深度，当相机覆盖完整的后处理目标时，适用于偏心和斜切投影。需要自定义投影时，将完整的可逆矩阵赋给 `camera.customProjection`。UV 的行在 GLSL 中自下而上、在 WGSL 中自上而下，因此 V 方向的偏移在两个后端上指向相反。需要多个处理，或者要放在链条的其他位置时，请使用[后期列表](world3d-post-passes.md)。屏幕空间反射、自动曝光、`.cube` 调色表和运动模糊见[写实世界的画面效果](world3d-post-effects.md)。

开启后处理时，画布多重采样不生效。`postProcess.msaa` 改为对场景本身做多重采样，再把它的颜色和深度解析到后处理链的目标中；它平滑几何边缘，而 FXAA 会让整幅画面略微变糊。两者可以同时开启，`msaa` 默认关闭。渲染器在设备为场景颜色格式和深度提供的采样数中取不超过 4 的最大值。WebGL2 通过 `getInternalformatParameter` 查询半浮点（或 8 位 sRGB）颜色和 24 位深度，并用一次 blit 解析。WebGPU 对半浮点颜色总是提供 4 个采样，在通道结束时解析颜色，并用一个额外的小通道复制第一个深度采样。设备没有提供采样数，或 WebGL2 的多重采样存储不完整时，场景按单采样绘制，并改用 FXAA；`renderer.info.postSamples` 给出上一帧的采样数。4 采样的半浮点场景约占单采样目标四倍的显存。场景背景色会和场景一起做色调映射。`new RenderTarget3D(width, height, {format: 'rgba16f'})` 让应用为自己的处理使用同样的半浮点存储；这类目标跳过色调映射，也不能按字节回读。不支持浮点颜色缓冲的 WebGL2 设备退回 8 位存储；列出了浮点颜色缓冲、却使半浮点帧缓冲不完整的设备也是如此：该目标以及此后这个渲染器上的所有半浮点目标（包括后处理链自身的目标）都改用 8 位存储，而不是创建失败。

`postProcess.temporal` 改为累积多帧画面，头发、草和铁丝网也会稳定下来，场景还可以只按输出的三分之二绘制：见[时间抗锯齿](world3d-temporal.md)。

## 2D 与 3D 同屏

`createScreenLayer3D(source, options)` 把一个纹理源铺满整个表面，作为场景的一部分绘制。覆盖层在场景之后混合；`order: 'underlay'` 的层最先绘制，被场景遮盖。屏幕层不做色调映射：开启后处理时，覆盖层在处理链之后绘制到已完成的画面上，underlay 层则作为场景底层经过处理链。开启 `autoUpdate` 时每帧重新上传源，因此 2D 舞台所绘制的画布可以成为 3D 内容上方的界面或下方的背景，最终只呈现一个表面。

## 动画状态机

`createAnimationStateMachine3D(mixer)` 用具名状态驱动混合器。一个状态播放单个剪辑，或由数值参数选择的多个剪辑 `blend`；参与混合的剪辑会缩放到同一周期，相位保持对齐。过渡指定来源状态（或 `*`）、目标状态、淡入淡出的 `duration`、参数 `conditions` 和可选的 `exitTime`。`set(name, value)` 写入数值或布尔值，`trigger(name)` 置起一个标志，由第一个匹配的过渡消耗。淡入淡出可以被打断：每个状态从它已达到的权重继续。`addEvent(state, normalizedTime, callback)` 在每一遍播放时触发，`onStateChange` 报告每次切换。每帧调用一次 `update(deltaSeconds)`，它会推进混合器。

## 物理

`createPhysicsWorld3D(options)` 创建一个面向玩法的小型刚体世界。形状有球、盒、胶囊和无限平面；刚体分为 `static`、`kinematic` 和 `dynamic`。`world.step(deltaSeconds)` 按固定步长推进，然后把每个刚体的位姿复制到它的 `node`。碰撞对由扫掠排序找出，由带热启动的冲量求解器处理，支持摩擦和弹性。由接触或关节连在一起的刚体一同静止、一同醒来：一堆物体只有全部静止后才会休眠，并保持休眠直到有运动的物体碰到它。`layer` 和 `mask` 过滤碰撞，`isTrigger` 刚体只报告重叠而不产生推力，`onContactBegin` 和 `onContactEnd` 报告碰撞对。每个告知过 `onContactBegin` 的碰撞对都会恰好告知一次 `onContactEnd`：在两者不再接触或不再允许碰撞的那一步之后告知；`removeBody` 移除其中任一刚体时则立即告知，接触回调在步进过程中调用它也是如此。被移除的刚体不会再被报告；刚体休眠期间，已开始的接触不会结束。

关卡几何体以三角网格参与碰撞：`world.createBody({shape: {type: 'mesh', mesh: createMeshShape3D(levelRoot)}})`。`createMeshShape3D` 接受三角形几何体或对象子树。对象子树中，非实例化、无蒙皮的三角网格会按其基础几何体与当前世界变换合并。网格刚体是静态的，也可以是运动学的（用于移动平台），三角形只在正面是实心的。球、胶囊、角色控制器和射线与三角形精确碰撞；盒子通过它的八个角落在网格上。包围体层次结构让开销只与附近的三角形数量有关，三角形接缝处的接触经过过滤，物体可以平滑地越过接缝。

建这个包围体层次的耗时与三角形数量成正比。在主线程上建一个大网格（例如流式加载进来的一块地形）会卡住当前帧。可以改在 Worker 里建好再交回来：

- **交出。** `shape.exportBuffers()` 给出形状自己的数组（顶点、索引和层次的四个数组），不是副本，所以可以用 `postMessage` 转移。转移之后，Worker 里的那个形状就空了。
- **接收。** `TriangleMeshShape3D.fromBuffers(buffers)` 用这些数组原样建出形状，不复制、不重建。建之前会检查它们是不是按构造函数的方式排好的形状：数组类型、顶点都是有限数、索引不越界，层次里子节点排在父节点之后、正好平分父节点的三角形。不符合的以 `WORLD3D_INPUT_INVALID` 拒绝。 每个叶节点包围体须保守包含其索引三角形的顶点，父节点包围体须包含两个子节点。保守扩大的包围体仍合法，原数组及层次继续零复制且无需重建。[真机观察](november-29-claude-hardware.md)。

```js
// Worker 里
const shape = createHeightField3D(tile).createShape().mesh;
const buffers = shape.exportBuffers();
postMessage(buffers, Object.values(buffers).map(view => view.buffer));
// 主线程
worker.onmessage = ({ data }) => world.createBody({ type: 'static', shape: { type: 'mesh', mesh: TriangleMeshShape3D.fromBuffers(data) } });
```

接过来的形状对每次查询和射线的回答都与原来的形状完全相同：`tests/world3d/world3d-mesh-transfer.test.mjs` 用一块 18 432 个三角形的地形，以 `structuredClone` 加转移（与 `postMessage` 的移动方式相同）验证了这一点。

`world.raycast(origin, direction, maxDistance, mask)` 返回最近的实体刚体及命中点和法线，`world.overlapSphere(center, radius, mask)` 列出一个体积内的实体刚体。`world.shapeCast(shape, origin, direction, maxDistance, mask, quaternion)` 让球、胶囊、盒子、凸包或组合体沿单位方向移动，返回它最先碰到的实体刚体：移动的距离、接触点和朝向该形状的法线。它能发现从中间穿过的射线会漏掉的物体，相机防穿墙、近战挥砍和台阶探测都需要它。路径按不超过形状最薄处一半的步长前进，并在两步之间细化，因此比这个步长更薄的障碍物可能被越过；起点已在物体内部时返回距离零。`createCharacterController3D(world, options)` 是运动学胶囊：`move(dx, dy, dz)` 沿障碍物滑动，并报告 `isGrounded`、`groundNormal` 和 `groundBody`。在 `slopeLimit` 以内的地面上，胶囊被竖直向上推出接触，因此为保持着地而向下按压时不会沿坡下滑，上坡行走也保持水平速度；墙面和更陡的坡沿其法线推出胶囊，使它从上面滑下。

`createCharacterMotor3D(world, options)` 在这个胶囊上构建会行走和跳跃的角色。在 `world.step()` 之后调用 `motor.update(deltaSeconds, wishX, wishZ, jump)`，传入玩家期望的水平速度。它处理重力和跳跃（`jumpSpeed`，走出平台边缘后还有一小段 `coyoteTime` 可以起跳）、地面与空中的加速（`acceleration`、`airControl`），能走上不高于 `stepHeight` 的台阶，下台阶和下坡时贴住地面，头顶碰到天花板时停止上升。脚下的运动学或动力学刚体会带着角色移动，包括绕旋转平台转动；`motor.carriedYaw` 是应加到角色朝向上的转角，离开移动平台时保留平台的速度。走向动力学刚体时会以角色自身的速度推动它，推力上限为 `pushForce`。平台要用速度来移动，不要直接改写位置，这样角色才能知道平台的运动。低台阶靠胶囊的圆形底部爬上去，速度会变慢；较长的楼梯用斜坡碰撞体走起来更顺。`motor.teleport(x, y, z)` 重新放置角色并清除其运动状态。若任一坐标不是有限数值，位置与运动状态都保持原样。

`createFollowCamera3D(camera, target, {world, distance, height, yaw, pitch})` 让相机跟在物体后方；当有实体会挡住目标时相机立即拉近，障碍消失后在 `recovery` 秒内回到原距离。`moveDirection(forward, right)` 把摇杆或按键输入换算成相对于视角的世界方向。浏览器入口另外提供 `createFollowControls3D(camera, element, target, options)`：拖动环视，滚轮或双指调整距离，相机装置在 `controls.follow` 中。移除控件时调用 `controls.dispose()`。它会释放控件捕获的指针，并在内联 `touch-action` 仍由该控件持有时恢复原值。

刚体的 `node` 在刚体加入世界时被放到刚体的位置；除静态刚体外，之后每一步都跟随刚体。

**高刷新率屏幕上的平滑运动。** 世界按固定频率推进，默认每秒 60 步。在每秒刷新 90、120 或 144 次的屏幕上，有的帧没有推进，有的帧推进一步，因此放在最近一步位置的节点会在一帧里停住、在下一帧里跳动。在世界选项中设置 `interpolate: true` 后，每次调用 `step`（即使这次没有走任何固定步）都会把每个节点放在其刚体在最近一步开始时的位姿与当前位姿之间，比例为剩余时间占一步的份额（`pendingSeconds / fixedStep`）：位置按直线插值，朝向沿较短的弧做球面插值。这样显示的内容在每一帧都会移动，比模拟落后一步。只有节点被插值：刚体的 `position` 和 `quaternion`、接触报告、射线、扫掠、重叠查询和角色控制器仍给出各步算出的位姿，与不插值时完全相同。刚体被加入时（即使是在一步当中）显示在它所在的位置。`setPosition` 和 `setQuaternion` 立即把刚体放到新位姿，符合瞬移的需要：从下一次 `step` 起，节点显示在新位姿，而不是从旧位姿插值过去，之后从那里继续移动。直接写入 `position` 或 `quaternion` 的位姿不被视为瞬移，节点会在至多一步内滑到那里；瞬移请使用这两个方法。按精确位姿放置的节点（例如载具的车轮、布娃娃的骨骼和角色控制器的节点）不参与插值，因此会比插值后的刚体最多超前一步：车轮超前于车身，角色超前于载着它的移动平台。`world.interpolate` 返回这一选择，它在创建世界时确定。默认关闭；不开启时，世界仍像以前一样在走过一步之后放置节点。通过端口运行时，由客户端的 `update(alpha)` 在页面一侧插值节点；`connectPhysics3D` 发送的 `interpolate` 不会应用到工作线程中的世界。

**被丢弃的时间。** 一次 `step` 最多走 `maxSubSteps` 个固定步。走完之后如果剩下的时间超过一步，就全部丢弃，以免一帧变慢拖慢下一帧。`world.droppedSeconds` 和 `world.droppedSteps` 统计自世界创建以来丢弃的时间，分别以秒和其中包含的完整固定步数计；`world.pendingSeconds` 是留给下一次调用的时间。[`tests/world3d/world3d-physics-interpolation.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/world3d/world3d-physics-interpolation.test.mjs) 在 Node 中以每秒 144 帧、每秒 60 步验证：节点每一帧移动相同的距离、转过相同的角度（按直线插值朝向做不到这一点），而不插值的世界在 287 帧中有 168 帧停住不动；开启与不开启插值的世界中，刚体的推进以及接触、射线和重叠查询的结果逐位相同；设置的位姿和新加入的刚体显示在其所在位置；以及丢弃的秒数和步数。没有运行渲染器、浏览器或真实屏幕。

`{type: 'convex', hull: createConvexHullShape3D(geometryOrPoints)}` 是用于可移动摆设的凸多面体；超过 64 个角点时只保留最外侧的那些。凸包与平面精确碰撞，与网格通过角点碰撞；与球、胶囊、盒子和其他凸包之间使用面平面和角点包含判断，当两条棱相交而任何一方都没有角点进入对方时，会在这两条棱之间生成一个接触点。

`{type: 'compound', children: [{shape, position, quaternion}, ...]}` 把最多 32 个球、盒子、胶囊和凸包组合成一个刚体，用于桌子、L 形块或车身。各部分放在刚体的局部坐标系中，刚体的位置被当作质心，因此应把各部分围绕原点布置。组合体按包住它的盒子计算转动惯量。射线、扫掠、重叠查询和接触都逐个部分处理。

`world.onContact` 在每一步之后针对每一对相互挤压的实体刚体调用一次，给出 `a`、`b`、接触位置 `point`、从 `a` 指向 `b` 的 `normal`、沿法线的 `impulse`，以及在刚接触的那一步为真的 `began`。把冲量除以刚体质量就是它造成的速度变化，足以用来选择音效、计算伤害或压扁一个形状。该对象会被复用，需要保留的内容请自行复制。

`world.createJoint(options)` 用世界空间的锚点连接两个刚体，或把一个刚体固定在世界中：`point`（球窝）、`hinge`（带 `axis`）、`fixed`（焊接）、`distance`（刚性杆，或松弛时不受力的 `rope`）和 `slider`（沿 `axis` 移动且不转动）。被关节连接的两个刚体默认互不碰撞，除非设置 `collideConnected`。

铰链可以设置 `limits: [min, max]`（弧度，相对于创建时的姿态）和马达：`motorSpeed` 是马达要达到的转速，`maxMotorTorque` 是它可以使用的最大力矩；转速为零的马达相当于刹车。球窝关节可以设置 `coneLimit`，即两个刚体绕 `axis` 相互摆开的最大角度。`joint.angle` 返回当前角度，按 bodyA 相对于 bodyB 或世界的转动计算。限位和马达的数值可以随时修改。

滑动关节的 `limits: [min, max]` 是 bodyA 沿轴相对于创建位置的行程，马达使用 `motorSpeed` 和 `maxMotorForce`；`joint.translation` 返回当前行程。它适合电梯、活塞、抽屉和推拉门。距离关节设置 `stiffness`（每秒摆动次数）和 `damping`（0 为不损耗，1 为不过冲地停下）后成为弹簧。

刚体上的 `continuous: true` 用于子弹等速度快的物体：每一步中，它的位移会在其形状最先碰到尚未接触的表面处截断，因此它不会穿过薄墙，它的侧面也不会。路径按形状最薄处一半的步长前进；一步之内刚体自身的转动不参与扫掠。

静态刚体保存在一个盒子层级结构中，在添加、移除或用 `setPosition`、`setQuaternion` 移动静态刚体时重建。运动的刚体、射线、扫掠和重叠查询只查看附近的静态刚体，因此一个关卡可以容纳数千个碰撞体。两个盒子在它们的面共同覆盖的整块区域上接触：一方较近的面被另一方的侧面裁剪，从而在重叠区域的每个角上都有接触点，斜搭着的盒子不会来回晃动。

`solverSteps` 把每个固定步分成若干更小的片段求解，接触只查找一次。对于长链、轻连杆上的重物和高堆叠，分片比增加同样多的迭代次数稳定得多，因此 `{solverSteps: 4, iterations: 2}` 的开销与默认的 `{iterations: 8}` 大致相同。每次移动之后，求解器会去掉用来分开重叠刚体的推力再求解一次，使这股推力只把它们移开而不留下速度。`world.onContact` 报告的是各片段推力之和。

未开启 `continuous` 时，体积小、速度快的刚体可能穿过薄的几何体；墙体厚度应大于刚体单步移动的距离。

`createJelly3D(target, options)` 让刚性物体呈现柔软有弹性的外观，而不模拟软体。参与碰撞的刚体保持刚性；画出来的形状沿每次撞击的方向压扁、回弹过头再停下，顶部在突然移动时会滞后。`target` 下的每个网格都会得到一份带顶点钩子的材质副本，因此共用该材质的其他物体不受影响；已经带有着色器钩子的材质保持原样。每帧调用一次 `jelly.update(deltaSeconds)`。设置 `body` 后，震动来自该刚体速度的变化；否则来自目标的移动。`impact(direction, strength)` 可以手动敲击它。`stiffness` 是每秒摆动次数，`damping` 决定多快停下，`squash` 是最大压扁程度，`sensitivity` 是每米每秒速度变化对应的压扁量，`wobble` 是顶部滞后的幅度，`idle` 是缓慢的呼吸动作。形状以底部为基准压缩（底部在 `base` 所指的 `height` 比例处），体积大致保持不变。`jelly.deform(out, x, y, z)` 返回着色器把一个世界坐标点放到的位置。着色法线不会重新计算，变形很强时明暗会略有偏差；阴影跟随变形后的形状。

`createRagdoll3D(world, root, parts, options)` 在骨架上铺设刚体和关节。每个部件指定一根骨骼（或它在 `root` 下的名称）、一个以世界单位表示的球、胶囊或盒子、在骨骼自身坐标系中相对骨骼原点的 `offset`、`mass`、父部件的序号 `parent`，以及它在那里的连接方式：可带 `coneLimit` 的 `point` 关节，或带骨骼坐标系中的 `axis` 和 `limits` 的 `hinge`。恰好有一个部件没有父部件，并且父部件排在子部件之前。在调用 `activate(velocity, spin)` 之前世界中什么都没有；它按骨架当时的姿态创建刚体，因此角色可以在动画中途带着速度瘫软下来。激活期间，在 `world.step()` 之后调用 `ragdoll.update()` 写回骨骼；没有被任何部件指定的骨骼保持原有姿态，由父骨骼带动。`deactivate()` 移除刚体，骨骼留在落下的位置。布娃娃激活期间，请让动画混合器停止写入同一批骨骼。`solverSteps` 为 4 的世界能把关节拉得明显更紧。激活失败时，布娃娃会移除本次创建的刚体和关节，保持未激活状态。修正失败原因后可以重试。

`createVehicle3D(world, chassis, {wheels, engineForce, brakeForce, maxSteer, topSpeed, rollInfluence})` 用不是刚体的车轮驱动一个动力学车身刚体。每个车轮从车身上的 `position` 向下投射一条射线，在射线碰到地面的地方用弹簧（`stiffness`、`damping`、`restLength`、`travel`）托住车身，并在该点施力来驱动（`driven`）、转向（`steered`）、刹车，以及在 `grip` 允许的范围内抵抗侧滑。设置 `vehicle.throttle`（-1 到 1）、`brake`（0 到 1）和 `steering`（-1 到 1，正值向左），并在每次 `world.step()` 之前调用 `vehicle.update(deltaSeconds)`。每条车轮射线按刚体身份跳过自己的车身，并继续应用碰撞掩码。与车身同层的地面仍可支撑车轮。车身的局部 -Z 是前方，+Y 是上方。`vehicle.speed`、`groundedWheels` 以及每个车轮的 `grounded`、`load`、`length`、`spin` 和 `contact` 反映当前状态；车轮的 `node` 会被放置和转动，适用于车轴沿局部 X 轴的网格。`rollInfluence` 决定轮胎的侧向力有多少会让车身侧倾：1 相当于真实轮胎，高重心的车会翻；默认的 0.2 让车保持贴地。车轮没有宽度，自身不参与碰撞，也没有变速箱和差速器：这是一个街机模型。车轮的 `node` 每次更新都按世界坐标摆放，所以要加在场景根上，而不是车身节点下面：`scene.addChild(wheel.node)`。加在车身下面会被移动两次。

`createRope3D({start, end, segments, slack, pinStart, pinEnd})` 和 `createCloth3D({columns, rows, origin, right, down})` 是由定长连杆连接的点，用于装饰场景：缆线、旗帜、披风。每帧调用一次 `update(deltaSeconds)`。`pinPoint(index, body)` 或布料的 `pin(column, row, body)` 把一个点固定在原地，或固定在一个刚体上并随它移动和转动。`colliders` 列出点需要避开的球、胶囊、盒子和平面，间距为 `thickness`；`wind` 是持续的推力；`damping`、`friction` 和 `iterations` 用来调整手感。`createMesh(material)` 返回一个每次更新都会重建的网格：绳索是半径 `radius`、`sides` 个面的管子，布料是带平滑法线的面片，应使用双面材质。点位于世界空间，因此请把网格留在场景原点。它们跟随刚体并从碰撞体上滑开，但不会反推任何东西；布料不与自身碰撞；一次更新中移动距离超过碰撞体厚度的点可能穿过它。布料的 `right` 和 `down` 是整块布的宽和高，不是相邻两点的间距。绳子的 `slack` 是比两端距离多出的比例：0 是绷直，0.01 微垂，0.33 松垮；1 是两倍长，会自己打折。钉住是单向的：布跟随刚体，从不拉动刚体。`createMesh` 做出的网格每次更新都会重新计算包围球，不会在原地被剔除。

`servePhysics3D(port)` 和 `connectPhysics3D(port, worldOptions)` 让世界在另一个线程运行。工作线程的全部脚本是 `import {servePhysics3D} from '@egret/engine/world3d'; servePhysics3D(self);`。页面把 `Worker` 传给 `connectPhysics3D`，得到一个带有 `createBody`、`createJoint`、`setGravity`、`raycast`（返回 Promise）、`onContactBegin`、`onContactEnd` 和 `onError` 的客户端。它的刚体是替身，带有 `position`、`quaternion`、`isSleeping`、`node`、`setPosition`、`setQuaternion`、`setLinearVelocity`、`setAngularVelocity`、`applyImpulse`、`applyForce` 和 `remove`。每帧调用一次 `client.step(deltaSeconds)`，并调用 `client.update(alpha)` 放置节点；`alpha` 在最近两步之间混合。还有两步没有得到答复时，`step` 不发送并返回 false，因此较慢的工作线程会在时间上落后，而不是堆积工作。形状在消息中描述：球、盒子、胶囊、平面、它们的组合体，以及由 `points` 给出的凸包。显示的内容比模拟落后大约一步。三角网格刚体、角色控制器、载具、布娃娃、形状扫掠和 `onContact` 的细节不通过端口传递；请在工作线程一侧使用 `servePhysics3D` 返回的世界来运行它们。两端只需要 `postMessage` 和消息监听，因此 `MessagePort` 与工作线程同样可用。

服务端始终使用它返回的同一物理世界。客户端可在启动时覆盖一次明确指定的选项。未指定的选项、宿主侧已有刚体和世界身份均保留。关节接受同一客户端中已注册且仍有效的刚体句柄。射线查询失败时，对应 Promise 以 `World3DError` 拒绝，同时触发 `onError`。射线未命中或客户端销毁时，Promise 以 `undefined` 兑现。

## 曲线、轮廓与更多几何体

曲线（`LineCurve3D`、`QuadraticBezierCurve3D`、`CubicBezierCurve3D`、`CatmullRomCurve3D`、`CurvePath3D`）提供 `getPoint(t)`、匀速的 `getPointAt(u)`、切线、长度和无扭转的标架。`Path2D3D` 和 `Shape3D` 用 `moveTo`、`lineTo`、`quadraticCurveTo`、`bezierCurveTo` 和 `arc` 构造平面轮廓；形状可以带孔。

新增的构造函数：`createCircleGeometry3D`、`createRingGeometry3D`、`createTorusKnotGeometry3D`、`createTetrahedronGeometry3D`、`createOctahedronGeometry3D`、`createIcosahedronGeometry3D`、`createDodecahedronGeometry3D`、`createPolyhedronGeometry3D`、`createLatheGeometry3D`、`createTubeGeometry3D`、`createShapeGeometry3D` 和 `createExtrudeGeometry3D`（直线挤出或沿曲线挤出；端面和侧壁是两个材质组；不生成倒角）。工具函数：`createEdgesGeometry3D`、`createWireframeGeometry3D`、`mergeGeometries3D`、`mergeVertices3D`、`toNonIndexedGeometry3D` 和 `transformGeometry3D`。

## 风格化与自定义材质

`createToonMaterial3D({steps})` 把漫反射光量化成若干平坦的色阶。`createMatcapMaterial3D({matcap})` 按视图空间法线从一张球面图像取色，不需要灯光。标准材质通过 `clearcoat` 和 `clearcoatRoughness` 增加一层清漆，通过 `sheen`、`sheenColor` 和 `sheenRoughness` 增加布料的柔和边缘光，通过 `transmission` 实现可透视的玻璃（`createGlassMaterial3D`）。透射表面显示的是在它之前绘制的内容：渲染器在不透明物体和背景绘制完成后复制一次画面，表面读取这份副本，按自身颜色着色、按粗糙度模糊，同时保留自己的反射。`thickness`（世界单位）与 `ior` 一起让视线像穿过实心玻璃块那样发生偏折；厚度为零表示不偏折视线的薄片。`attenuationColor` 和 `attenuationDistance` 让着色随光在内部走过的距离加深。无论 `alphaMode` 是什么，透射材质都与透明物体一起绘制。只能看到一层：位于这种表面后方的其他透射物体和透明物体不会透出来；偏折只在入射面计算一次，所以玻璃球会放大后面的景物，而不是把它上下颠倒。

任何受光材质都可以设置 `lightMap` 和 `lightMapIntensity` 来使用烘焙光照，它会加到间接光上。贴图按自身的 `channel` 采样，通常设为 1，让烘焙使用第二套不重叠的 UV。

`material.shader = createCustomShader3D({key, glsl, wgsl, uniforms})` 为任意材质增加片元钩子。钩子是名为 `customFragment` 的函数，接收着色后的线性颜色与透明度、世界坐标、法线和 UV，返回新的颜色；可以使用 `discard`。源码中使用 `discard` 的钩子也会在阴影和深度通道中运行，接收材质未光照的颜色（颜色、顶点色和贴图），因此镂空物体投下的阴影带有同样的镂空，深度图像中镂空处也保持空缺；混合材质此时以钩子返回的透明度与一半比较。在这些通道中，钩子可以使用它的参数、自定义参数和材质贴图；WGSL 中深度通道的 `frame` 只有 `viewProjection` 和 `view`。读取了更多内容、因而无法这样构建的钩子，仍投下以前那样的实心阴影：WebGL2 在该深度程序无法链接时改为不带钩子绘制；WebGPU 在后台创建这类管线，只在设备创建完成后使用，因此镂空阴影会在材质首次绘制几帧之后出现。不使用 `discard` 的钩子不进入这些通道。有十六个浮点数可用，GLSL 中为 `uCustom[0..3]`，WGSL 中为 `material.custom[0..3]`；随时间变化的效果每帧写入 `shader.uniforms`。WGSL 函数不要与 `dot`、`max` 等内置函数同名：它会在整个模块中取代内置函数，引擎自己的代码也受影响，模块因此无法编译。钩子收到的 UV 就是读取材质贴图所用的 UV。在 WGSL 中，如果材质的 `map` 是 `RenderTarget3D`，而钩子自己或它调用的函数用到了 `mapTexture`，它收到的就是已按渲染目标的行序翻转的 UV：读任何渲染目标都用 `uv`，读普通图片用 `vec2f(uv.x, 1.0 - uv.y)`。其他钩子读普通图片用 `uv`，读渲染目标用 `vec2f(uv.x, 1.0 - uv.y)`。需要为要发布的每个后端提供源码；没有对应源码的后端按原样绘制材质。更换着色器后调用 `material.touch()`。

同一个对象还可以带顶点钩子 `glslVertex` 和 `wgslVertex`：名为 `customVertex` 的函数接收世界坐标、局部坐标、法线、UV 和顶点颜色，返回位移后的世界坐标。它在可见画面和每一张阴影图中都会执行，因此随风摆动的树叶和草，投下的阴影也会一起摆动。顶点钩子只能使用它的参数和自定义参数，因为绘制阴影时没有绑定相机数据。

以上位置都在世界坐标里。7.3.2 之后的引擎里，用 `objectSpace: true` 创建的钩子还能读取几何体自己坐标中的表面，也就是摆姿势、实例化和变换之前的位置，这样图案会固定在移动的模型上。它的片元钩子和法线钩子可以使用 `objectPosition`、`objectNormal`（该处几何体的法线；没有法线时取三角面朝向相机一侧的法线）和 `objectSlopeToWorld(slope, normal)`。后者把高度在 `objectPosition` 上的坡度变成世界中沿表面的向量。这些名称在 GLSL 和 WGSL 中相同。只有这类钩子会让顶点阶段多传两个值，其他程序的生成方式不变。[表面材质](world3d-character-shapes.md#固定在模型上的表面space-object)的 `space: 'object'` 就用到它。

着色器的钩子还可以读取最多四张自带的贴图，其中一张可以是贴图数组，一个名字下放多张图。见[自定义着色的自带贴图](world3d-shader-textures.md)。

## 点光源阴影、环境与视口

可以有一个点光源投射阴影（`createPointLight3D({castShadow: true})`）。它通过四面体的四个面绘制四张阴影图，用普通透视阴影图覆盖所有方向，过滤方式与其他灯光相同。它占用整张图集，在没有平行光或聚光灯投射阴影时生效。

`parseRgbe3D(bytes)` 解码 Radiance `.hdr` 文件，`createCubeTextureFromEquirect3D(image, {size, exposure, maxValue})` 把全景图转换为立方体纹理，用于 `scene.background` 和 `scene.environment`。立方体各面在曝光和高光压缩后以 8 位保存。`captureCubeTexture3D(renderer, scene, position, options)` 把某一点周围的场景烘焙成立方体纹理，用于局部反射；它需要回读像素，适合在加载时使用。各面保存不经渲染器色调曲线的线性光，以 8 位存储并截断到 1；显示这个立方体的视图（用作环境或背景时）只应用一次色调曲线。半浮点环境图、光照探针和反射探针见[间接光](world3d-indirect-light.md)。

`renderer.viewport = [x, y, width, height]`（0 到 1，原点在左下角）把绘制限制在输出的一部分，`renderer.autoClear = false` 保留之前的视图已绘制的内容。两者配合，在一帧内多次调用 `render()` 即可实现分屏、小地图和画中画。要让两个后端画面一致，请让矩形保持在输出之内。矩形超出边缘时，WebGL2 会裁剪：可见部分保持整个矩形给出的比例和位置。WebGPU 只能在目标之内绘制，因此会把矩形移回目标内，并收窄到剩余的空间，画面因而移动和压缩；完全在输出之外的矩形会被压进最后一行或一列像素，而不是什么都不画。7.3 不让 WebGPU 像 WebGL2 一样裁剪，因为后期处理的合成和屏幕空间通道都要随之修改。

`scene.clippingPlanes` 保存最多四个世界空间平面，格式为 `[nx, ny, nz, d]`；位于负侧的片元不绘制，可用于剖面和水面反射。`scene.overrideMaterial` 让所有网格都用同一个材质绘制。

## 合批与宽线

`createBatchedMesh3D(material)` 把共用一个材质的多个不同几何体合并成一次绘制。`addGeometry(geometry, matrix)` 返回一个 id；之后可以用 `setMatrixAt`、`setVisibleAt`、`setColorAt` 和 `deleteGeometry` 修改单个条目。合并后的缓冲只在有改动时重建，适合很少移动的摆设。切线会保留，`createGeometryBuilder3D` 也是如此：只要有一个几何体带切线，其他几何体也会得到按自己纹理坐标定向的切线。

`createFatLine3D(points, {width, screenSpace, closed, color})` 把折线绘制成始终朝向相机的带状网格，拐角处做斜接。宽度以世界单位计；开启 `screenSpace` 并把 `resolutionHeight` 设为输出高度后，以像素计。

## 导航与寻路

`createNavMesh3D(source, {slopeLimit})` 从关卡几何体构建导航网格：可以传入几何体、一个物体（其下的网格按世界变换合并），或原始的 `{positions, indices}`。比坡度上限更陡的面和朝下的面会被剔除；共用一条边的三角形互为邻居，互不相连的楼层属于不同的区域。传入 `HeightField3D` 时，它在地面上按格铺两个三角形一格：`center` 把高度场放到世界中的位置，`region`（`{x, z, width, depth}`）限定在一个矩形里（例如一处埋伏），`cellSize` 设格子大小，`holes`（`{x, z, radius}`）挖掉岩石、树和柱子，`minHeight` 去掉水下的地面。超出高度场边缘的区域在边缘处截止。

`navMesh.findPath(start, end, {agentRadius, followSurface})` 返回按代价选择的可行走路线的点列表、路线长度，以及 `complete`：终点无法到达时为 `false`，此时路径停在能到达的最近位置。搜索在三角形上进行，路线再沿所穿过的边被拉直，未加权时再去掉可以直线走过的拐点。`agentRadius` 让路线与拐角保持一个半径的距离，并排除角色挤不过去的缺口；`followSurface` 在每次跨越三角形的位置加一个点，让路径贴着坡面。`setCost(triangle, cost)` 设置某块地面有限且大于零的通行倍率，`setEnabled(triangle, false)` 把它关闭，例如一扇门。

`findNearest(point, maxDistance)` 把点吸附到网格上，`raycast(from, x, z)` 返回直线行走在碰到边界之前能走多远，`moveAlong(from, x, z)` 在三角形之间移动并沿边界滑动，`isReachable` 判断两处能否经由开放的三角形互相到达，`randomPoint()` 按面积均匀地取一个位置。`createDebugGeometry()` 返回由边组成的线几何体。

`createNavCrowd3D(navMesh)` 负责移动一群角色：`crowd.addAgent({position, radius, speed, node})`、`agent.setTarget(point)`，并在每帧调用 `crowd.update(deltaSeconds)`。每个角色沿自己的路径行走，快要重叠时会被推开，不会离开网格，并通过 `arrived` 报告是否到达；在人群中，当目标位置已被占据、角色无法再靠近时，它会停下并视为已到达。角色只写节点的位置，除非给了 `turnSpeed`（弧度每秒，Infinity 表示立即转向）：这时节点绕竖直轴转向行走方向，本地 -Z 为前方，`agent.heading` 就是这个角度。站着不动时保持原来的朝向。

`findGridPath3D(width, height, cost, start, end)` 在有限正代价（包括小数）下搜索瓦片网格的最低代价路线。斜向移动的代价为目标格代价的 √2 倍，且不能穿越阻挡拐角。`maxVisited` 约束搜索范围。导航网格根据三角形代价选择并简化可行通道，空间索引的三角形到网格单元总引用数上限为 8,388,608。

导航网格按传入的三角形原样使用：不做体素化，也不向内收缩，因此可行走的三角形本身应当与墙保持距离，或者在寻路时传入 `agentRadius`。角色之间只靠简单的互相推开来避让，不预测碰撞；也没有跳跃、梯子这类网格外连接。

大世界请用[分块导航](world3d-navigation-tiles.md)：它只在玩家周围建立可走的地面，支持会移动的障碍物、跳跃点、梯子和后台线程。

## 地形与水面

`createHeightField3D({columns, rows, width, depth, heights | sample})` 在以原点为中心的规则网格上保存高度；`createHeightFieldFromPixels3D(pixels, {width, depth, minHeight, maxHeight, encoding})` 从已解码的图像读取高度，可取红色通道的 8 位，或红、绿两个通道合成的 16 位。`heightAt(x, z)` 沿用绘制和碰撞所用的每格两个三角形，`normalAt` 给出平滑法线，`raycast(origin, direction, limit)` 以半格步长让射线走到地表。写入 `heights` 之后调用 `refresh()`。

`createTerrain3D(field, material, {chunkCells, levels, lodDistance, skirtDepth, uvScale, colorAt})` 把高度场绘制成一组分块网格。每帧绘制前，各分块按到相机的距离选择细节层级：`lodDistance` 以内用完整细节，距离每翻一倍，每边采样数减半。不同层级的相邻分块靠边缘下垂的裙边遮住缝隙；法线始终取自完整细节的高度场，层级切换时光照不会跳变。`colorAt(height, slope, x, z, out)` 为每个采样写入顶点颜色，配合开启 `vertexColors` 的材质做出沙地、草地、岩石和积雪的分带；`lodBias` 整体偏移层级，`chunkLevels` 和 `triangleCount` 报告当前绘制的内容。修改高度场后，分块在下一帧重建。创建地形时会在分配分块几何体前检查两个上限，分别是 4,096 个分块，以及所有可缓存细节层级的顶点和索引缓冲合计 128 MiB。启用裙边或顶点颜色时，其缓冲计入预算。最多十六种地面沿着石头相接，并处理悬崖、雨和雪，见[多层地面](world3d-terrain-layers.md)。

`field.createShape()` 把完整细节的三角形作为 `mesh` 碰撞形状返回，用于静态刚体，于是球、胶囊、盒子、凸包、角色控制器和物理射线面对的是同一片地面。盒子和凸包与网格的碰撞同时得到加强：一步之内角已经穿过表面，或者网格的棱脊从两个角之间顶入，现在都会产生接触。

分轴网格、河流、泡沫和转风见[水面、河流与船舶航迹](world3d-water.md)。可沿岸[布置岩石](world3d-rocks.md)，再为静态表面[烘焙间接光](world3d-baking.md)。在支持的 Windows 播放器上，还可尝试[实时水面倒影与太阳软阴影](world3d-live-rays.md)。

`createWater3D({width, depth, segments, color, amplitude, wavelength, speed, direction, steepness, rippleStrength, clarity, thickness, reflectionSize})` 是一块水平水面：四组叠加的波浪移动顶点和着色法线，另有随距离减弱的细小涟漪。水下的景物通过与玻璃相同的折射被弯折后看到；天空的反射来自场景的环境贴图。每帧调用 `water.update(deltaSeconds)`；在主画面之前调用 `water.renderReflection(renderer, scene, camera)`，可得到场景的真实镜像。`water.heightAt(x, z)` 在 CPU 上计算同一组波浪，供漂浮物使用。`createWaterMaterial3D` 只返回材质，可用于自己的几何体。

水面背后的镜子是 `PlanarReflection3D`，可用于任何平面：`reflection.render(renderer, scene, camera, [nx, ny, nz, d], hidden)` 摆放透视或正交镜像相机，用倾斜的近平面在镜面处裁剪，并绘制到 `reflection.target`。正交视线与镜面近乎平行或背向镜面时，该投影无法保持由近到远的深度顺序，返回 `false`。把 `reflection.texture` 赋给标准材质的 `reflectionMap` 即可。镜像按像素自身的屏幕位置读取，按表面法线乘以 `reflectionDistortion` 偏移，按观察角度加权，并取代环境贴图的反射。自定义着色器现在还可以带法线钩子 `glslNormal` 和 `wgslNormal`，在光照计算前替换着色法线。当材质的 `softness` 大于 0 时，片元钩子可以读取 `sceneDistance` 和 `surfaceDistance`，即从相机平面到该像素后方实体场景以及到表面自身的距离，还可以读取 `surfacePixel`；在透射材质上，钩子返回的 alpha 表示还有多少光能透过。

`createTerrainMaterial3D({layers, weights, repeat})` 按一张权重图混合最多四张平铺的地表纹理，权重图的 R、G、B、A 通道分别决定各层出现的位置；配合 `uvScale` 为 1 的地形使用，使权重图恰好覆盖整块地形一次。任何材质都可以通过 `material.splat` 带上这样的地表层；它们占用颜色、自发光、遮蔽、金属粗糙度和光照贴图的纹理槽位。`terrain.createDecal(material, options)` 按世界坐标的投影盒从完整细节的高度场裁出贴花，地形缩放时也保持投影尺寸。分块切换层级时贴花保持原样。临时地形片在分配几何前检查贴花三角形预算。销毁地形时会释放仍挂在地形下、由它创建的贴花。材质与已移到其他父节点的贴花由调用方负责。

`createTerrainStream3D({tileSize, viewDistance, load, material, terrain, onLoad, onUnload})` 是随观察者出现和消失的地形：一个由地块组成的网格，每块有自己的高度场和 `Terrain3D`。`update(x, z)` 报告观察者位置后，由近到远请求地块，距离超过 `viewDistance` 的 1.25 倍加四分之一地块大小时释放。`load(x, z, {signal})` 立即或以 Promise 返回地块的高度场，来源可以是文件、服务器或公式；`onLoad` 和 `onUnload` 用来添加和移除对应的碰撞体。`heightAt` 可跨已加载的地块查询。地块的高度场以自身中心为原点，而第 (tx, tz) 块的中心放在 `((tx + 0.5) * tileSize, 0, (tz + 0.5) * tileSize)`：在 `onLoad` 里按世界坐标取高度，要先减去这个中心，写成 `field.heightAt(x - cx, z - cz)`；地块装好之后也可以用地形流自己的 `heightAt(x, z)`。每个地块有 `center`，就是这个点。`stream.distanceOf(tile)` 是上一次 `update` 时观察者到地块最近点的距离，可以用来决定游戏撒在地块上的东西用多精细的版本。

地块保留窗口最多覆盖 256 个地块位置，同时最多等待 32 次加载。加载器返回的高度场宽度和深度必须与 `tileSize` 一致。离开保留范围时先结束对应位置的请求，再中止只读的 `TerrainLoadContext3D.signal`（`CancellationSignal`，原因为 `retired`）。销毁地形流还会中止全部仍有效的待处理请求（原因为 `disposed`）并释放地块。被取消的加载器（包括排队的 Worker 任务）应尽快结束以释放并发额度；引擎不能强行终止外部工作。旧结果即使成功也无法覆盖新请求；忽略取消信号不会放宽 32 次加载的硬上限。`pendingCount` 计入仍未结束的旧加载，已结束的请求不再取消。原来的双参数加载器保持兼容。订阅 `abort` 前请检查 `signal.aborted`，迟加入的监听器不会自动执行。Web 宿主可将这个不依赖 DOM 的信号桥接到自己的 `AbortController`，并在请求结束时移除监听器。`lastFailure` 记录最近的加载、准备或生命周期失败及其地块坐标和阶段；退役请求的 Promise 拒绝不会被记为错误，抛出异常的取消监听器则记为加载失败，不阻止其他监听器执行。

需要逐地块设置选项或颜色函数时可传入 `terrain: (tx, tz, field) => TerrainOptions3D`，它得到与材质工厂相同、已验证的原始高度场；返回选项中的 `colorAt(height, slope, x, z, out)` 仍以地块局部坐标调用。例如，依据世界地图数据选色时，可以在回调中用 `const wx = (tx + 0.5) * tileSize + x` 得到世界 X 坐标，Z 同理。原来的静态地形选项对象仍然有效。游戏状态和资源所有权规则不变。

水面会读取其后方实体场景的深度：透过水看到的景物在 `depthFade` 的深度内逐渐变暗为 `deepColor`，岸边有一条深度为 `foamWidth` 的断续泡沫带，`caustics` 在浅水底部绘制流动的光纹。水面的背面也会绘制；相机位于波浪之下时，`water.updateUnderwater(scene, camera)` 给场景加上水色的浓雾。镜像是其中开销最大的部分：`reflection.interval` 每隔 N 次调用才绘制一次，`reflection.shadows = false` 让镜像不含阴影，`reflection.layerMask` 让部分物体不进入镜像，而且镜像始终不做后处理。WebGL2 为无阴影的通道单独保留一张 1×1 深度纹理。两种模式都绘制过以后，同一上下文内切换模式时会复用这张纹理和完整的阴影图集。

使用内置渲染器时，可以通过 `reflection.toneMapping` 为镜像单独设置色调映射，默认继承渲染器设置。渲染器开启后处理时，继承设置的镜像不应用色调曲线，由主视图的处理链与整帧一起映射一次；为镜像单独设置的曲线在任何情况下都会在镜像中应用，开启后处理时处理链还会再映射一次。颜色编码由目标纹理决定。镜像绕过后处理，使用自身和观察相机图层掩码的交集，并在遍历时排除 `hidden` 指定的子树。场景可见性和主视图设置保持原值。图层掩码过滤颜色和场景深度绘制。镜像启用阴影时，掩码外的物体仍可投射阴影。离开有反射的区域而暂停绘制时，可以调用 `reflection.invalidate()`，镜头切换后也可以这样做。下一次调用会重新绘制到原目标，并重新开始计算更新间隔。

WebGL2 上，将 `reflection.createPass(camera, hidden)` 作为 `preparePrograms` 描述符的 `reflection` 字段。准备和绘制共用镜像目标、色调映射、阴影策略和图层掩码。描述符仍需指定预期的材质和变体，按实际绘制传入雾、是否存在阴影贴图、软深度或透射等条件。切换到未准备的变体或恢复渲染上下文后，需要再次准备相关程序。

在 Windows Edge 157、RTX 5090 Laptop GPU（ANGLE D3D11）上，用《风雪山神庙》的高画质场景和游戏原有的湿石板触发范围，按固定游戏步长复跑。旧路径在重返时强制刷新一次反射，以便对照同一视角。最终对照的 11 个测量帧均无新链接。首次进入和重返时，镜像与完整 RGBA8 画布都与旧路径逐像素一致。同一路径复跑和独立的固定状态对照也核对了画面。早期采集保留了少量主画面像素差异的记录。路线内三次反射绘制和六次间隔复用均使用同一张 640×360 原生颜色纹理，期间没有新增颜色附件。

镜像仅在渲染器、场景及渲染目标版本一致时复用上次成功绘制的图像。绘制失败后，下一次有效调用会重试。绘制结束或失败时会恢复临时修改的阴影、可见性与后处理设置。水下判定使用水平波面高度，采样范围延伸至可见网格之外。每个场景同时只接受一个水面节点的雾效覆盖。所有者离开水下、切换场景或释放时撤回覆盖。场景随后设置的雾效优先生效，其他水面节点可在所有者撤回后通过下一次更新取得覆盖权。

地表层只混合颜色：各层没有自己的法线和粗糙度贴图，混合是线性的而不是按高度的。细节层级用裙边遮缝而不做边对边的缝合，流式地块之间也不共享边界上的细节层级。水面仍然只有一个水平镜面，因此旋转过的水面网格或很高的波浪反射并不精确；泡沫和焦散是公式而不是模拟，焦散画在能看到水底的水面上而不是真正照亮水底，水下效果只是雾，没有视线折射。读取场景深度需要对不透明物体多做一遍仅深度的绘制。

## 特效

`createTrail3D({target, lifetime, points, width, endWidth, color, endColor, opacity, endOpacity, map})` 是跟在运动物体后面的拖尾：目标移动时记录世界坐标，记录点随时间消失，每次绘制前重新构建并朝向相机，向尾部逐渐变窄、变淡。把它直接加入场景而不是挂在目标之下，并且每帧调用 `update(deltaSeconds)`；`push(x, y, z)` 可以手动送入点，瞬移之后用 `clear()` 清空。

`createDecal3D(mesh, material, {position, normal, width, height, depth, rotation})` 把一张纹理贴到已有的几何体上。目标网格落在贴花盒子内的三角形被取出、按盒子裁剪，作为一个贴合表面的新网格返回，纹理坐标在盒子范围内从 0 到 1；它被加为目标的子节点，因此随目标移动，并像普通网格一样接受光照和阴影。`createDecalGeometry3D` 只返回几何体。目标使用镜像变换时，角度判断遵循目标的可见面。背向贴花的面会被略去，盒子没有碰到表面时返回 `undefined`。在蒙皮网格上，贴花按绑定姿态裁剪并保留关节和权重，再绑定到同一副骨架。插值得到的权重只能近似贴合动画后的表面。边的两端骨骼权重不同时，剧烈形变可能让贴花与表面分离。地形请使用 `terrain.createDecal`，它按完整细节的高度裁剪。`createDecal3D` 会把传入材质的 `depthWrite` 设为 false 并补上 `polygonOffset`，所以请给贴花单独一份材质，不要和目标共用。

`createGpuParticles3D({count, lifetime, speed, direction, spread, gravity, drag, startSize, endScale, rotation, spin, startColor, endColor, startOpacity, endOpacity, fadeIn, fadeOut, shape, loop, duration, map, blending, softness})` 在顶点阶段计算粒子运动。每个粒子的起点、出生时间、速度、寿命、大小和旋转只写入一次；每帧只有时间在变，由 `update(deltaSeconds)` 设置。循环发射器是一股在时间 0 就已稳定运行的粒子流；`loop: false` 是一次爆发，可用 `isFinished` 查询结束、用 `restart()` 重放。大约一百万个粒子以内都是一次绘制，CPU 每帧不做任何逐粒子工作。代价是运动必须符合公式：发射、重力和阻力。启用 `floor` 后使用无阻力的弹道运动，`bounce` 控制粒子与水平地面发生的一次反弹。粒子已接触地面且向下运动时可以立即反弹。局部空间的剔除包围体涵盖反弹前后的两段弹道。`space: 'world'` 让粒子在发射器移走后留在发射时的位置；如果粒子使用自己的几何体和材质，此时它按场景的坐标轴摆放，与发射器的旋转和镜像无关，`sorted: true` 让远处的粒子先画，适合透明混合的烟雾；这两项各需要 CPU 遍历一遍粒子，分别发生在每次更新时和每次绘制前。可在运行时切换 `sorted`。关闭排序会恢复实例编号顺序，`positionAt()` 和 `respawn()` 始终使用相同的粒子编号。需要与场景几何体碰撞，或受变化的力牵引的粒子仍应使用 `ParticleEmitter3D`。

`material.softness` 让混合材质在接近其后方实体几何的那段距离内逐渐淡出，而不是留下一条生硬的交线：软粒子、薄雾、光锥都用得上。两种粒子发射器都接受这个参数。只要有可见的混合材质需要它，渲染器就把不透明三角形的深度绘制到与输出同样大小的纹理中。这次额外的深度绘制采用相机视图的面剔除规则和材质的多边形偏移。后处理链绘制场景时，若没有开多重采样、视口和裁剪面，而不透明三角形又很多（WebGPU 约 20 万，WebGL2 约 200 万），就直接取用场景自己画不透明物体时留下的深度，画面不变。开了时间抗锯齿时，软边贴着镂空贴图在画面上实际显示的边缘，和额外绘制的深度相差不到一个像素。

`createVolumetricFog3D({color, density, height, falloff, distance, anisotropy, sunStrength, ambientStrength, lightStrength})` 是受光照的雾。把它加到场景根节点下：每次绘制前它会自己移到相机前方，每个像素的视线分 24 步走到其后方的实体场景。每一步的雾都会散射到达那里的光：平行光通过各自的阴影贴图（包括级联），因此无论太阳是否在画面内，空气中都会出现光柱和影柱；聚光灯带有光锥和阴影；另有点光源和环境光。它不需要后处理。它是取代而不是叠加 `scene.fog`，点光源不会在雾中投下阴影，密度没有噪声和局部体积，开销是每个像素 24 步、每步读取所有光源。

`createAtmosphere3D({fogColor, fogDensity, fogHeight, fogFalloff, shaftIntensity, shaftLength})` 来自后端入口，把高度雾和光束做成一个后处理钩子：把 `atmosphere.post` 赋给 `renderer.postProcess.custom`，并且每帧调用 `atmosphere.update(camera, sunDirection)`。雾随距离变浓、随高度按指数变薄，沿每条视线以闭式积分求得。光束从每个像素朝太阳在屏幕上的位置走 24 步，累计途中有多少开阔天空，于是挡在太阳前面的物体会在光晕中切出暗条；太阳离开画面时光束随之淡出。这是屏幕空间的近似：雾不受阴影影响，也不按各个光源分别照亮，密度没有噪声和局部体积，光束只在太阳位于屏幕内或附近时存在。它是体积雾的廉价替代方案，占用唯一的自定义后处理槽位。平面镜像在绘制时不做后处理，主画面的后处理随后会作用于它。`skyFog`（0 到 1，默认 1）是天空本身承受的雾量：天空在远平面上，为 1 时地平线完全被雾盖住、发灰；为 0 时天空保持清澈，只有天空前面的东西有雾。它在创建时确定，是程序里的常量。

## 文字

`createTextGeometry3D(text, font, {size, depth, align, letterSpacing, lineHeight, curveSegments})` 把字符串变成位于 XY 平面的网格几何体，第一行的基线在 y = 0。设置 `depth` 时它是一个挤出体，带正反面和侧面两个材质分组；`depth: 0` 时是平面文字。`createTextShapes3D` 只返回轮廓，`font.measureText` 返回宽度。

字体来自 `parseTrueTypeFont3D(bytes)`，它直接读取 `.ttf` 文件（也支持带 TrueType 轮廓的 OpenType 文件，以及 `.ttc` 字体集中的第一个字体）；或者来自 `parseTypefaceFont3D(json)`，读取 Web 3D 库常用的 typeface JSON 格式。字形在首次使用时才解码，因此大型的中日韩字体只为用到的文字付出开销。带 PostScript（CFF）轮廓的字体会被拒绝。字符从左到右逐个排列，不做字距调整和字形整形，因此阿拉伯文、天城文等需要连写或重排字母的文字无法正确排版。挤出体的边缘是锐利的，不生成倒角。后端入口的 `createCanvasFont3D({family, weight, style, resolution, tolerance})` 在每个字第一次用到时，从页面自己的字体描出轮廓：把字画到小画布上，沿边缘追踪并平滑成直线段。不需要字体文件，页面能显示的文字（包括中文）都能用；曲线的平滑程度取决于 `resolution`（每 em 像素数，默认 128）。

## 变换操纵器

浏览器入口的 `createTransformControls3D(camera, element)` 提供用指针移动、旋转和缩放物体的手柄。把 `controls.gizmo` 加入场景，调用 `attach(object)`，并在每帧调用一次 `controls.update()`。`mode` 为 `'translate'`、`'rotate'` 或 `'scale'`；`space` 为 `'world'` 或 `'local'`；操纵器上的 `translationSnap`、`rotationSnap` 和 `scaleSnap` 设置步进值。手柄在屏幕上保持固定大小，并绘制在场景之上。按在手柄上的操作不会再传给同一元素上的轨道、飞行和跟随控制器，无论它们谁先创建，因为手柄在捕获阶段监听；按在其他地方则照常传给它们，相机仍可以绕选中物体转动。

抓住手柄的指针会一直拥有此次拖动，直至结束或取消，即使浏览器为它分配的是负数 ID。第二个触点无法打断此次拖动。

在同一个元素上，变换控制要先于轨道或飞行控制创建：这样按在手柄上的操作不会传给它们。`gizmo.onDraggingChanged` 报告拖动的开始和结束，供自行暂停相机控制的应用使用；`gizmo.onChange` 报告每一次改动。

操纵器本身，即核心入口的 `createTransformGizmo3D(camera)`，不接收输入事件。它通过 `hover`、`beginDrag`、`drag`、`endDrag` 和 `cancelDrag` 由世界空间的射线驱动，因此也可以用手柄控制器或测试来操作。

## 辅助器、第一人称控制与声音

`createBoxHelper3D`、`createArrowHelper3D`、`createCameraHelper3D`、`createLightHelper3D` 和 `createSkeletonHelper3D` 是跟随目标的线条节点；目标移动后调用 `update()`。`computeObjectBounds3D(object)` 返回一棵子树的世界包围盒。

`createFlyControls3D(camera, element, options)` 通过指针锁定或拖动来转动视角，用键盘移动，可以飞行，也可以在水平面上行走。`createAudioListener3D()` 和 `createPositionalAudio3D(listener, options)` 把 Web Audio 声源放进场景，支持距离衰减和锥形指向；每帧调用 `listener.update()`，并在用户手势中调用 `listener.resume()`。设置声源的 `playbackRate`，或调用 `setPlaybackRate(rate, rampSeconds)`，会同时改变正在播放的和之后的声部，循环的发动机声因此可以跟着车速变调。`listener.load(url)` 解码文件；`listener.bufferFrom(samples, sampleRate)` 用代码生成的采样建缓冲：单声道给一个数组，多声道每个声道一个数组，取值 -1 到 1。

## 从 Three.js 迁移

| Three.js | World3D |
| --- | --- |
| `Scene`、`Object3D`、`Group`、`Mesh`、`InstancedMesh`、`SkinnedMesh`、`LOD`、`Sprite` | `Scene3D`、`Object3D`、`Mesh3D`、`InstancedMesh3D`、`Mesh3D.bind(skeleton)`、`Lod3D`、`createSprite3D` |
| `PerspectiveCamera`、`OrthographicCamera` | `createPerspectiveCamera3D`、`createOrthographicCamera3D` |
| `BufferGeometry`、`BufferAttribute` | `Geometry3D`、`Attribute3D`、`createGeometry3D` |
| `BoxGeometry` 到 `TorusKnotGeometry`、`ExtrudeGeometry`、`LatheGeometry`、`TubeGeometry`、`ShapeGeometry`、`EdgesGeometry` | `createBoxGeometry3D` 到 `createTorusKnotGeometry3D`、`createExtrudeGeometry3D`、`createLatheGeometry3D`、`createTubeGeometry3D`、`createShapeGeometry3D`、`createEdgesGeometry3D` |
| `BufferGeometryUtils.mergeGeometries`、`mergeVertices` | `mergeGeometries3D`、`mergeVertices3D` |
| `Curve`、`CatmullRomCurve3`、`Shape`、`Path` | `Curve3D`、`CatmullRomCurve3D`、`Shape3D`、`Path2D3D` |
| `MeshBasicMaterial`、`MeshLambertMaterial`、`MeshPhongMaterial`、`MeshStandardMaterial` | `createUnlitMaterial3D`、`createLambertMaterial3D`、`createPhongMaterial3D`、`createStandardMaterial3D` |
| `MeshToonMaterial`、`MeshMatcapMaterial`、`MeshPhysicalMaterial` 的清漆、光泽、透射、`ior`、`thickness` 与衰减、`lightMap` | `createToonMaterial3D`、`createMatcapMaterial3D`、`material.clearcoat`、`material.sheen`、`createGlassMaterial3D` 配合 `material.ior` 和 `material.thickness`、`material.lightMap` |
| `ShaderMaterial`、`onBeforeCompile`、`customDepthMaterial` | 把 `createCustomShader3D` 的结果赋给 `material.shader`；其中的顶点钩子同时作用于阴影 |
| `LineBasicMaterial`、`PointsMaterial`、`SpriteMaterial` | `createLineMaterial3D`、`createSpriteMaterial3D`，配合 `lines` 或 `points` 几何体 |
| `Texture`、`DataTexture`、`CanvasTexture`、`CompressedTexture`、`CubeTexture`、`WebGLRenderTarget` | `Texture3D`（像素、图像、画布或压缩链）、`CubeTexture3D`、`RenderTarget3D` |
| `AmbientLight`、`HemisphereLight`、`DirectionalLight`、`PointLight`、`SpotLight` | `createAmbientLight3D`、`createHemisphereLight3D`、`createDirectionalLight3D`、`createPointLight3D`、`createSpotLight3D` |
| `light.shadow`、`CSM` | `light.shadow`、`light.shadow.cascades` |
| `Fog`、`FogExp2`、`scene.background`、`scene.environment` | `scene.fog`、`scene.background`、`scene.environment` |
| `AnimationMixer`、`AnimationClip`、`AnimationAction` | `AnimationMixer3D`、`AnimationClip3D`、`AnimationAction3D`，另有 `AnimationStateMachine3D` |
| `Raycaster` | `Raycaster3D` |
| `GLTFLoader`、`KTX2Loader`、`DRACOLoader`、`MeshoptDecoder`、`RGBELoader`、`TextureLoader` | 带解码钩子的 `loadGltfFromUrl3D`、`parseKtx23D`、`parseRgbe3D`、`loadTexture3D` |
| `LoadingManager`、`Cache` | 在 Engine 的 `AssetManager` 上调用 `registerWorld3DAssets` |
| `ObjectLoader`、`toJSON` | `deserializeScene3D`、`serializeScene3D` |
| `WebGLRenderer`、`WebGPURenderer`、`setViewport`、`autoClear` | `createWebGL2Renderer3D`、`createWebGPURenderer3D`、`renderer.viewport`、`renderer.autoClear` |
| `EffectComposer`、`UnrealBloomPass`、`OutputPass`、`FXAAShader`、`SSAOPass`、`OutlinePass`、`BokehPass`、`ShaderPass`、`DepthTexture` | `renderer.postProcess`，配合 `ssao`、`outlineLayers`、`dof` 和 `custom`（`sceneDepth`） |
| `BatchedMesh`、`Line2` | `createBatchedMesh3D`、`createFatLine3D` |
| `TextGeometry`、`FontLoader`、`TTFLoader` | `createTextGeometry3D`、`parseTypefaceFont3D`、`parseTrueTypeFont3D` |
| three-pathfinding、recast-navigation 等寻路扩展 | `createNavMesh3D`、`navMesh.findPath`、`createNavCrowd3D`、`findGridPath3D` |
| `TransformControls` | `createTransformControls3D`、`createTransformGizmo3D` |
| `renderer.clippingPlanes`、`scene.overrideMaterial` | `scene.clippingPlanes`、`scene.overrideMaterial` |
| `CubeCamera`、`PMREMGenerator.fromEquirectangular` | `captureCubeTexture3D`、`createCubeTextureFromEquirect3D` |
| `OrbitControls`、`PointerLockControls`、`FlyControls` | `createOrbitControls3D`、`createFlyControls3D` |
| `AudioListener`、`PositionalAudio` | `createAudioListener3D`、`createPositionalAudio3D` |
| `BoxHelper`、`ArrowHelper`、`CameraHelper`、各种灯光辅助器、`SkeletonHelper`、`GridHelper`、`AxesHelper` | 对应的 `create...Helper3D` 函数 |
| 扩展库中的角色控制器和第三人称相机 | `createCharacterMotor3D`、`createFollowCamera3D`、`createFollowControls3D` |
| cannon-es、Rapier 等物理扩展，三角网格与凸包碰撞体，约束 | `createPhysicsWorld3D`、`createCharacterController3D`、`createMeshShape3D`、`createConvexHullShape3D`、`world.createJoint` |

需要注意的差异：用工厂函数代替构造函数；颜色是线性 RGB 数组或十六进制数；向量和四元数是类型化数组，通过 `setPosition`、`setRotation`、`setScale` 和 `lookAt` 修改；资源用 `dispose()` 释放；错误是带 `code` 的 `World3DError`。

## 与 Engine 的整合

World3D 画布与 2D 舞台表面相互独立。`createWorld3DHost(canvas)` 为只有 3D 画布的应用返回宿主。`startWorld3DLoop(engine)` 每个显示帧推进一次显式 Engine 时钟，并在间隔超过时钟步长上限后重新设定锚点。

调用 `app.stop()` 后再调用 `app.start()`，若首帧间隔超过上限，该帧会重新设定时钟锚点。引擎保留已累计的游戏时间，下一帧恢复正常更新。在同一引擎上释放并重新创建 `startWorld3DLoop(engine)` 句柄也适用。

`createWorld3DView(engine, scope, options)` 在 Scope 下订阅 Engine 时钟。每次 tick 按需调整绘制缓冲大小，调用 `onUpdate`，推进混合器、控制器和粒子发射器，然后渲染。设置了 `cullWhenNotDrawn` 的混合器依据上一次 tick 绘制的内容判断。关闭 Scope 即结束视图。渲染器、场景和控制器仍归创建者所有；用 `scope.use(...)` 登记后可随 Scope 一并退役。

使用同一 Play 时钟和独立透明 2D 界面时，视图可以选择 `deferRender: true`。时钟仍逐步执行尺寸调整和模拟更新，视图只保留最新的待绘制工作供同步消费。用 Play 的 `afterFrame` 在同一个浏览器帧回调内，于共享 2D 提交（或保留帧、背压跳帧）之后绘制：

```ts
let view: World3DView | undefined;
await play({
  width: 1280, height: 720,
  setup(game) {
    view = createWorld3DView(game.engine, game.scope, { renderer, scene, camera, deferRender: true });
  },
  afterFrame() {
    view?.drawPending();
  }
});
```

默认的 `deferRender: false` 仍由时钟立即驱动绘制。可修改 `view.deferRender` 按场景选择提交顺序，不必重建时钟。模式切换、暂停、更换场景或相机、更新失败和销毁均会退役待绘制工作。未消费的工作在安排的微任务边界过期；请同步消费，不要跨 await 或留到另一个显示回调处理。同一调用轮中的数个追赶步仍逐一推进混合器和其他更新，只绘制最新结果。只有渲染器确实接受该次真实绘制时，`drawPending()` 才返回 true；false 包括没有待绘制工作及渲染器拒绝。实际渲染器处理上下文丢失；恢复后经新 tick 再准备。

延后绘制时，`onFrameTiming` 报告实际尝试的绘制及其结果，累计前面合并的成功更新耗时及时间增量，保留最后的模拟累计时间。墙钟区间可以包含两个阶段之间的共享 2D 提交，`updateMs` 和 `renderMs` 只统计各自工作。更新失败仍会报告，过期或取消的待绘制工作不会被报告为接受。此能力只选择提交顺序，不表示 GPU 完成或实际呈现。

需要在 3D 场景上方显示 2D 界面时，可以把透明的共享 2D 宿主画布叠放在 World3D 画布之上，也可以把 2D 画布作为屏幕层绘制（见“2D 与 3D 同屏”）。把单个 2D 显示对象按深度穿插在 3D 对象之间，仍由可编辑场景路径负责。

`createOrbitControls3D(camera, element, options)` 基于 Pointer Events 提供环绕、平移和缩放，包括双指平移与捏合、阻尼和可选的自动旋转。

用 `createWorld3DOverlay` 创建的按需绘制 WebGL2 叠加层，自动循环最多保留一个尚未完成的提交。上一帧还在使用绘制目标时，输入处理和逻辑更新继续执行，等目标可用再提交最新画面。控件变化可能稍后显示，短时间连续操作时不必为此再申请、校验一张全尺寸绘制目标。连续绘制、WebGPU 和独立的 2D 游戏仍使用原有队列。诊断时可查看[计时示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/world3d/README.zh-CN.md)中的 `pendingFrames` 和 `backpressure`。

## 示例与检查

[World3D 示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/world3d/README.zh-CN.md)在任一后端上展示灯光、阴影、实例化、蒙皮、变形、粒子、渲染目标、拾取和轨道控制。

无浏览器测试 `tests/world3d/world3d-core.test.mjs`、`tests/world3d/world3d-animation-picking.test.mjs`、`tests/world3d/world3d-gltf.test.mjs`、`tests/world3d/world3d-renderer-lifetime.test.mjs`、`tests/world3d/world3d-extended.test.mjs`、`tests/world3d/world3d-decoders.test.mjs`、`tests/world3d/world3d-navigation.test.mjs`、`tests/world3d/world3d-terrain.test.mjs`、`tests/world3d/world3d-crowd.test.mjs`、`tests/world3d/world3d-effects.test.mjs` 和 `tests/world3d/world3d-parity.test.mjs` 通过公共入口覆盖不依赖 DOM 的核心、资源提供者、状态机和物理。`tests/world3d/world3d-shadow-tiles-msaa.test.mjs` 在记录调用的替身设备上驱动两个渲染器，检查每个阴影图块的视口和多重采样后处理；`tests/world3d/world3d-culling-disposal.test.mjs` 覆盖绘制标记、混合器剔除、渲染列表释放已移除的网格、层级选择和子树销毁。`tests/world3d/world3d-image-quality.test.mjs` 在 CPU 上检查屏幕层级的选择及其区间，并在同类替身设备上检查哪些通道以 alpha to coverage 绘制遮罩材质，以及标准材质在有无环境贴图时反射什么。它们都不检查像素。

`tools/verify-world3d.mjs --playwright <installed-playwright-module> --output <new-directory> [--channel msedge]` 把二十七个固定场景分别用两个后端绘制到渲染目标并比较图像。较新的场景覆盖级联阴影、后处理、压缩纹理、屏幕层、从保存的文档还原的场景、风格化与自定义材质、点光源阴影、带描边与裁剪的屏幕空间遮蔽，顶点钩子及其阴影，光泽、玻璃、光照贴图、合批与宽线，景深，透过玻璃的折射，文字与变换操纵器，带反射水面、细节层级混合的地形，处于不同片段、带阴影的实例化蒙皮角色，带拖尾和软 GPU 粒子的贴花，带光束的高度雾，受光照的体积雾，以及被压扁、拉长和推歪的果冻形状，旁边是一张经物理模拟落稳、上面停着一个球的组合体桌子，以及一块搭在球上的布料、一条垂挂的绳索和一辆停在射线车轮上的载具。开发期间全部二十七个场景在使用软件渲染的无头 Chromium 中运行。首轮桌面复审在 NVIDIA RTX 5090 Laptop GPU 上执行了前十六个场景。整合复审在 Windows Edge 157 上通过了全部二十二个 WebGL2／WebGPU 图像对比，包括地形与水面、蒙皮人群，未使用强制渲染后端的启动参数。独立的正交反射回读确认，两个后端都保留镜面上方的几何体并裁掉镜面下方的几何体。两个后端的可见示例均开启抗锯齿并正常呈现，释放后停止推进帧。 #159 整合时通过 24 项 Windows Edge 离屏对比。#161 整合时通过 25 项 Windows Edge 固定 WebGL2／WebGPU 离屏对比，以及两个后端的软粒子深度像素检查。 正交反射和软粒子深度保留各自的固定像素检查。另有一项检查在每个后端上，把后处理下不做色调映射的绘制、继承色调映射的镜像和捕获的立方体与同一次运行中绘制的参照比较；这项检查尚未在浏览器中运行。物体空间的表面材质在每个后端上分别以静止、移动、放大、实例化、骨骼、变形和镜像方式绘制，每张画面都必须与静止时一致。另有几类绘制走单独的路径，在每个后端上与普通网格比较：被实例、人群和骨骼镜像的单面表面，实例的线框，放在材质各个槽位的渲染目标，与眼睛位于同一处的光源，以及带形状的世界空间粒子。2026-12-22，这些检查和全部二十七个对比场景在 Windows 11 的无头 Edge 159 上通过。

`tools/bench-world3d.mjs --playwright <installed-playwright-module>` 在两个后端上测量固定负载下 `render()` 的 CPU 时间，用作发现性能回退的基线，而不是绝对评分。负载包括静止与运动的网格、阴影、实例化、多光源、每个网格一次绘制的蒙皮与一次绘制 2000 个烘焙实例的蒙皮、合批、覆盖在场景上的玻璃以及后处理链；另外还测量一次物理步进的耗时，场景为静止的箱子堆、三角网格上的球体和关节链。不测量 GPU 执行时间。启用自动实例化后，5000 个网格的负载从约 4900 次绘制降到 1 至 8 次，软件渲染下 `render()` 的 CPU 时间在无阴影时从 3.3 ms 降到 1.0 ms，有阴影时从 7.5 ms 降到 1.1 ms；对 26 万三角形的球体做一次拾取，从约 5 ms 降到 0.05 ms 以内，另有一次性约 0.1 秒的层级构建；更新 200 副各 60 根骨骼的骨架，从约 10 ms 降到 4 ms 以内。这些都是单台机器上的单次测量。

`node tools/world3d/physics-bench.mjs` 在 Node 中针对构建后的入口运行固定的物理负载：一面砖墙、一座金字塔、一座塔、一条挂着重物的链，以及一个由 2,000 个静态方块组成、落有 200 个球并有射线和扫掠穿过的关卡。它为每个场景输出单步耗时和场景保持程度的度量，分别使用每步求解一次和分四个片段。在开发机器上的一次运行中，关卡的单步耗时约为加入静态层级之前的一半，穿过关卡的一条射线约为十分之一；十个盒子的塔在每步求解一次时漂移 0.16 个单位，分四片时为 0.07；承受一百倍链节重量的链条分别被拉长 4.2 和 1.5 个单位。这些数字只描述那台机器和那次运行，不是验收阈值。

## 待完成事项

- 原物理辅助组件对比使用软件渲染离屏场景，原远程物理测试使用 MessageChannel 和 Node 工作线程。Windows Edge 和 Galaxy Z Fold7 Chrome 的专用浏览器 Worker 各通过三项用例，覆盖射线请求结算、宿主世界身份和远程刚体所有权。两台设备的浏览器 API 检查覆盖布娃娃激活回滚和车轮射线跳过自身车身。World3D 示例在 Fold7 上用 WebGPU 和 WebGL2 验证了 CDP 双触点缩放、Android Home 后返回及正常销毁。载具与布娃娃实际玩法、更广设备覆盖和性能仍待验收。 [#169](https://github.com/cnedwin/Egret_rebuild/issues/169) · [#168](https://github.com/cnedwin/Egret_rebuild/pull/168) · [#201](https://github.com/cnedwin/Egret_rebuild/pull/201) · [#202](https://github.com/cnedwin/Egret_rebuild/pull/202)

- 桌面复审强制触发 WebGL2 上下文丢失并恢复了目标像素，也强制触发 WebGPU 设备丢失，确认收到通知并拒绝后续操作。自 7.1 起，丢失的 WebGPU 设备会被替换；更广泛的设备与恢复场景仍待验证。
- 2026-12-10，在搭载 NVIDIA GeForce RTX 5090 Laptop GPU 的机器上，由 Playwright 1.65.2 驱动有界面的 Windows Edge 158.0.4370.61，在两个后端上检查了 7.1 的健壮性改动。设备被销毁的 WebGPU 应用拒绝了期间的帧，取得另一个设备后，之后 30 帧全部绘制，且没有错误；WebGL2 应用以同样方式经历了 `WEBGL_lose_context` 的丢失与恢复。材质采样自身绘制目标的立方体没有产生 WebGPU 校验错误或 WebGL2 错误，并绘制为黑色；改动前 WebGPU 报告校验错误，WebGL2 报告 `INVALID_OPERATION`（反馈环）。被使用 `discard` 的自定义钩子切成条纹的平面投下了条纹阴影（地面一行像素上有 8 处明暗交界，改动前的实心阴影只有 2 处）。三个 World3D 示例页面在每个后端都绘制了 90 帧且没有错误。本机以外的物理设备、移动 GPU、真实 GPU 上的压缩立方体贴图以及自发的设备丢失仍待验证。
- 一台运行 Chrome 157 的 Android 真机已呈现两个后端，响应了自动触发的阴影开关，并在释放后停止更新帧。本次复审还在同类真机的 WebGL2 和 WebGPU 上检查了屏幕空间效果、顶点位移与阴影，以及斜切投影深度。
- 更广泛的移动端与设备恢复覆盖、视口和反射探针专项检查、性能测量，以及第一人称控制和空间音频的真人验证仍待完成。
- Windows Edge 固定对比覆盖光泽、玻璃、光照贴图、景深、折射，以及文字和变换操纵器。上述用例的指定实体适配器验收、操纵交互和物理示例仍待验证。
- Windows Edge 固定对比覆盖地形和水面、蒙皮人群、粒子与体积雾。流式地块请求退役和水下雾效所有权由独立无头检查覆盖。地形示例交互、性能及更广设备仍待验收。
- 桌面 Edge 已在两个后端对比固定的特效与大气场景。固定像素检查覆盖被剔除的背面，以及在采样点深度相同的两个可见墙面。地形示例的交互、性能和更广泛的设备仍待验收。
- 逐灯光阴影图块和多重采样后处理已在替身设备上有无头调用检查。两者在真实浏览器上的像素对比、4 采样场景的显存与帧时间开销，以及 WebGL2 未列出多重采样半浮点格式的设备，仍待验证。
- 遮罩材质的 alpha to coverage 和标准材质在没有环境贴图时的环境光反射，已在替身设备上有无头着色器与管线检查；屏幕大小层级及其区间已有 CPU 检查。真实浏览器上 4 采样时遮罩纹理的边缘、仅有环境光时金属的外观，以及对覆盖做抖动的驱动上的表现，仍待验证。
- 烘焙蒙皮实例有固定对比及无头行为检查记录。软件渲染基准保留独立范围，实体性能仍待验收。
- 固定对比包含地形、水面和平面镜像。地形示例的 WebGPU 画布呈现和实际操作仍待验收。
- 尚未实现：不依赖官方模块的 Draco 与 Basis Universal 解码，浮点精度的环境预过滤，多于一层的折射，带倒角的挤出体，文字整形与 CFF 字体，软体与流体，会自碰撞或能推动刚体的布料，有宽度的车轮、变速箱与差速器，以及针对刚体在一步之内转动的连续碰撞。

## 11 月 27 日真机补验

11 月 27 日实测：RTX 5090 Laptop 与 Adreno 830 双后端绘制锐边 SDF 几何、三档 LOD 及七种材质。记录逐材质像素覆盖和双后端差异，本轮没有帧时结论。 [真机观测及剩余范围](november-27-claude-hardware.md).
