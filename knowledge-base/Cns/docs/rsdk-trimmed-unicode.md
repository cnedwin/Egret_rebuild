# Android 裁剪 V8 的 Unicode 正则预处理

[English](../../en/docs/rsdk-trimmed-unicode.md) | 简体中文

Android 裁剪 V8 配置有意省略 ICU。在 Galaxy Z Fold7 上，原版哪吒集市和桃溪检查面板的验收包都在首个游戏帧之前失败：含 `\p{Script=Han}` 的汉字断词正则字面量被拒绝，错误为 “Invalid property name in character class”。这两次失败不能证明 UI 行为。修复应位于应用构建环节，而非游戏源码、渲染运行时或扩大 V8 二进制。

## 构建契约

普通 Android 导出器在选用裁剪 V8 时检查打包后的 `game.js`，通过 Acorn 找到真正的 Unicode 正则字面量，再由 regexpu-core 将属性转义降级为兼容的显式字符范围。在固定 Unicode 数据表下保留匹配行为，包括辅助平面字符、否定属性及已支持的 Unicode 集合。生成字面量的 `.source` 文本自然会变化，转换 Unicode 集合时可观察的 `.flags` 可能由 `v` 改为 `u`；开发者原始源码不变。不据此推断其他 Unicode 数据表版本及属性的差异。普通反斜杠转义、字符串、注释、非 Unicode 正则及动态 `RegExp` 构造不作改写。

输入脚本在解析前、预处理结果在生成后均限制为 16 MiB UTF-8。无需在 APK 中新增运行时依赖、上传 ICU 数据、全局正则垫片或代码模块。标准 V8 和 WebView 不受此构建步骤影响。独立交付的经典脚本和运行时动态构造的正则不在此次转换范围内；出现不支持的行为时，应迁移相应源码或明确选择合适的标准宿主。

## 来源与离线交付

[Acorn](https://github.com/acornjs/acorn) 8.19.0（MIT）及 [regexpu-core](https://github.com/mathiasbynens/regexpu-core) 6.5.3（MIT）是未经修改的外部构建工具，工作区清单与 PNPM 锁文件均固定版本。离线接收方工具包复制实际安装的依赖闭包，保留原始包清单、许可证及 Unicode 数据文件。以下为本轮独立离线验证使用的确切安装版本；后续构建以固定锁文件和实际解析的受准入普通文件为准。

| 软件包 | 版本 | 声明许可证 |
| --- | --- | --- |
| acorn | 8.19.0 | MIT |
| regexpu-core | 6.5.3 | MIT |
| jsesc | 3.1.0 | MIT |
| regenerate | 1.5.0 | MIT |
| regenerate-unicode-properties | 10.3.0 | MIT |
| regjsgen | 0.8.0 | MIT |
| regjsparser | 0.13.4 | BSD-2-Clause |
| unicode-canonical-property-names-ecmascript | 2.0.1 | MIT |
| unicode-match-property-ecmascript | 2.0.0 | MIT |
| unicode-match-property-value-ecmascript | 2.2.1 | MIT |
| unicode-property-aliases-ecmascript | 2.2.0 | MIT |

[Android 构建工具包](android-migration-build-kit.md) 从各声明方的实际安装解析对应软件包，不复制 PNPM 缓存、不遍历无关的符号文件入口，也不将不兼容的重复包身份合并为平铺目录。Android RSDK 源码套件包含预处理及接收方工具包生成工具、两份指南和固定依赖清单与锁文件；接收方先正常安装依赖，再独立制作新的离线工具包。接收方使用已经生成的离线工具包时，无需安装 npm 依赖或联网即可导出。

## 验证

在已安装固定依赖版本的引擎工程内执行。为 EGRET_PLAYER_ESBUILD 设置已安装的 esbuild 0.28.2 模块目录，以执行真实导出器用例：

```sh
node --test runtime-sdk/project/trimmed-unicode-regex.test.mjs runtime-sdk/android/player/build-kit-dependencies.test.mjs runtime-sdk/android/player/export-project.test.mjs
```

独立验证同时生成含可选旧版及 Spine 路径的客户式构建工具包，完整校验哈希清单，再从脱离源码工程的目录使用工具包自己的导出器和 esbuild。生成包中的三个正则字面量均不再包含属性语法；实际执行正确识别汉字、扩展汉字、混合文字与否定匹配，并拒绝 ASCII 作为汉字。[离线构建证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/releases/rsdk-trimmed-unicode-offline-20261130.json)。

以上是构建工具及脱离工程后的语义验证。原版哪吒与桃溪的真机失败保留为历史证据。之后重新签名构建的 APK 在实体 Fold7 上独立通过首帧及有界 UI 路线：哪吒 15 状态、桃溪五状态，原来源模块哈希未变且生成包无剩余 Unicode 属性正则字面量。参见[独立真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-ui-fold7-20261130.json)。不据此推断更广泛的 Unicode 运行时或平台兼容性。
