// SPDX-License-Identifier: Apache-2.0
// Stands in for Playwright where a migration only wants to know that a browser starts.
export const chromium = { launch: async () => ({ version: () => '1.0', close: async () => {} }) };
