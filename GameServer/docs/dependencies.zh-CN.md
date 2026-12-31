# Egret Game Server 依赖与许可清单

[English](dependencies.md) | 简体中文 · [项目](../README.zh-CN.md) · [模型与 WebAssembly](compute-and-models.zh-CN.md)

**2026 年 12 月 13 日核对源码，12 月 18 日复核 0.5.0 客户端引擎。** 两个第一方 crate 为 `egret-game-server` 0.8.5 和 `egret-dribble-compute` 0.1.0，均采用 Apache-2.0，已禁用 Cargo 发布。两者各自锁定依赖。TypeScript 规则和 CLI 启动器没有 npm 依赖。已发布的 EGS 0.4.2 客户端固定使用 `@egret/engine` 7.2.4。已发布的 0.4.3 客户端固定使用 7.2.6。0.5.0 客户端固定使用 7.3.0。0.8.0 的 npm 和 GitHub Packages 客户端均从同一提交的 [Wing 2D 包](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.0/Wing/vendor/egret2d/package.json)读取精确版本，固定依赖 `@egret/engine` 7.3.1。0.8.1 沿用同一规则，两份客户端包都固定依赖 `@egret/engine` 7.3.2。0.8.2 的两个客户端包都固定依赖 `@egret/engine` 7.4.0。0.8.3 的两个客户端包都固定依赖 `@egret/engine` 7.5.0。0.8.4 的两个客户端包都固定依赖 `@egret/engine` 7.6.0。0.8.5 的两个客户端包都固定依赖 `@egret/engine` 7.7.0。

## Rust 依赖包

核对范围包括[服务端清单](../Cargo.toml)及其[锁文件](../Cargo.lock)、[可选计算示例清单](../compute/Cargo.toml)及其[锁文件](../compute/Cargo.lock)。服务端启动 Node.js 工作进程。独立的计算宿主使用 Wasmtime。示例 [WebAssembly 模块](../compute/guest.rs)由 `rustc` 直接编译，使用 `core`，自身没有 Cargo 依赖。

2026 年 12 月 14 日复核了下表与许可统计。`apple-services` 包含 `model-http`，按需将已锁定的四个间接依赖用于令牌编码、签名和证书验证。完整依赖图没有新增包，默认构建不启用这些服务。默认构建省去 `reqwest` 及其 TLS 依赖，沿用同一份锁文件。全平台解析包含 15 个直接、146 个间接、共 161 个外部包 ID。本机节点池直接使用锁文件中已有的 `hyper` 与 `hyper-util` 进行回环 HTTP/1 通信，默认构建增加两个包 ID，完整依赖图没有新增包。下列程序大小在本次变更前测得。在 macOS 27.2.1 arm64 上，用 Rust 1.100.0 对同一份开发中源码执行 `cargo build --locked --release`，默认程序为 5,745,552 字节，启用 `--features model-http` 后为 9,020,672 字节。默认构建缩小了 36.31%。这些大小仅对应本次本机构建。

可选的 `model-http` 特性同时为大厅存档启用 `serde_json/float_roundtrip`。9/37 的回归用例发现读回数值偏离一个浮点精度单位。该特性在解析时保留原 JavaScript 数值，没有新增依赖包，也不改变默认构建。

| 范围 | 直接 | 间接 | 外部包 ID 总数 | 锁文件 SHA-256 |
| --- | ---: | ---: | ---: | --- |
| 服务端 | 20 | 202 | 222 | `511059d6dbdd2b7c73b9db94701f2aaafde5a5dfe45593dd9b817006aea7133c` |
| 计算示例 | 4 | 103 | 107 | `5db8dedcffac883c53876a716e1ea076e67ffccfdaab38ffd1307741068a5e38` |

0.5.0 的服务端锁文件与上述核对版本相比，只改动了 `egret-game-server` 的版本号，其 SHA-256 为 `63b7827405c0e0173384b826dec3cfb8a40d06f7e8a74f2a301007321ac34e40`。计算示例的锁文件未变。

0.6.0 仅更新了服务端锁文件中 `egret-game-server` 的版本号。该锁文件的 SHA-256 为 `cac35f1b930cf14c6dc6980a64e059bbc2a1b499707cfbe250c9af014e789b75`。计算示例的锁文件未变。

与 0.7.0 相比，0.8.0 仅更新服务端自身版号，依赖未变。服务端锁文件的 SHA-256 为 `e883aee7c7bc41ad7c03e96aca58c5b11960ef4b359fac45f2fb127885023051`。

与 0.8.0 相比，0.8.1 的服务端锁文件仅更新 `egret-game-server` 自身版号。SHA-256 为 `c0421d577d7cbb20afdc09f81208cafa59395fe6b949d3c795dfda1763cbaba6`。

与 0.8.1 相比，0.8.2 的服务端锁文件仅更新自身版号。SHA-256 为 `c3f715a9102613365fd83cf5ad8e234093b09cfb957c2d87949f103fb45613c6`。

与 0.8.2 相比，0.8.3 的服务端锁文件仅更新自身版号。SHA-256 为 `6b1859684c5a37ea6b503403ba707d976de58e8484b8e4a2ed900d54cde6084c`。

相较 0.8.3，锁文件仅变更服务端版本。0.8.4 锁文件的 SHA-256 为 `c562c07f823b50aa892a49593c91f6fce4255035f0cea3dd9f9c290331c66f23`。

相较 0.8.4，锁文件仅变更服务端版本。0.8.5 锁文件的 SHA-256 为 `740f556cae41ae29ee1437c09f8981c67904eb6c083760d7c09d4e5d5d88b7e1`。

所有外部包均解析到 crates.io。两个依赖图重合 48 个包 ID，去重后共 281 个 ID。同一 crate 的不同版本分别计数。本地缓存的 `.crate` 原始归档逐项匹配锁文件中的 SHA-256。所有解包后的 Cargo 清单均声明了与元数据一致的许可。21 个不同的直接依赖在下载的源码中均有许可文件。

### 直接依赖版本

包名链接指向注册表中的确切版本，源码栏记录下载清单声明的上游仓库。单凭仓库链接无法确定归档的原始字节。

| 注册表包名 | 版本 | 使用方 | 声明的许可 | 上游源码 |
| --- | --- | --- | --- | --- |
| [anyhow](https://crates.io/crates/anyhow/1.0.105) | `1.0.105` | 服务端 + 计算示例 | `MIT OR Apache-2.0` | [dtolnay/anyhow](https://github.com/dtolnay/anyhow) |
| [axum](https://crates.io/crates/axum/0.8.9) | `0.8.9` | 服务端 | `MIT` | [tokio-rs/axum](https://github.com/tokio-rs/axum) |
| [clap](https://crates.io/crates/clap/4.6.10) | `4.6.10` | 服务端 | `MIT OR Apache-2.0` | [clap-rs/clap](https://github.com/clap-rs/clap) |
| [futures-util](https://crates.io/crates/futures-util/0.3.34) | `0.3.34` | 服务端 | `MIT OR Apache-2.0` | [rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| [hmac](https://crates.io/crates/hmac/0.12.1) | `0.12.1` | 服务端 | `MIT OR Apache-2.0` | [RustCrypto/MACs](https://github.com/RustCrypto/MACs) |
| [hyper](https://crates.io/crates/hyper/1.13.1) | `1.13.1` | 服务端 | `MIT` | [hyperium/hyper](https://github.com/hyperium/hyper) |
| [hyper-util](https://crates.io/crates/hyper-util/0.1.22) | `0.1.22` | 服务端 | `MIT` | [hyperium/hyper-util](https://github.com/hyperium/hyper-util) |
| [rand](https://crates.io/crates/rand/0.9.5) | `0.9.5` | 服务端 | `MIT OR Apache-2.0` | [rust-random/rand](https://github.com/rust-random/rand) |
| [reqwest](https://crates.io/crates/reqwest/0.12.28) | `0.12.28` | 服务端（`model-http`） | `MIT OR Apache-2.0` | [seanmonstar/reqwest](https://github.com/seanmonstar/reqwest) |
| [base64](https://crates.io/crates/base64/0.22.1) | `0.22.1` | 服务端 (`apple-services`) | `MIT OR Apache-2.0` | [marshallpierce/rust-base64](https://github.com/marshallpierce/rust-base64) |
| [ring](https://crates.io/crates/ring/0.17.14) | `0.17.14` | 服务端 (`apple-services`) | `Apache-2.0 AND ISC` | [briansmith/ring](https://github.com/briansmith/ring) |
| [rustls-pki-types](https://crates.io/crates/rustls-pki-types/1.16.0) | `1.16.0` | 服务端 (`apple-services`) | `MIT OR Apache-2.0` | [rustls/pki-types](https://github.com/rustls/pki-types) |
| [rustls-webpki](https://crates.io/crates/rustls-webpki/0.103.17) | `0.103.17` | 服务端 (`apple-services`) | `ISC` | [rustls/webpki](https://github.com/rustls/webpki) |
| [serde](https://crates.io/crates/serde/1.0.230) | `1.0.230` | 服务端 | `MIT OR Apache-2.0` | [serde-rs/serde](https://github.com/serde-rs/serde) |
| [serde_json](https://crates.io/crates/serde_json/1.0.157) | `1.0.157` | 服务端 + 计算示例 | `MIT OR Apache-2.0` | [serde-rs/json](https://github.com/serde-rs/json) |
| [sha2](https://crates.io/crates/sha2/0.10.9) | `0.10.9` | 服务端 + 计算示例 | `MIT OR Apache-2.0` | [RustCrypto/hashes](https://github.com/RustCrypto/hashes) |
| [tempfile](https://crates.io/crates/tempfile/3.27.0) | `3.27.0` | 服务端 | `MIT OR Apache-2.0` | [Stebalien/tempfile](https://github.com/Stebalien/tempfile) |
| [tokio](https://crates.io/crates/tokio/1.54.2) | `1.54.2` | 服务端 | `MIT` | [tokio-rs/tokio](https://github.com/tokio-rs/tokio) |
| [tokio-postgres](https://crates.io/crates/tokio-postgres/0.7.19) | `0.7.19` | 服务端 | `MIT OR Apache-2.0` | [rust-postgres/rust-postgres](https://github.com/rust-postgres/rust-postgres) |
| [tokio-tungstenite](https://crates.io/crates/tokio-tungstenite/0.29.0) | `0.29.0` | 服务端 | `MIT` | [snapview/tokio-tungstenite](https://github.com/snapview/tokio-tungstenite) |
| [wasmtime](https://crates.io/crates/wasmtime/51.0.1) | `51.0.1` | 计算示例 | `Apache-2.0 WITH LLVM-exception` | [bytecodealliance/wasmtime](https://github.com/bytecodealliance/wasmtime) |

### 间接依赖的许可声明

下表不计上面的直接依赖。保留各个 [Cargo 许可字段](https://doc.rust-lang.org/cargo/reference/manifest.html#the-license-and-license-file-fields)的原始写法，包括较早的斜杠格式。核对实际文件时请区分共同适用的许可、可选的许可和例外条款。

| 许可表达式 | 服务端 | 计算示例 |
| --- | ---: | ---: |
| `MIT OR Apache-2.0` | 113 | 53 |
| `MIT` | 26 | 4 |
| `Apache-2.0 WITH LLVM-exception` | 0 | 26 |
| `Apache-2.0 OR MIT` | 12 | 6 |
| `Unicode-3.0` | 18 | 0 |
| `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` | 6 | 5 |
| `MIT/Apache-2.0` | 4 | 2 |
| `Unlicense OR MIT` | 2 | 3 |
| `(MIT OR Apache-2.0) AND Unicode-3.0` | 3 | 1 |
| `Zlib OR Apache-2.0 OR MIT` | 3 | 0 |
| `Apache-2.0 OR BSL-1.0 OR MIT` | 2 | 0 |
| `Apache-2.0 OR ISC OR MIT` | 2 | 0 |
| `BSD-2-Clause OR Apache-2.0 OR MIT` | 2 | 0 |
| `ISC` | 1 | 0 |
| `MIT OR Apache-2.0 OR LGPL-2.1-or-later` | 2 | 0 |
| `Apache-2.0` | 1 | 0 |
| `Apache-2.0 / MIT` | 0 | 1 |
| `Apache-2.0 OR BSL-1.0` | 1 | 0 |
| `BSD-2-Clause OR MIT OR Apache-2.0` | 0 | 1 |
| `BSD-3-Clause` | 1 | 0 |
| `CDLA-Permissive-2.0` | 1 | 0 |
| `MIT AND BSD-3-Clause` | 1 | 0 |
| `MIT OR Apache-2.0 OR Zlib` | 1 | 0 |
| `Zlib` | 0 | 1 |

需要特别关注 `matchit` 0.8.4（`MIT AND BSD-3-Clause`）、`ring` 0.17.14（`Apache-2.0 AND ISC`）、Unicode 数据条款、`webpki-roots` 1.0.12（`CDLA-Permissive-2.0`）和 [Wasmtime 的许可及例外](https://github.com/bytecodealliance/wasmtime/blob/v51.0.1/LICENSE)。两个 `r-efi` 版本均将 `LGPL-2.1-or-later` 列为可选项之一。本清单记录各项声明，尚未替具体发行版选择许可方案。

在解包文件中递归按 `LICENSE`、`LICENCE`、`COPYING`、`NOTICE`、`COPYRIGHT` 或 `UNLICENSE` 文件名前缀查找，17 个间接依赖没有匹配文件。再分发以下包的内容前，需要回到对应源码核对适用声明。文件名未匹配本身不能证明缺少授权。

- 服务端 — `objc2-core-foundation` 和 `objc2-system-configuration` 0.3.2，`r-efi` 5.3.0 和 7.2.0，以及 `wasite` 1.0.2。
- 计算示例 — `cranelift-assembler-x64`、`cranelift-assembler-x64-meta`、`cranelift-bitset`、`cranelift-isle` 和 `cranelift-srcgen` 均为 0.138.1。`pulley-interpreter`、`pulley-macros`、`wasmtime-internal-component-util`、`wasmtime-internal-core`、`wasmtime-internal-jit-debug`、`wasmtime-internal-jit-icache-coherence` 和 `wasmtime-internal-versioned-export-macros` 均为 51.0.1。

## 客户端 SDK 与已有包

- [客户端适配器](../client/engine.mjs)导入 [`@egret/engine`](../../packages/engine/package.json) 公开入口。该工作区中这个包、[`@egret/runtime`](../../packages/runtime/package.json) 和 [`@egret/contracts`](../../packages/contracts/package.json) 均为私有版本 `0.0.0`。第一方代码采用仓库的 [Apache-2.0 许可](../../LICENSE)。
- EGS 0.8.5 使用引擎 7.7.0 的正式提交 [`8bf75d804`](https://github.com/cnedwin/Egret_rebuild/commit/8bf75d8048779bd53515ecd39a01f39942d65e81)。使用该提交的源码或对应的三个正式包构建 Studio 模块，得到的 SHA-256 均为 `53bd9030eccb621dea67ec85b39e6d0d86699c21ece0f1650f6888ef7af74b8c`。
- EGS 0.8.4 在 `egs-release.json` 的 `engine` 中记录[引擎 7.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.6.0) 的版本、源码提交和 Studio 模块摘要。EGS 在 `GameServer/vendor/` 单独锁定 Studio 模块，沿用 Wing 的打包工具。Wing 更新内置引擎不会改动 EGS 的依赖。源码套件、Docker 镜像和本地试玩都使用同一文件。用 `engine.moduleSha256` 核对新工程的 `client/engine.mjs`。
- EGS 0.8.3 新工程的 `client/engine.mjs` 来自 Wing 的 2D 模块（完整仓库中的 `Wing/vendor/egret2d/package.json`）。[打包工具](../release/pack.mjs)核对同一提交中 Studio 构建记录（`Wing/vendor/studio-engine.json`）的版本、模块摘要和模块内的引擎版本。开发快照与正式构建可能同为 7.5.0。发布工作流会对照[引擎 7.5.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.5.0) 标签和发行附件核对构建记录。源码提交为 `cb6e72e1a232a1fc286035f053b1d065e3c8ed68`，模块的 SHA-256 为 `434f503bd3d80ea3422969c3561b966b66610ae4a1e04eb68ff9466968f21177`。
- EGS 0.8.2 的[资源收集器](../src/project.rs)将共享 Studio 构建中的 [`@egret/2d` 7.4.0](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.2/Wing/vendor/egret2d/package.json) 作为 `client/engine.mjs` 提供。对照 [Studio 构建记录](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.2/Wing/vendor/studio-engine.json)核对[引擎 7.4.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.4.0) 的源提交和 `egret2d.mjs` 的 SHA-256。源提交为 `70f4acab247b8a43be86702d914a273d98f77f8d`，模块 SHA-256 为 `4326ded9b5a73a4082f4017dbe344bde446b3b182c9086a27582e5516764e19d`。
- EGS 0.8.1 的[资源收集器](../src/project.rs)将 Wing 1.6.0 中的 [`@egret/2d` 7.3.2](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.1/Wing/vendor/egret2d/package.json) 作为 `client/engine.mjs` 提供。对照 [Studio 构建记录](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.1/Wing/vendor/studio-engine.json)核对[引擎 7.3.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.2) 的源提交和 `egret2d.mjs` 的 SHA-256。源提交为 `9e946afbd3aa02643dd1efeb314c1b3980e88d2b`，模块 SHA-256 为 `bf9566815521164e12b22c61fd22b6ce5096a3b170d427655d55323152a519c1`。
- EGS 0.8.0 的[资源收集器](../src/project.rs)将 Wing 1.5.0 中的 [`@egret/2d` 7.3.1](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.0/Wing/vendor/egret2d/package.json) 作为 `client/engine.mjs` 提供。对照 [Studio 构建记录](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.0/Wing/vendor/studio-engine.json)核对[引擎 7.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.1) 的源提交和 `egret2d.mjs` 的 SHA-256。源提交为 `bf18c6c9b9b22cc5eebf40cf86c96a97e4b4b9d8`，模块 SHA-256 为 `a491c2483163fa3774f08e711322345de2bded4324a8c206f17a88ba70537bc6`。
- 在 0.5.0 的源码套件中，[资源收集器](../src/project.rs)将 Wing 中 [`@egret/2d` 7.3.0](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.5.0/Wing/vendor/egret2d/package.json) 的 ES 模块作为 `client/engine.mjs` 提供，许可为 Apache-2.0。[构建记录](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.5.0/Wing/vendor/studio-engine.json)标明源提交为 `78a87ea3df23bc607fb483bd08fbf842ba49afab`，打包工具为 [esbuild 0.25.12](https://github.com/evanw/esbuild/blob/v0.25.12/LICENSE.md)（MIT）。实际模块的 SHA-256 与 `5e479bfeee9f3e3cc3140844ff7fbb66ce40a90d89313f800ff36c19ee587dac` 一致。Wing 用 [7.3.0 正式发行版](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.0)中的软件包构建了该 Studio 模块。
- 2D 模块包含 [robust-predicates 3.0.3](https://github.com/mourner/robust-predicates)，采用 [Unlicense](../../third-party/robust-predicates-3.0.3.LICENSE)。仓库 [NOTICE](../../NOTICE) 也提到项目工具使用的 [jsonc-parser 3.3.1](https://github.com/microsoft/node-jsonc-parser)，采用 [MIT](../../third-party/jsonc-parser-3.3.1.LICENSE)。EGS 客户端没有直接导入该解析器。仓库保留的两个第三方许可文件均与本机已安装包中的文件字节一致。根目录的 LICENSE、NOTICE 和 robust-predicates 许可也与构建记录一致。

## 交付范围

| 交付物 | 需要保留或核对的材料 |
| --- | --- |
| 仓库和可编辑工程 | 保留第一方许可、声明、归属和变更历史。仓库通过清单和锁文件引用 crate，未将这些归档收入源码。`egs new` 和 `egs build` 将 LICENSE、NOTICE 以及上述两个第三方许可文件复制到包根目录和其中的 `third-party/`。单独分发客户端时也请随附这些材料。 |
| 原生服务端或计算示例可执行文件 | 确认确切目标、启用的特性、链接对象和包含的资源。逐项核对这一构建涉及的依赖声明、工具链运行库和内置数据。仅凭源码清单无法确定最终二进制内容。本次未生成二进制分发所需的完整声明包。 |
| 容器或运行时发行物 | [Dockerfile](../deploy/Dockerfile) 在构建阶段使用 [Rust 1.100.0](https://github.com/rust-lang/rust/blob/1.100.0/COPYRIGHT)（MIT OR Apache-2.0），运行阶段使用 [Node.js 26.7.0](https://github.com/nodejs/node/blob/v26.7.0/LICENSE)（MIT）。两者还包含其他组件声明。[Compose](../deploy/compose.yaml) 使用独立的 PostgreSQL 16.16 服务，采用 [PostgreSQL License](https://www.postgresql.org/about/licence/)。基础镜像中的包、系统库、编译器提供的代码、数据库镜像和最终镜像层仍需结合实际产物复核。 |
| 模型与开发工具 | 模型服务为显式启用的 HTTP 端点。没有附带厂商 SDK、权重或服务条款。请单独核对提供方处理提交数据的方式。TypeScript 7.0.2（Apache-2.0）用于工作区检查。 |

## 复现包计数

在仓库根目录运行 [Cargo metadata](https://doc.rust-lang.org/cargo/commands/cargo-metadata.html)。输出可能包含本机绝对路径，请勿公开原始结果。

```sh
cargo metadata --locked --format-version 1 --manifest-path GameServer/Cargo.toml --features model-http
cargo metadata --locked --format-version 1 --manifest-path GameServer/compute/Cargo.toml
```

使用 Cargo 1.100.0，排除 `resolve.root`，取根节点的 `dependencies` 作为直接依赖 ID，其余外部 ID 计入间接依赖。添加 `--filter-platform aarch64-apple-darwin` 后，两个依赖图分别含 184 和 102 个外部 ID。`aarch64-unknown-linux-gnu` 和 `x86_64-unknown-linux-gnu` 均为 183 和 103。`x86_64-pc-windows-msvc` 为 185 和 102。这些数值只反映目标平台的依赖解析情况，尚未据此核验跨平台构建、漏洞或取得独立法律审查结论。

去掉服务端命令中的 `--features model-http` 即可核对默认配置。该配置在 `aarch64-apple-darwin` 上解析到 135 个外部 ID，在上述两个 Linux 目标和 Windows 目标上均为 134 个。
