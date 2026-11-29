// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

// The evidence-lane tools moved from tools/ to tools/evidence/ on 2026-11-30. The move changed only relative paths in
// their sources: each pair below is a path as the tool now writes it and as it wrote it before, and `current` is the
// SHA-256 of the tool's bytes right after the move. The maintenance replays compare a tool with bytes recorded before
// the move, so they read it through evidenceToolBeforeMove, which gives those bytes back exactly. Bytes that differ from
// `current` (a later edit, or bytes that are already the earlier ones) are returned unchanged.
const RELATIVE_BEFORE_MOVE = Object.freeze({
  'atlas-frame-types': {
    current: '4e7393270cff122d5e55e6e3ee2fcbb3ee3ac6156d7a7e49b2ab9792b5755dcd',
    pairs: [
      ['../..', '..'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'atlas-import-boundary': {
    current: '71a42d4ad4c19dde79ad374995ee2fd3d17c3eeeab59da2de9b2fbc5ca37cb69',
    pairs: [
      ['..', '.'],
      ['../..', '..'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/sequence-preserve-pins.mjs', './lib/sequence-preserve-pins.mjs'],
      ['../lib/shared-webgl2-frame-pins.mjs', './lib/shared-webgl2-frame-pins.mjs'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  },
  'atlas-import-types': {
    current: '32fc0b378d9b4cb4ba1bdfd026e7946eb91226c58fb69bfaa0741cfdc3c6d895',
    pairs: [
      ['../..', '..'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'bitmap-binding-ticket-boundary': {
    current: '9c0f81cf955c2eb231a718910d06f31356c10afaed4605418150f292f60caa5f',
    pairs: [
      ['..', '.'],
      ['../..', '..'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  },
  'bitmap-binding-ticket-types': {
    current: '3fb618ebaa1b4284b255aafc8fed4c61a48088b3898f5411850381b108d7920a',
    pairs: [
      ['../..', '..'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'bitmap-button-types': {
    current: '12a20116da697af41d728ae7d67f1a2b1b2b750b8d313fc447e9f7784c6cb519',
    pairs: [
      ['../../', '../'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'bitmap-resource-slot-boundary': {
    current: 'efdb3359e09047eb84e80e5d4e5c7dc1018ee7a1968c50d1cce3f4d3974be7d6',
    pairs: [
      ['..', '.'],
      ['../..', '..'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  },
  'bitmap-resource-slot-types': {
    current: 'bd9ed4b804b78af0193e1ecb15cbad180485761561a0721b3bf07534567ce6b8',
    pairs: [
      ['../..', '..'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'browser-png-boundary': {
    current: '5312542c5b2de950e7922c1a524b54f693586c3143f83a8e70ad111f74ced894',
    pairs: [
      ['..', '.'],
      ['../../', '../'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/sequence-preserve-pins.mjs', './lib/sequence-preserve-pins.mjs'],
      ['../lib/shared-webgl2-frame-pins.mjs', './lib/shared-webgl2-frame-pins.mjs'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  },
  'browser-png-types': {
    current: '665a2aa2d534e409a7bd0945b82c52f30746e9c10d2291379dcefb311175912a',
    pairs: [
      ['../../', '../'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  },
  'display-anchor-offsets-types': {
    current: '378208b873ee157ad0365437ed7a44edef6a9e360b5ed50cdd7b778a5fdd68cd',
    pairs: [
      ['../../', '../'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'display-container-add-child-at-types': {
    current: 'eb365f3a2279750f84bdb4f2828da2398358f8e6a79a48c6a7f548b47ede8073',
    pairs: [
      ['../../', '../'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'display-container-child-index-types': {
    current: 'a59697e5998e29bd474f1c631280717b200f43591dd8695be757d0226b3330a7',
    pairs: [
      ['../../', '../'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'display-container-remove-children-types': {
    current: '1d151f62fe1b168db941f58a76fb112bc284a1ae0999fa241c5589e886a51974',
    pairs: [
      ['../../', '../'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'linear-layout-types': {
    current: '6ccaee83e29ec795436d8e7c33e313f8b992406ffcc34946cf47f19dfa3e9c5f',
    pairs: [
      ['../..', '..'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'nine-slice-bitmap-types': {
    current: '3e240ab1957591d6c442a97eea75fcc8d2b43bb85a31ec672f0c45952cfd705f',
    pairs: [
      ['../../', '../'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'sequence-playback-boundary': {
    current: '773767ab3d601658e2d2bd857b32999e409d1c0191d3d08c9c792b3f35a7d650',
    pairs: [
      ['..', '.'],
      ['../..', '..'],
      ['../../', '../'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  },
  'sequence-playback-types': {
    current: '5359a8e2c7f95ff1d5732b1ae9c42a0062089aafc707b00e2a3756abcdc206b4',
    pairs: [
      ['..', '.'],
      ['../..', '..'],
      ['../../', '../'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/m13-strict-successor.mjs', './lib/m13-strict-successor.mjs']
    ]
  },
  'sequence-reset-types': {
    current: '72155d98746b07acd79591b30e5dcce91d4543d18868b762c240837d4144729d',
    pairs: [
      ['../..', '..'],
      ['../lib/file-identity.mjs', './lib/file-identity.mjs'],
      ['../lib/sequence-preserve-pins.mjs', './lib/sequence-preserve-pins.mjs'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  },
  'spritesheet-boundary': {
    current: '0ef8d15323a7333311154bfe2c7d20b89bab1043049483c0645290bc1f4b8f20',
    pairs: [
      ['..', '.'],
      ['../..', '..'],
      ['../../', '../'],
      ['../lib/sequence-preserve-pins.mjs', './lib/sequence-preserve-pins.mjs'],
      ['../lib/shared-webgl2-frame-pins.mjs', './lib/shared-webgl2-frame-pins.mjs'],
      ['../lib/world3d-boundary.mjs', './lib/world3d-boundary.mjs']
    ]
  }
});

/** The bytes an evidence tool had before the move, from its current bytes (a Buffer or a string, returned as the same
 * kind); any other file or content is returned as it is. */
export function evidenceToolBeforeMove(file, raw) {
  const name = /^tools\/evidence\/([a-z0-9-]+)\.mjs$/.exec(file)?.[1];
  const moved = name === undefined ? undefined : RELATIVE_BEFORE_MOVE[name];
  if (moved === undefined || createHash('sha256').update(raw).digest('hex') !== moved.current) return raw;
  const before = new Map(moved.pairs);
  const text = raw
    .toString('utf8')
    .replace(/(['"])(\.{1,2}(?:\/[^'"\s${}]*)?)\1/g, (all, quote, path) =>
      before.has(path) ? quote + before.get(path) + quote : all
    );
  return typeof raw === 'string' ? text : Buffer.from(text);
}
