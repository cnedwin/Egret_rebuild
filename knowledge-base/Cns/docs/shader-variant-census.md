# 着色器变体普查

[English](../../en/docs/shader-variant-census.md) | 简体中文

引擎按标志生成着色器。World3D 为每组 `ShaderFeatures3D` 标志拼出一个 WGSL 模块，为每组宏定义拼出一个 GLSL 程序；共享 2D Host 则在采样、多页、纯色、解析、特效和图层等源码之间选择。没有测试绘制到的变体，照样可能被设备拒绝。共享 2D 的扩散着色器曾把一个值命名为 `from`，而它是 WGSL 的保留字；只有真机发现了这个问题：Dawn 在 `createShaderModule` 时拒绝了该模块（[硬件结果](shared-2d-hardware-results.md)）。World3D 的浏览器对比只编译它的七个场景恰好绘制到的变体。

两项检查覆盖引擎能够生成的变体：

- **无头 WGSL 检查**在普通测试套件中运行，因此保留字在任何设备见到之前就会被持续集成拒绝。
- **浏览器普查**在 Edge 中把枚举出的每个变体分别在 WebGPU 和 WebGL2 上编译一遍。

两者读取的是同一份枚举，由引擎自身的生成器得出。

## 无头检查

`tools/shader-variants/wgsl-lint.mjs` 对 WGSL 做词法切分，并拒绝以下情况：

- 模块中任何位置出现保留字；
- 用关键字给值、函数、结构体、成员或参数命名；
- 名称为 `_` 或以 `__` 开头；
- 同一作用域内重复声明同一名称，或同一结构体内重复命名成员；
- 两个模块资源使用相同的 `@group` 和 `@binding`；
- 两个成员或参数使用相同的 `@location` 或 `@builtin`；
- 括号或注释不配对。

工具内的 26 个关键字和 146 个保留字抄自 [WGSL 规范](https://www.w3.org/TR/WGSL/#reserved-words)第 16.1 和 16.2 节（W3C 候选推荐草案，2026 年 11 月 28 日）。它不是编译器：通过检查的模块仍须在设备上编译通过。

`tests/rendering/shader-variant-lint.test.mjs` 检查每个枚举出的 WGSL 模块。该测试还把 `sampleOrigin` 改回 `from`，复原历史上的扩散着色器，并要求检查拒绝它。它还检查普查枚举出的每条 World3D 材质管线最多读取 8 个顶点缓冲区和 16 个属性（WebGPU 的默认限制），并且顶点阶段的每个输入都恰好提供一次。整个测试约一秒。

## 枚举哪些变体

变体由 `tools/shader-variants/variants.mjs` 枚举，该模块不导入任何东西。`tools/shader-variants/sources.mjs` 从构建后的引擎加载生成器，它是唯一导入这些生成器的模块（见 `AGENTS.zh-CN.md` 的着色器变体普查一节）。

**World3D 材质，WGSL。**标志空间共 50 个因子：着色方式（六个取值）；通道（五种颜色通道和两种深度通道，由它决定 `depthOnly`、`linearOutput`，以及镂空材质在多重采样通道中的 `alphaToCoverage`）；`ShaderFeatures3D` 的 45 个标志；顶点钩子；法线钩子；以及片元钩子（无、普通、带丢弃三种）。

**World3D 材质，GLSL。**标志空间共 49 个因子：着色方式、透明模式、渲染器的 28 个变体位、`buildMaterialDefinesWebGL23D` 读取的 15 个材质属性，同样的三种钩子，以及钩子是否读取物体空间。每一行都构造成真实的 `Material3D`，再由引擎自己的 `buildMaterialDefinesWebGL23D` 和 `buildMaterialShader3D` 生成程序。

两个空间的完整笛卡尔积都大得无法穷举。每个空间都有一组约束子句，即渲染器设置各标志的条件，取自 `WebGPURenderer3D.features()` 和 `WebGL2Renderer3D.meshProgramVariant()`。例如，切线需要法线贴图，法线贴图需要有光照的颜色通道和纹理坐标。有两条子句来自文档约定而非代码：

- 地表混合材质不设置 map、emissive、occlusion、metallic-roughness 和 light map 这几个槽位（`Material3D.splat`）。
- GPU 粒子绘制自己的四边形，并带实例颜色（`GpuParticles3D`）。

一个小型可满足性搜索找出满足全部子句的行。每个空间的覆盖设计包括三部分：

- **单值**：每个因子的每个取值，取包含它的最小一行；
- **成对**：用贪心法逐行补充，直到任一合法行能包含的每一对取值，都有某个选中的行包含；
- **极大**：对每种着色方式，取若干打开所有能打开的标志的行，每行按两种顺序各构造一次。WGSL 从两种颜色通道、一种渲染目标通道和一种深度通道出发；GLSL 从颜色通道中的镂空材质和混合材质，以及深度通道中的镂空材质出发。

成对覆盖是完整的：WGSL 的 5,761 对和 GLSL 的 5,227 对取值全部被覆盖。设计不覆盖所有三元组合。生成相同源码的行只编译一次。

**引擎的钩子材质。**它们是引擎用着色器钩子制作的材质：水面、体积雾、七种程序化表面（分别铺设在世界空间和物体空间）和果冻。每种都作为普通绘制、丰富绘制和深度通道编译；在 WGSL 上，只有钩子会在深度通道中运行时才编译深度通道。普查往覆盖设计中放入自己的测试钩子。这些钩子只读取钩子约定提供的内容，带丢弃的那个会在深度通道中运行。

**其余着色器全部编译。**World3D 后处理通道分别在有、无自定义钩子时编译，包括大气钩子。天空盒、mipmap 和深度解析着色器按引擎的构建方式编译。共享 2D 源码覆盖每种类型、混合、色彩空间和重复选项，并包括两个 Host 的解析、特效和保留图层。2D 管线描述直接截取自引擎自己的管线函数。

## 运行普查

普查是浏览器门禁中的 `shader-variants` 套件，所用工具版本和 Edge 见[上手指南](getting-started.md#贡献元数据与浏览器检查)：

```text
node tools/build.mjs
node tools/browser-verify.mjs --suite shader-variants --playwright <installed-playwright-module> --output <new-directory>
```

也可以直接运行收集器 `tools/verify-shader-variants.mjs`，参数为 `--playwright`、`--output` 和 `--channel msedge`。它以有界面方式、默认参数启动 Edge，只提供自己的页面、页面脚本和枚举出的源码。在首次结果所用的计算机上，一次运行约 15 秒。

在 WebGPU 上，每个模块在验证错误作用域内经过 `createShaderModule`，并经过 `getCompilationInfo`。每个模块的渲染管线用 `createRenderPipelineAsync` 创建，使用渲染器给它的绑定组布局、顶点缓冲区、格式、采样数和 alpha to coverage。在 WebGL2 上，每个程序先编译、链接，再向一个小渲染目标绘制一次；绘制时 uniform block 填零，每个采样器绑定相应类型的纹理。ANGLE 的 Direct3D 11 后端有些像素着色器要到绘制时才编译，只做链接会漏掉它们。

## 阅读报告

输出目录包含三个文件：

- `report.json`：状态，Node、Playwright 和 Edge 的版本，适配器与渲染器，覆盖设计的覆盖情况，各后端的计数，以及每个失败变体的标志和浏览器给出的原始错误文本。
- `variants.json`：每个变体的标志、源码哈希和结果。
- `lint.json`：每个 WGSL 模块的检查结果。

失败变体的源码写入 `failures/`。编译器警告随各变体一起保留，不会使变体失败。只有满足以下条件，套件才通过：每个变体都编译通过，检查没有发现问题，两个设计都覆盖了全部合法的取值对，适配器不是回退适配器，并且运行期间输入未变。

失败只有两种含义：

- **可达变体失败。**这是引擎缺陷，绝不能成为删除该变体的理由。
- **某条子句纳入了渲染器从不生成的行。**应修正该子句，并附上说明这一点的代码或约定。

## 首次结果，2026-12-10

普查在 Windows 11 上运行，环境为 Edge 158.0.4370.61、Playwright 1.65.2 和 Node 26.7.0。WebGPU 运行在 NVIDIA Blackwell 适配器上；WebGL2 运行在 ANGLE Direct3D 11 上，显卡为 NVIDIA GeForce RTX 5090 Laptop GPU。[本次运行的记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/shader-variant-census-20261210.json)列出了每个失败变体的标志和错误文本。

- WebGL2：全部 142 个程序都编译、链接并绘制成功。部分程序有警告但没有错误：ANGLE 提示向量的动态索引是模拟实现的；Direct3D 编译器警告循环次数不定的循环中使用了梯度指令（X3595，World3D 材质），以及可能未初始化的变量（X4000，共享 2D 采样程序）。
- 检查在 163 个 WGSL 模块中没有发现问题，Dawn 也没有对其中任何一个给出消息。
- WebGPU：163 个模块中 133 个通过，30 个失败，共涉及 254 条管线。30 个失败出自同一原因。

**WebGPU 上的蒙皮实例绘制。**绑定了骨架的 `InstancedMesh3D` 除实例矩阵外，还要读取关节和权重。如果它的几何体还带切线、顶点颜色或第二套纹理坐标，网格又设置了实例颜色，它的管线就需要 9 或 10 个顶点缓冲区。WebGPU 只允许 8 个，因此 Dawn 拒绝该管线：“Vertex buffer count (9) exceeds the maximum number of vertex buffers (8).” 随后，用这条管线绘制的命令缓冲区无效，整帧都会丢失。

通过公开 API 构造同样的场景可以复现：场景是一个带切线和顶点颜色的蒙皮圆柱，由调用了 `setColorAt` 和 `bind` 的 `InstancedMesh3D` 绘制。WebGPU 报告管线和命令缓冲区无效，WebGL2 则正常绘制。烘焙人群（`SkinnedInstancedMesh3D`）已经为这个上限放弃了切线、顶点颜色和第二套纹理坐标；普通的蒙皮实例化还没有这样做。

修复需要先做设计决定：这种绘制放弃哪些输入，或者如何打包它们。因此这里只记录问题，不在普查改动中修复。普查保留这些变体，在渲染器处理好之前会一直失败。

首次运行还修正了两条子句，它们纳入过引擎并不生成的行。一条是在混合层所占槽位上又设置了贴图的地表混合材质，它超出了 WebGL2 的 16 个片元采样器。另一条是不带实例颜色的 GPU 粒子，而生成的 WGSL 会读取实例颜色。

## 顶点缓冲区，2026-12-10

WebGPU 渲染器现在每次绘制最多绑定四个顶点缓冲区：位置、交错的表面流、蒙皮流和交错的实例流（见 [WebGPU 顶点缓冲区](world3d.md#webgpu-顶点缓冲区)）。普查中照搬渲染器顶点布局的部分随之更新，子句不变。普查为每个变体选用绘制可能遇到的最完整记录：几何体带全部表面属性；凡是通道可能遇到实例颜色，实例也带颜色。

在首次结果所用的同一台计算机、浏览器和工具上，163 个 WGSL 模块及其 254 条管线全部编译通过，其中包括之前失败的 30 个。142 个 GLSL 程序全部编译、链接并完成绘制，检查也没有发现问题。[本次运行的记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/webgpu-vertex-streams-20261210.json)还包含同一构建的后端对比和共享 WebGPU 套件结果，以及首次结果中那个公开 API 场景：WebGPU 现在绘制它时不再报错，画面与 WebGL2 一致。

## 物体空间的钩子，2026-12-22

用 `objectSpace: true` 创建的着色器，其片元钩子和法线钩子可以读取几何体自己的坐标（见[自定义材质](world3d.md#风格化与自定义材质)）。两个空间各为它增加一个因子和一条子句：只有片元钩子或法线钩子运行时，渲染器才会设置它。其他变体的源码都没有变化。

普查在 Windows 11 上运行，环境为 Edge 159.0.4402.72、Playwright 1.65.0 和 Node 26.7.0，使用 NVIDIA Blackwell 适配器，以及 NVIDIA GeForce RTX 5090 Laptop GPU 上的 ANGLE Direct3D 11。178 个 WGSL 模块及其 268 条管线全部编译通过，其中 56 个模块使用物体空间。156 个 GLSL 程序全部编译、链接并完成绘制，其中 44 个使用物体空间。检查没有发现问题。[本次运行的记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/object-space-surfaces-20261222.json)还包含同一构建的两个渲染器对比和两个共享套件的结果。

## 部分镜像的绘制与渲染目标，2026-12-22

一次绘制中只有部分实例或骨骼镜像了单面表面时，由两个新标志舍去其中一面。WGSL 另有五个标志，说明材质的哪些槽位放着渲染目标，基础贴图的那个标志原来就有。按约束子句，前两个标志只出现在阴影贴图以外、单面的实例化或蒙皮绘制中；其余标志只在绘制会读取对应槽位时出现。

普查在 Windows 11 上运行，环境为 Edge 159.0.4402.72、Playwright 1.63.0 和 Node 26.7.0，与上一次运行使用同一台计算机。199 个 WGSL 模块及其 287 条管线全部编译通过，164 个 GLSL 程序全部编译、链接并完成绘制，检查没有发现问题。

## 普查不覆盖的内容

- `WebGL2Renderer3D` 私有的两个 GLSL 程序（场景深度复制和编码呈现）没有导出，普查读取不到。
- 有些管线与已实际创建的管线只在不影响着色器的状态上不同：线和点拓扑、加法和乘法混合、多边形偏移以及镜像绕序。
- 覆盖设计覆盖了全部合法的取值对，但不是全部组合。普查和引擎之外的钩子由应用自行测试。
- 普查证明的是一台机器、一个浏览器上的编译结果，不证明像素、性能、其他 GPU、Safari、Firefox 或手机。
