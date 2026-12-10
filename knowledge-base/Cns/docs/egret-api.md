# 用 egret api 查询公开签名

[English](../../en/docs/egret-api.md) | 简体中文

在已构建的引擎仓库中运行以下命令。浏览导出名称可查阅 [API 参考](api-reference.md)。

```sh
node tools/egret.mjs api createEngine
node tools/egret.mjs api @egret/engine Engine.dispose --json --detail
node tools/egret.mjs api SharedWebGL2Host.whenReady --module @egret/engine/webgl2
node tools/egret.mjs api @egret/engine/webgpu SharedWebGPUHost.whenReady --json
```

后两条命令都返回 `whenReady(): Promise<void>;`。签名描述调用方式。查询不会打开设备、触发恢复或释放游戏资源。

## 核对游戏已安装的引擎

```sh
node tools/egret.mjs api @egret/engine Engine.dispose --project "./my game" --version 7.2.0 --json --detail
```

这里的 `7.2.0` 是指定版本的示例。工具直接读取所选目录下的 `node_modules/@egret/engine/package.json`，先核对包名和确切版本，再打开声明。省略 `--version` 时报告实际安装版本。版本不符时返回退出码 3 和读到的版本，不给出签名。不会下载依赖、向父目录查找或回退到仓库版本。

公开入口来自 `exports` 中的类型声明或包的 `types` 字段。编译器可跟踪该引擎包内的声明引用和包内别名。编译器只能看到经过筛选的清单、包内的 `.d.ts` 文件和仓库编译器自带的标准声明，后者支持 `Partial`、`Pick`、`Readonly` 等工具类型。游戏项目中的包无法替换这些标准库。查询忽略游戏脚本、JavaScript 入口和工程编译配置。包链接必须位于本次安装的 `node_modules` 内。工具排除声明路径中的链接、越界路径及外部依赖。因此，声明位于其他包的符号可能不可查询，例如从 `@egret/runtime` 再导出的名称。引擎包读取上限为 4,096 个文件和 32 MiB。标准库来自受信任的编译器安装目录，单独读取，不占用引擎包额度。

## 选择入口与版本

输入区分大小写的精确导出名或 `Name.member`。可以在名称前指定一个 `@egret/engine` 公开入口，也可以用 `--module` 指定。只有导出名唯一时才可省略入口。例如，两个图形后端都导出了 `SharedDeviceSessionState`，查询时需要明确入口。工具不会根据建议自动选择签名。

未指定 `--project` 时，命令读取当前仓库的引擎清单和已构建的声明，并跟踪再导出。修改源码后请用 `node tools/build.mjs` 重新构建，旧构建可能已过期。私有工作区中的 `0.0.0` 是占位值，发布打包时另行指定版本。`--version` 要求与清单版本精确匹配，不会下载其他版本。游戏内的引擎副本会返回退出码 3，不加载编译器。

## 读取结果

`--json` 输出一个 CLI 结果对象。查询成功时读取 `module`、`name`、`source`、`version`、`typeOnly` 和 `signatures`。来源为 `workspace` 或 `installed`。重载保留声明顺序。`typeOnly` 表示所属导出是否仅供类型使用。仅供类型使用的导出经过别名和 `export type *` 再导出后仍保留此限制，不能查询其公开构造函数。可选字段 `declaredAs` 给出原声明名，`deprecated` 保留弃用与替代说明，`publicConstructor` 说明显式声明的构造函数是否公开可用。加上 `--detail` 可获取声明文件和从 1 开始的行号。

类和接口列出自身声明的公开成员。查询指定成员时会追踪继承关系，按所查询类型的泛型实参和映射修饰符返回签名。在仓库中查询 `@egret/engine/input PointerInput.capture`，目标参数类型为 `DisplayObject`。查询 `@egret/engine/webgl2 SharedWebGL2HostOptions.enableEffects`，结果为 `readonly enableEffects?: boolean;`。声明位置仍指向原始成员。列表排除私有、受保护、标记为内部以及使用计算名称的成员。编译器读取内存中的临时配置，每次查询结束后关闭。命令不执行游戏模块或游戏配置。

已加载的声明存在语法错误时，命令返回退出码 1 和 `EGRET_API_INVALID_DECLARATION`，给出相对文件路径、从 1 开始的行列号及 TypeScript 错误码，不返回签名。语法检查覆盖本次加载的声明，不执行完整语义构建或运行时验证。

| 退出码 | 后续操作 |
| --- | --- |
| 0 | 使用返回的精确入口和签名。 |
| 1 | 查看 `diagnostics` 和 `suggestions`，检查拼写、入口或构建情况。 |
| 2 | 运行 `node tools/egret.mjs api --help` 查看参数。 |
| 3 | 核对包版本或改在引擎仓库中运行。 |

定向回归命令为 `node --test tests/cli/egret-api.test.mjs`。
