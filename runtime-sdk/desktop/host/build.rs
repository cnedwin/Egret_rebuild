// SPDX-License-Identifier: Apache-2.0
//! Export the two symbols that ask the switchable-graphics drivers of hybrid
//! laptops to run the executable on the discrete GPU. They are defined in
//! `src/main.rs`; the MSVC linker exports them by name.
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rustc-check-cfg=cfg(egret_live_rays)");
    println!("cargo:rerun-if-env-changed=EGRET_LIVE_RAYS_DIR");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if os == "windows" && env == "msvc" {
        // This bridge is opt-in and links only the explicitly supplied x64 archive. No
        // scene path, system search or runtime DLL loading selects the implementation.
        if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("x86_64") {
            if let Some(dir) = std::env::var_os("EGRET_LIVE_RAYS_DIR") {
                let dir = std::path::PathBuf::from(dir);
                let archive = dir.join("egret_live.lib");
                assert!(dir.is_absolute() && archive.is_file(), "EGRET_LIVE_RAYS_DIR needs an absolute directory containing egret_live.lib");
                println!("cargo:rerun-if-changed={}", archive.display());
                println!("cargo:rustc-cfg=egret_live_rays");
                println!("cargo:rustc-link-search=native={}", dir.display());
                println!("cargo:rustc-link-lib=static=egret_live");
                for library in ["d3d12", "dxgi", "kernel32"] {
                    println!("cargo:rustc-link-lib={library}");
                }
            }
        }
        for symbol in ["NvOptimusEnablement", "AmdPowerXpressRequestHighPerformance"] {
            println!("cargo:rustc-link-arg-bins=/EXPORT:{symbol},DATA");
        }
    }
}
