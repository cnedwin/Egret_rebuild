// SPDX-License-Identifier: Apache-2.0
// Build source-bound Egret Migrate registry archives, portable Agent skill ZIP and release manifest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { archiveName } from './pack-release.mjs';
import { MIGRATE_VERSION, packMigrate } from './egret-migrate/pack.mjs';
import { samePhysicalPath } from './lib/file-identity.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const distribution = path.join(root, 'tools/migrate-distribution');
const skillDir = path.join(root, 'tools/egret-migrate/skill');
const hash = (bytes, algorithm = 'sha256', encoding = 'hex') => createHash(algorithm).update(bytes).digest(encoding);
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

// Deterministic uncompressed ZIP writer (1980-01-01 DOS timestamp, POSIX 0644 mode) so the
// portable Codex / Claude Code / WorkBuddy skill archive is byte-identical across platforms.
function writeDeterministicStoredZip(destination, entries) {
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of sorted) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = zlib.crc32(data) >>> 0;
    const dosTime = 0;
    const dosDate = (0 << 9) | (1 << 5) | 1; // 1980-01-01 00:00:00

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);
    localParts.push(local, data);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // UNIX creator
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);
    centralParts.push(central);

    offset += local.length + data.length;
  }

  const centralBytes = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  fs.writeFileSync(destination, Buffer.concat([...localParts, centralBytes, end]));
}

export async function packMigrateRelease({ esbuild, npm, version = MIGRATE_VERSION, sourceCommit, out }) {
  assert.match(version, /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/, 'Use a stable Migrate version');
  assert.equal(version, MIGRATE_VERSION, `Expected version ${MIGRATE_VERSION} matching tools/egret-migrate/pack.mjs`);
  assert.match(sourceCommit, /^[a-f0-9]{40}$/, 'Expected a 40-character lowercase source commit SHA');
  assert(esbuild, 'Provide --esbuild <module>');
  const resolvedOut = path.resolve(out);
  assert(!fs.existsSync(resolvedOut), 'Output directory already exists');

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-release-'));
  try {
    const product = path.join(work, 'release');
    fs.mkdirSync(product);

    const skillZipName = `egret-migrate-skill-${version}.zip`;
    const skillZipPath = path.join(product, skillZipName);
    writeDeterministicStoredZip(skillZipPath, [
      { name: 'egret-migrate/SKILL.md', data: fs.readFileSync(path.join(skillDir, 'SKILL.md')) },
      { name: 'egret-migrate/SKILL.zh-CN.md', data: fs.readFileSync(path.join(skillDir, 'SKILL.zh-CN.md')) },
      { name: 'egret-migrate/README.md', data: fs.readFileSync(path.join(distribution, 'README.md')) },
      { name: 'egret-migrate/README.zh-CN.md', data: fs.readFileSync(path.join(distribution, 'README.zh-CN.md')) },
      { name: 'egret-migrate/LICENSE', data: fs.readFileSync(path.join(root, 'LICENSE')) },
      { name: 'egret-migrate/NOTICE', data: fs.readFileSync(path.join(root, 'NOTICE')) }
    ]);
    const skillZipBytes = fs.readFileSync(skillZipPath);
    const skillArchive = {
      file: skillZipName,
      bytes: skillZipBytes.length,
      sha256: hash(skillZipBytes)
    };

    const packages = [];
    for (const registry of ['npm', 'github']) {
      const stageOut = path.join(work, 'pack-' + registry);
      await packMigrate({
        esbuild,
        npm,
        version,
        scope: registry,
        readmeDir: distribution,
        skipReportFile: true,
        out: stageOut
      });
      const name = registry === 'npm' ? '@egret/migrate' : '@cnedwin/egret-migrate';
      const file = archiveName(name, version);
      fs.copyFileSync(path.join(stageOut, file), path.join(product, file));
      const data = fs.readFileSync(path.join(product, file));
      packages.push({
        name,
        registry,
        file,
        bytes: data.length,
        sha256: hash(data),
        integrity: 'sha512-' + hash(data, 'sha512', 'base64')
      });
    }

    const checksumEntries = [skillArchive, ...packages].sort((a, b) => a.file.localeCompare(b.file));
    fs.writeFileSync(
      path.join(product, 'SHA256SUMS'),
      checksumEntries.map(row => `${row.sha256}  ${row.file}\n`).join(''),
      'utf8'
    );

    const release = {
      schemaVersion: 1,
      version,
      sourceCommit,
      skillArchive,
      packages
    };
    writeJson(path.join(product, 'migrate-release.json'), release);

    fs.mkdirSync(resolvedOut, { recursive: true });
    for (const file of fs.readdirSync(product)) {
      fs.copyFileSync(path.join(product, file), path.join(resolvedOut, file));
    }
    return release;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const options = {};
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const key = {
      '--esbuild': 'esbuild',
      '--npm': 'npm',
      '--version': 'version',
      '--source-commit': 'sourceCommit',
      '--out': 'out'
    }[args[i]];
    assert(key && !(key in options) && args[i + 1], 'Invalid option: ' + args[i]);
    options[key] = args[i + 1];
  }
  assert(options.esbuild && options.version && options.sourceCommit && options.out, 'Missing required arguments');
  const release = await packMigrateRelease(options);
  console.log(JSON.stringify(release, null, 2));
}
