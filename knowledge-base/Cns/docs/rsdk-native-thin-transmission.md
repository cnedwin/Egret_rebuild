# 原生 World3D 薄层 Standard 透射

[English](../../en/docs/rsdk-native-thin-transmission.md)

作者可独立于内置 Water3D 选择 `world3d.composableThinTransmission`。在合成便携 World3D 适配器启用 `composableThinTransmission: true`，并在工程／游戏声明同名能力。宿主必须探测实际 v20 或更高渲染器。Android／Harmony GLES 源码配置支持 v20；实际 Metal 源码配置也报告 v20。iOS 主视图薄玻璃必须有明确可读取的场景线性 PST1 目标，直接 LDR 主视图玻璃拒绝。仅反射视图使用玻璃可走直接配置，因为反射自身已持有可读取的私有颜色附件。源码准入不等同于 Apple 实体设备验收。

首个有界配置仅允许刚性 Standard 薄层电介质玻璃、正面、普通 Alpha 混合、开启深度测试／关闭深度写入、厚度和软边均零、金属度零、无体积衰减、图像贴图、作者着色器、广告牌、投影、蒙皮、实例化或反射接收。现有标量颜色、粗糙度、自发光、透明度、雾、PBR 环境及接收阴影标记完整保留。厚层、软边、透射贴图、任意反馈或其他高级材质组合明确拒绝，不使用近似降级。

## 稳定通道与目标

TRN1 位于 WFX1 规范顺序 20，固定 24 字节头：标识、长度、主视图及反射不透明前缀长度、行数、保留位零；有界 1–256 条稀疏 16 字节行（绘制索引、保留位零、[0.0001,1] 内有限透射值及 [1,3] 内折射率）。主／反射前缀分别对应真实可见有序列表，行索引对应共用绘制并集。Rust 校验两处不透明、透明次序（含内置水的透明顺序后缀），排除仅阴影记录，所有行必须至少参与一个透明绘制。几何及旧通道不变。Android 预检查拒绝伪造结构、错误顺序及旧二进制版本；最终原生解码校验材质和职责。

渲染器绘制完不透明及开启深度测试的天空，按需向每个视图发布一份不可变颜色快照。主视图 TRN 与 WAT 共用同一份现有颜色／深度分配；普通薄玻璃不采样深度。实际更新且含薄玻璃的反射持有另一份有界反射快照；复用反射时不提交绘制或复制。目标与 WAT、后处理、阴影、反射和 HUD 使用统一工作集预算准入，退出、尺寸／代次变化时释放。保守按实际分配计费：主视图 LDR 8 B／像素、HDR 12 B／像素；薄层反射 LDR 8 B／像素。不生成新几何，不为每件玻璃重复快照，不修改共享材质全局状态。

能力限定的 Standard 着色器复用浏览器电介质 Fresnel 透射比例、零厚度偏移、12 个粗糙度螺旋样本、原色调、雾和作者 Alpha。仅降低漫反射部分，并在正确场景输出阶段加入透过的不透明颜色，保留原透明绘制次序。玻璃不能读取前一透明对象或另一玻璃。WAT 原有波浪／深度／泡沫 Hook 和数据格式不变。

Metal 在透明后缀之前仅保存一次不透明及天空颜色：主视图玻璃使用 RGBA16Float 私有快照（8 B／像素），仅 Water3D 实际启用时才追加 Depth32Float（4 B／像素）。实际刷新且使用玻璃的反射独立复制 BGRA8 sRGB 颜色附件（4 B／像素）。共同解码器仍按上文完整颜色和深度保守预算准入。两种配置均使用原 Alpha、分段之间保留原深度及同一个几何所有者与恢复帧。Apple 门禁增加一次直接主视图拒绝、六个 HDR 主视图解析颜色状态、四个直接反射刷新／复用状态及三个 HDR Water3D／玻璃共存状态，同时核对逐态目标占用、未新增几何时零传输以及 13 次新所有者的严格像素恢复。本地已生成实际 Metal 夹具帧包并执行宿主／解码器回归；真实 Apple 渲染需保护门禁，实体 iPhone 单独验收。
## 范围及证据

原创共享程序化夹具含六个薄玻璃状态（单件、重叠、无关透明、HDR 和清理）、四个实际反射玻璃对照／刷新／复用／清理状态，以及三个内置 Water3D 联合薄玻璃状态。实体 Windows RTX 5090 Laptop ANGLE GLES3 13 态、13 次新建上下文恢复像素严格一致；十个解析 RGB 采样最大通道误差 1。声明的相对变化、不变几何传输、反射复用及最终资源回收均通过。这是有界 GPU 功能证据，不是性能或实体手机认证。[原生硬件证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-thin-transmission-gles-20261201.json)。

相同创作夹具在实体 Fold7 的裁剪 V8/GLES3 签名 Release APK 实测。首次运行通过状态 1–9 及三次精确恢复，之后 USB 只读健康检查超时，无产品运行错误。有界续测核对同一已安装 APK 的哈希，重新进入所需状态但不重复已验收证据，只采集状态 10–13、另两次精确恢复与最终退役。两份保留运行共 19 张采集、13 个解析探针最大通道误差 1。最终退役采样帧 5368（前帧 4598 之后）记录的 World 几何字节、实例驻留 GPU 字节、页数及 World 绘制数均为零。跨运行的镜面清除与此前 1502×1001 参考画面逐像素一致；组合水面／玻璃变化 118,800 像素后恢复同一画面。退出恢复原前台及亮屏解锁。[Fold7 实体记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-thin-transmission-fold7-20261201.json)。本项为真实注入输入与 GPU 正确性，不代表真人、实体呈现计时或完整原 Rally 验收。后续独立复审加严独立启用、类型声明与仅阴影记录的规范后缀准入，已验收夹具和渲染字节不变。

真实原 Rally Demo 公开提交 c278063ab478378f4cd9bcfd83439e41910195ec 原源码未改，只把旧模块入口重定向至实际构建引擎模块。Windows WebGPU／NVIDIA Blackwell 及 WebGL2／ANGLE RTX 5090 Laptop 高画质均通过原始规则与语义菜单操作到达石桥轨道标记，12 个原始模型清单角色全部加载。WebGPU 单次渲染器统计 100 次绘制、1,060,482 个三角形及 3 张阴影；WebGL2 单次 119 次绘制、1,116,926 个三角形及 0 张阴影，因原 Rally 在该 D3D11 适配器明确关闭阴影。不是同帧或性能对照。原画质包含共用 64×64 天空立方体、220–1,320 线性雾、默认总 2,048 图集／1,024 分片的 3 级方向阴影（共用纯规划器）、512² 每三帧反射、水面深度／颜色及后处理。

Rally 还有七件按道具状态可见的金钟罩（每件 375 顶点、2,016 索引），使用 `createGlassMaterial3D({color:0xffd76a,roughness:.1,opacity:.4})`，标量自发光 [1,.75,.2] × .6，真实透射 1、IOR 1.5、厚度零。引擎不附带原游戏美术。未把 Canvas 和浏览器解码图片专门准备为有界 straight RGBA 前，原浏览器场景会被原生页注册器拒绝；因此不将该浏览器证据当作完整原生 Rally 或实体设备验收。[真实原源码路线证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-rally-high-browser-20261201.json)。

复跑：

    node --test runtime-sdk/project/world3d-thin-transmission.test.mjs runtime-sdk/project/game-capabilities.test.mjs runtime-sdk/project/shared-game.test.mjs
    node --input-type=module -e "import {writeThinTransmissionFixtures} from './runtime-sdk/project/world3d-thin-transmission-fixtures.mjs';writeThinTransmissionFixtures(process.argv[1])" OUTPUT_DIRECTORY

宿主无关源码为 `world3d-thin-transmission-probe.mjs`。Rust 与 JVM 包含行准入、绘制次序、共享目标计费、非法及旧版本拒绝、FFI 重置等回归。
