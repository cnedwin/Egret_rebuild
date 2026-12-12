// SPDX-License-Identifier: Apache-2.0
//! Standalone business adapter. Run beside an existing loopback EGS service.
#[cfg(feature = "model-http")]
mod egs;
#[cfg(feature = "model-http")]
mod identity;
#[cfg(feature = "model-http")]
mod limits;
#[cfg(feature = "model-http")]
mod parties;
#[cfg(feature = "model-http")]
mod registry;
#[cfg(feature = "model-http")]
mod saves;
#[cfg(feature = "model-http")]
#[path = "../../src/seats.rs"]
mod seats;
#[cfg(feature = "model-http")]
mod service;
#[cfg(feature = "model-http")]
#[path = "../../src/services.rs"]
mod services;
#[cfg(feature = "model-http")]
mod state;

#[cfg(feature = "model-http")]
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    service::run().await
}

#[cfg(not(feature = "model-http"))]
fn main() -> anyhow::Result<()> {
    anyhow::bail!("Build the lobby example with --features model-http")
}
