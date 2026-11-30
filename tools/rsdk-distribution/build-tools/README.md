# Egret Runtime SDK build tools

[简体中文](README.zh-CN.md)

Use Node 26.7.0 and Python 3 on PATH. This small tool depends on the matching source SDK version in the same registry. It does not install compilers, download toolchains, sign apps or run builds automatically.

```sh
npx --no-install egret-rsdk list
npx --no-install egret-rsdk verify android
npx --no-install egret-rsdk extract android ./android-kit
```

Choose `android`, `ios` or `harmonyos`. The destination must be new. The tool checks the package version, full source commit, archive SHA-256 and every extracted file against the immutable kit manifest. Follow `knowledge-base/en/docs/rsdk-developer-preview.md` in the extracted directory to use its actual platform build scripts.
