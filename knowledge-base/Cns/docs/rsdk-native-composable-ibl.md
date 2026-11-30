# RSDK 可组合原生图像环境光照

[English](../../en/docs/rsdk-native-composable-ibl.md) | 简体中文

RSDK v13 在可组合原生帧中支持白鹭 World3D 已有的 CubeTexture3D 环境光照。它是可选新增能力，不是另一套场景渲染器，也不代表 R4 全部验收。原生工程可沿用 Web 场景与材质参数，并使用有界 CPU 像素资源。

```js
const cube = new CubeTexture3D(faces, {colorSpace:'srgb', mipmaps:true});
scene.environment = cube;
scene.environmentIntensity = 0.8;
material.environmentIntensity = 1.2;
const world = createPortableWorld3D(() => ({scene, camera}), {
  composableWorld3D:true, composableIbl:true,
  residentGeometry:true, streamGeometry:true
});
```

清单可与普通可组合 World3D 一起声明 world3d.composableIbl；宿主只在实际原生合成器探测到版本 13 或以上时开放。原生页注册器按 +X,-X,+Y,-Y,+Z,-Z 保留六张作者提供的直通 RGBA8 面；底层创建真实 GPU 立方体纹理，而不是替代半球光。面边长须一致且为 1–1024 的二次幂，声明颜色或线性数据视图、clamp 采样、最近邻/线性过滤及是否需要 mip。缺失、压缩面、已释放所有者、不支持的采样器和超出 0–16 的强度均明确拒绝，不静默降级。

IBL1 在 WFX 序号 13，采用 60 字节小端头部及每条最终 World3D 绘制一个八字节记录。同一时刻的恢复保留原描述和页身份。原生采样复用白鹭 Web Standard 公式：漫反射由法线选取最大 mip，镜面反射由粗糙度选择 mip，并使用原有解析 split-sum 环境 BRDF。环境遮蔽及场景/材质强度影响两种间接光，Unlit 不变。声明平面反射贴图即使当前强度为零也会排除环境镜面反射。直射灯光、阴影政策和 HUD 不变。

GLES3 用有界同格式 GPU blit 复制各面；Metal 使用真实立方体纹理、切片 blit 和 mip 生成。派生立方体与作者面页统一纳入各平台既有纹理载荷计数。面替换、释放均独立于脚本 ID 使立方体缓存失效；设备恢复从当前不可变快照重建，无 GPU 同步读取。派生分配有界，退休与提交及源所有者绑定。

自制分析场景覆盖六个不同方向、sRGB/线性色彩空间、场景和材质强度、金属反射、实例绘制、反射排除、Unlit、mip 平均值及非对称面行方向。在 Windows RTX 5090 Laptop 的 ANGLE D3D11 GLES3 上，8 个状态共 48 个解析像素探针最大 RGB 差 1，3 次新建上下文像素完全一致。缺失与错误角色面拒绝；脚本立方体身份不变但替换对应页时旧 GPU 立方体失效。无 mip/有 mip 的逻辑立方体载荷为 384/504 字节，最终退休使几何和纹理载荷归零。这不是 Web/原生成对性能、驱动显存、原游戏一致性或长时功耗证据。[硬件证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-ibl-20261130.json)。

本次暂不包含立方体天空盒、压缩/HDR 浮点源、运行时光照探针、任意浏览器着色器、级联/点光阴影或三平台完整实体手机验收。Metal 托管硬件/模拟器及鸿蒙构建/手机结论独立记录，不从源码声明推断实机表现。

### Android 真机与事务验证

实体 Fold7（Android 17、裁剪嵌入式 V8 + 原生 GLES3、签名 Release 独立测试 APK）执行同样八状态场景。54 个分析像素样本（含恢复状态）最大 RGB 差为 1；后台返回并重建原生上下文代际 2 时，1502 × 1001 表面全像素指纹与原状态一致。首帧几何传输 1,872 字节，只在设备重建时再传；面字节、材质强度、色彩角色和 mip 选择变化均无几何重传。关闭环境光后六个驻留面页全部释放。验收结束退出测试应用并恢复原前台。

首次真机运行暴露 Android Java WFX 表尚未识别 IBL1，在 GPU 提交前拒绝并释放六个已上传面；Java 检查新增 IBL1 验证、旧于 v13 的二进制拒绝及各面的颜色/数据视图访问。中间一次夹具错用了仅初始页快照，修正为既有动态 currentPages 合同，并复用同一最终 AAR 重跑。两次失败均保留在证据中。RTX 真正注入 4096² 目标拒绝后，新候选立方体释放且已接受的旧立方体与画面保持，Metal 已补对应的保护门禁验收待 Apple CI。商用 HarmonyOS ARM64 Release HAP（3,564,020 字节）未签名构建通过，未经实体安装。集中回归 Node 294 项通过/6 项可选跳过，Rust 114 项通过，JVM 帧协议与回放回归通过。
