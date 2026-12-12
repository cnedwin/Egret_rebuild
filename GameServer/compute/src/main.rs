// SPDX-License-Identifier: Apache-2.0
use std::fs::File;
use std::io::{self, Read};

use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use wasmtime::{Config, Engine, Instance, Module, Store, StoreLimitsBuilder};

const MAX_MODULE: usize = 128 * 1024;
const MAX_INPUT: usize = 16 * 1024;
const MAX_MEMORY: usize = 256 * 1024;
const MAX_ROWS: usize = 256;
const FUEL: u64 = 100_000;
type Row = [i32; 4];

fn read_bytes(reader: impl Read, limit: usize, name: &str) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= limit, "{name} size exceeds {limit} bytes");
    Ok(bytes)
}

fn batch(reader: impl Read) -> Result<Vec<Row>> {
    let data = read_bytes(reader, MAX_INPUT, "input")?;
    let rows: Vec<Row> = serde_json::from_slice(&data).context("invalid input format")?;
    ensure!((1..=MAX_ROWS).contains(&rows.len()), "invalid batch size");
    for &[x, y, dx, dy] in &rows {
        ensure!(
            (0..=1000).contains(&x)
                && (0..=1000).contains(&y)
                && (-2..=2).contains(&dx)
                && (-2..=2).contains(&dy),
            "invalid input range"
        );
    }
    Ok(rows)
}

// The pin comes from the trusted build manifest. Check exactly the bytes we compile.
fn compile(bytes: &[u8], pin: &str) -> Result<Module> {
    ensure!(
        format!("{:x}", Sha256::digest(bytes)) == pin,
        "module hash mismatch"
    );
    let mut config = Config::new();
    config
        .consume_fuel(true)
        .max_wasm_stack(64 * 1024)
        .memory_reservation(MAX_MEMORY as u64)
        .wasm_relaxed_simd(false)
        .wasm_simd(false)
        .wasm_multi_memory(false)
        .wasm_memory64(false);
    let module = Module::new(&Engine::new(&config)?, bytes)?;
    ensure!(
        module.imports().next().is_none(),
        "guest imports are disabled"
    );
    Ok(module)
}

fn advance(module: &Module, rows: &[Row]) -> Result<Vec<[i32; 2]>> {
    let limits = StoreLimitsBuilder::new()
        .memory_size(MAX_MEMORY)
        .instances(1)
        .memories(1)
        .tables(1)
        .table_elements(16)
        .trap_on_grow_failure(true)
        .build();
    // Charge initialization and both calls to the same fresh store.
    let mut store = Store::new(module.engine(), limits);
    store.limiter(|limits| limits);
    store.set_fuel(FUEL)?;
    let guest = Instance::new(&mut store, module, &[])?;
    let memory = guest
        .get_memory(&mut store, "memory")
        .context("missing memory")?;
    let buffer = guest.get_typed_func::<(), u32>(&mut store, "egret_buffer")?;
    let step = guest.get_typed_func::<u32, u32>(&mut store, "egret_advance")?;
    let offset = buffer.call(&mut store, ())? as usize;

    // Never use a guest-reported count to size a host read or allocation.
    let mut bytes: Vec<u8> = rows
        .iter()
        .flatten()
        .flat_map(|value| value.to_le_bytes())
        .collect();
    memory
        .write(&mut store, offset, &bytes)
        .context("input buffer outside guest memory")?;
    let count = step.call(&mut store, rows.len() as u32)?;
    ensure!(count as usize == rows.len(), "invalid output count");
    memory.read(&store, offset, &mut bytes)?;
    let mut positions = Vec::with_capacity(rows.len());
    for row in bytes.as_chunks::<{ size_of::<Row>() }>().0 {
        let x = i32::from_le_bytes(row[..4].try_into()?);
        let y = i32::from_le_bytes(row[4..8].try_into()?);
        ensure!(
            (0..=1000).contains(&x) && (0..=1000).contains(&y),
            "invalid output range"
        );
        positions.push([x, y]);
    }
    Ok(positions)
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args_os().collect();
    ensure!(
        args.len() == 3,
        "usage: egret-dribble-compute MODULE.wasm SHA256"
    );
    let bytes = read_bytes(File::open(&args[1])?, MAX_MODULE, "module")?;
    let rows = batch(io::stdin().lock())?;
    let module = compile(&bytes, args[2].to_str().context("invalid module hash")?)?;
    let positions = advance(&module, &rows)?;
    println!("{}", serde_json::to_string(&positions)?);
    Ok(())
}
