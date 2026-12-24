# 原生 2D 双色材质及 Screen 混合

[English](../../en/docs/rsdk-native-spine-tint.md) | 简体中文

共享游戏可以在必需能力中声明 `ui.spineTintScreen`。源码打包器声明项目帧版本 8、双色版本 2；实际 Android GLES3、HarmonyOS GLES3 及 iOS Metal 宿主必须同时通过两个独立版本探针。若 EGR8 含仿射裁剪，还需独立支持 `ui.affineClip`。旧宿主在变更资源页世代前拒绝不支持的包。中性帧依然采用 EGR2–7，既有调用不需要启用新能力。

## 契约

以共享帧捕获为准。EGR8 支持 Spine 适配器已有的 Normal、Additive、Multiply、Screen 四种按绘制顺序的混合策略。网格的顶点亮色 RGBA 与可选暗色 RGB 以有限的 [0,1] 线性系数复制；每个绘制还可加非中性的材质亮色 RGBA 和暗色 RGB。两个双色阶段使用规范化线性预乘纹理采样，保留 Web 共享色彩公式。Screen 对 RGB 采用一减源色，对 Alpha 仍采用正常 source-over。不会额外改变色彩空间、附件的绘制顺序或纹理租约。

沿用 360,472 字节单包上限。EGR8 前缀为 EGR7 不可变仿射裁剪表（无裁剪时为八字节空表）。512、1024、2048 分别表示 Screen、顶点暗色与材质双色；后两者只在实际使用时增加每个网格顶点 12 字节、每个绘制 28 字节。4096 表示从效果组里擦除：组在该处已有的颜色和不透明度，只留下这个绘制没有盖住的部分，自身不添加颜色。它需要双色版本 2；脚本侧读作 `groupErase`，在游戏能力里名为 `ui.groupErase`。生成方只对这样的宿主写入，并且只写在组的边界之内；在组外出现，或者与另一种混合同时出现，解码时拒绝。经 float32 舍入为中性的系数不产生扩展。拒绝非法、冲突及冗余字段。E3DB 可组合透明 EGR8 HUD，旧 3D 配置不变。Android 独立回放在记录前验证新增字段与资源页引用。

借用的解码附表仅在存在顶点暗色时提供连续暗色数据，并提供逐绘制的材质系数；解码、资源页变更或退役时失效。GLES 使用可选数据流和惰性编译变体；Metal 使用匹配的独立管线和紧凑 RGB 数据。继续复用原遮罩、裁剪、映射图集及离屏效果组。

## 验证及边界

Windows 实体 RTX 5090 Laptop GPU 在 ANGLE D3D11 GLES3 路径渲染九种场景：旧中性帧、纯 Screen、材质双色、顶点双色、组合双色、离屏效果、映射图集加仿射裁剪、透明 World3D HUD，以及由第一方程序化数值数据生成的真实双页加权 Spine 显示。36 个独立像素探针最大差为一个 8 位通道级；九次全新上下文恢复与九次同渲染器场景切换逐字节一致。七个损坏包均被拒绝。[Windows 原生 GPU 证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-spine-tint-gles-20261130.json)。未使用商业美术素材。这不代表实体 iPhone／HarmonyOS、真人输入、性能目标、所有 Spine Editor 导出方式或任意自定义混合的验收。Apple Metal 夹具由独立的有硬件条件 CI 验证。

在已构建、具备声明依赖的工程中可生成像素夹具并复跑：

```sh
node --input-type=module -e "import {writeSpineTintFixtures} from './runtime-sdk/scene/project-spine-tint-fixtures.mjs'; await writeSpineTintFixtures(process.argv[1]);" <existing-output-dir>
node --test runtime-sdk/scene/project-spine-tint.test.mjs runtime-sdk/project/shared-game.test.mjs
```

## Android 实体设备及 HarmonyOS 构建

实体 Galaxy Z Fold7（SM-F966U1，Android 17，裁剪 V8／GLES3 已签名 Release APK）绘制九种场景加四次精确的上下文恢复，52 个独立像素探针最大通道误差 1/255。最终场景使用真实程序化双页加权 Spine 显示；最终采样时两张资源页仍驻留。本轮观测到八次同槽替换及五次显式释放，四次设备检查均确认亮屏解锁。私有 v3 启动器漏执行安装；第一次 v4 运行的生命周期断言只计释放，没有计同槽替换。保留两次失败。最终复跑使用完全相同的 v4 渲染器和 APK，仅纠正测试断言。[可审计的真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-spine-tint-fold7-20261130.json)。

另行商用 DevEco ARM64 Release HAP 已完成无签名构建，3,847,967 字节（SHA-256 `610c75ef4bf3e645926d407307be7e35067ed5622a3dafc01a0578358fcde0cd`）。未建立签名安装或鸿蒙实体渲染通过的结论。Android 注入触控并非真人操作；不代表实体 iOS、完整 Spine Editor 语料或性能验收。
