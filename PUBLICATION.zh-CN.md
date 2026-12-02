# 发布指南

[English](PUBLICATION.md) | 简体中文

公开仓库为 [cnedwin/Egret_rebuild](https://github.com/cnedwin/Egret_rebuild)，`main` 是集成分支。2026 年 11 月 30 日的实现状态审阅基线为 [d0b183fa](https://github.com/cnedwin/Egret_rebuild/tree/d0b183fa12103e6d9213e7a0474f51a82f2cb9e3)。同日稍后 [7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4)与 [RSDK 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1)已从 [#642](https://github.com/cnedwin/Egret_rebuild/pull/642)在 GitHub 发布；注册表渠道独立核验。其后独立版本 [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) 从 [源码提交 `71c28af3`](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) 发行。于 2026年12月1日（UTC）无认证空工程按包名安装，核验公共 npm `@egret/rsdk` 和 `@egret/rsdk-build-tools` 的 `latest=1.0.2`，三个套件均完成校验、解包及源码校验；GitHub Packages 对应包亦通过官方空工程安装验证。 其后 [白鹭引擎 7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5) 从 [源码提交 `53938274`](https://github.com/cnedwin/Egret_rebuild/commit/539382742202f4dabbf30e9400e1a7e5d63469eb) 发行，17 项正式发行附件均已验证。于 2026年12月1日（UTC）无认证空工程按包名安装，七个公共 npm 包均核验 `latest=7.0.5`，实际导入和 Sprite 冒烟检查通过，四个已安装浏览器脚本与发行文件一致；原有五个 `next` 标签及所有历史版本保持不变。`@cnedwin/egret-browser@7.0.5` 通过 GitHub Packages 官方空工程安装验证。2026 年 12 月 2 日（UTC），[白鹭引擎 7.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.6)、独立版本 [RSDK 1.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.3) 与 [Egret Migrate 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.1) 从 [源码提交 `dc9bbc03`](https://github.com/cnedwin/Egret_rebuild/commit/dc9bbc039115f377434a94340444ec12519c7f12)（[#672](https://github.com/cnedwin/Egret_rebuild/pull/672)）正式发行，随后全量升级的 [Egret Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.2) 从 [源码提交 `9379ddcf`](https://github.com/cnedwin/Egret_rebuild/commit/9379ddcfbb54a6c8b7335bb48af120e3ff6fe2ae)（[#674](https://github.com/cnedwin/Egret_rebuild/pull/674)）正式发行，GitHub Releases 上全部 17 项引擎附件、10 项 RSDK 附件与 5 项 Egret Migrate 1.0.2 附件均完成核验，GitHub Packages 全部四个对应包（`@cnedwin/egret-browser@7.0.6`、`@cnedwin/egret-rsdk@1.0.3`、`@cnedwin/egret-rsdk-build-tools@1.0.3` 与 `@cnedwin/egret-migrate@1.0.2`）均通过官方空工程安装验证；配套的 10 个公共 npm 归档（`@egret/*@7.0.6`、`@egret/rsdk*@1.0.3`、`@egret/migrate@1.0.2`）已完成发行清单摘要核对并待维护者登录发布。 工作区包仍为 private 0.0.0，Host 协议 1.0。[能力总览](knowledge-base/Cns/docs/core-progress.md)和[更新日志](knowledge-base/Cns/CHANGELOG.md)记录源码交付，[发行归档](knowledge-base/Cns/docs/release-archives.md)标识实际发布的包。源码集成、干净消费者分发、原生真机验收与正式产品发布分别验收。

## 准备贡献

1. 说明问题、行为、受影响的契约及验证方式，遵循[贡献指南](CONTRIBUTING.zh-CN.md)和[仓库协作规范](AGENTS.zh-CN.md)。
2. 补齐两种语言的阅读文档、来源鸣谢与关键英文代码注释，在文字定稿后更新当前文件身份。
3. 编辑阶段采用受影响本地反馈，提交评审前运行正常已提交推送 hook。合并前最终候选须通过完整集成门禁、独立源码／结果／双语评审及 AGENTS 规定的相关真实浏览器检查。按准确输入比对复用未变证据，记录环境与开放限制。
4. 按仓库贡献权限推送经过审阅的分支并建立 PR。核对远端提交，经授权合并后再核对 main 的内容。

本地启用钩子：git config --local core.hooksPath .githooks。按正常检查流程修复失败。

## 公开范围与来源

第一方代码和文档采用 [Apache-2.0](LICENSE)。第三方版权、许可证、通知和资产署名随相应材料保留。[来源记录](source-origin.json)说明第一方实现、依赖、研究与 AI 辅助的实际作用。

公开可维护的源码、示例、规格及可复现的技术说明。凭据、私有配置、未获授权的旧工程、依赖／构建缓存和未经整理的内部交流不进入仓库。原始证据、封存源码及法律原件保持其身份。

## 验收范围

[能力与进展总览](knowledge-base/Cns/docs/core-progress.md)说明已实现与已验证的范围。完整 Spine、生产宿主、目标设备性能、创作工具及旧工程迁移分别按其计划验收。[变更记录](knowledge-base/Cns/CHANGELOG.md)与仓库历史记录实际交付；本地检查不能替代远端 CI 或正式发布结果。
