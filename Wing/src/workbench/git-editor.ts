// SPDX-License-Identifier: Apache-2.0
import { createContext, useContext, useLayoutEffect, type MutableRefObject } from 'react';

export type Game = { id: string; projectKey: string; title?: string; isTemplate?: boolean };
export type SaveReceipt = {
  projectId: string;
  projectKey?: string;
  autoForked?: boolean;
  projects?: unknown;
  bundle?: { project: Game };
};
export type EditorWriter = () => Promise<SaveReceipt | undefined> | undefined;
export const EditorForVersion = createContext<MutableRefObject<EditorWriter | null> | null>(null);

// Only the mounted Retro editor owns this callback. The editor validates and persists
// through its own save path, including stale-document checks and template conversion.
export function useVersionWriter(write: EditorWriter) {
  const active = useContext(EditorForVersion);
  useLayoutEffect(() => {
    if (!active) return;
    active.current = write;
    return () => {
      if (active.current === write) active.current = null;
    };
  }, [active, write]);
}

export async function prepareGame(
  game: Game,
  writers: EditorWriter[],
  current: () => boolean,
  unchanged: () => boolean
) {
  if (game.isTemplate && writers.length > 1) throw Error('模板有多处未保存的修改。请先将它们保存到同一个个人副本。');
  for (const write of writers) {
    if (!current()) throw Error('工程已切换，未创建版本。');
    const result = await write();
    if (!unchanged()) throw Error('保存期间有新的修改，已保留草稿。请再次点击保存为版本。');
    if (!result) throw Error('仍有未保存的编辑，请检查编辑器中的提示。');
    if (result.autoForked) {
      const copy =
        result.bundle?.project ??
        (Array.isArray(result.projects) ? result.projects.find((p: Game) => p.id === result.projectId) : undefined);
      const key = result.projectKey ?? copy?.projectKey;
      if (
        !game.isTemplate ||
        !key ||
        key === game.projectKey ||
        !result.projectId ||
        result.projectId === game.id ||
        (copy && (copy.id !== result.projectId || copy.projectKey !== key))
      )
        throw Error('无法确认个人副本，未创建版本。');
      return { id: result.projectId, projectKey: key };
    }
    if (
      result.projectId !== game.id ||
      (result.projectKey && result.projectKey !== game.projectKey) ||
      (result.bundle && result.bundle.project.projectKey !== game.projectKey)
    )
      throw Error('保存目标发生变化，请核对工程。');
  }
  if (!current()) throw Error('工程已切换，未创建版本。');
  return game;
}
