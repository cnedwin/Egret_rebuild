# 验证证据

[English](README.md)

本目录存放现在写入的机器证据：由人或代理运行一次、记录一次的检查所留下的 JSON 记录、截图和回执。解释这些证据的阅读文档放在 [knowledge-base/en](../knowledge-base/en/README.md) 和 [knowledge-base/Cns](../knowledge-base/Cns/README.md)。

| 位置 | 内容 |
|---|---|
| `devices/` | 真机、浏览器和桌面硬件上的运行记录：iPhone、Android、Fold7、macOS Safari、Windows 以及笔记本 GPU。 |
| `releases/` | 发布与发行审计、导出清单和早期版本的历史记录，其中包括一份封存的源码快照。 |
| 其余文件和文件夹 | 功能验证记录，例如 headless、段落、Spine 内容和图集页。 |
| `relocations.json` | 从 `docs/` 搬来或在本目录内调整位置的每个文件，及其原路径和身份。 |

证据保持原字节。记录写入后，之后的运行写新记录，不修改旧记录。旧记录里写的路径可能指向文件后来离开的位置，`relocations.json` 给出它的新位置。

**其他位置**
- `knowledge-base/evidence/` 是早期证据的封存档案，仓库的元数据检查拒绝在那里新增或修改文件。
- 组件自己的脚本每次运行都会重写的结果，留在组件旁边，例如 `runtime-sdk/measurements/` 和各示例的 `verification-summary.json`。
- 顶层 `docs/` 目录已停用，仓库卫生检查会拒绝在那里新增文件。
