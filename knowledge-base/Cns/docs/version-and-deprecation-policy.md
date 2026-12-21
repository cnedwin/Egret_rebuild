# 公共 API 的版本与弃用

[English](../../en/docs/version-and-deprecation-policy.md) | 简体中文

从 7.2 起，`@egret/*` 各包的每次发布都遵守下面的规则；不按规则移除公共 API 的改动，在合并之前就会被拒绝。一个游戏只要能基于某个 7.x 版本构建，就能继续基于之后的 7.x 版本构建。一个名字只会在主版本中移除，而且此前它已经带着弃用标记、写明替代者，至少发布过一个次版本并经过六个月。

## 什么是公共 API

一次发布以同一个版本号向 npm 发布五个包：`@egret/contracts`、`@egret/runtime`、`@egret/engine`、`@egret/project` 和 `@egret/spine`。它们的公共 API 包括：

- 包的 `exports` 映射中的每个入口，例如 `@egret/engine` 或 `@egret/engine/web/pointer`；
- 每个入口导出的每个名字，以构建出的类型声明为准；
- 这些名字的每个公开成员和受保护成员：类的属性、方法和静态成员，接口、对象类型、枚举的成员，以及导出对象（例如一张限值表）的成员。子类能看到受保护成员，所以它们也算在内。

不属于公共 API 的有：包内私有的 `#` 导入，`dist/` 下没有任何入口指向的文件，私有成员（`private` 和 `#name`），以模块自己的 unique symbol 为键的成员（类型标记，使用方无法写出它的名字），以及只由语言标准库声明的成员，例如带标记的字符串上的 `String` 方法。浏览器单文件包 `@egret/2d` 和 `@egret/3d` 由引擎的入口构建，使用同一版本号，随引擎一起遵守这些规则。

## 7.x 中的语义化版本

| 发布 | 可以包含 | 不得包含 |
| --- | --- | --- |
| 修订版，7.x.Z | 修复。公共类型只能作为更正而改变，即让声明说出代码本来就在做的事。 | 新的入口、名字或成员；弃用；移除；其他任何类型变化 |
| 次版本，7.Y.0 | 修订版可以包含的一切；新的入口、名字和成员；新的可选参数和选项；弃用 | 移除及其他破坏性变更 |
| 主版本，8.0.0 | 移除及其他破坏性变更，每一项都在其弃用期满之后 | 弃用期未满的移除 |

破坏性变更是指：使用方代码在上一个版本上能编译、或能按文档运行，改动之后却不能了。例如移除一个入口、名字或成员；把一个值改为只有类型；增加必填参数或必填选项；收窄参数接受的范围或放宽结果可能的取值；改变文档写明的行为。工程、资源、桥接和工具格式各自保留独立的版本和兼容范围，见[公共 API 设计](公共API设计与命名规范.md)中的“兼容与版本”。

次版本只在一种情况下可以改变文档写明的行为：这个行为可能让游戏卡住，即某个调用永远不生效，或调用之间永远互相等待，而且只要保留这个行为就无法修正。这样的发布用一个选项保留原来的行为，它的变更日志条目写明这项变化和这个选项。

## 弃用

公共名字或成员通过声明上的 JSDoc `@deprecated` 标记来弃用。标记以第一次带着这条弃用发布的版本号开头，并用代码写出改用什么：

```ts
/**
 * @deprecated Since 7.2.0. Use `newName` of `@egret/engine/ui` instead.
 */
export function oldName(): void;
```

没有替代者时，标记要写明：`@deprecated Since 7.2.0. No replacement: <原因>.`。标记写在源码注释里，和其他源码注释一样用英文。

- 弃用在次版本中发布。
- 被弃用的名字或成员在移除之前保持可用，它的测试也保留。它的文档指向替代者。
- 两个条件同时满足后才可以移除：它已经带着弃用标记至少发布过一个次版本，并且距那次发布已满六个月。移除在下一个主版本中发布。
- `@egret/engine/web/input` 的 `createMouseInput` 和 `createBitmapButton` 在本规则之前就已弃用，它们的标记没有写版本号。它们的弃用期从 7.2.0 算起，这是遵守本规则的第一个版本。

## 在更新日志中公布弃用和移除

弃用或移除公共 API 的改动，在它的更新日志条目 `changes/<名称>.json` 里，与 `date`、`en`、`zh` 并列写出这些 API：

```json
{
  "date": "2026-12-10",
  "en": { "title": "…", "body": "…" },
  "zh": { "title": "…", "body": "…" },
  "deprecated": [
    {
      "entry": "@egret/engine/ui",
      "name": "OldControl.press",
      "since": "7.2.0",
      "replacement": { "entry": "@egret/engine/ui", "name": "OldControl.activate" }
    }
  ],
  "removed": [{ "entry": "@egret/engine", "name": "oldName", "since": "7.2.0" }]
}
```

- `entry` 是使用方导入它的入口。`name` 是导出的名字，或 `Name.member`，与检查输出的写法相同。一行就覆盖同一个声明：无论它被哪些入口再次导出、被哪些类继承。
- 弃用的 `since` 是标记里的版本号；移除的 `since` 是它被弃用时的版本号。
- 没有替代者时，`replacement` 为 `null`。
- 两个列表都可以省略。出现的列表至少包含一个 API，`node tools/changelog.mjs` 检查它的格式。

`node tools/changelog.mjs --fold` 把这些列表打印在该条目小节的末尾：英文更新日志的标题是 Deprecated / Removed，中文更新日志的标题是“弃用 / 移除”：

```text
### 弃用 / 移除

- 自 7.2.0 起弃用：`@egret/engine/ui` 的 `OldControl.press`。请改用 `@egret/engine/ui` 的 `OldControl.activate`。
- 已移除：`@egret/engine` 的 `oldName`（自 7.2.0 起弃用）。
```

在任一更新日志中搜索这个标题，就能列出每一次弃用和移除及其日期。

改变某个公共名称默认值的改动（省略它的代码因此表现不同），在第三个可选列表 `changed` 中列出该名称和改变它的版本：`"changed": [{ "entry": "@egret/engine/ui", "name": "UiScreenStackOptions.calls", "since": "7.3.0" }]`。折叠时它打印在“默认值变更”标题下，英文更新日志中为 Changed defaults。没有新名称的机制要在正文中说明行为，并按下文列出指南主题。

## 检查

`tools/check-api-compatibility.mjs` 比较工作区和某个基准提交的公共 API：

```text
node tools/check-api-compatibility.mjs [--base <commit>]
```

基准依次取 `--base`、`EGRET_METADATA_BASE`、`HEAD` 与 `origin/main` 的合并基点。CI 把 `EGRET_METADATA_BASE` 设为拉取请求的基准，合并之后设为此前的 `main`；`node tools/check-incremental.mjs` 把它设为自己选定的基准。

如果 `packages/` 下的内容和 `tsconfig.base.json` 都与基准相同，就没有可比较的内容，检查立即通过。否则它把基准的各个包写入一个临时目录，用已安装的编译器构建，再通过 TypeScript 7 的 API 向编译器询问基准和已构建的工作区中每个入口的导出及其公开成员和受保护成员。工作区读取的是构建出的类型声明，所以要先构建。检查拒绝以下情况：

| 拒绝 | 条件 |
| --- | --- |
| `not-deprecated` | 一个入口、名字或成员不见了，而基准既没有给它、也没有给它所属的名字加 `@deprecated` |
| `removal-unannounced` | 一个已弃用的名字或成员不见了，但没有任何待合入的更新日志条目在 `removed` 中列出它 |
| `removal-version` | 该条公布的 `since` 与基准中标记的版本号不同 |
| `deprecation-tag` | 新的 `@deprecated` 标记不以 `Since X.Y.Z` 开头，或者既没有用代码写出替代者，也没有写 "No replacement" |
| `deprecation-unannounced` | 新的弃用没有列在待合入的更新日志条目的 `deprecated` 中 |
| `deprecation-version` | 该条公布的 `since` 与标记中的版本号不同 |

API 兼容性检查允许新增。同一条命令还会执行下文的指南检查。因为基准就是改动自己的基准，同一个名字不能在一次改动里既弃用又移除。

检查在 `tools/verify.mjs` 中运行，因此也在 `node tools/prepush.mjs` 和 CI 的 Windows 合并作业中运行；在推送钩子的 `tools/check-push.mjs` 中，于其构建之后运行；在 `tools/check-incremental.mjs` 中，于每条需要编译的路线构建之后运行。只改文档的改动不运行它。

它不记录任何东西，也不比较字节，所以不属于[证据通道](evidence-lane.md)。改写声明文件时保留名称和成员即可通过名称比较。

### 它不检查什么

- 类型和签名。参数或结果类型的改变可能在不移除任何名字的情况下破坏使用方。这由评审负责；类型通道（type lanes）则精确保持十四个功能的使用方类型。
- 行为，由行为测试负责。
- 时间：移除的弃用期是否已满，以及承载改动的发布版本号是否正确。这由发布评审负责。

## 智能体能学到的名称

构建后运行 `node tools/check-agent-names.mjs`。推送与合并检查复用兼容性检查的 API 比较结果。PR 发行预演以本次合并所用的目标分支提交为基准。本地复现可传入 `--base <commit>`。

1. 在**主题卡片新增或改写的正文**中说明新增入口、导出名称、已有导出的新成员以及变化的默认值。成员写成 `Name.member`，例如 `scope.forget(value)` 能匹配 `Scope.forget`。新导出的成员随导出一起说明。新入口要写全导入路径。只改触发词或证据不算。
2. 在 **`llms.txt`** 新增或改写一行，用一句话说明用途并直接链接到讲解该改动的主题卡片，例如“加载 KTX2 图片”的 Markdown 链接目标为 `guide/cards/assets/ktx2-pictures.txt`。同一入口可以指引读者了解多个相关名称，保持索引简短。
3. 对没有新公开名称的机制，在变更条目中列出主题卡片 ID，例如 `"guide": ["ktx2-pictures", "ktx2-loaders"]`。每张列出的卡片都要同步更新正文和链接。默认值变化用 `changed` 声明。检查会合并比较等待折叠和已经折叠的记录，单纯折叠不会要求再次改写指南。
4. 包实现文件的变动也会触发检查，即使声明中的名称没有变化。纯内部调整若不影响游戏代码，可在变更条目中写明文件及供复审的理由，例如 `"guide": {"files": ["packages/runtime/src/Texture.ts"], "internal": "Reuse a private buffer. 复用私有缓冲区。"}`。理由会原样写入两份公开更新日志，请用双语简述并排除私有信息。该说明只覆盖列出的文件，不能豁免新增 API 或默认值变化。原有的 `guide/api-name-waivers.json` 仍接受附单行理由的单个名称豁免，已写明的名称再列豁免会被拒绝。

打标签前，将实际版本代入 `node tools/check-agent-names.mjs --release vX.Y.Z`。基准取当前提交可达且低于目标版本的最高正式引擎标签。如果有公开变动，更新 `llms.txt` 中的版本和 `changes` 区对应主、次版本的版本卡。触发词和本次改写的正文都要包含完整版本号，正文还要指明相关主题卡片 ID。例如查询 `7.3.2` 应命中 `changed-in-7-3`。标签工作流在打包前执行同一检查。复审时仍需确认机制申报完整、主题与行为对应、示例可用。

## 发布评审

给一个版本打标签之前，阅读自上一次发布以来折叠进更新日志的“弃用 / 移除”部分：

- 修订版没有这部分内容；
- 次版本只有弃用，没有移除；
- 主版本带有移除，每一项都是至少六个月前已在某个次版本中带着弃用标记发布过的名字或成员。
