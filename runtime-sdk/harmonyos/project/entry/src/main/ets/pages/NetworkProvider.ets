// SPDX-License-Identifier: Apache-2.0
// The default export is offline. prepare.mjs installs the NetworkKit provider
// only when the customer supplies an explicit origin profile.
export class NetworkProvider {
  constructor(_reply: (id: number, ok: boolean, text: string) => void) {}
  dispatch(_jobs: string): void {}
  close(): void {}
}
