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
import { evaluate } from "../../rules/index.ts";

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

  await t.test("one complete dribble match agrees with the pinned batch at every 50 ms step", t => {
    // Both players hold right. These positions are fixed independently of either implementation.
    const rows = Array.from({ length: 48 }, (_, i) => [100 + 16 * i, 500, 2, 0]);
    const input = JSON.stringify(rows);
    const pin = digest(wasm);
    const result = invoke(input, wasm, pin);
    assert.equal(result.status, 0, result.stderr);
    const actual = JSON.parse(result.stdout);
    assert.equal(actual.length, 48);

    let state = null;
    let seq = 0;
    function send(nowMs, seat, type, payload = {}) {
      const next = evaluate({
        game: "dribble", state, input: { seat, type, payload },
        ctx: { seed: 42, seq: String(++seq), nowMs, config: {} },
      });
      assert.equal(next.error, undefined);
      state = next.state;
      return next;
    }
    send(0, "system", "init");
    send(0, "p1", "start");
    send(0, "p1", "move", { x: 1, y: -1 });
    send(0, "p2", "move", { x: 1, y: 1 });
    for (let tick = 1; tick <= 48; tick++) {
      const frame = send(tick * 50, "system", "tick");
      const expected = [100 + 16 * tick, 500];
      const last = tick === 48;
      assert.deepEqual(actual[tick - 1], expected, "WASM position at tick " + tick);
      assert.equal(frame.winner, last ? "team" : undefined);
      assert.deepEqual(frame.events, [{ type: last ? "finish" : "tick", tick }]);
      for (const seat of ["p1", "p2", "spectator"]) {
        const view = frame.views[seat];
        assert.equal(view.tick, tick);
        assert.deepEqual([view.ball.x, view.ball.y], actual[tick - 1], seat + " at tick " + tick);
        assert.equal(view.phase, last ? "finished" : "playing");
        assert.equal(view.winner, last ? "team" : null);
      }
    }

    // Report separate costs. The CLI includes a new process, IPC, hash check, compilation
    // and execution. The in-process TypeScript loop measures only the position kernel.
    const samples = 9;
    const ts = [], cli = [];
    for (let i = 0; i < samples; i++) {
      const start = performance.now();
      const positions = rows.map(([x, y, dx, dy]) => advanceBall({ x, y }, { x: dx, y: dy }));
      ts.push(performance.now() - start);
      assert.deepEqual(positions.map(ball => [ball.x, ball.y]), actual);
      const launch = performance.now();
      const repeat = invoke(input, wasm, pin);
      cli.push(performance.now() - launch);
      assert.equal(repeat.status, 0, repeat.stderr);
      assert.equal(repeat.stdout, result.stdout);
    }
    const medianMs = times => Number(times.toSorted((a, b) => a - b)[Math.floor(samples / 2)].toFixed(4));
    t.diagnostic(JSON.stringify({
      rows: rows.length, samples, moduleSha256: pin, moduleBytes: readFileSync(wasm).length,
      inputBytes: Buffer.byteLength(input), outputBytes: Buffer.byteLength(result.stdout),
      tsKernelMedianMs: medianMs(ts), wasmCliMedianMs: medianMs(cli),
    }));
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
