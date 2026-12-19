# SPDX-License-Identifier: Apache-2.0
FROM rust:1.100.0-bookworm@sha256:75d26c23c24cc6ea1cdabf0714a6bff8fd7bf3248716043fd7ae86dac7f41b94 AS compiler
WORKDIR /src/GameServer
COPY GameServer/Cargo.lock GameServer/Cargo.toml ./
COPY GameServer/src/ src/
COPY GameServer/rules/questDesign.ts rules/questDesign.ts
COPY GameServer/authoring/ authoring/
COPY GameServer/storage/schema.sql storage/schema.sql
ARG EGS_MODEL_HTTP=0
RUN case "$EGS_MODEL_HTTP" in \
      0) cargo build --release --locked --bin egs ;; \
      1) cargo build --release --locked --bin egs --features model-http ;; \
      *) echo 'EGS_MODEL_HTTP must be 0 or 1' >&2; exit 2 ;; \
    esac

FROM node:26.7.0-bookworm-slim@sha256:4db36457f406501e6f608802e5da617e5fbd0e80b75901b6a09de1ae5a667d32 AS runtime
WORKDIR /app
COPY --from=compiler /src/GameServer/target/release/egs /usr/local/bin/egs

FROM runtime AS package
COPY LICENSE NOTICE ./
COPY third-party/robust-predicates-3.0.3.LICENSE third-party/jsonc-parser-3.3.1.LICENSE third-party/
COPY Wing/vendor/egret2d/egret2d.mjs Wing/vendor/egret2d/egret2d.mjs
COPY GameServer/game.json GameServer/worker.mjs GameServer/
COPY GameServer/rules/ GameServer/rules/
COPY GameServer/client/ GameServer/client/
COPY GameServer/play/ GameServer/play/
USER node
RUN egs --project /app/GameServer build --output /tmp/egs-package

FROM runtime
COPY --from=package /tmp/egs-package/ GameServer/
USER node
EXPOSE 8787
ENTRYPOINT ["/usr/local/bin/egs", "--project", "/app/GameServer"]
