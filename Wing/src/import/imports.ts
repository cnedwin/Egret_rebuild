// SPDX-License-Identifier: Apache-2.0
import { useCallback, useRef, useState } from 'react';
import { workbenchFetch as fetch } from '../workbench/request';

/** Something that is missing or went wrong, with what the creator can do about it (`server/egret5-check.mjs`). */
export interface ImportProblem {
  code: string;
  message: string;
  help: string;
  /** No part of the import can go on with it. */
  stops?: boolean;
  /** What the tool itself said. */
  original?: string;
}

/** What Wing found in the folder the creator picked. */
export interface ImportCheck {
  chosen: string;
  source: string | null;
  candidates: { path: string; name: string }[];
  title: string;
  engineVersion: string;
  problems: ImportProblem[];
  notes: string[];
  classicEngine?: { folder: string; version: string };
  tools: { version: string; missing: string[]; online: boolean };
  /** A project can be made of it; and the original can be played too. */
  ready: boolean;
  playable: boolean;
}

/** A screen that the last comparison found otherwise than in the original. */
export interface ReviewScreen {
  name: string;
  status: 'different' | 'missing' | 'explained' | 'close';
  old: string;
  new: string;
  diff: string;
  notes: string[];
}

export interface ImportReview {
  at: string;
  /** The window both games were played in, such as `720x1280@1`. */
  view: string;
  /** Screens were compared, and not the ledger alone. */
  compared: boolean;
  /** What kept the screens from being compared; empty when they were. */
  lacks: '' | 'original' | 'ledger' | 'export' | 'broken' | 'steps';
  /** The game is alike in the other windows too, which a finished one has to be. */
  whole: boolean;
  passed: boolean;
  /** Every entry of the ledger was settled as the tool reads it, and how many were not. */
  settled: boolean;
  unsettled: number;
  /** Those of them that look settled, with what each lacks. */
  refused: string[];
  /** The game or its ledger was changed after it. */
  outdated: boolean;
  /** How many things still differ. */
  open: number;
  screens: { same: number; close: number; explained: number; different: number; missing: number };
  list: ReviewScreen[];
  failures: string[];
  /** Empty once the pictures of an older comparison are gone. */
  report: string;
}

/** An import of an Egret 5 game as the server tells it (`server/egret5-import.mjs`). */
export interface ImportSnapshot {
  id: string;
  title: string;
  source: string;
  engineVersion: string;
  classicEngine: string;
  createdAt: string;
  updatedAt: string;
  state: 'running' | 'stopped' | 'failed' | 'waiting' | 'made' | 'done';
  step: string;
  detail: string;
  progress: { pictures: number; latest: string } | null;
  problems: ImportProblem[];
  error: ImportProblem | null;
  steps: { id: string; name: string; state: 'todo' | 'running' | 'done' | 'lacking' }[];
  study: {
    complete: boolean;
    pictures: { name: string; file: string }[];
    stops: ImportProblem[];
    notes: ImportProblem[];
  } | null;
  project: {
    id: string;
    exists: boolean;
    slots: number;
    skins: number;
    tables: number;
    kept: number;
    anew: number;
    libraries: string[];
    problems: string[];
  } | null;
  ledger: { entries: number; done: number; changed: number; dropped: number; open: number } | null;
  /** Who wrote last, for how many rounds in all, what it said, and why the rounds ended before the game was done. */
  rewrite: { agent: string; rounds: number; said: string; ended: string } | null;
  review: ImportReview | null;
  complete: boolean;
  /** One sentence of how far it is. */
  says: string;
}

/** Whether an agent can rewrite the game, and why not. */
export interface ImportAgent {
  ready: boolean;
  name: string;
  message: string;
}

/** Asks the server about imports; resolves with its answer and throws its own words when it refuses. */
export async function askImports(path: string, body?: unknown) {
  const response = await fetch(`/api/egret5/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Wing 没有回应，请再试一次。');
  return data;
}

/**
 * What is known of an import: `one`, or what the list holds of it where that is newer. The answer to a press of a button
 * is made before what the button does, and may come after the server has told of that.
 */
function newer(list: ImportSnapshot[] | null, one: ImportSnapshot): ImportSnapshot {
  const held = list?.find(other => other.id === one.id);
  return held && held.updatedAt > one.updatedAt ? held : one;
}

/** Every import of this computer, read when a view of them opens and kept up by what the server tells. */
export function useImports() {
  const [imports, setImports] = useState<ImportSnapshot[] | null>(null);
  const [agent, setAgent] = useState<ImportAgent | null>(null);
  const isRead = useRef(false);
  const read = useCallback(async (): Promise<ImportSnapshot[]> => {
    const data: { imports: ImportSnapshot[]; agent?: ImportAgent } = await askImports('imports');
    isRead.current = true;
    setImports(list => data.imports.map(one => newer(list, one)));
    setAgent(data.agent ?? null);
    return data.imports;
  }, []);
  const take = useCallback((one: ImportSnapshot) => {
    setImports(list => (newer(list, one) === one ? [one, ...(list ?? []).filter(other => other.id !== one.id)] : list));
  }, []);
  /** Reads the list again, where it was read: what the server told while the window was cut off from it was missed. */
  const catchUp = useCallback(() => {
    if (isRead.current) read().catch(() => {});
  }, [read]);
  const drop = useCallback((id: string) => setImports(list => (list ?? []).filter(one => one.id !== id)), []);
  return { imports, agent, read, take, drop, catchUp };
}
export type Imports = ReturnType<typeof useImports>;
