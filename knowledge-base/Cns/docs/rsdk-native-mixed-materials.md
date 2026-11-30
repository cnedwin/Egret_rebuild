# 原生 World3D 混合材质（E3DA）

[English](../../en/docs/rsdk-native-mixed-materials.md) | 简体中文

7.0.4 发行后的 Runtime SDK 源码新增混合材质配置：在同一 World3D 场景中，用 Android 和 HarmonyOS 的共用 Rust／GLES3 渲染器及 iOS Metal，将显式不透明 `InstancedMesh3D` 实例组与普通刚性 Standard Alpha 混合网格协同绘制。该配置在 [E3D9 实例化](rsdk-native-instancing.md) 基础上独立协商，并非已发行 RSDK 1.0.1 归档的更新，也不代表与浏览器全部材质能力对等。

## 选择共用原生配置

原有引擎场景、对象、材质和统一游戏定义保持不变；原生适配器选择混合配置而非把实例拆成普通对象。

```js
import { Mesh3D, createStandardMaterial3D } from '@egret/engine/world3d';
import { openSharedGame } from '@egret/native-game';
import { createPortableWorld3D } from '@egret/native-world3d';

// 在统一游戏定义的 create() 中，保留现有不透明实例组。
const signMaterial = createStandardMaterial3D({
  map: signTexture, alphaMode: 'blend', opacity: 0.65, depthWrite: false
});
const sign = new Mesh3D(signGeometry, signMaterial);
sign.castShadow = false;
scene.addChild(sign);

// 仅原生呈现选用 E3DA。
export const openGame = host => openSharedGame(game, host, {
  world3D: {
    kind: 'native',
    compose: view => createPortableWorld3D(view, {
      instancing: true, transparentMaterials: true,
      residentGeometry: true, streamGeometry: true
    })
  }
});
```

统一游戏定义的 `requires` 明确包含 `world3d`、`world3d.instancing` 与 `world3d.mixedMaterials`，并声明实际使用的宿主服务；`project.json` 同样声明对应要求及原生传输能力：

```json
{
  "nativeCapabilities": {
    "required": ["assets", "ui", "input.touch", "world3d",
      "world3d.instancing", "world3d.mixedMaterials",
      "world3d.residentGeometry", "world3d.streamGeometry"]
  }
}
```

不可由分开声明的两项能力推断混合材质可用：宿主必须在已支持实例化之外，独立报告原生混合材质版本至少为 1；严格[打包前能力报告](rsdk-shared-game-entry.md)与运行时准入拒绝不支持的宿主。Android 已有 v8 透明路径仍为独立高级配置；此项不会把该路径或 iOS／HarmonyOS 旧配置变成 E3DA。E3D1–E3D9 的既有包格式及解码含义保持不变。

| 范围 | 当前边界 |
| --- | --- |
| 实例组 | 显式不透明索引刚性 Standard，沿用矩阵／颜色增量流，不支持实例 Alpha。 |
| 普通网格 | 索引刚性 Standard，包括普通 Alpha 混合、`depthTest=true`、`depthWrite=false`、`castShadow=false` 的透明绘制；保留已有材质和纹理采样边界。 |
| 顺序 | 复用 RenderList3D 已有顺序：先绘制不透明对象（含原生实例），再按 render order、相机深度和稳定标识绘制普通透明网格。不透明写深度，透明检测不透明深度但不写入。 |
| 色彩 | Standard 片元经着色、色调映射后使用直通 Alpha，并乘以基础纹理 Alpha、启用时的顶点 Alpha 和材质 opacity；在线性颜色空间以 source alpha／one-minus-source-alpha 混合 RGB，世界合成后保持不透明输出。 |
| 光照与 HUD | 共用简单光照及透明 EGR2 HUD，后者在世界之后合成。此配置不支持蒙皮、Alpha Mask、加色、不受光、粒子实例、高级光照、阴影、自定义片元及平面反射组合。 |

## 提交、生命周期与边界

E3DA 采用独立 magic，沿用 E3D9 的有界实例区段、132 字节绘制记录和 E3G1 驻留几何批次。普通透明绘制的 group ID 为零，并携带普通混合标记及 UNORM24 材质透明度；非零组仍须不透明。保持既有几何、实例及单包限制（64 个几何、16 MiB 几何驻留；至多 64 个准入实例组、每组 4096 行、合计 8192 行；每个帧或几何批次至多 2 MiB）。解码在提交前拒绝未支持的组合及畸形绘制顺序。

已确认且不变的几何或实例行不会因相机移动、普通网格透明度变化而重传。变动一个矩阵只传对应的 64 字节行，保留行的 GPU 复制量单独统计。候选实例缓冲区在提交确认前与已确认缓冲区分离；失败候选不替换已确认状态，当前驱或设备代际丢失时，使用同一已捕获时刻的完整包重建。与 E3D9 一样，Rust 解码增量时仍会复制完整活跃 CPU 实例行；零矩阵上传不等同于零 CPU／GPU 工作、功耗或堆内存变化。

## 复跑 FPS 模型对照

[混合 FPS 准备器](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/mixed-fps/prepare.mjs) 使用游戏库 [d0e3e2a7](https://github.com/cnedwin/PortedGamesEgret/tree/d0e3e2a7fd3683af1646480c60233fcad5bd26b1/FPS) 的[固定 FPS 源码](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/mixed-fps/source.json)。保留原版油桶模型及纯粹的原版模型放置函数，并验证原 scenery 模块中 Standard 混合材质设置。标牌纹理为新增确定性 Alpha 图案，不是完整原 FPS 关卡；保留原版素材及游戏声明。

```sh
node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-directory> <new-project>
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project <new-project> --esbuild <module> --out <browser-project>
# 完整源码仓库：跨宿主专项回归。
node --test runtime-sdk/project/world3d-mixed-materials.test.mjs
```

用 [Android 播放器](android-project-player.md)、[便携 iOS 游戏](native-portable-project.md)或[HarmonyOS](runtime-sdk-harmonyos.md)分别导出准备好的工程，渲染器与 JavaScript 源码配置须匹配。960 × 540 逻辑场景底部五个按钮依次切换实例／普通模型、反转相机、降低一块透明标牌透明度、移动一个实例和隐藏／显示两块标牌。对照场景包括 16 个 FPS 油桶、两块在投影视图中相互叠加的普通透明模板标牌和一个不透明遮挡物；不引入 FPS 战斗、反射等不相关特效。

## 实测验证

见[验证记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-mixed-materials-20261130.json)的精确身份、采集细节、原始计数、中断尝试及边界；[E3D9 已有验收](rsdk-native-instancing.md)独立保留。

- **Windows 硬件原生 EGL／GLES3：** 七个 144 × 96 配对程序夹具，每帧 13,824 像素，实例／普通路径逐像素完全一致。21 个独立解析 RGB 探针（混合区、遮挡区、清除区）全部在一个通道值以内，含透明次序反转、不写深度及纹理 × 顶点 × opacity。相机、透明度变化的实例行上传为零，一个矩阵上传 64 字节（另有 64 字节 GPU 复制）。拒绝错误前驱不破坏已确认结果；新建上下文恢复同一时刻像素完全一致。
- **Windows 硬件浏览器 FPS 对照：** 16 个油桶在实例／普通路径的世界绘制量为 4／19，均为 189,648 三角面。WebGL2 GPU 读回 518,400 像素，正面差异一个像素（最大通道差 1），反向完全一致；WebGPU 对照 1,349,580 截图像素，正反向均完全一致。透明度变化及标牌隐藏／显示通过；较早的采集工具中断被保留，不冒充游戏失败或有效采集结果。
- **实体 Galaxy Z Fold7，裁剪 V8／GLES3 原生 Release APK：** 同一场景世界绘制量为 4／19，189,648 三角面。正面实例／普通路径 1,616,240 像素中差异一个（最大通道差 1），反向完全一致。相机／透明度变化的累计实例上传与复制均为零，几何桥接字节保持 668,568。改变一个矩阵上传 64 字节、GPU 复制 960；隐藏标牌后世界绘制量从 4 降至 2。恢复标牌、后台恢复（上下文计数 1→2）和冷重开后，对照像素完全一致。预热 30 样本再采集 180 样本，提交间隔 p95 正面 8.774／8.710 ms、反向 9.355／9.515 ms（实例／普通）。仅为短时区间，不代表通用加速或 GPU 执行时间。
- **Apple 和 HarmonyOS：** iOS 严格源码准备及本机七组 Metal 混合夹具生成已完成；Windows 本机不能执行 Apple Metal。HarmonyOS 商用 DevEco ARM64 Release HAP 已构建（9,367,969 字节，未签名）。本工作包未执行实体 iPhone 或 HarmonyOS 设备验收；Apple CI 单独记录实际执行，与本机夹具生成及实体 GPU／设备验收分别区分，不以 HAP 构建替代真机玩法验收。

更广机型矩阵、持续温控／功耗及未支持特效不在此次验收范围；即使浏览器游戏使用相关能力，原生能力报告也保持真实边界。
