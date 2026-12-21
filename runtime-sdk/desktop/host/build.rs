// SPDX-License-Identifier: Apache-2.0
//! Export the two symbols that ask the switchable-graphics drivers of hybrid
//! laptops to run the executable on the discrete GPU. They are defined in
//! `src/main.rs`; the MSVC linker exports them by name.
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if os == "windows" && env == "msvc" {
        for symbol in ["NvOptimusEnablement", "AmdPowerXpressRequestHighPerformance"] {
            println!("cargo:rustc-link-arg-bins=/EXPORT:{symbol},DATA");
        }
    }
}
