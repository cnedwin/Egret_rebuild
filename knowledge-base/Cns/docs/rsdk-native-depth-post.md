# 原生共享深度后处理

[English](../../en/docs/rsdk-native-depth-post.md)

E3DB 的 DPT1 数据段扩展现有 PST1 场景线性后处理。GLES3 和 Metal 独立协商 `world3d.composableSsao`，仅 GLES3 独立协商 `world3d.composableCustomPost`。同时要求并启用 `world3d.composablePost`，旧二进制或未准入的自定义代码明确拒绝。不提供任意浏览器图形 API 或 GLSL 到 MSL 的转换。

```js
const film = {key:'my-depth-look',glsl:'vec3 customPost(vec3 c,vec2 uv){return c+vec3(sceneDepth(uv)*uPostCustom[0].x);}',uniforms:new Float32Array(16)};
const view = () => ({scene,camera,post:{
  ssao:{radius:.67,intensity:1.14,bias:.025},
  bloom:{threshold:1.42,knee:.36,intensity:.18,levels:6},fxaa:true,
  custom:film
}});
const world = createPortableWorld3D(view,{composableWorld3D:true,composablePost:true,
  composableSsao:true,composableCustomPost:true,residentGeometry:true,streamGeometry:true});
```

按舞台宽高比更新相机后，将实际透视或正交投影求逆，包含斜切投影的 X/Y 项。采用最近邻采样读取不透明场景深度；透明混合绘制不写深度。直接使用主颜色通道测试时写入的深度附件，而非再绘制几何。SSAO 重建位置及邻域法线，沿用引擎十二点估算；仅强度大于零才分配一个 RGBA8 可见度目标。五点平滑乘到场景颜色，再追加泛光并执行可选自定义计算，之后曝光与 ACES、FXAA 和显示转换，最后合成 EGR2–EGR6 UI。镜像继续使用独立 LDR/sRGB 附件，不参与主后处理。不额外上传几何；若共享 64 MiB 目标预算不足则明确拒绝，不静默降低品质。

GLES 自定义后处理为可信打包 GLSL，不是着色器沙箱。有界结构检查要求唯一顶层 `vec3 customPost(vec3 color,vec2 uv)`，禁止外部 uniform/资源声明及预处理指令，允许 `gl_FragCoord` 用于抖动，提供原有 `rawDepth(uv)`、`unprojectDepth(uv,depth)`、`sceneDepth(uv)`、`sceneColor(uv)` 与 `uPostCustom[4]`。渲染器缓存一份精确 GLSL 源码，只改十六个有限浮点 uniform 不重新链接。恢复继续使用捕获时的源码、逆投影与参数。Metal 明确拒绝自定义 GLSL，原生实现相同 SSAO 并处理从上到下坐标及导数方向。

DPT1 为 WFX1 顺序 11 的区块，位于 PST1 及既有准入段之后。160 字节头部包含区块长度、标志（SSAO=1／custom=2）、源码长度、逆投影、半径/强度/偏移（缺省为零）、保留零字和十六个 float32 参数（无自定义时均为零）。源码为最多 8,192 字节 ASCII，按四字节补零。DPT1 依赖 PST1，旧 E3D8 拒绝新段。版本 11 为累计深度后处理准入保留；独立代码快照不能作为整体产品验收结论。

## 范围验证

[Windows 原生记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-depth-post-20261130.json)：RTX 5090 Laptop ANGLE D3D11 GLES3 六状态；SSAO 改变 2,977 像素，其中 2,854 像素变暗超过两个 RGB 级别；距离相机平面 4、6 单位的四个解析探针误差为零。只更新 uniform 改变 4,032 像素，首帧几何包 640 字节、后续为零，驻留 592 字节。高级 HUD 标志不变，重复 SSAO、关闭、三次同刻冷恢复和最终资源释放均通过。只读读取《风雪山神庙》原始 Night Look 着色器（2,319 GLSL 字节）并在受控自制几何上与 SSAO、泛光、FXAA 同时编译绘制；只修改灯光 uniform 改变 8,894 像素，恢复精确。这是原作着色器准入，不是完整游戏画面等价验收。

`node --test runtime-sdk/project/world3d-depth-post.test.mjs runtime-sdk/project/world3d-post.test.mjs` 覆盖数据段、矩阵与宿主协商。Apple Metal 夹具已定义 SSAO、重复绘制、恢复与明确拒绝 GLSL，桌面记录不代表实体 iPhone、鸿蒙、Fold7、完整游戏画面或性能优势。景深及描边不在本次范围。
