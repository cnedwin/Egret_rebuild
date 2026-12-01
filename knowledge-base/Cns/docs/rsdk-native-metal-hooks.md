# 可信自定义 Metal 着色器组合

[English](../../en/docs/rsdk-native-metal-hooks.md)

iOS 现有驻留 E3DB 渲染器新增两个独立协商的**手工编写** Metal 源码配置：`world3d.composableMetalHooks` 与 `world3d.composableMetalPost`。实际 Metal 原生宿主必须分别报告 `worldComposableMetalHooksVersion() >= 1` 和／或 `worldComposableMetalPostVersion() >= 1`；材质组合要求现有组合渲染器，深度后处理还有现有 HDR/post 配置前提。工程导出能力清单不是运行设备的能力探针。

## 公开描述符与打包选择

```js
const wave = createCustomShader3D({
  key: 'wave',
  glslVertex: 'vec3 customVertex(vec3 p,vec3 local,vec3 n,vec2 uv,vec4 color){return p+vec3(uCustom[0].x,0.,0.);}',
  mslVertex: 'float3 customVertex(float3 p,float3 local,float3 n,float2 uv,float4 color,constant float4* parameters){return p+float3(parameters[0].x,0,0);}'
});
material.shader = wave;
const world = createPortableWorld3D(view, {
  composableWorld3D: true, residentGeometry: true, streamGeometry: true,
  composableMetalHooks: [{ shader: wave, variants: [0, 2] }]
});
wave.uniforms[0] = 0.4;
```

在 iOS 的共享游戏打包配置中声明 `world3d.composable` 和 `world3d.composableMetalHooks`。其他平台入口仍可共享同一游戏及材质描述符，在各自的打包需求中选择独立编写的 GLSL 配置。同一次原生调用仅选择一种材质方言和一种后处理方言，不能同时依赖互相冲突的后端实现。现有浏览器 WGSL/GLSL 保持不变，不自动翻译 GLSL、WGSL 或只有 GLSL 的游戏。

实际材质函数签名：

- `float4 customFragment(float4 color,float3 position,float3 normal,float2 uv,constant float4* parameters)`
- `float3 customNormal(float3 normal,float3 position,float2 uv,constant float4* parameters)`
- `float3 customVertex(float3 worldPosition,float3 localPosition,float3 localNormal,float2 uv,float4 vertexColor,constant float4* parameters)`

每个函数包含普通花括号函数体；十六个有限浮点参数通过四行 `float4`（`parameters[0..3]`）传入。顶点阶段在已有模型、实例或骨骼变换后、投影前执行；原生阴影顶点复用同样的变形。法线阶段在法线贴图解码后修正 Standard 光照。片元阶段在自发光后、雾和色调映射前处理已计算的线性色彩，`discard_fragment()` 只允许在此片元函数内。原有深度通道仍检查材质 Alpha 阈值，不假定自定义片元丢弃也作用于阴影。保留现有 UV 变换和光照顺序，无法表示的 Billboard 组合继续拒绝。

材质声明仍区分普通／蒙皮、有无扩展光照的普通及实例化四种几何变体（0–3）。首次完整携带源码的加载帧编译实际 Metal 库以及不透明、正常透明、叠加、场景线性和阴影管线。参数更新不替换几何、实例或程序所有权。只有原生帧实际接收后才提交不可变目录。编译失败返回真实渲染器错误，保留上一个已确认状态／目录，不随意替换着色器。完整恢复重编相同捕获源码并恢复确切参数。本配置**不**声明异步原生程序预热。

## 自定义深度后处理

```js
const custom = createCustomPost3D({
  key: 'near-tint', uniforms: [0.2],
  msl: 'float3 customPost(float3 color,float2 uv,constant float4* parameters,texture2d<float> scene,depth2d<float> depth,constant float4x4& inverseProjection){float z=sceneDepth(depth,uv,inverseProjection);return color+sceneColor(scene,uv)*parameters[0].x/(1.0f+z);}'
});
// view().post = {custom, fxaa:true};
// createPortableWorld3D 中也需 composablePost:true、composableMetalPost:true。
```

打包时声明 `world3d.composablePost` 与 `world3d.composableMetalPost`。`sceneColor(scene, uv)` 读取初始光照场景的线性颜色；`sceneDepth(depth, uv, inverseProjection)` 重建实际视空间距离。坐标沿用 Web 后处理的左下角约定，Metal 内只翻转一次到左上角存储。自定义阶段在环境遮蔽／Bloom 后、调色、ACES 以及可选最终 FXAA 前执行，不读取自己的输出，复用现有场景深度和目标纹理预算。原生自定义后处理源码缓存最多保留当前成功源码族以及一个待替换候选，失败不替换。

## 数据协议、边界及验证

HKS1 头部方言 0 保持原 GLSL，1 承载确切手写 MSL；HKD1 保留已有顺序绘制行、参数和声明变体。DPT1 标志 4 表示明确的 MSL 后处理，必须同时具备标志 2；旧 GLSL 和 SSAO 标志含义不变。独立 Metal 解码入口仅接收明确的 Metal 源码配置，实际 GLES 同样拒绝 MSL；原有数据包和 LFR2/CBR1 HUD 所有权不变。生产者与原生解码器分别核查函数签名、ASCII／长度／有限参数、变体声明和不可变源码身份。此结构验证不是安全沙箱，仅打包可信项目源码。外部资源绑定、任意图形入口、预处理指令和不受支持的阶段不允许。限制为 16 组材质源码、32 个声明变体、每阶段 8,192 ASCII 字节及现有帧／目录预算。

`runtime-sdk/project/world3d-metal-hooks.test.mjs` 覆盖源码及明确协商；`runtime-sdk/project/world3d-metal-hook-fixtures.mjs` 从原创几何／场景生成 6 组真实 E3DB 配置和 20 个有序状态，已有受保护 Apple 验收 `node runtime-sdk/ios/check-metal-project.mjs` 执行独立像素探针和完整图像对照，覆盖普通／阴影和实例顶点变形、片元丢弃及仅参数更新、Standard 法线、真实场景深度／颜色后处理和 FXAA、原生源码编译拒绝和同一所有者重试、新上下文恢复。数据包生成及原生解码准入不等同于受保护的 Apple GPU 运行结果；iPhone 真机和完整游戏跨平台一致性另行验收。原始《风雪山神庙》快照只有 GLSL 自定义着色器，在提交对应手写 MSL 之前不能在 Metal 准入，不对游戏资产、贴图、音频或玩法做替代。

首次累积保护门禁中的 Metal 线性雾、天空及刚体 MSL 对照已通过，随后把预期的绿色转红色变化误判为不变：旧关系将三个通道相加，丢失颜色总和相等的色相差异。真实实例数据包及 Rust FFI 已确认绿色和红色 uniform 不同，矩阵及颜色增量上传范围仍为零。颜色变化关系现以任一 RGB 通道差大于 12 计数；亮暗关系保留原有亮度比较，所需变化像素数量及原解析像素探针不变。真实 Metal 夹具前先运行绿转红、相同及低于阈值的判据自身对照。修正后的保护门禁 GPU 结果与数据包检查分别记录。

修正后的累计检查已通过刚体、实例和法线 MSL 对照；投影夹具的下一项失败是灯光虽设置 castShadow，却未实际请求视图阴影目标。现对三个启用或恢复帧明确请求 256 像素阴影图，并在编码时断言真实 LIT1 阴影目标；禁用对照须不含该目标。独立 Rust 解码回放确认接收地面、投影网格及原 hook 语义，其余 MSL 数据包字节不变。亮暗及像素验收阈值保持不变。
