# 打包带贴图的静态模型和骨骼模型

[English](../../en/docs/native-portable-model.md) · [原生工程入口](native-portable-project.md)

Android GLES3、iOS Metal 和鸿蒙 GLES3 可以使用同一份准备好的模型。构建工具读取本地 GLB 2.0，将其中的索引网格和内嵌基础颜色 PNG 整理为一个原生资源文件。PNG 在构建时解码。原始模型可继续用于美术编辑和浏览器版本。

```sh
node runtime-sdk/project/prepare-portable-glb.mjs --input art/gate.glb --out game/gate.egret-model
```

命令输出源文件和产物的 SHA-256 以及产物文件名。将产物放入游戏工程，在 `project.json` 的 `assets` 中登记相对路径。几何、材质、UV 和贴图像素一起交付。独立 Android 构建工具包也可以在 Node 26.7.0 下执行这条命令。

```js
import { loadPortableGlb, createPortableWorld3D } from '@egret/native-world3d';

const model = scope.use(await loadPortableGlb(host.assets, 'gate.egret-model', {
  firstPage: 1, signal, onProgress(bytesRead, totalBytes) { /* 更新加载界面 */ }
}));
scene.addChild(model.scene);
// openGame 同时返回以下字段、舞台尺寸、capture() 和 close()。
const pages = model.pages;
const world3D = createPortableWorld3D(() => ({ scene, camera }));
```

从 `firstPage` 开始预留连续的纹理页编号，可用范围为 1–255。将模型的固定纹理页与游戏的其他纹理页合并返回。进入渲染和恢复阶段时继续持有模型，关闭游戏时释放所属资源作用域。取消会返回原取消原因，本次加载的页面不会发布，可重新加载。原生宿主每次读取最多 64 KiB，进度回调报告已读字节数。

当前构建工具支持单个内置二进制缓冲区、未压缩几何和现有内容解码器颜色范围内的非隔行 RGB/RGBA8 PNG。输入须不含 glTF 扩展。JPEG、外链贴图和高级材质渲染另有接入要求。源文件和构建产物各自最多 8 MiB。原始 PNG 被像素替换，打包前可据实检查产物大小。现有带纹理绘制包的 2 MiB 上限独立生效。

## 播放骨骼动画

使用同一条命令打包带蒙皮的 GLB。将模型场景加入 World3D，选择导入的第一段动画。每次游戏更新按经过的秒数推进混合器。以下视图可以同时绘制刚性网格和蒙皮网格。

```js
import { AnimationMixer3D } from '@egret/engine/world3d';

const mixer = new AnimationMixer3D(model.scene);
const action = mixer.clipAction(model.animations[0]).play();
const world3D = createPortableWorld3D(() => ({ scene, camera }), { skinning: true, residentGeometry: true });
// 游戏更新时调用 mixer.update(elapsedSeconds)。
// 关闭时调用 action.stop() 并释放持有模型的资源作用域。
```

每套骨架支持最多 56 根骨骼，每个顶点含四个关节索引及权重。可移植路径支持不透明基础颜色材质、重复寻址、线性过滤和 mipmap，并可叠加基础光照和透明 EGR2 界面。顶点色、法线或金属度／粗糙度贴图、自发光颜色和扩展灯光需要其他渲染配置。每个 E3D5 包完整携带几何、骨骼矩阵及绘制顺序，可在渲染表面丢失后重建画面。

启用 `residentGeometry: true` 后，第一帧发送全部当前网格。渲染成功后，同一表面上的后续帧按编号引用未变的网格，编码器根据属性版本决定哪些定义需要重发。移动镜头或改变骨骼姿态时仍提交变换、骨骼矩阵和绘制顺序。原地修改顶点后，调用属性的 `touch()` 以重新上传该网格。如果找不到前一帧的几何，宿主会请求同一游戏时刻的完整帧。重建表面后重新发布图页、提交完整帧；关闭游戏时释放网格缓冲和图页。

带贴图的双骨骼旗帜完整帧为 1,416 字节，其中网格定义占 776 字节。单独移动镜头或改变姿态时，每帧为 644 字节，几何传输为零。只修改刚性背景时，952 字节的帧中包含一份 308 字节的网格定义。这些数字计量穿过宿主桥接的帧命令，纹理页发布和帧时另行测量。[Fold7 完整帧对照](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/portable-resident-geometry-fold7.json) · [桌面 GLES 和构建证据](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json)

`node runtime-sdk/examples/portable-skin/prepare.mjs <新工程目录>` 生成一面有两根骨骼的小旗。点按可通过 GLB 中的原始动画升起或放下旗面，移动后的旗尖会露出背景颜色。运行 `node --test runtime-sdk/project/portable-skin.test.mjs` 可核对两个姿态的绘制数据。

## 几何驻留的验收结果

以下验收使用实现提交 `909e97e7` 和同一份 2,468 字节的旗帜模型。

| 环境 | 实测结果 |
| --- | --- |
| Galaxy Z Fold7 真机，裁剪 V8 与 GLES3 | 完整帧和驻留版 APK 的六组 1,099 × 824 画面逐像素一致，覆盖切后台恢复和关闭重开。每次关闭均释放了图页。[桥接记录及画面摘要](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/portable-resident-geometry-fold7.json) |
| iPhone 16 模拟器，iOS 26.2 与 Metal | 两次启动时，各步骤画面都与完整帧渲染一致。移动镜头、改变骨骼姿态时，Metal 的网格上传均为零。修改背景仅上传 296 字节。拒绝增量帧后，宿主用同一时刻的 1,416 字节完整帧恢复画面。关闭释放图页后，未完成的资源读取为零。[CI 和两次运行记录](https://github.com/cnedwin/Egret_rebuild/actions/runs/46225244254) |
| Windows 显卡，运行鸿蒙共用的 GLES3 渲染器 | 五张离屏画面均与完整帧逐像素一致。新 EGL 上下文拒绝了旧增量帧，从完整帧恢复画面。移除 3D 场景后，原有的 752 字节网格缓冲全部释放。[硬件结果](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json) |
| 面向真机的构建 | 未签名 arm64 旗帜归档 `.xcarchive.zip` 的压缩下载大小为 362,882 字节。公开 OpenHarmony API 20 生成了 3,274,361 字节的未签名 arm64 Release HAP。实体 iPhone 和商用鸿蒙手机上的签名安装、GPU 性能及系统生命周期仍待验证。 |

## 静态模型参考工程

下面的命令生成参考工程。自制门板有 9,409 个顶点、55,296 个索引和一张内嵌 PNG。用例在加载中取消，再次打开同一模型，绘制透明 HUD，触碰时移动近处门板。三个平台的打包工具均可读取生成的工程目录。

```sh
node runtime-sdk/examples/portable-model/prepare.mjs <new-project-directory>
node --expose-gc --test runtime-sdk/project/portable-model.test.mjs
```

在运行 Android 17 的 Galaxy Z Fold7 上，裁剪 V8 的 Release APK 在读到 131,072 字节时取消，重试后分七块读完 413,028 字节。移动前面板后能看见后面板。Android 重建 EGL 上下文后，1,099 × 824 的游戏画面逐像素一致。关闭后唯一的纹理页已释放，重开后回到初始画面。[真机验收记录](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/portable-streamed-model-fold7.json)
