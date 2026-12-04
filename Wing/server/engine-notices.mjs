// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const sources = {
  LICENSE: 'LICENSE',
  NOTICE: 'NOTICE',
  'robust-predicates.LICENSE': 'third-party/robust-predicates-3.0.3.LICENSE'
};

// Source checkouts use Egret's original notices. Standalone app distributions
// read the same bytes from the built frontend beside their engine bundles.
export function engineNotices() {
  const original = new URL('../../', import.meta.url);
  const packaged = new URL('../dist/vendor/egret/', import.meta.url);
  const inCheckout = fs.existsSync(new URL('third-party/robust-predicates-3.0.3.LICENSE', original));
  return Object.fromEntries(
    Object.entries(sources).map(([name, source]) => {
      const url = inCheckout ? new URL(source, original) : new URL(name, packaged);
      return ['vendor/egret/' + name, fs.readFileSync(fileURLToPath(url))];
    })
  );
}
