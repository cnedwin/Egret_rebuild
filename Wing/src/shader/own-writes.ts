// SPDX-License-Identifier: Apache-2.0
import type { Stats, Value } from './model';

/**
 * The workbench loads its stage anew when a file of the game was written. The shader panel swaps its source into the
 * running game instead, so what it wrote itself needs no new start. A write from anywhere else still gets one.
 */
const expected = new Map<string, { until: number }>();
/**
 * Announces a write. It is expected until its answer is there, however long a slow computer takes, and for a moment
 * after, since the news may come later than the answer. Call what this gives with whether the file was written.
 */
export function expectWrite(projectId: string) {
  const write = { until: Infinity };
  expected.set(projectId, write);
  return (written: boolean) => {
    if (written) write.until = Date.now() + 5_000;
    else if (expected.get(projectId) === write) expected.delete(projectId);
  };
}
/** Whether this news is about the write that was just announced. It answers so once. */
export function wroteShader(news: { reason?: string; projectId?: string }) {
  if (news.reason !== 'file-edited' || !news.projectId) return false;
  const write = expected.get(news.projectId);
  expected.delete(news.projectId);
  return !!write && Date.now() < write.until;
}

/** A template becomes a copy on its first change. The panel opens anew for the copy, and goes on with the same drafts. */
const copies = new Map<string, string>();
export const madeCopy = (from: string, to: string) => void copies.set(to, from);
export const copiedFrom = (id: string) => copies.get(id);
export const forgetCopy = (id: string) => void copies.delete(id);

// The stage outlives the panel. An old reply must not match a request after reopening it.
let applySequence = 0;
export const nextShaderRequest = () => ++applySequence;

export type Asked = {
  requestId: number;
  key: string | null;
  before: Stats | null;
  object?: string;
  held?: true;
  pictures?: boolean;
  drop?: { key: string; values?: Record<string, Value> };
};

export type Given = {
  message: Record<string, unknown> & { path: string | null };
  request: Asked;
  /** Where the layout keeps it, and what tells an object without a name from another one, in the words of the stage. */
  place?: { at: string; looks: string | null };
  /** The layouts that were saved since the stage had it, and this one. */
  saves?: number;
  again?: boolean;
};

/** A stage acknowledges the target first, then reports whether it could put the shader on it. */
export function shaderReply(
  pending: Map<string, Given>,
  current: Asked | undefined,
  reply: { requestId?: number; path: string | null; object?: string; place?: Given['place'] },
  ok?: boolean
) {
  const { object = current?.object, requestId, path } = reply;
  const given = object ? pending.get(object) : undefined;
  // Another object's request can finish first. A drop, on the other hand, has no object until the stage picks one.
  if (
    given &&
    (requestId === undefined ? given.request === current || given.again : requestId === given.request.requestId)
  ) {
    if (given.saves || given.request.key !== path) return;
    if (requestId !== undefined) given.place ??= reply.place;
    if (ok === false && object) pending.delete(object);
    if (ok === true) given.saves = 1;
    return given.request;
  }
  // Older project stages reply with just the path.
  if (!current || path !== current.key || (requestId !== undefined && requestId !== current.requestId)) return;
  if (current.drop || !object) return current;
}

/** A late answer from the old stage must never finish the new attempt. */
export function replayShader(given: Given) {
  const requestId = nextShaderRequest();
  given.request = { ...given.request, requestId };
  given.message = { ...given.message, requestId };
  given.again = true;
  given.saves = undefined;
  return { ...given.message, place: given.place };
}

/** An older save can name the very same shader with different slider values or picture slots. */
export function shaderSaved(message: Given['message'], kept?: Record<string, any>) {
  if ((kept?.shader ?? null) !== message.path) return false;
  const same = (sent: unknown, saved?: Record<string, unknown> | null) => {
    const entries = Object.entries(sent ?? {});
    return (
      entries.length === Object.keys(saved ?? {}).length &&
      entries.every(([name, value]) => JSON.stringify(value) === JSON.stringify(saved?.[name]))
    );
  };
  return (
    message.path === null || (same(message.values, kept?.shaderValues) && same(message.textures, kept?.shaderTextures))
  );
}
