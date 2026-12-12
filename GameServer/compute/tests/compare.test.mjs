// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { advanceBall } from "../../rules/dribble.ts";

const root = fileURLToPath(new URL("../", import.meta.url));

function run(command, args, input) {
  const result = spawnSync(command, args, {
    cwd: root, input, encoding: "utf8", timeout: 180_000, maxBuffer: 512 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return result;
}

function compile(source, output, ...flags) {
  const result = run("rustc", [
    "--edition=2024", "--target=wasm32-unknown-unknown", "--crate-type=cdylib",
    "-O", "-Cpanic=abort", "-Clink-arg=-zstack-size=65536", "-Cstrip=symbols",
    ...flags, source, "-o", output,
  ]);
  assert.equal(result.status, 0, result.stderr);
}

function digest(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

test("the Rust host admits only bounded, pinned batch computations", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "egret-dribble-"));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  const wasm = join(directory, "ball.wasm");
  compile("guest.rs", wasm);

  // Obtain the actual executable path even with a caller-provided Cargo target directory.
  const build = run("cargo", ["build", "--quiet", "--locked", "--message-format=json"]);
  assert.equal(build.status, 0, build.stderr);
  const host = build.stdout.trim().split("\n").map(line => JSON.parse(line)).find(
    item => item.target?.name === "egret-dribble-compute" && item.executable,
  )?.executable;
  assert.ok(host, "Cargo reported no host executable");
  const invoke = (input, file = wasm, pin = digest(file)) => run(host, [file, pin], input);
  const reject = (error, ...args) => {
    const result = invoke(...args);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, error);
  };
  const valid = "[[100,500,1,-1]]";

  await t.test("the same 256 vectors produce the TypeScript positions", () => {
    const rows = [];
    for (const x of [0, 500, 1000]) for (const y of [0, 500, 1000]) {
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) rows.push([x, y, dx, dy]);
    }
    for (let i = 0; i < 31; i++) rows.push([i, 1000 - i, -2, 1]);
    const expected = rows.map(([x, y, dx, dy]) => {
      const next = advanceBall({ x, y }, { x: dx, y: dy });
      return [next.x, next.y];
    });
    const input = JSON.stringify(rows);
    const result = invoke(input);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), expected);
    assert.equal(invoke(input).stdout, result.stdout);
    assert.deepEqual(JSON.parse(invoke(valid).stdout), [[108, 492]]);
  });

  await t.test("authenticates bytes and bounds the protocol", () => {
    reject(/module hash/, valid, wasm, "0".repeat(64));
    const large = join(directory, "large.wasm");
    writeFileSync(large, Buffer.alloc(128 * 1024 + 1));
    reject(/module size/, valid, large);
    // Minimal module declaring an empty function imported from x.y.
    const imported = join(directory, "import.wasm");
    writeFileSync(imported, Uint8Array.of(
      0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 7, 1, 1, 120, 1, 121, 0, 0,
    ));
    reject(/imports are disabled/, valid, imported);
    reject(/input size/, valid + " ".repeat(16 * 1024));
    reject(/batch size/, "[]");
    reject(/batch size/, JSON.stringify(Array(257).fill([0, 0, 1, 0])));
    for (const row of [[0, -1, 1, 0], [1001, 0, 1, 0], [0, 0, 0, 3], [1, 1, -3, 1]]) {
      reject(/input range/, JSON.stringify([row]));
    }
    for (const bad of ["[[0,1,2]]", "[[0,1,2,1.5]]", "{}"]) reject(/input format/, bad);
  });

  await t.test("a real guest is stopped by the instruction and memory budgets", () => {
    const fixture = join(directory, "limit.wasm");
    compile("tests/fixtures/refusal.rs", fixture);
    reject(/fuel/, valid, fixture);
    compile("tests/fixtures/refusal.rs", fixture, "-Clink-arg=--initial-memory=524288");
    reject(/memory/, valid, fixture);
  });

  await t.test("a guest cannot increase the reply length or return out-of-bounds positions", () => {
    const fixture = join(directory, "invalid.wasm");
    compile("tests/fixtures/refusal.rs", fixture, "--cfg", "bad_count");
    reject(/output count/, valid, fixture);
    compile("tests/fixtures/refusal.rs", fixture, "--cfg", "bad_position");
    reject(/output range/, valid, fixture);
    compile("tests/fixtures/refusal.rs", fixture, "--cfg", "bad_offset");
    reject(/input buffer/, valid, fixture);
  });
});
