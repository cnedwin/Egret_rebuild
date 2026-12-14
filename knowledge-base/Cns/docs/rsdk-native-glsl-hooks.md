# 原生可信可组合 GLES 着色器钩子

[English](../../en/docs/rsdk-native-glsl-hooks.md)

Android 和 HarmonyOS 的 GLES3 支持将显式声明的可信项目 GLSL 钩子接入驻留 E3DB 渲染。独立能力 `world3d.composableGlslHooks` 依赖 `world3d.composable`，不要求更高编号的通用渲染协议。原生 GLES 必须实际报告 `worldComposableGlslHooksVersion() >= 1`。Metal 不编译 GLSL，共享游戏预检及原生解码器均拒绝此能力；浏览器参照宿主仅在 WebGL2 开放。

## 预准备与使用

```js
const shader = createCustomShader3D({
  key: 'wave',
  glslVertex: `vec3 customVertex(vec3 p, vec3 local, vec3 n, vec2 uv, vec4 color) {
    return p + vec3(uCustom[0].x * uv.y, 0.0, 0.0);
  }`
});
material.shader = shader;
const world = createPortableWorld3D(view, {
  composableWorld3D: true,
  residentGeometry: true,
  streamGeometry: true,
  composableGlslHooks: [{ shader, variants: [0, 2] }]
});
shader.uniforms[0] = 0.4;
```

共享游戏同时声明两项能力，开场前列出游戏实际使用的精确 GLSL 钩子。首次含源目录的帧编译全部已声明变体及相关阴影程序。变体 0 普通／无扩展灯光，1 普通／LIT1，2 刚性实例／无 LIT1，3 实例／LIT1。普通几何变体也复用现有可选蒙皮调色板。省略 `variants` 时声明四项；应在加载阶段准备目录，而不是首次交互时。编译失败返回渲染状态 5，与无效数据、失效驻留、设备丢失区分，记录程序 ID、声明变体及失败编译阶段，不输出着色器源文本。失败候选不安装部分程序，绘制阶段不退回临时同步链接新钩子。

`HKS1` 保存连续不可变源 ID、片段／法线／顶点源长度及变体掩码。`HKD1` 保存实际绘制顺序的稀疏 ID 和十六个有限 float32 参数，二者由 `WFX1` 持有；先前材质、阴影、反射保持独立段。设备代次内不允许修改源 ID 对应内容；完整恢复回放同游戏时刻参数及原始目录。早期 E3D8 片段目录和 E3DB 包保持不变。

`glsl` 片元槽可选用 `customFragment` 或 `customSurface`，二者只能定义一个。程序化材质需要直接读取插值后的顶点色与实例色乘积（`vColor`）和世界空间相机位置（`uCameraPosition`）时，可选用 `customSurface`。缺失的颜色因子默认为白色。光照、材质颜色和纹理影响 `color`，不改变这两个输入。两个入口都保留四个参数向量。使用新签名或压缩目录前请同步重新构建播放器与项目，仅凭基础能力标志无法区分旧版播放器。

《山海·夺天》的适配器将地形标记与受光后的颜色分开处理。静态地表批次接受 0 到 16 的 RGB 数值，传输时除以 16，在生成的着色器和基础材质中分别还原。其他游戏沿用各自的顶点数据约定。浏览器源码与引擎顶点布局保持不变。请为此入口保留 `customSurface` 函数名，已有的同名局部变量仍可使用。

构建工作区后，将 `EGRET_SHANHAI_SOURCE` 指向已核验版本的 `Shanhai` 目录，再运行 `node --test runtime-sdk/project/shanhai-surfaces.test.mjs`，即可同时检查两套原生数据包。该可选测试会核对源码指纹，在临时目录中准备十章场景。真机渲染与帧时间需要另外测试。

扩展签名为 `vec4 customSurface(vec4 color,vec3 position,vec3 normal,vec2 uv,vec4 vColor,vec3 uCameraPosition)`。请使用字面量索引读取 `uCustom[0]` 至 `uCustom[3]`。浏览器版本仍需单独提供 `customFragment` 入口。

顶点钩子在模型、实例或骨骼变换之后执行；方向阴影几何使用相同顶点变形与参数快照。法线钩子在 Standard 光照前修正表面法线。片段输出在自发光之后、雾与色调映射之前执行，与 World3D WebGL2 一致；`discard` 仅准入 `customFragment` 或 `customSurface` 函数体，不准入顶点、法线及辅助函数。浏览器深度遍不执行自定义片段／法线钩子，因此仅片段 discard 不切除阴影；Standard Alpha 剪裁深度行为保持一致。法线和片段共享编译单元，法线源可复用片段源定义的辅助函数。Standard 与 Unlit 复用现有材质／Alpha 模式；具备已准入钩子的 RGB 辐射值上限为 16，普通无钩子材质仍限定 [0,1]。

`HKS1` 目录含至多 16 个不同程序时沿用原始布局。含 17–28 个程序时必须至少有一个 `customSurface`，全部记录压缩为一个 `LZH1` 数据块。解码器会重新校验解压后的记录与着色器源码字节。解压后的载荷上限为 96 KiB，整个传输目录上限为 65,532 字节。总共可声明 32 个颜色变体。`customSurface` 阶段最多容纳 16,384 个 ASCII 字节，包含辅助函数和注释。其他阶段仍限 8,192 字节。原有帧和几何预算继续生效。拒绝预处理指令、图形资源、外部采样／入口声明以及不匹配的钩子签名。这些结构检查**不是 GLSL 安全沙箱**，仅打包可信项目源码。不推断或自动翻译 WGSL、Metal 等价实现。其它未准入引擎特性仍独立拒绝。

## 验证记录 — 2026 年 11 月 30 日

```sh
node --test runtime-sdk/project/world3d-glsl-hooks.test.mjs runtime-sdk/project/world3d-reflection.test.mjs
cargo test --offline --locked --manifest-path runtime-sdk/native/Cargo.toml
```

Windows RTX 5090 Laptop，实际 ANGLE D3D11 GLES3：私有提取并标明《风雪山神庙》原工程七套精确 GLSL 源（地面、石板、枯草、角色表面、特效、粒点、落矛溶解），28 个声明颜色变体及两个顶点阴影变体全部编译。一段故意构造的无效片段 GLSL 通过结构校验后被真实编译器拒绝，返回状态 5；同一上下文随后有效目录成功。该证据为编译准入，不代表完整游戏原生玩法；本仓库不复制该游戏着色器源。

自制三状态夹具启用片段 discard／绿色输出、跨源码法线辅助函数和实例顶点移动，共改变 1,696 像素；五个坐标探针验证预期红／绿／黑及移动蓝色像素。恢复无钩子状态及同游戏时刻完整恢复均逐字节一致；仅参数变化时几何和实例上传均为零。另四个阴影状态验证通过钩子参数移动与直接实例平移得到完全相同的画面，恢复参数后精确回到基线，无几何／实例重传。原生资源退休后驻留归零。Java 传输及共享 Rust 校验通过；Android、OpenHarmony ARM64 交叉目标检查通过。桌面夹具不能替代 Android／HarmonyOS 真机玩法、温控功耗或 Metal 执行验收。
