import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseShard, selectShard } from "./lib/test-shards.mjs";
import { EVIDENCE_TESTS } from "./lib/evidence-lane.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const options = process.argv.slice(2);
// --list prints the selected files and runs nothing.
const listOnly = options.includes("--list"), shards = options.filter(option => option !== "--list");
if (options.length - shards.length > 1 || shards.length > 1 || shards.some(option => !option.startsWith("--shard="))) throw new TypeError("Usage: node tools/test.mjs [--shard=<index>/<count>] [--list]");
// A test file bound to one exact set of product bytes is evidence: tools/evidence.mjs runs it and reports.
// Test files sit in one folder per area of the engine. helpers/, fixtures/ and types/ hold what tests use, and
// publication/ holds the repository checks that tools/prepush.mjs runs by name.
const areas = readdirSync(new URL("../tests", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !["helpers", "fixtures", "types", "publication"].includes(entry.name))
  .map((entry) => entry.name);
const files = areas
  .flatMap((area) => readdirSync(new URL(`../tests/${area}`, import.meta.url)).filter((name) => name.endsWith(".test.mjs")).map((name) => `tests/${area}/${name}`))
  .sort()
  .filter((file) => !EVIDENCE_TESTS.includes(file));
// The optional SDK stays outside the four-core DAG but participates in normal delivery.
files.push(...readdirSync(new URL('../packages/spine/test',import.meta.url)).filter(name=>name.endsWith('.test.mjs')).sort().map(name=>'packages/spine/test/'+name));
// Slowest files as measured on hosted Windows. They are dealt before the rest, one row per round,
// so each of four shards receives one file from every row.
const slow = [
  "tests/repository/boundaries.test.mjs", "tests/project/project-boundaries.test.mjs", "tests/text/canvas-text-provider-boundaries.test.mjs", "tests/resources/asset-group-boundaries.test.mjs",
  "tests/rendering/shared-retention-private.test.mjs", "tests/kit/byte-reader-boundaries.test.mjs", "tests/text/text-field-boundaries.test.mjs", "tests/repository/native-import-lexer.test.mjs",
  "tests/kit/byte-writer-boundaries.test.mjs", "tests/time/tween-boundaries.test.mjs", "tests/rendering/shared-frame-upload-webgpu.test.mjs", "tests/project/project-restore.test.mjs",
  "tests/rendering/shared-frame-upload-webgl2.test.mjs", "tests/display/nine-slice-boundaries.test.mjs"
];
let selected = files;
if (shards.length === 1) {
  const { index, count } = parseShard(shards[0].slice("--shard=".length));
  selected = selectShard(files, index, count, slow);
  // One shard is never the suite: the caller must run every index of the same count.
  if (!listOnly) console.log(`Test shard ${index}/${count}: ${selected.length} of ${files.length} files; the complete suite is all ${count} shards.`);
  if (selected.length === 0) throw new Error("An empty shard cannot report a pass");
}
// Print in one write and end normally: an early exit can cut off output that a pipe has not taken yet.
if (listOnly) process.stdout.write(selected.map((file) => file + "\n").join(""));
else {
  const result = spawnSync(process.execPath, ["--test", ...selected], { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
