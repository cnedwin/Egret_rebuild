// SPDX-License-Identifier: Apache-2.0
// The one result object every `egret` command gives with --json, its exit codes and its diagnostic codes.
//
//   {
//     "schemaVersion": 2,
//     "command": "export",            the command as it was named
//     "target": "wechat",             export only
//     "ok": true,                     exitCode is 0
//     "exitCode": 0,                  0 done, 1 failed, 2 usage, 3 not available
//     "summary": "...",               one sentence (serve, build, export and doctor)
//     "outputs": [ { "kind": "file" | "folder" | "url", "path" | "url": "...", "description": "..." } ],
//     "diagnostics": [ { "severity": "error" | "warning" | "info", "code": "EGRET_CLI_...", "message": "..." } ],
//     "counts": { ... },              check and verify: the numbers of the run
//     "delegate": { "script" | "module": "<repository path>", "function" | "args": ... },
//     "details": { ... },             with --detail: what the delegate itself reported, such as verify's whole report
//     "omitted": { "fields": ["details"], "flag": "--detail" },   what --detail would add
//     "text": "..."                   the human text of the commands that print one (guide, card, list, ...)
//   }
//
// schemaVersion, command, ok, exitCode, outputs and diagnostics are always present. A field is added, never renamed or
// given another meaning, without a new schemaVersion. Version 2 prints each fact once: `details` only with --detail
// (`omitted` says so), check's findings only as diagnostics, and verify's report no longer as its text. The engine copy
// of a game carries this file with tools/egret.mjs.

/** The version of the result object's shape. */
export const RESULT_SCHEMA_VERSION = 2;

/** The option that keeps `details` in the result. */
export const DETAIL_FLAG = '--detail';

/** The exit codes of `egret`. */
export const EXIT = Object.freeze({
  /** The command did what it was asked. */
  OK: 0,
  /** It ran and failed, or something it needs is missing: a check failed, a delegate exited with an error. */
  FAILED: 1,
  /** The command line is wrong: an unknown command or option, a missing value, an output that exists already. */
  USAGE: 2,
  /** Nothing here implements the request: a target without an exporter for the folder, or a checkout-only command. */
  UNAVAILABLE: 3
});

/** The diagnostic codes `egret` itself gives. A command's own findings (`check`) keep the codes of their rules. */
export const CODES = Object.freeze({
  USAGE: 'EGRET_CLI_USAGE',
  FAILED: 'EGRET_CLI_FAILED',
  UNAVAILABLE: 'EGRET_CLI_UNAVAILABLE',
  CHECKOUT_REQUIRED: 'EGRET_CLI_CHECKOUT_REQUIRED',
  PREREQUISITE: 'EGRET_CLI_PREREQUISITE_MISSING',
  DELEGATE_FAILED: 'EGRET_CLI_DELEGATE_FAILED',
  DELEGATE_WARNING: 'EGRET_CLI_DELEGATE_WARNING',
  NEXT_STEP: 'EGRET_CLI_NEXT_STEP',
  DOCTOR_CHECK: 'EGRET_CLI_DOCTOR_CHECK',
  VERIFY_CHECK: 'EGRET_CLI_VERIFY_CHECK',
  WECHAT_MAIN_PACKAGE: 'EGRET_CLI_WECHAT_MAIN_PACKAGE_LIMIT',
  WECHAT_TOTAL: 'EGRET_CLI_WECHAT_TOTAL_LIMIT',
  WECHAT_WEBP: 'EGRET_CLI_WECHAT_WEBP',
  WECHAT_REFUSED: 'EGRET_CLI_WECHAT_REFUSED_FILES'
});

/** The diagnostic code that stands for an exit code when a command gives no more than its text. */
const EXIT_CODES = { [EXIT.FAILED]: CODES.FAILED, [EXIT.USAGE]: CODES.USAGE, [EXIT.UNAVAILABLE]: CODES.UNAVAILABLE };

/** One diagnostic: how serious, a stable code, a sentence, and any fields that place it (file, line, card). */
export function diagnostic(severity, code, message, extra = {}) {
  return { severity, code, message, ...extra };
}

/** A result object for `command`; `fields` gives the rest, and `exitCode` decides `ok`. */
export function commandResult(command, { exitCode = EXIT.OK, outputs = [], diagnostics = [], ...fields } = {}) {
  const { target, summary, ...rest } = fields;
  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    command,
    ...(target === undefined ? {} : { target }),
    ok: exitCode === EXIT.OK,
    exitCode,
    ...(summary === undefined ? {} : { summary }),
    outputs,
    diagnostics,
    ...rest
  };
}

/**
 * The result object of a command that prints text (guide, card, list, explain, notes, new): its text, and for a
 * failure one diagnostic with the code of its exit code and the first line of the text.
 */
export function textResult(command, { code, text }, fields = {}) {
  const first = String(text ?? '')
    .split('\n')
    .find(line => line.trim() !== '');
  const diagnostics =
    code === EXIT.OK || EXIT_CODES[code] === undefined
      ? []
      : [diagnostic('error', EXIT_CODES[code], first ?? `${command} exited with ${code}.`)];
  return commandResult(command, { exitCode: code, diagnostics, ...fields, text });
}

/**
 * The result as --json prints it: without --detail, `details` is left out and named in `omitted`, since the summary,
 * the diagnostics and the outputs already say what it shows, and a run's report stays on disk. A failed delegate keeps
 * the captured end of its output, which nothing else holds.
 */
export function compactResult(result, detail = false) {
  if (detail || result.details === undefined) return result;
  if (!result.ok && result.diagnostics.some(item => item.code === CODES.DELEGATE_FAILED)) return result;
  const { details, ...rest } = result;
  return { ...rest, omitted: { fields: ['details'], flag: DETAIL_FLAG } };
}

/**
 * The line of a script's stderr that says why it failed: the first error line (a thrown error, or one of esbuild's),
 * else the last line that is neither a stack frame nor Node's version.
 */
export function failureReason(stderr) {
  const lines = String(stderr ?? '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '' && !/^at /.test(line) && !/^Node\.js v\d/.test(line));
  return lines.find(line => /^(?:[A-Za-z]*Error\b|✘ \[ERROR\])/.test(line)) ?? lines.at(-1);
}

/** The human text of a result object: its summary, its diagnostics and its outputs, one to a line. */
export function resultText(result) {
  const lines = [];
  if (result.summary) lines.push(result.summary);
  for (const item of result.diagnostics) lines.push(`${item.severity.padEnd(8)}${item.code}  ${item.message}`);
  for (const item of result.outputs) lines.push(`${item.kind.padEnd(8)}${item.path ?? item.url}  ${item.description}`);
  return lines.length ? lines.join('\n') + '\n' : '';
}

/** What to print and the exit code: the result object as JSON, or its human text. */
export function printed(result, json, text = resultText(result)) {
  return { code: result.exitCode, text: json ? JSON.stringify(result, null, 2) + '\n' : text };
}
