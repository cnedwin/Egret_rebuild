# 从素材到动画

[English](README.md) | 简体中文

> **已改用共享 Host。** 本示例默认用共享 WebGPU Host 绘制，加上 `?backend=webgl2` 时用共享 WebGL2 Host。此前使用的 Canvas Host 已移除；下文提到的验证命令为它编写，不再适用。下文关于 Canvas Host、选择 Canvas 以及已记录的 Canvas 检查的说明，描述的是早先的版本。

本示例使用原创 Apache-2.0 合成素材，构建红绿两帧图集及独立蓝色图像。元数据使用固定 Aseprite 1.3.18.6 格式配置，不构成真实导出器验证。

完成仓库标准依赖安装及构建后，在仓库根目录使用固定 Node 26.7.0 执行：

```text
node tools/content/author-example.mjs
```

每次运行会创建新的 `work/content-build-example/run-*` 目录并打印位置，保留旧运行。该目录包含源快照、四资源配方、新候选快照 `candidate.json`、实际构建回执 `receipt.json` 及浏览器配置 `browser-config.json`。缓存及输出保存在忽略的工作目录中。

可使用已安装的 Playwright（1.62.1 或更新的 1.x 版本）、Microsoft Edge 和现有有限采集器复现浏览器检查：

```text
node tools/verify-content-build.mjs --playwright ABSOLUTE_PLAYWRIGHT_PACKAGE --output NEW_ABSOLUTE_DIRECTORY_OUTSIDE_REPOSITORY
```

采集器创建自己的运行目录，仅通过本地回环服务提供捕获的示例及声明依赖，记录完整画面像素和清理结果，结束后关闭页面及服务。标准示例服务目前不提供该生成内容示例；本检查不需要开放整个仓库目录。

生成配置同时固定 candidate.json 与清单的内容。页面先核对已提交候选快照的字节，再沿 e_generation 选择器检查目标、代次、资源引用和清单文件记录。仅加载该快照选中的清单，核对 SHA-256 与字节数后使用公共 contracts 接口接纳。本示例的有限校验器只针对该首次提交快照，并非通用项目解析器。公共 createManifestContentLoader 工厂复用原校验字节源和 PNG provider，读取四个主产物。归 Scope 管理的组完成依赖校验和装配后才 ready，再通过 getImage/getAtlas/getSequence 提供资源。页面不再注册自定义元数据加载器、解析产物 JSON 或手工构造图集／clip；显示、播放对象和显式时钟仍由应用管理。不使用手写运行时清单。初始红色方块在 0.125 秒时变绿，蓝色方块保持不变。

有限浏览器采集入口 `window.contentBuildExample` 提供 `ready`、`advance(seconds)`、`readSnapshot()`、`replace(configUrl)`、`cancelReplacement()` 和可重复调用的 `close()`。时间必须单调递增且不超过十秒。替换先准备独立准入的新代际，整组就绪后才切换；失败或取消记录在快照中并保留当前显示。夹具明确从新代际第一帧开始播放。关闭会立即取消未完成工作，先退出显示／播放，再清理数据组并等待 loader 关闭。快照包括实际 Canvas 像素、分开的字节源／provider 计数、诊断及释放证据。

现有采集器使用相同资源 ID、反转后的创作帧顺序构建第二代。有限 Canvas 时序覆盖正常播放、损坏字节、实际 HTTP 响应挂起后取消及迟到结算、失败／取消替换保留旧像素、成功替换和完整清理。早期快照与失败运行保留。该采集不验收 WebGPU/WebGL2、手机、物理内存或性能。源码和语法检查本身不代表浏览器通过，每次独立运行单独记录结果。参阅[运行时所有权契约](../../knowledge-base/Cns/docs/content-build-pipeline.md#在运行时加载构建产物)。

## 显式 CLI

```text
node tools/build-content.mjs --root ABSOLUTE_PROJECT_OWNER --project project.json --recipe recipe.json --cache ABSOLUTE_CACHE_DIRECTORY --output ABSOLUTE_OUTPUT_DIRECTORY --snapshot-out candidate.json --receipt receipt.json --selector e_generation --transaction t_build
```

九个参数都必须且只能出现一次。目录必须已存在；项目、配方、候选快照、回执使用规范的 owner 相对路径；输出文件必须是新文件。配置读取限制为 4 MiB 并严格校验 UTF-8；配方仅接受标准 JSON，拒绝重复键、注释、尾逗号及超过 32 层的嵌套。即使命中缓存也核对源文件内容固定值。

CLI 在本地内存 ProjectStore 中提交，并以独占写方式输出**新候选快照**。这**不是磁盘当前项目的原子替换**，也没有独立的 current 指针。构建已就绪但未接纳时，按实际状态保存回执、非零退出，且不导出已接纳快照。已有源快照及输出文件不被覆盖。

测试或采集器可使用唯一可选参数 `--parent ABSOLUTE_EXISTING_DIRECTORY` 指定已有父目录。生成配置以自身 URL 为基准，因此本地服务可显式挂载该运行目录。
