// SPDX-License-Identifier: Apache-2.0
/**
 * The workbench loads its stage anew when a file of the game was written. The shader panel swaps its source into the
 * running game instead, so what it wrote itself needs no new start. A write from anywhere else still gets one.
 */
const expected = new Map<string, number>();
export function expectWrite(projectId: string) {
  const until = Date.now() + 10_000;
  expected.set(projectId, until);
  return () => {
    if (expected.get(projectId) === until) expected.delete(projectId);
  };
}
/** Whether this news is about the write that was just announced. It answers so once. */
export function wroteShader(news: { reason?: string; projectId?: string }) {
  if (news.reason !== 'file-edited' || !news.projectId) return false;
  const until = expected.get(news.projectId);
  expected.delete(news.projectId);
  return until !== undefined && Date.now() < until;
}
