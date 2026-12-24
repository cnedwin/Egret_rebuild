# 纹理页与共享渲染契约

[English](../../en/docs/shared-render-profile-contract.md) | 中文

> **场景模式已移除。** `createSharedSceneWebGPUHost`、`createSharedSceneWebGL2Host`、`renderSceneSharedFrame`、`stageSceneSharedFrame`、`getSceneStatus` 及 B1 路径已从 SDK 中移除。下文中描述它们的段落是记录，不是当前行为。

2026-10-18 · M1.3 · 实现规格；执行与验收尚待完成

## 目标与兼容

复杂界面和图集动画需要独立摆放同一图片中的大量区域。每个裁切区域单独上传纹理会重复工作，也模糊源数据、采样和 GPU 所有权的关系。M1.3 分离不可变源页、逻辑区域和设备资源，为二维内容及既有有限三维场景引入显式线性合成配置。

配置身份为 `egret.shared-frame2d/1`，沿用显示树、Texture、AssetLease、Engine 完成帧登记及 WebGPUHost 提交生命周期。既有 Canvas、纹理帧和编码空间 B1 继续遵守原契约与错误次序。旧入口明确拒绝其无法表达的新元数据，保存的旧帧不改变颜色解释。

本项属于 [M1 计划](m1-rendering-resource-plan.md)的一个完整工作包。完整 Spine 适配属于 M2，WebGL2 执行属于 M1.4，资源清单、设备重建和持续混合场景验收属于 M1.5。下文有限线性 B1 路径随 M1.3 交付。M1.2 性能验收独立保持开放。

## 公共接口与权威状态

contracts 为每种新材质/几何维护唯一真实性登记，通过包根导出 isSharedMaterial2D、isSharedGeometry2D 供 runtime/rendering 使用；runtime 和 engine facade 都不转发这两个 guard。它们不授予资产、完成帧或 GPU 权限。

根 SDK 增加三个 CPU 构造：`createTextureView(image, region)`、`createSharedMaterial2D(input)` 和 `createSharedGeometry2D(input)`。第一个返回真实的既有 Texture。材质和几何值不可变且分别认证；形似对象、复制符号或克隆不产生权威。

`SHARED_FRAME_PROFILE_2D` 选择 `createEngineForProfile` 的新分支。Engine 增加 `captureSharedFrame` 和 `renderSharedFrame`，共享原有帧 ID、存活/时钟/重入检查及完成帧登记。捕获失败不消耗 ID；帧登记后的 Host 失败消耗已提交 ID。保存帧重放不推进时钟或动画；旧捕获方法保留原返回类型。

`DisplayObject.sharedMaterial` 默认 null，继承最近祖先的完整材质。显式恒等材质可取消祖先效果，null 继续继承。材质作为完整值覆盖，不在每层祖先重复相乘。`renderBoundary` 为 `none` 或 `isolate`。写入遵守节点/Engine 生命周期并更新外观修订。

Mesh2D 的几何泛型默认 TexturedGeometry2D；clear/dispose 后 getter 保留 `G | undefined`。旧消费者保留原类型，新 SharedGeometry2D 不通过旧几何品牌检查。两者使用同一真实 mesh 内容槽和精确借用的 Texture 租约。

可选入口增加 `createSharedWebGPUHost`、`createSharedSceneWebGPUHost`，分别提供 `renderSharedFrame`、`renderSceneSharedFrame`，复用内部 Host/设备/提交所有者。新工厂只声明支持的协议；不支持的旧方法在读取帧内容前拒绝。场景工厂要求显式 outputAlpha 为 opaque，overlay 也必须 opaque；通用二维工厂默认 premultiplied。旧工厂行为不变。Canvas 继续隔离在 `@egret/engine/web`；默认 SDK 不增加浏览器或 Spine 依赖。

`SharedWebGPUHostOptions` 在既有 textured 选项上增加 outputAlpha 和三个页上限：`maxFrameRegions`、`maxFramePageBytes`、`maxReadyPageBytes`。快照依次读取原有 18 个顶层字段、outputAlpha、三个页上限，再读取所选设备策略。页上限在所有更早的选项之后才做判定。最后读取的 `enableLayers` 为 Host 开启[保留图层](#保留图层)。`SharedWebGPUReadback.alphaMode` 如实返回 premultiplied 或 opaque；旧读回类型保留原有 premultiplied 字面值。`getSharedStatus()` 返回既有 Host 状态，以及 pendingGeometryBytes、pendingColorBytes 和 pendingCanonicalBytes；最后一项仅统计已接受且仍由提交保有的转换输出，不代表全部临时内存。共享场景另保留既有 `getSceneStatus()` 合同。

## 输入阶段与错误

材质按 light、dark、blend、samplingDomain、filter、addressU、addressV、regionIsolation、mipLevel、minFilter、magFilter、maxAnisotropy、mipmapFilter 顺序各读一次顶层字段，之后才检查 tuple 品牌/长度、读取自有元素、验证数值和组合，最后发布冻结自有值。几何按 positions、uvs、lightColors、darkColors、indices 读取；所有原生数组 tag 先于任何 backing 检查，shape/capacity 先于所有复制，全部原生复制先于组件验证。不使用调用方 iterator/species。读取抛错立即终止并保留原 cause。

纯 contracts 工厂采用规定文本的 TypeError/RangeError；读取包装保留 cause，真实 intrinsic/分配异常保留原身份，不依赖 runtime EgretError。runtime 只新增 TEXTURE_VIEW_REGION_INVALID、TEXTURE_VIEW_REGION_IMMUTABLE、FRAME_PROFILE_METADATA_UNSUPPORTED、SHARED_MATERIAL_UNSUPPORTED。最后一项表示资源资格检查后的有效材质/内容不匹配，不代表工厂选项不支持。旧源、租约、生命周期及首因顺序保持。Engine render 将直接 Host 失败包为 FRAME_RENDER_FAILED 并保留原 cause；直接 Host 调用得到 Host 错误。

### 定位 SharedFrame2D 存储超限

直接调用 `stageSharedFrame` 或 `renderSharedFrame` 时，先检查 `EgretError.code`。WebGL2 和 WebGPU 保留各自的 `WEBGL2_FRAME_BUDGET`、`WEBGPU_FRAME_BUDGET`、`WEBGL2_BACKPRESSURE` 和 `WEBGPU_BACKPRESSURE`。Engine 将 Host 错误包装为 `FRAME_RENDER_FAILED` 时，从 `cause` 查看原始 Host 错误。其他失败（包括更早的捕获、配置和设备检查）可能没有 `details`。

可选只读字段 `EgretError.details` 记录首个未通过的存储检查。导入 `EgretError`（来自 `@egret/engine`），通过 `NonNullable<EgretError['details']>` 引用快照类型。冻结的快照包含以像素计的渲染目标宽高 `width`、`height`，效果最大嵌套深度 `depth`（无效果时为零），稳定原因 `reason` 和供人阅读的提示 `hint`。程序按原因分支，提示措辞可能变化。

| 原因 | Host 比较的费用与上限 | 建议操作 |
| --- | --- | --- |
| `color` | 基础色彩目标加本帧实际计入的效果存储，上限为 67,108,864 字节 | 降低 `pixelRatio` 或减少效果嵌套。 |
| `upload` | 合批前的逻辑上传量与 `maxUploadBytes` | 减少绘制或分帧处理。 |
| `readback` | 暂存与输出之和与 `maxReadbackBytes`，含 WebGPU 行填充 | 缩小渲染目标或关闭不用的读回。 |
| `canonical` | 转换后的纹理页加最大单页源副本 | 减少纹理页数量或缩小尺寸。 |
| `pending-frames` | 含本次请求的帧数与 `maxPendingFrames` | 提交或释放保留的上传任务，等待在途工作完成。 |
| `pending-upload`、`pending-readback`、`pending-pages`、`pending-geometry`、`pending-color`、`pending-canonical` | 对应资源的已有占用加本次申请量 | 释放保留的任务。若单帧就超限，先降低该帧开销再重试。 |

字节检查提供 `requestedBytes` 和 `limitBytes`。只有 `pending-frames` 使用 `requestedFrames` 和 `limitFrames`。例如，已有上传占用 440 字节，再申请 440 字节，上限为 800 字节，结果为 `pending-upload`、880 和 800。以上均为逻辑计费。拒绝请求不会分配原生资源或消耗提交序号。

`EgretErrorOptions.details` 接受相同结构。构造函数只复制已知的自有数据字段，忽略无效详情，保留原始 `cause` 与 `cleanupErrors`，也不会从外来异常中提取详情。快照不可替换。应用提供的提示应按纯文本处理。

## 源页、区域与常用显示内容

当前源为真实的 straight-alpha、左上原点、sRGB RGBA8 ImageData2D，以对象身份区分。两个源即使字节相同也不合并所有者。Texture.imageData 仍返回真实源；Texture.width/height 与 sourceRect 保留 packed 含义。新增只读 viewRegion 包含 packed 矩形、logicalWidth/Height、trimX/Y 及顺时针 quarterTurn 0–3；奇数转向交换内容宽高。所有字段均为安全整数，内容同时落在图片页和未裁边逻辑范围内。

视图描述按 packed、logicalWidth、logicalHeight、trimX、trimY、quarterTurn 顺序读取，再读取 packed 的 x、y、width、height。验证和自有快照全部完成后发布。销毁 Texture 包装不使已完成帧保留的源值失效。显式视图拒绝 sourceRect 修改，替换通过新视图和既有绑定事务完成。

| 使用方 | 共享配置行为 |
| --- | --- |
| Bitmap 与资源/绑定槽 | 保留精确租约、使用资格、token 及原子提交/回滚。真实 bitmap 槽同时保存 packed 与逻辑区域，自然尺寸使用逻辑范围。 |
| SequenceClip/SequencePlayer | 保留旧 Texture 整页资格、精确租约及 applyAt 规则。捕获只转换一次已提交 crop/layout，不推进时间。跨页及完整 Spine sequence 仍属后续适配。 |
| NineSliceBitmap | 以未裁边、未旋转逻辑尺寸布局，九片共同采样完整区域，内部切片边界不独立 clamp。叶状态与 mesh 槽原子发布，拒绝 page 域。 |
| Mesh2D | 在显式新配置中，旧几何提供线性 light 系数和零 dark；新几何提供 light RGBA、dark RGB 与合格 UV。材质明确选择 UV 域。 |
| Graphics | 每个图元保留编码空间填色及 alpha；RGB 解码一次，图元 alpha 只进入最终源一次，与祖先透明度分开。 |
| TextField | 只消费已提交 raster 和当前 Scope/租约；捕获不请求字体、不准备文字，不重复应用已烘焙颜色/alpha。 |

SequencePlayer 和 SpriteSheet 接受既有整页 Texture 图集合同。显式视图即使 packed 矩形覆盖整张源页，也保持不可变。SequencePlayer 在原 atlas 检查处以 SEQ_ATLAS_MISMATCH 拒绝，仍先完成 mode 和 clip 真实性检查；SpriteSheet 在当前资源资格检查之后、读取帧描述之前以 SPRITE_SHEET_ATLAS_INVALID 拒绝。既有播放器的 Bitmap 换成另一租约时，仍优先报告 SEQ_BINDING_CHANGED。内部图集发布不能绕过视图的裁切限制。旧图集 layout 保留原有整数范围；转换为本共享配置时，逻辑尺寸和 trim 值均不得超过 2^20。在完成当前资源资格检查后，无法表示的 layout 以 FRAME_PROFILE_METADATA_UNSUPPORTED 拒绝，旧捕获路径保持原规则。

region 域 Bitmap 使用完整逻辑四边形及虚拟透明 trim；page 域只在 trim 偏移处绘制真实内容，使用 packed 页 UV，不再应用 region 覆盖。既有边界、布局与显式 hitArea 保持各自权威。

## 材质与颜色解释

材质保存 light RGBA、dark RGB、blend、samplingDomain、filter、addressU/V、regionIsolation、mipLevel、minFilter/magFilter、maxAnisotropy。默认恒等 light、零 dark、normal、region、nearest、clamp-to-edge、bounded、mip 0、各向异性 1。支持 nearest、linear 与 linear-srgb，要求 minFilter = magFilter = filter。region 每个轴支持 clamp 或 repeat，page 另外支持 mirror-repeat。region 以其未裁边逻辑尺寸为周期重复：每个逻辑 tap 索引先折回 [0, 逻辑范围)，再做 trim、内容和 quarter-turn 映射，因此每一块中被裁掉的边都是透明的，也不会读取 packed 内容以外的纹素。重复的 region 在 linear 时无论隔离方式都读取四个折回的整数 tap，在 nearest 时读取一个折回的 tap；使用较小副本时，每个 tap 按该级别的范围折回，级别可达范围保证这一点精确成立。其坐标按 8,192 个纹素检查，与重复的 page 相同。不支持的请求明确拒绝。page 域 isolation 使用 bounded 占位值，strict 只用于区域隔离。

经典浏览器精灵可选用 `filter: 'linear-srgb'`。它在第 0 级按最近邻的寻址与裁边规则读取四个纹素。对于线性预乘样本 (P, a)，若 a 为正，将 clamp(P/a, 0, 1) 编码为 sRGB，再乘以 a。透明样本贡献为零。对码值与透明度按双线性权重插值，用得到的码值除以合成透明度，解码回线性光并重新预乘。合成透明度为零时返回透明黑。之后沿用原有着色与混合流程，混合空间可单独选择。此模式要求 `mipmapFilter: 'none'`，与其他滤波模式分批绘制。原有 `linear` 仍在线性光下插值。共享 WebGL2 与 WebGPU 宿主支持新模式，原生回放需单独接入。

`mipmapFilter` 默认为 `none`。设为 `linear`（只能配合 linear 过滤）时，画得比纹素小的图片从页面的多级缩小副本采样，并在最近的两级之间混合。帧中只要有绘制这样采样某个页面，准备阶段就为该页生成全部层级，直到 1 个纹素；每级为上一级的一半并向下取整，其字节计入每帧页面上限。每级纹素是上一级 2×2 纹素在线性光、预乘 alpha 下的平均值，再按页面原有编码存储。两个 Host 都上传全部层级，并用显式层级读取。整页、未旋转、无裁边的绘制可读取所有层级，坐标按各级尺寸缩放。与其他区域共用页面的区域，只读取打包矩形、裁边和逻辑尺寸各边都能整除的层级，因此这些层级里不会混入相邻区域的纹素。第 0 级采样与不使用副本时相同。`examples/mipmaps/verify.mjs` 会在浏览器中绘制 `examples/mipmaps` 并读取像素。

light/dark 均为 [0,1] 线性系数。页采样为预乘 (P,a)，顶点系数为 Lv/Kv/tv，材质系数为 Lm/Km/tm，累计显示透明度为 o：

```text
V  = P * Lv + (a - P) * Kv
S  = o * tv * tm * (V * Lm + (a - V) * Km)
as = o * tv * tm * a
```

图片/文字顶点使用恒等系数；Graphics 可使用白色源、Lv = 解码填色、tv = 图元 alpha。UV/颜色插值采用明确舍入的 f32 准备值，二维线性插值，B1 保留透视插值。

| 混合 | 目标 RGB 为 C 时的结果 | 目标 alpha 为 ad 时的结果 |
| --- | --- | --- |
| normal | S + C(1 − as) | as + ad(1 − as) |
| add-accumulate | S + C | as + ad |
| add-preserve | S + C | ad |
| multiply-factor | S*C + C(1 − as) | as + ad(1 − as) |
| screen | S + C(1 − S) | as + ad(1 − as) |
| erase | C(1 − as) | ad(1 − as) |

目标随后执行饱和与量化。add-preserve 要求 opaque 输出并以 alpha 1 清屏；透明输出在呈现前拒绝。multiply-factor 表示此因子方程，不代表 CSS multiply。线性配方不承诺与编码空间 Spine renderer 像素一致。

## 页表示、过滤与输出

源表示为 `egret.srgb-straight-rgba8/1`，页表示为 `egret.alpha8-capped-srgb-pma8/1`。D/E 分别为标准 sRGB 解码/编码。源通道字节 C、alpha 字节 A 给出 a = A/255、P = aD(C/255)。保存 alpha A，RGB 保存 min(round(255E(P)), cap[A])；cap[A] 是满足 D(b/255) ≤ a 的最大字节 b，round = floor(x+0.5)，透明 RGB 为零。固定 256 项码表具有独立精确参考。相对普通编码，每通道最多额外下降一码；这不代表无损或最终图像误差保证。

页采用单 mip 的 rgba8unorm-srgb，每 texel 四字节。按完整源页收费，并在首次驻留时转换，不按每个区域重复转换。除下面的块压缩表示外，encoded-PMA 和浮点源只是预留扩展，在本包明确不支持，不伪装成既有 ImageData2D。

自定义宿主先读 `SharedPage2D.compressedSource`。压缩页的 RGBA 专属字段 `source` 和 `sourceRepresentation` 会抛出 `TEXTURE_IMAGE_COMPRESSED`。`CompressedImageData2D` 中存放的是 ASTC 4x4、BC7 或 ETC2 RGBA8 的 4×4 块，解码后的 texel 代表上面的页表示。内容构建先用 `premultiplyImageData2D` 按同一规则处理，再编码；块编码器的误差不在本合同范围内。块数据按原样上传到对应块格式的 sRGB 纹理（WebGL2 exact 模式采样 UNORM 格式，在着色器中解码），只有一层，页按块数据字节计费，每 texel 一字节。这种页的宽高是 4 的倍数；其他尺寸的图片是它左上部分的纹理视图。Host 在 `compressedPageFormats` 中列出它能采样的格式，顺序为 ASTC 4x4、BC7、ETC2 RGBA8；没有设备或上下文时列表为空。如果一帧绘制的压缩页格式不在 Host 的列表中，或使用需要更小层级的过滤，这一帧在绘制任何内容之前就以 profile 错误码拒绝。见[2D 压缩纹理](compressed-textures-2d.md)。

region 采样的 q = (uW,vH) 为插值后的逻辑 texel 位置。每轴逻辑尺寸 W、trim t、内容尺寸 w 对应：

```text
r = clamp(q, 0.5, W - 0.5)
c = clamp(r, t + 0.5, t + w - 0.5)
g = min(1, max(0, r - t + 0.5), max(0, t + w + 0.5 - r))

```

bounded linear 将 c 按 quarter-turn 映射到 packed 页坐标，采样结果乘 gx*gy。strict 使用四个整数逻辑 tap，在加权前处理透明 trim 和整数旋转。nearest 使用固定 floor 规则和整数读取。page 域直接寻址源页，在采样阶段处理 clamp/repeat/mirror；重复的 region 在同一阶段折回其逻辑 tap。顶点插值前不做 clamp 或 wrap。POT/NPOT 采用相同策略，描述不要求图集留边。

WebGPU hardware linear 先解码 sRGB texel 再过滤。bounded region 路径接受下述有限质量目标，不承诺所有情况邻区贡献严格为零；strict 整数读取保持 texel 索引边界。采样后 RGB 限于 alpha 只是数值保护。WebGL2 的适用规范允许不同 sRGB 过滤顺序，因此可通过手动解码/过滤执行相同页参考。

工作目标为 rgba8unorm-srgb，线性混合后每次写入均按格式量化，不是浮点目标。清屏色以编码 RGB 提供，解码后乘 clearAlpha；透明输出默认零 alpha，opaque 必须 alpha 1。帧与 Host 的 outputAlpha 必须一致。

最终只 resolve 一次，写入普通 preferred rgba8unorm/bgra8unorm 画布视图并关闭混合。目标解码值 (C,a) 先将 RGB 限于 [0,a]；透明输出为 (aE(C/a),a)，a=0 时为零；opaque 输出为 (E(C),1)。画布色彩空间为 sRGB，alpha 模式与输出一致。直接复制内部编码预乘像素到浏览器画布并不等价。回读记录并规范化真实 RGBA/BGRA 通道顺序。

### 混合空间

以上是默认混合空间 `linear`：帧配方 `egret.linear-srgb-pma/1`，目标 `egret.srgb-pma8-target/1`。Host 选项 `blendSpace: 'srgb'` 选择另一种。Host 以 `sharedBlendSpace` 公布它，为该 Host 创建的 Engine 的每一帧都记录它：配方 `egret.srgb-pma/1`，目标 `egret.encoded-srgb-pma8-target/1`。每次绘制先按 `linear` 完全相同地算出颜色，再对预乘 (C,a) 写入 (aE(C/a),a)，夹紧到 [0,1]；a 为零时写入 E(C)、alpha 为零。工作目标是普通 rgba8unorm（WebGL2 为 RGBA8），固定管线混合的是存储的编码值，与 2D canvas 和白鹭 5 一致：0x1c2433 上 10% 的白约为 (51,58,71)，而线性空间为 (93,96,101)。清屏色为编码值乘 clearAlpha；发光颜色为编码值；效果的颜色矩阵直接读写编码值，不做转换；最终 resolve 直接复制编码值，RGB 夹紧到 [0,a]。Host 只绘制自己空间的帧，其他帧按不支持的配置拒绝。纹理内部过滤仍在线性光中进行。Play 默认 `srgb`；引擎、`createBrowserGame` 和 World3D 覆盖层默认 `linear`。Android 工程播放器只接受 `linear` 帧。`examples/blend-space/verify.mjs` 将两种空间与页面自身的 2D canvas 对比。

## 完成帧、顺序与有限 B1 组合

完成帧拥有冻结的 commands/pages/regions/materials/geometries 数组。按首次真实绘制需要建表：页按源身份，区域按源及完整区域值，材质按完整值，几何按真实不可变身份。每次调用产生新的顶层数组和帧身份，保存帧不持有可变显示对象、租约或 Texture 包装。

绘制顺序保持节点矩形、Bitmap、Mesh、已提交文字、子节点。命令保留连续 ordinal、源 occurrence、材质、透明度和有序裁剪。遍历到的 isolate 节点即使隐藏、alpha 零或无内容，仍保留 enter/exit；整个祖先子树被跳过时不生成后代事件。有效裁剪边界及经过验证的空/退化/全裁空内容保留屏障。这提供渲染边界，不表示完整 Spine slot 适配已实现。捕获只为其自身已证明为空的合格内容发出公共 empty 屏障；Host 后续裁剪保留保存帧及其表不变，将新发现的空绘制保留为私有有序准备边界。资源或能力拒绝仍是错误。

捕获时会比较 Bitmap 和已提交光栅文字在舞台上的保守边界与当前生效的矩形裁剪链。确认完全分离的绘制只发出 empty 屏障，不加入贴图页或区域表；部分相交或无法确定的内容继续交给宿主裁剪。效果输入使用效果内部的裁剪链，外层裁剪作用于合成结果。资源归属检查，以及 4,096 个区域和 1 GiB 不同图片的上限继续生效。

只合批连续兼容绘制，保留完整原 ordinal 范围，不跨 A–B–A、空事件或屏障。连续的绘制可以合成一批，区域、透明度和页不同也可以，条件是它们的区域落在区域表的同一个窗口内，并且这一批采样的页不超过八张。一批内的绘制按原顺序绘制，所以页 A、B、A 的一批保持这个顺序。使用保留的记录时，仍执行当前资源/Scope 检查和完整逻辑收费。

新场景方法接收真实既有 SceneFrame3D 和 opaque 共享帧。保留有限 opaque 顶点 RGB 几何、现有 MVP/index 及反向深度 clear 0/greater/write。每个编码 RGB 顶点先解码，再 f32 打包并透视插值；旧编码 B1 着色器/参考独立保留。场景与 UI 原子规划，共用一个自有目标、一次清屏和一次 resolve；UI 不受三维深度影响，不支持的场景/alpha 组合在提交前拒绝。

共享捕获、几何准备与批次在帧与帧之间保留派生记录，规则见[保留的记录](#保留的记录)。相邻合批仍属于本阶段要求，并使用同一个 8 MiB 拼接所有者；保留的批次在其中占用的额度，与重新拼接时相同。兼容条件包含完整材质、绘制种类、绘制是否带区域、采样策略、区域表窗口及有序裁剪。区域、透明度和页不在其中：每个顶点自带区域在窗口内的位置和所属绘制的透明度，区域在表中的那一行写明它所在的页。一批最多采样八张页；第九张页开始下一批。逻辑费用先于物理合并收取。冷路径正确性与性能验收分别判断。

## 保留的记录

使用保留记录捕获或准备的帧，与不使用它们捕获或准备的帧完全相同：每一个值、属性的顺序、每一笔逻辑收费、每一个批次连同它的顶点行，以及每一次拒绝连同它的原因和位置。保留的记录只节省工作，不改变任何别的东西。一条记录和派生它的那些值一起保留，只有这些值没有变时才再次使用；数字按 Object.is 比较，所以两个零不同，对象按身份比较。

**捕获。** 每个显示节点保留捕获从它派生的内容：它的矩阵，来自父节点的矩阵和它自己的位置、缩放、旋转和锚点；它的裁剪，来自裁剪矩形、矩阵和它之上的裁剪；各图元的矩形；位图的矩形和区域；以及它上一次给出的命令。只有当命令里的每个值都不变时才再次给出同一条命令，包括它的 ordinal、occurrence 和指向帧内各表的索引，所以一条命令记录可以被多帧共用，而它的索引所指的始终是该帧自己的表。每次捕获都生成新的帧、新的命令列表和新的表。保留的内容不替代任何检查：每一帧都对每个节点计数、检查和收费，每一帧都在原来的位置读取每个 lease、Texture 和 TextField Scope。Mesh 和 TextField 的内容以及渲染效果每一帧都重新派生。节点保留的内容不持有资源，也不持有节点，并随节点一起消失。

**静止。** 一个节点在以下条件都成立时算静止：自它上一次给出命令以来没有为它记录过任何改动；它继承的矩阵、透明度、裁剪和材质都相同；它第一条命令的 ordinal 和 occurrence 相同；帧内各表在相同的位置上有它的材质和区域。静止的节点如果上一次只给出了绘制，没有屏障、Mesh、文本或效果，就再次给出那些命令，不再为它派生任何东西。它和任何节点一样被计数、检查和收费：检查它是这个引擎的存活节点并且在这个父节点之下，收取它的创作单元，以及它那些绘制的费用，要么全部计入，要么全不计入；它的位图 lease 照常读取，一直读到图像。如果表中那个位置上还没有它的材质或区域，或者 lease 读不出来，或者绘制的费用放不下，这个节点就按没有静止的方式绘制，由那次绘制决定拒绝。对节点的每一次改动都在改动发生的地方记录：位置、缩放、旋转、锚点、透明度、可见性、材质、边界、裁剪和效果；图元、位图、Mesh 和文本；父节点和子节点；以及它所属的引擎。

**准备。** 每个 Host 保留它完成了几何阶段的上一帧里已准备的绘制：每个绘制裁剪后的多边形、这些多边形被收取的费用，以及打包之后它的顶点行的一份副本和相应的费用。下一帧的一个绘制与保留的绘制在以下各项都相同时取用它：种类、矩阵、矩形和填充或几何、有序的裁剪、材质、区域和页，并且两者的透明度同为零或同不为零；同时后备尺寸、像素比和限制也相同。材质、页和几何按身份比较，与本配置中所有资源的比较方式一致。保留的绘制在上一帧所在的位置查找，范围是前一个绘制被找到的位置两侧各两条命令之内。先重放它的费用，要么全部计入，要么全不计入：只要有一项超出该帧预算的剩余额度，这个绘制就按没有保留内容的方式准备，由那次准备决定拒绝。每条命令自身的数值和每一项帧级限制每一帧都检查。

对于作者坐标与变换后坐标的绕向均已通过非零及一致性检验的网格三角形，准备阶段可直接保留规范化的三个角点，而不用重复规范化。原有六次元组比较与三次谓词费用仍以原子方式计入；如果重放额度不足，则沿原路径决定最先发生的拒绝。负绕向仍反转角点顺序，纹理坐标的两次资格检查、裁剪和所有帧级限制保持原顺序。此优化属于实现细节，不减少逻辑预算。

**打包记录。** 一个保留的绘制，如果它的命令与上一帧是同一个对象，并且它的页在帧的页列表中位置不变，就算静止了。这时准备阶段给出上一次为它给出的那条记录；第一次出现这种情况的那一帧把它打包成一条由 Host 保留的独立记录：它的顶点行，其中写有区域在区域表中的位置和它的透明度，以及它的 128 字节块。只要绘制保持静止，之后每一帧拿到的都是这条记录，只收取顶点行的费用。尚未静止的保留绘制，则把保留的顶点行复制到该帧的顶点行里，再把区域的位置和透明度写入这份副本。相邻的绘制如果材质、页和绘制种类都相同，就共用一个块，无论它们是否被保留。随绘制一起保留的顶点行和块从不被写入。

**批次。** Host 保留它用多个绘制拼接出的每一个批次：这些绘制的打包记录（按顺序），以及拼接后的顶点行数组。下一帧里从同一条命令开始的批次，如果可以确定拼接会取用同样数量的绘制，每个绘制都与第一个绘制相容，每个绘制的顶点行数量和页都与保留批次中对应位置的相同，并且得到的额度也相同，就不再重新拼接。这时，打包记录与批次原有记录不同的那些绘制，它们的顶点行被写到保留数组中原来的位置上；记录相同的绘制不写入任何内容。其余情况下批次重新拼接并保留。由于保留的数组会在之后的帧里被再次写入，分阶段上传的帧（它在之后的帧准备完成后才读取顶点行）得到的是它自己的批次：它既不使用也不替换保留的批次。区域表和上传每一帧都重新生成。

连续两帧都发生变化的绘制，保留时不带多边形和顶点行，直到它有一帧保持不变；这时再准备一次，并完整保留。在几何准备阶段被拒绝的帧不改变此前保留的绘制。在更晚的阶段被拒绝的帧，它已完成的各阶段照常保留各自的结果：保留的始终是某个阶段的完整结果，下一帧仍按上述条件使用。Host 保留的内容上限为 65,536 个绘制和 48 MiB，按下面[预算与生命周期](#预算与生命周期)的逻辑口径计算：一条记录 32 字节加每个字段 8 字节，一个数组 24 字节加每个元素 8 字节，类型化存储按其字节长度，每个保留的绘制另计 256 字节。按最大限制被接受的一帧，保留的内容低于这个上限。放不下的绘制每一帧都重新准备，放不下的打包记录每一帧都重新打包，放不下的批次每一帧都重新拼接。Host 关闭后，或在非活动状态下被要求绘制一帧时，不再保留任何内容；后备尺寸、像素比或限制改变时，丢弃已保留的内容。Host 烘焙到图层里的帧既不使用、也不替换普通帧保留的内容。

## 保留图层

共享 Host 可以把一层内容在 GPU 上画一次并保留下来，例如一块地图或一组静态绘制。之后许多帧只需摆放它，不必重新绘制。
- WebGL2 Host 始终具备这一能力，见其[可缓存的 2D 图层](webgl2-executor-contract.md#可缓存的-2d-图层)。
- WebGPU Host 用 `enableLayers: true` 创建时具备这一能力。它的 `createSharedLayer2D()`、`renderSharedFrameWithLayers(frame, placements)` 和 `getSharedLayerStatus()` 遵循同一份合同。
- 不开启该选项时，WebGPU Host 不创建图层管线，这三个方法以 `WEBGPU_LAYER_DISABLED` 拒绝。

**烘焙。** `update(frame)` 接受透明清屏、premultiplied 输出、边长为整像素的 Engine 捕获，其中只能有以 source-over 绘制、不带效果的矩形和图像。
- Host 以每个源单位一个纹素，把它画进专为该图层创建的目标；这个目标不从可复用池中取得。
- 页驻留与普通帧相同。
- 不触碰 canvas，也不向 canvas 复制任何内容。
- 替换期间，上一个就绪版本继续可用，直到替换自身的完成证明之后才发布新版本。
- 采样某个版本的帧会固定该版本。`dispose()` 在最后一个这样的帧退役时释放该版本。

**摆放。** `renderSharedFrameWithLayers` 在任何原生操作之前读取全部摆放。
- 图层画在帧的清屏之上，按画家顺序，位于该帧所有绘制之前。
- 每个图层是六个角点，按最近邻采样，并按 Host 像素比缩放。
- 摆放可以带一个 `effect`：边界，以及相乘和相加的颜色；这要求 Host 同时用 `enableEffects` 创建。像素中心落在边界内的像素取 min(rgb × multiply + alpha × add, alpha)。
- 在 WebGPU 上，每个摆放有一个 80 字节的块：原点和尺寸、目标尺寸、效果边界、相乘颜色和相加颜色。

**上限。** 两种 Host 读取摆放和效果的规则与上限相同：
- 512 个存活句柄，每帧 512 个摆放；
- 每边 2,048 像素；
- 目标共 32 MiB，包括待完成和被固定的旧版本。

**设备丢失与关闭。** 在 WebGPU 上，版本属于烘焙它的那一代设备。该设备丢失时，图层变为 `stale`，其目标随设备一并失去。恢复后，由应用重新更新图层。关闭 Host 会释放所有图层。

`node tools/verify-webgpu-layer-cache.mjs <playwright-root> <new-output> [chromium]` 在浏览器中通过 Host 自身的读回检查图层，覆盖：
- 像素比为 2 时的摆放，与独立给出的颜色对照；
- 画家顺序与透明度；
- 镜头移动时不写入页；
- 一个效果；
- 真实的设备丢失、手动恢复和显式重建。

## 预算与生命周期

以下为逻辑准入/所有权账本，不是精确 JavaScript 堆或驱动显存测量。检查整数运算并完成费用预留后才能发布，缓存命中和部分可见不减少逻辑收费。

| 账本 | 上限 |
| --- | --- |
| 源 | 每轴≤4096，所以每图像素≤16,777,216、字节≤64 MiB（引擎 7.4.0 及以前为 4,194,304 和 16 MiB） |
| 帧页表 | 不同源合计≤1 GiB，只用来挡住任何设备都放不下的帧；源的个数由区域数限定。一帧上传多少不另设上限。给了 `maxFramePageBytes` 的 Host 最多接纳这么多 |
| 区域/材质 | ≤4,096 个区域，≤256 个完整材质。Host 最多接纳它的 `maxFrameRegions` 个区域 |
| 树/命令 | 节点、authoring units、按 occurrence 收费的源三角形、绘制加屏障各≤65,536；有序裁剪引用≤262,144 |
| 几何 | V≤65,536、I≤196,608，索引为三元组；新载荷88V+4I、旧载荷64V+4I；单项≤4,980,736字节，每帧≤128项/16 MiB |
| 准备 | 顶点≤1,048,576、谓词≤4,194,304、tuple 比较≤4,194,304（引擎 7.4.0 及以前为 1,048,576）、裁剪多边形角≤64 |
| 上传 | 默认每次32 MiB/在途64 MiB；新二维顶点52字节、非动态 draw uniform 128字节、帧内每个区域48字节，另计生成索引/B1 |
| 页纹理 | 不给选项时预算自动决定：按设备内存从 64、128 或 256 MiB 起，且不少于正在用的页。见[页纹理](#页纹理)。给了 `maxReadyPageBytes` 的 Host，ready 页严格不超过它。纹理最多 8,192 张 |
| 保留的记录 | 每个显示节点：捕获从它派生的记录；每个 Host：上一帧已准备、已打包的绘制和拼接出的批次，最多 65,536 个绘制、48 MiB |
| 活跃颜色目标 | 每 backing 像素4字节，每帧≤64 MiB，最多两帧合计≤128 MiB；配置/设备可更严 |
| 复用留存 | 缓冲与自有颜色/深度目标共用32 MiB/4,096项的 idle 加返还预留权威 |
| 其他既有限制 | 合批拼接≤8 MiB；回读 staging 加输出默认≤64 MiB；原 B1 几何/uniform/深度限制保留，其中深度每次≤16 MiB/在途≤32 MiB |

顶点 stride 为52字节：position float32x2 位于0，UV float32x2 位于8，light float32x4 位于16，dark float32x3 位于32，44处是一个 float32x2，存放该绘制的区域在区域表窗口内的位置，以及该绘制的透明度。这两个值在一次绘制的所有顶点上相同，不经插值直接到达片元阶段。128字节 draw uniform 为八个对齐 vec4，只放整批相同的内容：viewport位于0，light/tint位于16，dark位于32，八个纹理单元各自的页位于48和64，采样域位于80处的最后一个值，采样策略位于96，执行数据位于112。48和64处的八个值按纹理单元给出该单元所持页在帧内的索引，不持页的单元为 0xffffffff；不带区域的绘制，这八个值为零。viewport 按实际像素存放宽、高及原点坐标。WebGPU 局部特效使用目标尺寸和原点。其余批次沿用完整画布尺寸和零原点，WebGL2 通过平移原生视口处理局部特效。80 处的前三个值和 112 处的前两个值为零。未使用padding为零；opacity、顶点alpha和材质alpha各应用一次，顺序与原来相同。即使合批减少物理分配，每个逻辑draw仍收128字节uniform费用。

区域表按帧内顺序为每个区域存放十二个 uint32：逻辑宽高、trim 的 x 和 y；按逻辑方向的内容宽高、packed 的 x 和 y；四分之一转数、区域所在页在帧内的索引，以及该页的宽和高。帧内只要有带区域的绘制，区域表就随该帧上传一次，放在一个 uniform buffer 中，按帧内每个区域48字节收费。绘制在顶点阶段通过一个窗口读取它，一个窗口是连续的341个区域，共16,368字节，这是每个 WebGL2 上下文都保证的 uniform block 大小能容纳的最大数量。不超过341个区域的帧只有一个窗口。更大的帧有多个窗口，下一个绘制的区域落在另一个窗口时，当前这一批结束。不带区域的绘制不读区域表；没有带区域绘制的帧不上传区域表。

只有一张页的一批由带一个页纹理的管线绘制，直接读取该纹理。有二到八张页的一批由第二条管线绘制，它带八个页纹理：顶点阶段在 draw uniform 中找出其值等于区域行内页索引的纹理单元，片元阶段读取该单元。对页的每次读取都指定了层级，所以这种选择不需要导数。这一批没有指明的单元仍持有这一批的第一张页，永远不会被选中。两条管线用相同的页纹素算出相同的值。Host 要求设备或上下文提供八个纹理单元。

在 WebGPU 中，窗口是带区域绘制的第二个 bind group 里唯一的绑定，按帧内用到的每个 pipeline 和窗口各创建一个；各窗口从区域表在其 buffer 中的位置起，位于16,384字节的整数倍处。共享 WebGPU Host 要求 maxBindGroups ≥ 2、maxVertexAttributes ≥ 5、maxVertexBufferArrayStride ≥ 52、maxUniformBuffersPerShaderStage ≥ 2、maxUniformBufferBindingSize ≥ 16,368、maxBindGroupsPlusVertexBuffers ≥ 3、maxInterStageShaderVariables ≥ 8、maxBindingsPerBindGroup ≥ 10、maxSampledTexturesPerShaderStage ≥ 8，均在 WebGPU 默认限制之内；设备低于这些值时，在配置任何目标之前拒绝。blend/output策略及资源/会话身份继续作为完整独立key字段。

**上传。** 帧的顶点行和块如何到达 GPU 不属于它的逻辑收费，逻辑收费不变。WebGPU Host 把一帧的全部顶点行按批次依次写入一个 vertex buffer，只调用一次 `writeBuffer`；每个绘制给出它在其中的第一个顶点，一个 pass 只绑定这个 buffer 一次。它把每个绘制的块、区域表、每个效果组和每个保留图层的块写入一个 uniform buffer，也只调用一次 `writeBuffer`，每一块都从256字节的整数倍处开始，这是所有设备都接受的绑定偏移对齐；共用一个块的绘制共用它的位置，偏移是绑定缓存键的一部分。这两个 buffer 都按尺寸档向保留机制申请：从4 KiB起的下一个2的幂，最大为设备允许的最大 buffer。因此，顶点行与上一帧不同的帧也能取得已完成的帧归还的 buffer，证明、栅栏和联合上限与原来相同。超过设备最大 buffer 的帧在一个 buffer 写满处换用同类的另一个 buffer，任何一部分都不会被拆到两个 buffer 中。WebGL2 Host 为每条记录保留一个 vertex buffer、一个 uniform buffer 和一个区域表 buffer，先把内容复制成一整块，再各用一次 `bufferSubData` 写入：顶点行依次排列，块按对齐后的步长排列，区域表写到最后一行为止。分阶段上传写入同样的块，按整行或16字节的值分段写入。

帧元数据另设32 MiB逻辑上限：header256，五张表各24+8*length，page96、region128、material192、draw192、barrier64，自有clip值80，clip-array为24+8*length。载荷单独计费，共享不可变clip值计一次但每个引用均收费。这不限制调用方保留帧总量，也不表示实际堆内存上界。

纹理页 key 包含真实源身份、表示、格式、usage、mip 数和设备会话；目标 key 包含类型、尺寸、格式、usage、sample/mip/layer 数、配方和会话。借用画布纹理不进入池。已接受的目标独占，直到 queue、error-scope、map、readback 义务全部结束。

Host 保持唯一原生生命周期所有者；共享私有留存权威只处理原子预留和身份。发布 idle 前预留返还容量，回滚保留仍需原生清理的所有者；淘汰按全局返还 FIFO。过大或溢出目标作为临时资源处理，不新增可选池拒绝。销毁结果未知时保留费用、禁用该会话复用并停止接收，不当作成功释放；未知费用可超过 idle 上限，须单独报告。

页的字节和转换内存不会让任何一帧等待。一帧只等待途中的帧、上传、读回、几何和颜色目标。缓冲与目标的领取、返还预留在同一个留存权威中原子完成。

### 页纹理

`maxFramePageBytes` 和 `maxReadyPageBytes` 是开发者可以给的上限，最高 1 GiB 和 4 GiB。给了就严格执行：点名的图超出时，这一帧被拒绝，cause 为 `WEBGL2_FRAME_BUDGET` 或 `WEBGPU_FRAME_BUDGET`；ready 页也不会超过它的上限。两项都不给时由 Host 决定，两个 Host 规则相同。用法见[2D 纹理怎么管](2d-textures.md)。

- 一页是一张图的一种编码，连同绘制所需的各级缩小副本。它按纹理的真实字节计费：包括每一级，压缩图按块计。点名已经在显存里的页，不花费这一帧的任何预算。
- 写入一页的那一帧一提交，这页就能被找到。下一帧不等它完成就可以直接绘制，不再上传。
- 正在规划的帧和尚未完成的帧用到的页绝不删除。其余的页里，最久没画的先删。
- 预算取两者中较大的：设定值，以及最近 120 帧里用得最多的一帧的 1.25 倍。`navigator.deviceMemory` 不超过 2 时设定值从 64 MiB 起步，不小于 8 时从 256 MiB 起步，其余为 128 MiB。放不下新的页时，删到预算的 95% 为止。预算从不拒绝任何一帧。
- 删掉后 300 帧内又要上传的页累计四张时，设定值增加四分之一，最多到 512 MiB。
- 设备内存不足时，当时占用的四分之三成为预算的上限，最低 32 MiB。上下文或设备在 600 帧内丢失、当时占用不少于 64 MiB 的，也按内存不足处理。恢复之后这个上限仍然有效，给出的 `maxReadyPageBytes` 也不能超过它。如果此后总有页刚删又传（300 帧内四张），就把这个上限上调四分之一：定下后先等 600 帧；上调后设备又放不下，下一次就等两倍的时间，最长 15,360 帧。一直没出问题时，满 3,600 帧也上调四分之一；如果调早了，等待时间加倍，最长 57,600 帧。上限高于预算所需时就取消。
- 页面切到后台时，只保留最近 120 帧画到的页，不足 32 MiB 时可留到 32 MiB，并清掉空闲的缓冲和目标。`reportMemoryPressure('moderate')` 删除这些帧没画到的全部页，并像设备拒绝时那样设上限；`'critical'` 还删除空闲的缓冲和目标。

**在帧之前上传。** Host 的 `prepareSharedImages(images, { mipmaps, ahead })` 在两帧之间上传页，每次写入不超过 4 MiB，每段 2、4 或 12 毫秒，完成时说明是否全部就位。它绝不删除正在用的页。准备好的页在 3,600 帧内最后才删。带 `ahead` 时，不到 65,536 字节的图留给第一次画它的帧，只用空余的空间，`'critical'` 之后十秒内不上传。一帧需要的页只传了一部分时，由这一帧传完其余部分。

**大帧。** 调用 `holdLargeFrames(waitMs)` 之后，一帧要传的页超过 64 MiB 时，会以 `WEBGL2_BACKPRESSURE` 或 `WEBGPU_BACKPRESSURE` 为 cause 被拒绝，Host 同时上传这些页，每次询问工作 12 毫秒，直到剩下不超过 16 MiB 或等满 `waitMs`，然后完整画出这一帧。一次留帧之后一秒内不再留。分段上传的帧、缓存层和带读回的帧从不等待。Host 默认不留帧；`createBrowserGame` 让它的 Host 最多等 250 毫秒。

**像素会变的图。** `createWritableTexture` 的图身份不变，所以它的页一直在。下一次画它的帧只写入此后改过的行和列，靠近的合并，最多八个矩形；带缩小副本或处于半尺寸的页整张重写。尚未提交的分段帧，以及从较早捕获的帧里读回的页，显示的是读取那一刻的像素。

**数据页。** `encoding` 为 `'data'` 的页按给定的字节原样保存，用线性格式，不预乘，也没有缩小副本。它没有半尺寸，只有设备拒绝时才会被略过。

**效果的目标。** 一组效果的大小每帧略有变化时，只要放得下、并且占到至少一半，就沿用原来的目标；要变大时按 64 像素一档增加。效果在自己的范围内计算，所以像素不变。一帧的目标合计超过 32 MiB 时改用准确大小。

**一页放不下时。** Host 先删掉没有帧在用的页和空闲的缓冲、目标，再试一次。仍放不下，这一页改为宽高各一半的纹理，只占四分之一的字节，像素按 mip 的平均规则生成。还放不下，就从最大的开始，把这一帧的其他页也改成一半；都改过仍放不下，才略过用到这一页的绘制。其余内容照画。页都已经在设备里、放不下的是效果、缓冲或目标时，也照这个次序处理。不到 16,384 像素的图和压缩图没有半尺寸。120 帧之后再按原尺寸试一次；每次被拒，等待时间加倍。`onDiagnostic` 会收到 `WEBGL2_OUT_OF_MEMORY` 或 `WEBGPU_OUT_OF_MEMORY`。Host 保持 active，`firstFailure` 仍为 null。

WebGL2 在画这一帧时就知道放不下，所以这一帧照样画出。WebGPU 在一帧之后才得知：那一帧丢掉，下一帧改用更少或更小的页画出。`whenIdle()` 和 `completed` 会因丢掉的那一帧而拒绝。WebGPU 里被略过的页，先按一半大小、再按原尺寸重试；重试时那一帧不使用它，所以不会因此丢帧。

缓存层会一直保留烘焙时的画面。有一张图放不下时，层的 `update()` 以 `WEBGL2_OUT_OF_MEMORY` 或 `WEBGPU_OUT_OF_MEMORY` 拒绝，层保留原来的版本；请稍后再烘焙，或减少用到的图。

### WebGPU 连续两帧首次使用同一图集

不可变图集的所有 mip 层写入完毕、直接绘制成功提交后，同一队列上的下一次直接绘制即可采样这张纹理，即使第一帧的完成信号仍未返回。Host 按设备代次、源图像身份、裁剪区域、格式和 mip 层数匹配。后一帧持有自己的纹理引用，除了等待本帧完成，也接收前一帧的验证错误。只有前一帧安全回收且缓存有容量时，纹理才进入 READY。超过缓存容量的页仍可供相邻两帧使用，最后一个借用者完成后释放。

可取消的分块上传在满足 READY 缓存条件前单独持有页面。取消上传或提交失败时，其他帧无法取得半成品。设备丢失会使旧代次失效，重试时在新设备上重新创建并上传纹理。

无游戏素材的 Bitmap 用例连续两帧显示同一张 1024 × 1700 RGBA 图集。Windows 和 Galaxy Z Fold7 各三轮候选测试中，两帧均绑定同一张纹理，整页只写入一次，共 6,963,200 字节。每台设备交错运行的两轮基线均写入两次，共 13,926,400 字节。所有样本均在第一帧的完成回调返回前提交了第二帧。紫色、橙色及透明区域的背景像素一致，游戏关闭后图集已释放。上述数据衡量上传量；Fold7 剩余的浏览器帧间隔仍待归因。

两台设备还分别运行了恢复用例：主动销毁测试使用的 WebGPU 逻辑设备，收到丢失通知后，在新设备上手动恢复共享 Host。两代共用同一份 CPU 资源租约，每代各上传一次图集，恢复前后抽查的 RGBA 像素完全一致，关闭后待处理工作归零。

### 首次使用图集的 CPU 开销

首次上传时，渲染线程将源 RGBA 转换为预乘 sRGB。每块最多 1,024 个像素，引擎用几对相邻像素的透明度选择处理方式。遇到透明或不透明像素成片分布的块时，循环仍逐像素读取透明度，可以跳过透明黑的写入，或直接复制不透明像素的 RGBA。其他块沿用原有颜色表。两条路径逐字节一致，源 RGB 非零的透明像素也会得到透明黑。较小的 mip 层从转换后的基础层生成，源副本与输出各自独立。

在 Galaxy Z Fold7 上，《哪吒闹海》使用同一 WebGPU 场景和游戏自有音频。关闭标题前图集预热后交错运行六对冷启动，从可信点击进入监听器到首次推进玩法的帧完成 WebGPU 提交，中位数由 46.35 ms 降至 34.00 ms，六对分别缩短 9.8–14.4 ms。开启预热的两对对照中，中位数分别为 16.4 和 15.8 ms。同机另做 CPU 对照，游戏的 1024 × 1700 图集在十二对测试中转换均更快；同尺寸随机透明度和全部半透明两组未见稳定差异。每轮玩法仍只上传一次 6,963,200 字节的图集。CPU 提交返回和浏览器首次采到玩法画面分开记录。 另一对 Perfetto 记录显示，像素循环由 18.33 ms 降至 9.17 ms。三对独立的合成画面采样中，首次出现角色的时间上界中位数分别为 55.2 和 55.0 ms。

## 数值资格与验证

新 position/UV 先检查输入有限性，明确 Math.fround 后再检查舍入值的有限性/范围；light/dark 必须先满足原始输入有限且处于[0,1]，再舍入，不能将越界输入舍入为合法。新不可变工厂规范化正负零。逻辑尺寸及合格插值 q 受2^20限制，这是算术范围，不是精度证明。GPU q 资格由 Host 准备阶段验证，纯捕获不执行该设备运行规则。周期 page q 初始收紧至绝对值8192 texel，超出明确拒绝，不通过顶点 wrap 或一次 probe 放行。独立参考保留声明的舍入输入，区分 binary64 参考运算与产品 f32 执行。

原生执行前固定源/构建身份、完整 case、sample 坐标、输出策略、字面 RGBA 期望、叠层数和负控差距。参考独立完成源编码、tap/trim/旋转、材质、每次混合与目标量化，再 resolve；不调用产品辅助函数生成期望。

| 有限质量行 | RGBA8各通道绝对误差上限 |
| --- | --- |
| Q0：恒等材质下的透明零、opaque原色/黑白端点、明确无覆盖区 | [0,0,0,0] |
| Q1：单层恒色/nearest | [1,1,1,1] |
| Q2：单层过滤/trim/双色，或单场景渐变 | [2,2,2,1] |
| Q3：包含场景和UI的2–4次有效颜色写入 | [3,3,3,2] |

每个命名像素/通道都必须通过，不用平均值掩盖失败。红区域/蓝邻区另要求禁用蓝通道：bounded hardware≤1，strict必须零；透明安全区保持严格零。深度拒绝的场景片元不算颜色层，远面先写再被近面覆盖计两次。四层限制此组夹具的证明范围，不限制一般场景规模。

原生错误模型在执行前必须与正确模型相差至少16码，且至少4T+4，T为该通道容差。超时或导入错误不能代替像素反例；一码cap遗漏通过CPU精确控制。保留完整raw，并另检查透明RGB≤alpha、opaque alpha=255；这些检查不等于全图颜色对照。

覆盖四旋转、trim、无留边隔离、两UV域、wrap、九宫格、clip、双色、全部blend/alpha策略、顺序、保存帧、真实并发目标、故障及新线性B1。小型与最大合法POT/NPOT页对分别运行，保持页预算。真实浏览器、分配/上传计数、耗时、其他设备及物理显示分别记录；失败保留，阈值不得看结果后拟合。

## 可复现的有限原生矩阵

固定输入和目标字节位于 `tools/shared-rendering/native-cases.json`。运行 `node tools/shared-rendering/check-native-cases.mjs`，可从源页图案、几何、UV、裁切、材质及层叠顺序重建输入与参考值的关系。该检查共用标量颜色参考，不构成第二套独立颜色参考，也不代表产品或浏览器验收。

| 分组 | 场景数 | 命名采样点 | 范围 |
| --- | ---: | ---: | --- |
| A | 3 | 42 | 精确端点、平面透明度及输出转换 |
| B | 4 | 52 | 双轴过滤与双色系数 |
| C | 4 | 56 | 裁边、旋转及 bounded/strict 区域隔离 |
| D | 3 | 46 | region/page 采样域、寻址接缝及 nearest 向下取整 |
| E | 5 | 34 | UV 插值、九宫格接缝及裁切覆盖 |
| F | 4 | 31 | 混合模式、混合顺序及透明度策略 |
| G | 4 | 12 | World3D：一个顶点着色网格、其后被遮挡的网格及零至三个屏幕层 |
| H | 3 | 48 | 合法 POT/NPOT 页尺寸配对及相邻区域串色 |

321 个点包含 299 个颜色点和 22 个仅检查覆盖的点，共有 1,236 项指定通道比较及 104 项独立串色检查。11 个错误模型已有固定标量差距。每个实际原生变异仍须完成健康运行、一次有记录的产品编译产物修改、指定数值失败及恢复后的健康运行。能力缺失、启动错误或超时均不能充当数值失败。

### 基于 World3D 的 G 组用例

G 组用例原为线性 B1 路径编写，共享 Host 已不再提供该路径。现在它们通过引擎的保留式三维渲染器 World3D 绘制，使用公开入口 `@egret/engine/world3d` 与 `@egret/engine/webgpu/world3d`，且只有这些用例加载它们。每个用例把自己的设备借给 `createWebGPURenderer3D`，渲染到 256 × 256 的 `RenderTarget3D`。该目标为 `rgba8unorm-srgb`，通过 `readRenderTargetPixels` 读回：

- 正交相机对着一个无光照、双面、顶点着色的三角形，覆盖与原先相同的像素。World3D 颜色是线性值，因此用例给出所编写 sRGB 颜色对应的线性值，检查脚本核对两者关系。
- 其后有一个白色三角形，按渲染顺序在它之后绘制，深度测试必须拒绝它。收据要求两个网格都已绘制且没有被剔除。
- 场景上方覆盖零至三个屏幕层（`createScreenLayer3D`）：原 UI 页的单像素纹理，不透明度 0.5，在线性光中混合，每次写入后目标都量化。

参考值来自同一个标量颜色参考：插值后的线性顶点颜色，再依次叠加各层，并做 sRGB 目标量化。原 G03 的嵌套裁切已去掉，因为屏幕层覆盖整个目标且没有裁切；二维裁切覆盖仍由 E04 检查。对照 N09 现在把编译产物 World3D WGSL 中的顶点颜色插值量声明为 flat（`@interpolate(flat, first)`），使每个片元都取第一个顶点的颜色，G00 的 p0 点红色通道必须失败。场景也绘制到 canvas 上供截图使用，截图不参与比较。

采集器映射 World3D 入口，以及 WebGPU 入口随 Play 带入的公开入口（UI、文字、段落、位图字体、kit、音频、悬停与手柄输入）。两个输入别名只允许其实际导入模块使用，闭包上限为 512 个模块。其余十个对照仅在编译产物源码移动处更新锚点，错误模型保持不变。

2026-12-08，该门禁在 Windows、Edge 158.0.4370.61、Node 26.7.0、Playwright 1.64.0 及 NVIDIA RTX 5090 Laptop GPU 上通过，覆盖修复提交，以及该提交与当时 Wing 修复合并后的构建；使用 Playwright 1.62.1 的对照运行同样通过。63 次运行全部完成，每个对照在指定采样点读到的值都与其错误模型预测的值完全一致。[记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/browser-gates-world3d-20261208.json)保留了相关身份与数值。

按需运行 `node tools/verify-shared-webgpu.mjs --playwright <已安装包的绝对路径> --channel msedge --output <不存在的私有绝对目录>`。采集器使用 Node 26.7.0 或更新的 26.x 版本与 Playwright 1.62.1 或更新的 1.x 版本，并记录实际运行的版本；使用无附加参数的默认 Edge，backing 尺寸为 256×256，显式渲染像素比为 1。如实记录浏览器 DPR、adapter、设备限制、源文件及编译产物、读回与清理结果。已确认的 fallback adapter 不属于本次硬件质量验证范围。清理前保留完整 RGBA，以及黑白背景截图；截图不验证物理显示器或 ICC 表现。

原始文件和失败收据保留为私有执行产物，公共证据记录实际范围及相关身份。执行资格成立后的指定像素越界为 FAIL；执行、源身份或清理无法确认时为 INCOMPLETE。固定检查不替代旧浏览器回归、完整本地门禁、其他设备和持续性能验证。

当前贡献者入口也提供此采集器：`node tools/browser-verify.mjs --suite shared-webgpu --playwright <absolute-installed-package> --output <fresh-absolute-private-directory>`。入口要求完整的 63 次运行顺序、保留的原始采样、指定反例及清理记录。[实现记录](shared-rendering-evidence.md)将实测结果与工作包剩余义务分开说明。

## 实施与验收

按四个连续步骤实施：真实CPU输入与独立参考；既有显示/租约捕获和有序准备；共享页/目标/Host执行及线性B1和最终resolve；完整回归、真实浏览器矩阵、双语证据和受保护集成。这些是同一交付包的内部步骤，不新增项目里程碑。

完成条件包括公共SDK完整链路、旧严格消费者、有意义的失败控制、独立源码/结果评审、所有受影响旧浏览器门禁和新有限原生验收。完整Spine、授权Editor素材、手机宿主、M1.2正式计时及M1.5恢复/持续负载保留各自开放验收；减少分配或上传本身不证明提速。

## 来源与独立实现

表示和所有权代码为Apache-2.0第一方白鹭实现。API和数值要求参考[WebGPU格式规则](https://gpuweb.github.io/gpuweb/#texture-formats)、[过滤模式](https://gpuweb.github.io/gpuweb/#enumdef-gpufiltermode)、[WGSL textureSampleLevel](https://gpuweb.github.io/gpuweb/wgsl/#texturesamplelevel)、[WebGPU一致性测试](https://github.com/gpuweb/cts)及[OpenGL ES 3.0.6](https://registry.khronos.org/OpenGL/specs/es/3.0/es_spec_3.0.pdf)。这些说明相关语义，不证明本引擎已观察到的质量或速度。

Spine需求采用已记录的core4.3.13及[revision b7beb2cc](https://github.com/EsotericSoftware/spine-runtimes/tree/b7beb2ccbbce667a12c02f44d070644f59b04968/spine-ts/spine-core)。本包不新增第三方renderer或runtime分发。原始声明、API资格、授权导出兼容和分发条件，与第一方实现及后续完整Spine验收分别保留。
