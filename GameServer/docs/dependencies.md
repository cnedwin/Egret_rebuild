# Egret Game Server dependency and license inventory

English | [简体中文](dependencies.zh-CN.md) · [Project](../README.md) · [Models and WebAssembly](compute-and-models.md)

**Source review on 13 December 2026. The 0.5.0 client engine was rechecked on 18 December 2026.** The two first-party crates are `egret-game-server` 0.8.5 and `egret-dribble-compute` 0.1.0, both Apache-2.0 with Cargo publishing disabled. Each has its own lockfile. The TypeScript rules and the CLI launcher have no npm dependencies. The published EGS 0.4.2 client pins `@egret/engine` 7.2.4. The published 0.4.3 client pins 7.2.6. The 0.5.0 client pins 7.3.0. Both 0.8.0 clients on npm and GitHub Packages take the exact version from the same commit’s [Wing 2D package](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.0/Wing/vendor/egret2d/package.json), pinning `@egret/engine` 7.3.1. Both 0.8.1 client packages follow the same rule and pin `@egret/engine` 7.3.2. Both 0.8.2 client packages pin `@egret/engine` 7.4.0. Both 0.8.3 client packages pin `@egret/engine` 7.5.0. Both 0.8.4 client packages pin `@egret/engine` 7.6.0. Both 0.8.5 client packages pin `@egret/engine` 7.7.0.

## Rust packages

The optional `model-http` feature also enables `serde_json/float_roundtrip` for lobby saves. A regression with 9/37 exposed a one-unit rounding difference on reload. The feature preserves the JavaScript number through parsing without adding a crate or changing the default build.

The inventory covers [the server manifest](../Cargo.toml) with [its lockfile](../Cargo.lock) and [the optional compute manifest](../compute/Cargo.toml) with [its lockfile](../compute/Cargo.lock). The server starts a Node.js worker. The separate compute host uses Wasmtime. The example [WebAssembly guest](../compute/guest.rs) builds directly with `rustc` using `core` and has no Cargo dependencies of its own.

The table and license counts were rechecked on 14 December 2026. The optional `apple-services` feature includes `model-http` and uses four already locked packages directly for token encoding, signatures and certificate checks. The full graph adds no packages. Apple services stay out of the default build. The default build omits `reqwest` and its TLS dependencies while retaining the same lockfile. Its all-platform resolution contains 15 direct and 146 transitive dependencies, or 161 external package IDs. The local fleet uses the existing locked HTTP/1 crates `hyper` and `hyper-util` directly for loopback traffic. This adds two package IDs to the default build and none to the full graph. The following size measurements predate this change. On macOS 27.2.1 arm64 with Rust 1.100.0, `cargo build --locked --release` on the same development sources produced a 5,745,552-byte executable by default and an 9,020,672-byte executable with `--features model-http`. The default executable was 36.31% smaller in this local build.

| Scope | Direct | Transitive | Total external package IDs | Lockfile SHA-256 |
| --- | ---: | ---: | ---: | --- |
| Server | 20 | 202 | 222 | `511059d6dbdd2b7c73b9db94701f2aaafde5a5dfe45593dd9b817006aea7133c` |
| Compute | 4 | 103 | 107 | `5db8dedcffac883c53876a716e1ea076e67ffccfdaab38ffd1307741068a5e38` |

The 0.5.0 server lockfile differs from the reviewed one only in the version of `egret-game-server`. Its SHA-256 is `63b7827405c0e0173384b826dec3cfb8a40d06f7e8a74f2a301007321ac34e40`. The compute lockfile is unchanged.

In 0.6.0 only the `egret-game-server` version changes in the server lockfile. Its SHA-256 is `cac35f1b930cf14c6dc6980a64e059bbc2a1b499707cfbe250c9af014e789b75`. The compute lockfile is unchanged.

Compared with 0.7.0, only the server package version changes in the 0.8.0 lockfile. Its SHA-256 is `e883aee7c7bc41ad7c03e96aca58c5b11960ef4b359fac45f2fb127885023051`.

The only change to the server lockfile since 0.8.0 is the version of `egret-game-server`. The 0.8.1 lockfile SHA-256 is `c0421d577d7cbb20afdc09f81208cafa59395fe6b949d3c795dfda1763cbaba6`.

Only the server version changed in the lockfile since 0.8.1. The 0.8.2 lockfile SHA-256 is `c3f715a9102613365fd83cf5ad8e234093b09cfb957c2d87949f103fb45613c6`.

Only the server version changed in the lockfile since 0.8.2. The 0.8.3 lockfile SHA-256 is `6b1859684c5a37ea6b503403ba707d976de58e8484b8e4a2ed900d54cde6084c`.

Only the server version changed in the lockfile since 0.8.3. The 0.8.4 lockfile SHA-256 is `c562c07f823b50aa892a49593c91f6fce4255035f0cea3dd9f9c290331c66f23`.

Only the server version changed in the lockfile since 0.8.4. The 0.8.5 lockfile SHA-256 is `740f556cae41ae29ee1437c09f8981c67904eb6c083760d7c09d4e5d5d88b7e1`.

All external packages resolve to crates.io. Both graphs include 48 of the same package IDs, giving 281 distinct IDs. Versions of the same crate count separately. The locally cached `.crate` archives matched every SHA-256 in the lockfiles. Every extracted Cargo manifest had a license declaration matching the metadata. All 21 distinct direct dependencies also had license files in the downloaded source.

### Direct versions

The package links identify the exact registry releases. The source column records the repository declared by the downloaded manifest. A repository link alone does not identify the archived bytes.

| Registry package | Version | Used by | Declared license | Upstream source |
| --- | --- | --- | --- | --- |
| [anyhow](https://crates.io/crates/anyhow/1.0.105) | `1.0.105` | Server + Compute | `MIT OR Apache-2.0` | [dtolnay/anyhow](https://github.com/dtolnay/anyhow) |
| [axum](https://crates.io/crates/axum/0.8.9) | `0.8.9` | Server | `MIT` | [tokio-rs/axum](https://github.com/tokio-rs/axum) |
| [clap](https://crates.io/crates/clap/4.6.10) | `4.6.10` | Server | `MIT OR Apache-2.0` | [clap-rs/clap](https://github.com/clap-rs/clap) |
| [futures-util](https://crates.io/crates/futures-util/0.3.34) | `0.3.34` | Server | `MIT OR Apache-2.0` | [rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| [hmac](https://crates.io/crates/hmac/0.12.1) | `0.12.1` | Server | `MIT OR Apache-2.0` | [RustCrypto/MACs](https://github.com/RustCrypto/MACs) |
| [hyper](https://crates.io/crates/hyper/1.13.1) | `1.13.1` | Server | `MIT` | [hyperium/hyper](https://github.com/hyperium/hyper) |
| [hyper-util](https://crates.io/crates/hyper-util/0.1.22) | `0.1.22` | Server | `MIT` | [hyperium/hyper-util](https://github.com/hyperium/hyper-util) |
| [rand](https://crates.io/crates/rand/0.9.5) | `0.9.5` | Server | `MIT OR Apache-2.0` | [rust-random/rand](https://github.com/rust-random/rand) |
| [reqwest](https://crates.io/crates/reqwest/0.12.28) | `0.12.28` | Server (`model-http`) | `MIT OR Apache-2.0` | [seanmonstar/reqwest](https://github.com/seanmonstar/reqwest) |
| [base64](https://crates.io/crates/base64/0.22.1) | `0.22.1` | Server (`apple-services`) | `MIT OR Apache-2.0` | [marshallpierce/rust-base64](https://github.com/marshallpierce/rust-base64) |
| [ring](https://crates.io/crates/ring/0.17.14) | `0.17.14` | Server (`apple-services`) | `Apache-2.0 AND ISC` | [briansmith/ring](https://github.com/briansmith/ring) |
| [rustls-pki-types](https://crates.io/crates/rustls-pki-types/1.16.0) | `1.16.0` | Server (`apple-services`) | `MIT OR Apache-2.0` | [rustls/pki-types](https://github.com/rustls/pki-types) |
| [rustls-webpki](https://crates.io/crates/rustls-webpki/0.103.17) | `0.103.17` | Server (`apple-services`) | `ISC` | [rustls/webpki](https://github.com/rustls/webpki) |
| [serde](https://crates.io/crates/serde/1.0.230) | `1.0.230` | Server | `MIT OR Apache-2.0` | [serde-rs/serde](https://github.com/serde-rs/serde) |
| [serde_json](https://crates.io/crates/serde_json/1.0.157) | `1.0.157` | Server + Compute | `MIT OR Apache-2.0` | [serde-rs/json](https://github.com/serde-rs/json) |
| [sha2](https://crates.io/crates/sha2/0.10.9) | `0.10.9` | Server + Compute | `MIT OR Apache-2.0` | [RustCrypto/hashes](https://github.com/RustCrypto/hashes) |
| [tempfile](https://crates.io/crates/tempfile/3.27.0) | `3.27.0` | Server | `MIT OR Apache-2.0` | [Stebalien/tempfile](https://github.com/Stebalien/tempfile) |
| [tokio](https://crates.io/crates/tokio/1.54.2) | `1.54.2` | Server | `MIT` | [tokio-rs/tokio](https://github.com/tokio-rs/tokio) |
| [tokio-postgres](https://crates.io/crates/tokio-postgres/0.7.19) | `0.7.19` | Server | `MIT OR Apache-2.0` | [rust-postgres/rust-postgres](https://github.com/rust-postgres/rust-postgres) |
| [tokio-tungstenite](https://crates.io/crates/tokio-tungstenite/0.29.0) | `0.29.0` | Server | `MIT` | [snapview/tokio-tungstenite](https://github.com/snapview/tokio-tungstenite) |
| [wasmtime](https://crates.io/crates/wasmtime/51.0.1) | `51.0.1` | Compute | `Apache-2.0 WITH LLVM-exception` | [bytecodealliance/wasmtime](https://github.com/bytecodealliance/wasmtime) |

### Transitive license declarations

Counts exclude the direct dependencies listed above. The table preserves each [Cargo license field](https://doc.rust-lang.org/cargo/reference/manifest.html#the-license-and-license-file-fields), including legacy slash spelling. Keep combinations, alternatives and exceptions distinct when reviewing actual files.

| License expression | Server | Compute |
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

Pay particular attention to `matchit` 0.8.4 (`MIT AND BSD-3-Clause`), `ring` 0.17.14 (`Apache-2.0 AND ISC`), the Unicode data terms, `webpki-roots` 1.0.12 (`CDLA-Permissive-2.0`), and the [Wasmtime license and exception](https://github.com/bytecodealliance/wasmtime/blob/v51.0.1/LICENSE). Both `r-efi` versions include `LGPL-2.1-or-later` as one alternative. This inventory records the declarations without choosing a license option for a release.

A recursive filename check for `LICENSE`, `LICENCE`, `COPYING`, `NOTICE`, `COPYRIGHT` or `UNLICENSE` prefixes found no matching file in 17 transitive archives. The following packages require source-level follow-up for the applicable notices before redistributing their contents. A missing filename alone does not establish missing permission.

- Server — `objc2-core-foundation` and `objc2-system-configuration` 0.3.2, `r-efi` 5.3.0 and 7.2.0, and `wasite` 1.0.2.
- Compute — `cranelift-assembler-x64`, `cranelift-assembler-x64-meta`, `cranelift-bitset`, `cranelift-isle` and `cranelift-srcgen` 0.138.1. Version 51.0.1 applies to `pulley-interpreter`, `pulley-macros`, `wasmtime-internal-component-util`, `wasmtime-internal-core`, `wasmtime-internal-jit-debug`, `wasmtime-internal-jit-icache-coherence` and `wasmtime-internal-versioned-export-macros`.

## Client SDK and existing packages

- The [client adapter](../client/engine.mjs) imports the public [`@egret/engine`](../../packages/engine/package.json) entry. This workspace uses private version `0.0.0` for that package, [`@egret/runtime`](../../packages/runtime/package.json) and [`@egret/contracts`](../../packages/contracts/package.json). The repository’s [Apache-2.0 license](../../LICENSE) covers the first-party code.
- EGS 0.8.5 uses Engine 7.7.0 at [`8bf75d804`](https://github.com/cnedwin/Egret_rebuild/commit/8bf75d8048779bd53515ecd39a01f39942d65e81). Building the Studio module from that source or from the three corresponding release packages gives the same SHA-256 of `53bd9030eccb621dea67ec85b39e6d0d86699c21ece0f1650f6888ef7af74b8c`.
- EGS 0.8.4 records the [Engine 7.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.6.0) version, source commit and Studio module digest under `engine` in `egs-release.json`. EGS pins the Studio module in `GameServer/vendor/` and uses Wing’s packer. Updating Wing’s own engine leaves the EGS dependency unchanged. The source kit, Docker image and local preview use the same file. Compare `engine.moduleSha256` with the SHA-256 of `client/engine.mjs` in a new project.
- In EGS 0.8.3, new projects take `client/engine.mjs` from the Wing 2D module (`Wing/vendor/egret2d/package.json` in the full repository). The [packer](../release/pack.mjs) compares its version, module digest and embedded version with the Studio record (`Wing/vendor/studio-engine.json`) at the same commit. A development snapshot and a release may both be 7.5.0. The tag workflow checks the record against the [Engine 7.5.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.5.0) tag and release assets. The source commit is `cb6e72e1a232a1fc286035f053b1d065e3c8ed68` and the module SHA-256 is `434f503bd3d80ea3422969c3561b966b66610ae4a1e04eb68ff9466968f21177`.
- In EGS 0.8.2, the [asset collector](../src/project.rs) serves the shared Studio build of [`@egret/2d` 7.4.0](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.2/Wing/vendor/egret2d/package.json) as `client/engine.mjs`. Check the [Engine 7.4.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.4.0) source commit and `egret2d.mjs` SHA-256 against the [Studio record](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.2/Wing/vendor/studio-engine.json). The source commit is `70f4acab247b8a43be86702d914a273d98f77f8d` and the module SHA-256 is `4326ded9b5a73a4082f4017dbe344bde446b3b182c9086a27582e5516764e19d`.
- In EGS 0.8.1, the [asset collector](../src/project.rs) serves Wing 1.6.0’s [`@egret/2d` 7.3.2](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.1/Wing/vendor/egret2d/package.json) as `client/engine.mjs`. Check the [Engine 7.3.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.2) source commit and `egret2d.mjs` SHA-256 against the [Studio record](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.1/Wing/vendor/studio-engine.json). The source commit is `9e946afbd3aa02643dd1efeb314c1b3980e88d2b` and the module SHA-256 is `bf9566815521164e12b22c61fd22b6ce5096a3b170d427655d55323152a519c1`.
- In EGS 0.8.0, the [asset collector](../src/project.rs) serves Wing 1.5.0’s [`@egret/2d` 7.3.1](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.0/Wing/vendor/egret2d/package.json) as `client/engine.mjs`. Check the [Engine 7.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.1) source commit and `egret2d.mjs` SHA-256 against the [Studio record](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.0/Wing/vendor/studio-engine.json). The source commit is `bf18c6c9b9b22cc5eebf40cf86c96a97e4b4b9d8` and the module SHA-256 is `a491c2483163fa3774f08e711322345de2bded4324a8c206f17a88ba70537bc6`.
- In the 0.5.0 source kit, [the asset collector](../src/project.rs) serves the ES module from Wing’s [`@egret/2d` 7.3.0](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.5.0/Wing/vendor/egret2d/package.json), Apache-2.0, as `client/engine.mjs`. The [studio record](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.5.0/Wing/vendor/studio-engine.json) identifies source commit `78a87ea3df23bc607fb483bd08fbf842ba49afab` and [esbuild 0.25.12](https://github.com/evanw/esbuild/blob/v0.25.12/LICENSE.md) (MIT) as its bundler. The actual module SHA-256 matched `5e479bfeee9f3e3cc3140844ff7fbb66ce40a90d89313f800ff36c19ee587dac`. Wing built this Studio module from the [7.3.0 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.3.0) packages.
- The 2D module includes [robust-predicates 3.0.3](https://github.com/mourner/robust-predicates) under the [Unlicense](../../third-party/robust-predicates-3.0.3.LICENSE). The repository [NOTICE](../../NOTICE) also references [jsonc-parser 3.3.1](https://github.com/microsoft/node-jsonc-parser), [MIT](../../third-party/jsonc-parser-3.3.1.LICENSE), used by project tooling. The EGS client has no direct import of that parser. Both retained third-party license files matched the installed package bytes. The root LICENSE, NOTICE and robust-predicates license also matched the studio record.

## Delivery boundaries

| Delivery | What to retain or review |
| --- | --- |
| Repository and editable project | Keep the first-party license, notices, attribution and modification history. The repository references crates through manifests and lockfiles. It does not vendor their archives. `egs new` and `egs build` copy LICENSE, NOTICE and both third-party license files above to the package root and its `third-party/` directory. Keep those alongside a separately distributed client. |
| Native server or compute executable | Identify the exact target, features, linked objects and included assets. Review the relevant dependency notices, toolchain runtime files and bundled data for that build. A source inventory alone cannot determine the final binary contents. No complete binary notice bundle was produced in this review. |
| Container or runtime distribution | The [Dockerfile](../deploy/Dockerfile) uses [Rust 1.100.0](https://github.com/rust-lang/rust/blob/1.100.0/COPYRIGHT) (MIT OR Apache-2.0) as a build stage and [Node.js 26.7.0](https://github.com/nodejs/node/blob/v26.7.0/LICENSE) (MIT) as the runtime. Both have additional component notices. [Compose](../deploy/compose.yaml) uses a separate PostgreSQL 16.16 service under the [PostgreSQL License](https://www.postgresql.org/about/licence/). Base image packages, system libraries, compiler-provided code, database images and final image layers still need artifact-specific review. |
| Models and development tools | Model services are opt-in HTTP endpoints. No SDK, weights or terms of service from a provider are included. Review the provider’s handling of submitted data separately. TypeScript 7.0.2 (Apache-2.0) is a workspace checking tool. |

## Reproduce the package counts

Run [Cargo metadata](https://doc.rust-lang.org/cargo/commands/cargo-metadata.html) from the repository root. The output can contain local absolute paths, so keep it private.

```sh
cargo metadata --locked --format-version 1 --manifest-path GameServer/Cargo.toml --features model-http
cargo metadata --locked --format-version 1 --manifest-path GameServer/compute/Cargo.toml
```

With Cargo 1.100.0, exclude `resolve.root`, use the root node’s `dependencies` for direct IDs and count the remaining external IDs as transitive. With `--filter-platform aarch64-apple-darwin` the graphs contained 184 and 102 external IDs. Both `aarch64-unknown-linux-gnu` and `x86_64-unknown-linux-gnu` yielded 183 and 103. `x86_64-pc-windows-msvc` yielded 185 and 102. These are dependency resolutions for the stated targets. No cross-platform build, vulnerability audit or independent legal review is implied.

Omit `--features model-http` from the server command to check the default configuration. It resolves to 135 external IDs on `aarch64-apple-darwin` and 134 on each of the two Linux targets and the Windows target above.
