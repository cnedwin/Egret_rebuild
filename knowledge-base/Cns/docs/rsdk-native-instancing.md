# 原生 World3D 实例化（E3D9）

[English](../../en/docs/rsdk-native-instancing.md) | 简体中文

[Issue #641](https://github.com/cnedwin/Egret_rebuild/issues/641) 在 7.0.4 发行后的 Runtime SDK 源码中新增有界的显式实例化配置。底层执行原生索引实例化绘制，而非把每个副本展开成独立绘制。不代表自动实例化、浏览器全部材质能力对等，也不能追溯为已发行 RSDK 1.0.1 归档的功能。

独立协商的 [E3DA 混合材质配置](rsdk-native-mixed-materials.md)使共用简单光照场景可同时绘制不透明实例及普通刚性 Standard 透明网格；E3D9 本身仍为不透明配置，包格式及准入规则不变。

## 使用显式配置

继续使用引擎公开的 `InstancedMesh3D`：每个网格复用一套几何／材质，以 `count` 指定活跃前缀，使用网格 API 更新变换与颜色。共用模型仍由 Scope 管理；通过[统一游戏入口](rsdk-shared-game-entry.md)持有场景、相机并执行清理。

```js
import { InstancedMesh3D } from '@egret/engine/world3d';
import { openSharedGame } from '@egret/native-game';
import { createPortableWorld3D } from '@egret/native-world3d';

// 统一游戏定义的 create() 中，使用其场景及模型：
const instances = new InstancedMesh3D(geometry, material, 32, 4);
instances.count = 16;
instances.setTransformAt(0, [0, 0, 0]);
instances.setColorAt(0, 1, 0.7, 0.4, 1);
scene.addChild(instances);

// 同一游戏定义的原生呈现适配：
export const openGame = host => openSharedGame(game, host, {
  world3D: {
    kind: 'native',
    compose: view => createPortableWorld3D(view, {
      instancing: true, residentGeometry: true, streamGeometry: true
    })
  }
});
```

片段分别展示定义内创建网格及独立原生适配器。在统一游戏定义中声明 `world3d`、`world3d.instancing` 以及实际用到的资源、UI、输入等服务。在 `project.json` 中同时声明这些能力，并增加原生传输要求：

```json
{
  "nativeCapabilities": {
    "required": ["assets", "ui", "input.touch", "world3d",
      "world3d.instancing", "world3d.residentGeometry", "world3d.streamGeometry"]
  }
}
```

浏览器通过显式浏览器适配器，用现有引擎渲染器呈现同一游戏定义。只有明确启用的原生适配器使用 E3D9。准入时检查实际安装的渲染器独立实例化版本（至少为 1），不把 Android 特效配置的版本号当成实例化版本；Android 与 iOS 提供独立原生查询，鸿蒙提供 JSVM 原生查询。旧宿主或未满足配置的宿主会明确拒绝，而不会声称能够绘制这些实例组。

| 范围 | 当前边界 |
| --- | --- |
| 网格 | 显式、索引、不透明标准材质实例组，共用几何，支持可选归一化 RGB／RGBA 实例颜色；Alpha 必须为 1。绘制完整索引范围；自动合批、蒙皮／粒子实例化和透明／自定义片元／平面反射组合不在本配置范围内。普通非实例化蒙皮仍需既有显式配置。 |
| 光照与 HUD | 三端源码的基础配置为简单不透明 World3D 加透明 EGR2 HUD。共用 GLES 可显式启用既有高级光照及平行光阴影配置，阴影阶段同样执行实例化绘制。Metal 仍是既有简单 3D 光照／HUD 配置，不等同于 GLES 扩展特效。 |
| 可见性 | 复用 RenderList3D 的实例组视锥、图层、数量语义及绘制顺序。不宣称逐实例细粒度裁剪通过验收。编码器按浏览器渲染器的方式读取 `count`：超过容量时绘制容量个实例，小数取整数部分，负数或 `NaN` 不绘制；`instanceColors` 数组不足 `count` 行时只绘制它容纳的行。活跃数量为零时不会产生实例或阴影绘制。 |
| 预算 | 最多 64 个可见实例组、每个原始实例组至多 4,096 活跃行、通过准入的实例组合计至多 8,192 行；保留 64 份几何／16 MiB 几何驻留预算。逐帧包和几何分块保留 2 MiB 上限，完整恢复帧亦受限。 |

## 数据传输与所有权

E3D9 使用独立的格式标记，E3D1–E3D8 原有格式不变。保留流式头信息及 E3G1 几何分块。在流式前缀后加入有界实例区，包含组／几何标识、活跃数量、可选颜色流标记及独立矩阵／颜色行区间。每条绘制记录在原流式记录基础上追加实例组 ID（普通绘制使用 0）。每个矩阵为 16 个浮点数，RGB 扩展为 Alpha 等于 1 的 RGBA。解码器在绘制前校验引用、有限数值、区间与前驱状态。

同一代表面且前一帧已确认时，可只传输变化区间。仅移动相机且实例组不变时，不发送几何或实例行；扩大范围发送新增活跃后缀，缩减则丢弃尾部，离开可见准入集合时释放该组实例流所有权。重新可见、替换或重置时发送完整活跃数据。前驱未通过时，用本次捕获的完整检查点恢复，不重复更新游戏逻辑，也不借用之后修改的活对象。

GLES3 使用 `glDrawElementsInstanced`，Metal 使用带实例数量的索引绘制。两端为变更流创建候选缓冲，不就地修改上次已确认的 GPU 缓冲；成功提交才替换已确认状态。**当前原生解码器解析增量时仍会克隆活跃 CPU 行快照，即使不传输或上传任何实例行。** 保留未修改行所需的 GPU 复制量与变化行上传量分开计数。零桥接字节或零 GPU 上传不等于 CPU 无工作、GPU 无耗时、内存无开销；有界驻留字节数也不是物理显存测量。现有 Android 流式录像仍不适用。

## 复跑真实模型对照

[实例化 Rally 准备器](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/instanced-rally/prepare.mjs)读取[按字节固定的 Rally 源码](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/rally/source.json)，保留原版静态模型描述、摆放方法，将带贴图的 `panda-kart.glb` 转为便携模型，附上原有源码及素材许可说明。本工程是对照场景，不是移植整个《锦绣飞车》。

```sh
node runtime-sdk/examples/instanced-rally/prepare.mjs <pinned-Rally-directory> <new-project>
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project <new-project> --esbuild <module> --out <browser-project>
# 完整源码仓库：跨宿主回归。
node --test runtime-sdk/project/world3d-instancing.test.mjs
```

按 [Android 播放器](android-project-player.md)、[iOS](native-portable-project.md) 或[鸿蒙](runtime-sdk-harmonyos.md)说明导出所准备的工程；渲染器与 JavaScript 包必须来自匹配的当前源码，而不能配用旧 AAR。在 960 × 540 逻辑舞台中，底部四个按钮依次切换实例／独立绘制、32／16 模型、相机角度及一个实例的变换。对照两种绘制模式时，模型、材质、可见性及比例保持一致。

## 实测验证

具体源码身份、截图摘要／结果及设备边界见[验收记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-instancing-20261130.json)。

- **Windows 硬件 EGL／GLES3：** ANGLE D3D11、NVIDIA RTX 5090 Laptop，160 × 120 程序生成夹具。十种重置／增量状态（相机、矩阵、颜色、增长、缩减、添加颜色流、隐藏／重入及零数量）分别对照完整重建和独立绘制，像素全部一致。初始两组加普通绘制的世界绘制数从 6 降至 3（均为 72 三角形）；仅移动相机的上传／复制为零；单个矩阵上传 64 字节并 GPU 复制 128 字节，单个颜色上传 16 字节并复制 32 字节。拒绝错误前驱，新上下文恢复像素精确一致，切回 2D 清理世界资源。另测平行光阴影，世界绘制数从 5 降至 3（均为 60 三角形）；19,200 个像素中有 8 个不同（最大通道差 106）。关闭阴影后仍是同一差异位置，两个阴影分支均使同样的 485 个像素变化，上下文重建精确一致；不将实例与独立绘制的阴影画面宣称为完全一致。
- **Windows Chrome 157 硬件 WebGL2／WebGPU：** Rally 真实模型对照从 32 降至 1 次世界绘制，两种模式均为 108,128 三角形；缩减至 16 个模型时为一次实例绘制及 54,064 三角形。1,531,972 个世界采样像素中 WebGL2 有 10 个不同（最大通道差 1），WebGPU 无差异。各自重开后与初始画面一致。
- **实体 Galaxy Z Fold7、Android 17：** GLES3 原生 Release APK 的世界绘制数从 32 降至 1，均为 108,128 三角形；两轮成对截图分别在 1,616,240 个世界像素中仅有 2 个不同（最大通道差 1）。预热 30 样本后采集每轮 180 样本，提交间隔 p95 为 8.885／9.909／9.595／9.880 ms（实例／独立／实例／独立），派发至入队 p95 为 1.436／2.067／1.531／1.875 ms；同顺序采样的进程 PSS 为 198,769／180,594／182,614／181,226 KiB，这些快照不证明内存改进。只移动相机时实例上传及 GPU 复制为零；修改一个矩阵上传 64 字节、GPU 复制 1,984 字节，无几何重传。切后台恢复后上下文计数从 1 到 2，比较的世界像素完全一致；进程重开时对照场景重置。

实测证明绘制量下降、增量传输和限定恢复行为正确，不保证普遍的帧时收益。Android 短时成对数据不代表持续温控、功耗、GPU 耗时收益或排名机型覆盖。iOS Metal 与原生鸿蒙 GLES 的源码／导出与实体设备验收分别记录；本工作包没有这两端的实体结果。Metal 夹具需由 macOS 执行机跑完整／重置／增量／绘制对照，编译、模拟器和硬件结果单列，不将生成产物等同于运行。
