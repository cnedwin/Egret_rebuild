# 原生 World3D 线性雾与共享天空立方体

[English](../../en/docs/rsdk-native-fog-sky.md)

有界 E3DB 合成扩展保留原作者的雾距离曲线与可见立方体背景。游戏分别显式声明 `world3d.composableLinearFog`（v17，依赖 composableLighting）和／或 `world3d.composableSkyCube`（v18，依赖 composableIbl）。两者独立协商。通过 `createPortableWorld3D` 创建适配器时，启用对应的 `composableLinearFog: true` 或 `composableSkyCube: true`，同时启用依赖。Android、Harmony 和 iOS 源码配置必须探测实际渲染器版本。

## 契约与所有权

- FOG2 位于 WFX1 规范顺序 17，固定 20 字节：标识、长度、有限 f32 近远距离（`0 <= near < far`）、保留位零。LIT1 仍持有现有线性 RGB 和逐绘制参与标记，密度为零。原生着色器使用 `1 - smoothstep(near, far, length(eye - worldPosition))`，以实际主视图或反射视点为准。旧版指数雾 LIT1 不变，不能与 FOG2 距离通道同时启用。
- SKY1 位于规范顺序 18，固定 16 字节：标识、长度、[0,16] 内的有限 f32 背景强度、保留位零。首个配置只支持 `scene.background` 与 `scene.environment` 共用同一存活 `CubeTexture3D` 标识。既有 IBL1 持有六张有界 RGBA 面、角色视图、派生立方体与采样配置，SKY1 不分配第二个立方体。不支持仅背景或两种不同立方体的配置会明确拒绝。
- Rust 直接由捕获帧的相机矩阵生成主视图／反射逆矩阵，不引入第二套相机数据。奇异或非有限逆矩阵拒绝准入。GLES 天空使用与浏览器 World3D 相同的超大三角形射线；不透明绘制之后、透明之前绘制远平面天空，开启深度测试且不写入深度。反射仅在刷新时绘制天空。直接输出沿用 ACES；HDR 沿用线性场景及一次后处理输出。明确 none 色调映射的反射沿用既有线性输出约定。后续透射采集必须包含不透明几何与天空。
- 旧二进制、非法辅助数据、未知／乱序通道、缺页或缺少能力声明会拒绝执行；普通 2D 和此前 E3DB 配置保持不变。恢复从不可变帧描述及既有页标识重新发布，在恢复的逻辑时间点刷新反射。拒绝或重置后不暴露过期立方体、逐绘制标记或 FFI 描述。

用法：

    const world = createPortableWorld3D(currentView, {
      composableWorld3D: true, residentGeometry: true, streamGeometry: true,
      composableLighting: true, composableLinearFog: true,
      composableIbl: true, composableSkyCube: true,
    });
    scene.fog = { kind: 'linear', near: 220, far: 1320, color: [0.477, 0.624, 0.68] };
    scene.background = scene.environment = liveCube;

## 有界验证

原创程序化平面与六张 4×4 RGBA 面覆盖准确的近／远 smoothstep、材质退出雾、Rally 作者使用的 220／1320 距离、天空强度、透明次序、旧指数雾、+Z／−Z 不同颜色的垂直反射、反射复用、HDR 曝光和释放。实体 Windows RTX 5090 Laptop（ANGLE D3D11 GLES3）八个状态、32 个解析 RGB 采样均通过（最大通道误差 1）；八次分别新建上下文均与对应捕获时间点逐像素一致。实际绘制次数为 4、4、5、3、3、2、2、0；反射复用时不再提交反射天空绘制。首个 296 字节几何定义之后未再发送几何包。缺失立方体面返回状态 2；最后页、立方体和世界几何退役后持有量为零。先前夹具在未提交恢复时提前确认恢复制帧，正确触发过期反射拒绝状态 4；最终夹具使用独立的顺序与恢复编码谱系。此修订未改动生产源码或画面。

[Windows 证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-fog-sky-gles-20261130.json)。Metal 实现复用同一解码视点、逆矩阵和立方体绑定，用深度测试的远平面着色程序。Apple 模拟器门禁使用同一有序夹具和独立恢复帧。这是原生 GPU 功能证据，不是完整 Rally 高画质设备、帧时、温控或实体 iOS／Harmony 验收。原 Rally 高画质还依赖内置 Water3D 透射和继承的反射输出，独立于本环境扩展。

从已构建引擎复跑：

    node --test runtime-sdk/project/world3d-fog-sky.test.mjs runtime-sdk/project/shared-game.test.mjs
    node --input-type=module -e "import {writeWorldFogSkyFixtures} from './runtime-sdk/project/world3d-fog-sky-fixtures.mjs';writeWorldFogSkyFixtures(process.argv[1])" EXISTING_DIRECTORY

同一宿主无关场景位于 `runtime-sdk/project/world3d-fog-sky-probe.mjs`。Rust 帧包／ABI 和 Android JVM 回放回归验证真实解码器、资源依赖、拒绝／重置及嵌套配置准入。

实体 Fold7 验收在组合水面路线复用本场景，覆盖六张立方体源页退休、实际反射及 HDR 色彩和精确上下文恢复。见[组合实体范围](rsdk-native-composable-water.md)。

Metal 测试生成器把雾与天空、原生 Metal 自定义着色、水面和薄层透射夹具放入各自目录。整合核对发现旧反射与雾天空生成器共有三种内容不同的同名数据（`mirror-reuse.bin`、`mirror-reuse.recover.bin`、`mirror-reuse.recover.batch0`）。回归实际生成两套文件，验证旧数据不被覆盖，雾天空对应数据独立且不同。不改变渲染或像素验收标准。
