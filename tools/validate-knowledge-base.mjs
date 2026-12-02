// SPDX-License-Identifier: Apache-2.0
// Structural knowledge-base validator in pure Node without PowerShell runtime dependency.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { samePhysicalPath } from './lib/file-identity.mjs';

export const repository = fileURLToPath(new URL('..', import.meta.url));

// Public reading links may reference only these eleven files outside the KB.
// Resolve exact targets from the KB's repository parent; no directory is allowed.
const REPOSITORY_READING_FILES = [
  'examples/canvas-text/README.md',
  'examples/canvas-text/README.zh-CN.md',
  'examples/canvas-text/assets/Ahem-COPYING.txt',
  'examples/canvas-text/assets/Ahem-README.txt',
  'examples/canvas-text/assets/provenance.json',
  'examples/hit-test/README.md',
  'examples/hit-test/README.zh-CN.md',
  'examples/anchored-atlas-playback/README.md',
  'examples/anchored-atlas-playback/README.zh-CN.md',
  'examples/bitmap-button/README.md',
  'examples/bitmap-button/README.zh-CN.md'
];

const PREFIX_MAP = {
  requirements: 'R',
  decisions: 'D',
  hypotheses: 'H',
  deliverables: 'V',
  sources: 'S'
};

const STATUS_MAP = {
  requirements: ['confirmed', 'proposed', 'superseded', 'withdrawn'],
  decisions: ['proposed', 'accepted', 'rejected', 'superseded'],
  hypotheses: ['untested', 'supported', 'refuted', 'inconclusive'],
  deliverables: ['planned', 'in_progress', 'implemented', 'accepted', 'initial_documentation_delivered', 'superseded']
};

const REF_MAP = {
  requirementIds: 'R',
  decisionIds: 'D',
  hypothesisIds: 'H',
  deliveryIds: 'V',
  sourceIds: 'S',
  dependsOn: 'V'
};

const LIMITATIONS = [
  'External URLs and heading anchors not fetched or checked.',
  'Marker scan is not a complete secrets or licensing audit.',
  'Semantic consistency also requires human/domain review.',
  'No engine, performance, creator, migration or production-host tests run.'
];

const asList = value => (value === null || value === undefined ? [] : Array.isArray(value) ? value : [value]);
const psCount = value => (Array.isArray(value) ? value.length : 1);
const pathKey = value => (process.platform === 'win32' ? value.toLowerCase() : value);

function isInsideDirectory(dir, candidate) {
  const rel = path.relative(dir, candidate);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function readUtf8Text(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
}

function readJson(filePath) {
  return JSON.parse(readUtf8Text(filePath));
}

function walkFiles(dir, out = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function collectStringLeaves(value, out = []) {
  if (value === null || value === undefined) return out;
  if (typeof value === 'string') {
    out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectStringLeaves(entry, out);
    return out;
  }
  if (typeof value === 'object') {
    for (const entry of Object.values(value)) collectStringLeaves(entry, out);
  }
  return out;
}

function isRegularFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

export function validateKnowledgeBase({ root = path.join(repository, 'knowledge-base'), checkOnly = false } = {}) {
  const kbRoot = path.resolve(root);
  const repositoryRoot = path.dirname(kbRoot);
  const repositoryReadingTargets = new Set(
    REPOSITORY_READING_FILES.map(rel => pathKey(path.resolve(repositoryRoot, rel)))
  );

  const issues = [];
  const registryCounts = {};
  const idMap = new Map();
  const allItems = [];
  let localLinkCount = 0;
  let referenceCount = 0;

  // Registry references remain relative to the shared knowledge-base root.
  const current = readJson(path.join(kbRoot, 'Cns/当前版本.json'));
  const validationTargetKey =
    current && typeof current.validation === 'string' && current.validation
      ? pathKey(path.resolve(kbRoot, current.validation))
      : null;

  function checkLocalPath(relative, base, origin) {
    if (typeof relative !== 'string' || !relative.trim()) return;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(relative)) {
      issues.push(`External or absolute path in local reference: ${origin}`);
      return;
    }
    const filePart = relative.split('#', 2)[0];
    if (!filePart || !filePart.trim()) return;
    let unescaped;
    try {
      unescaped = decodeURIComponent(filePart);
    } catch {
      issues.push(`Missing local target: ${origin} -> ${relative}`);
      return;
    }
    const target = path.resolve(base, unescaped);
    const targetKey = pathKey(target);
    const isRepositoryReading = repositoryReadingTargets.has(targetKey);
    if (!isInsideDirectory(kbRoot, target) && !isRepositoryReading) {
      issues.push(`Local reference leaves knowledge base: ${origin} -> ${relative}`);
    } else if (validationTargetKey !== null && targetKey === validationTargetKey) {
      // The generated report may not exist during the first validation run.
      return;
    } else if (!isRegularFile(target)) {
      issues.push(`Missing local target: ${origin} -> ${relative}`);
    }
  }

  for (const field of ['entry', 'roadmap', 'maintenance', 'contribution', 'changelog', 'validation']) {
    if (!current[field]) {
      issues.push(`Missing current-version field: ${field}`);
      continue;
    }
    // The report is generated below; its path is checked after writing.
    if (field !== 'validation') checkLocalPath(current[field], kbRoot, `current.${field}`);
  }

  for (const [kind, registryRel] of Object.entries(current.registries ?? {})) {
    if (!Object.hasOwn(PREFIX_MAP, kind)) {
      issues.push(`Unknown registry: ${kind}`);
      continue;
    }
    checkLocalPath(registryRel, kbRoot, `registry.${kind}`);
    const registry = readJson(path.join(kbRoot, registryRel));
    if (registry.schemaVersion !== 1 || !registry.updatedAt || !registry.authority) {
      issues.push(`Missing registry metadata: ${kind}`);
    }
    const items = asList(registry.items);
    registryCounts[kind] = items.length;
    if (items.length === 0) issues.push(`Empty registry: ${kind}`);
    const expectedId = new RegExp(`^${PREFIX_MAP[kind]}[0-9]{3}$`, 'i');
    for (const item of items) {
      if (typeof item.id !== 'string' || !expectedId.test(item.id) || !item.title) {
        issues.push(`Invalid record: ${kind} / ${item.id ?? ''}`);
      }
      if (idMap.has(item.id)) issues.push(`Duplicate ID: ${item.id}`);
      else idMap.set(item.id, item);

      if (Object.hasOwn(STATUS_MAP, kind) && !STATUS_MAP[kind].includes(item.status)) {
        issues.push(`Invalid status: ${item.id} / ${item.status}`);
      }
      if (!item.doc) issues.push(`Missing document: ${item.id}`);
      checkLocalPath(item.doc, kbRoot, item.id);

      if (
        kind === 'requirements' &&
        (!item.statement || psCount(item.sourceIds) === 0 || psCount(item.deliveryIds) === 0)
      ) {
        issues.push(`Requirement lacks statement, source or delivery: ${item.id}`);
      }
      if (kind === 'decisions' && (!item.proposal || !item.risk || !item.gate)) {
        issues.push(`Decision lacks proposal, risk or gate: ${item.id}`);
      }
      if (
        kind === 'decisions' &&
        item.status === 'accepted' &&
        (!item.acceptedAt || !item.reviewer || psCount(item.evidence) === 0)
      ) {
        issues.push(`Accepted decision lacks review/evidence: ${item.id}`);
      }
      if (kind === 'hypotheses' && (!item.claim || !item.measure)) {
        issues.push(`Hypothesis lacks claim or measurement: ${item.id}`);
      }
      if (kind === 'hypotheses' && item.status !== 'untested' && psCount(item.evidence) === 0) {
        issues.push(`Tested hypothesis lacks evidence: ${item.id}`);
      }
      if (kind === 'deliverables') {
        if (!item.kind || !item.implementation || !item.acceptance || psCount(item.acceptanceCriteria) === 0) {
          issues.push(`Delivery lacks implementation/acceptance fields: ${item.id}`);
        }
        for (const artifact of asList(item.artifacts)) {
          if (artifact !== current.validation) checkLocalPath(artifact, kbRoot, item.id);
        }
        if (
          item.status === 'accepted' &&
          (item.acceptance !== 'passed' || psCount(item.artifacts) === 0 || psCount(item.evidence) === 0)
        ) {
          issues.push(`Accepted delivery lacks passing evidence: ${item.id}`);
        }
        if (item.kind !== 'documentation' && item.status === 'initial_documentation_delivered') {
          issues.push(`Product marked as documentation delivery: ${item.id}`);
        }
      }
      if (kind === 'sources' && (!item.type || !item.scope || !item.limit || !item.researchCheckedAt)) {
        issues.push(`Source lacks type/date/scope/limit: ${item.id}`);
      }
      allItems.push(item);
    }
  }

  for (const kind of Object.keys(PREFIX_MAP)) {
    if (!Object.hasOwn(registryCounts, kind)) issues.push(`Missing registry: ${kind}`);
  }

  for (const item of allItems) {
    for (const [field, expectedPrefix] of Object.entries(REF_MAP)) {
      const prefixPattern = new RegExp(`^${expectedPrefix}`, 'i');
      for (const ref of asList(item[field])) {
        if (!ref) continue;
        referenceCount++;
        if (!idMap.has(ref) || !prefixPattern.test(String(ref))) {
          issues.push(`Invalid record reference: ${item.id}.${field} -> ${ref}`);
        }
      }
    }
    if (item.supersedes && !idMap.has(item.supersedes)) {
      issues.push(`Unknown superseded ID: ${item.id}`);
    }
  }

  // Dependencies describe final acceptance, not the order of every prototype.
  const visiting = new Set();
  const visited = new Set();
  function checkDependency(id) {
    if (visiting.has(id)) {
      issues.push(`Delivery dependency cycle at ${id}`);
      return;
    }
    if (visited.has(id) || !idMap.has(id)) return;
    visiting.add(id);
    for (const dep of asList(idMap.get(id).dependsOn)) {
      if (dep) checkDependency(dep);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const item of allItems) {
    if (typeof item.id === 'string' && /^V/i.test(item.id)) checkDependency(item.id);
  }

  const allFiles = walkFiles(kbRoot);
  const docs = allFiles.filter(file => path.extname(file).toLowerCase() === '.md');
  for (const file of docs) {
    const body = readUtf8Text(file);
    // Ignore examples and code fences for link/ID checks.
    const prose = body.replace(/^```[^\r\n]*\r?\n[\s\S]*?^```[ \t]*\r?$/gm, '');
    const baseDir = path.dirname(file);
    const fileName = path.basename(file);
    for (const match of prose.matchAll(/\[[^\]\r\n]*\]\(([^)\r\n]+)\)/g)) {
      const link = match[1].trim().replace(/^[<>]+|[<>]+$/g, '');
      if (/^(?:https?:\/\/|mailto:)/i.test(link) || link.startsWith('#')) continue;
      localLinkCount++;
      checkLocalPath(link, baseDir, fileName);
    }
    for (const match of prose.matchAll(/(?<![A-Za-z0-9])[RDHVS][0-9]{3}(?![A-Za-z0-9])/g)) {
      if (!idMap.has(match[0])) issues.push(`Unknown document ID: ${fileName} / ${match[0]}`);
    }
  }

  const reportPath = path.resolve(kbRoot, String(current.validation ?? ''));
  if (!isInsideDirectory(kbRoot, reportPath)) throw Error('Report path leaves knowledge base');
  const reportKey = pathKey(reportPath);

  const candidateFiles = allFiles.filter(file => {
    const ext = path.extname(file).toLowerCase();
    return (ext === '.md' || ext === '.json') && pathKey(file) !== reportKey;
  });

  for (const file of candidateFiles) {
    const ext = path.extname(file).toLowerCase();
    // Inspect decoded JSON strings; encoded JavaScript newlines are not UNC paths.
    const scanBodies = ext === '.json' ? collectStringLeaves(readJson(file)) : [readUtf8Text(file)];
    let hasPath = false;
    let hasCredential = false;
    for (const scanBody of scanBodies) {
      if (/(?<![A-Za-z])[A-Za-z]:[\\/]/.test(scanBody) || /\\\\[^\s\\]+\\/.test(scanBody)) hasPath = true;
      if (
        /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(scanBody) ||
        /(?:password|secret|token)\s*[=:]\s*["'][A-Za-z0-9_+/=-]{12,}/i.test(scanBody)
      ) {
        hasCredential = true;
      }
    }
    const fileName = path.basename(file);
    if (hasPath) issues.push(`Private absolute path marker in public candidate: ${fileName}`);
    if (hasCredential) issues.push(`Possible credential marker in public candidate: ${fileName}`);
  }

  const hashes = [];
  for (const file of allFiles) {
    if (pathKey(file) === reportKey) continue;
    // Keep owner-relative POSIX spelling and one SHA representation; hash raw bytes.
    hashes.push({
      path: path.relative(kbRoot, file).replaceAll('\\', '/'),
      sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    });
  }

  const report = {
    schemaVersion: 1,
    knowledgeBaseVersion: current.version,
    checkedAtUtc: new Date().toISOString(),
    status: issues.length === 0 ? 'passed' : 'failed',
    scope: 'documentation_structure_only',
    registryCounts,
    markdownFiles: docs.length,
    localLinksChecked: localLinkCount,
    registryReferencesChecked: referenceCount,
    publicCandidateFilesScanned: candidateFiles.length,
    issues,
    fileHashes: hashes,
    limitations: LIMITATIONS
  };

  // Hooks validate the current tree without rewriting tracked historical evidence.
  if (!checkOnly) {
    const json = JSON.stringify(report, null, 2).replaceAll('\r\n', '\n').replace(/\n+$/, '') + '\n';
    fs.writeFileSync(reportPath, json, 'utf8');
  }

  const summary = `KB ${current.version}: ${report.status}; records=${allItems.length}; markdown=${docs.length}; links=${localLinkCount}; references=${referenceCount}; issues=${issues.length}`;
  return { report, summary, issues };
}

export function parseValidateArgs(argv) {
  let root = path.join(repository, 'knowledge-base');
  let sawRoot = false;
  let checkOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--check-only' || arg === '-CheckOnly') && !checkOnly) {
      checkOnly = true;
    } else if ((arg === '--root' || arg === '-Root') && !sawRoot && i + 1 < argv.length) {
      root = argv[++i];
      sawRoot = true;
    } else if (arg.startsWith('--root=') && !sawRoot && arg.length > '--root='.length) {
      root = arg.slice('--root='.length);
      sawRoot = true;
    } else {
      throw new TypeError('Usage: node tools/validate-knowledge-base.mjs [--root <dir>] [--check-only]');
    }
  }
  return { root, checkOnly };
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const options = parseValidateArgs(process.argv.slice(2));
  const { summary, issues } = validateKnowledgeBase(options);
  console.log(summary);
  if (issues.length > 0) {
    for (const issue of issues) console.log(issue);
    process.exitCode = 1;
  }
}
