# 白鹭 Runtime SDK 构建工具

[English](README.md)

使用已在 PATH 中配置的 Node 26.7.0 与 Python 3。此轻量工具依赖同一仓库、相同版本的 SDK 源码包，不自动安装编译器、下载工具链、签名或执行应用构建。

```sh
npx --no-install egret-rsdk list
npx --no-install egret-rsdk verify android
npx --no-install egret-rsdk extract android ./android-kit
```

可选 `android`、`ios` 或 `harmonyos`，解压目标必须是新目录。工具通过 SDK 包版本、完整源码提交、压缩包 SHA-256 和构建包清单核验每个文件。实际构建请依据解压目录内 `knowledge-base/Cns/docs/rsdk-developer-preview.md` 中的各平台构建脚本和工具链说明。
