// SPDX-License-Identifier: Apache-2.0
// How a UI root commits a preparation: whether it is still the one to publish, the publication, and what follows it.
// The old rows and leaves are retired only after the keyboard and pointer input see the new revision.
import type { UiDisplayOperations } from '@egret/runtime/ui';
import type { UiEnginePort } from '../internal/uiFactoryState.js';
import type { KeyboardRow, createUiKeyboardFocus } from './keyboardFocus.js';
import type { UiCommitResult, UiPreparation } from './types.js';
import type { UiRootBindings } from './uiRootBindings.js';
import { fail, failBusy } from './uiRootModel.js';
import type { Candidate, LeafBinding, TokenState } from './uiRootModel.js';

const freeze = Object.freeze;

/** What a root's commit reads, each when it needs it, and the root's own steps it takes. */
export interface UiRootCommitContext {
  readonly port: Pick<UiEnginePort, 'assertIdle'>;
  readonly display: Pick<UiDisplayOperations, 'assertStage' | 'commit'>;
  /** The keyboard focus of the root's rows, if it has a keyboard. */
  readonly keyboard: Pick<ReturnType<typeof createUiKeyboardFocus>, 'before' | 'commit'> | undefined;
  /** What each preparation the root issued holds. */
  readonly tokens: Pick<WeakMap<object, TokenState>, 'get'>;
  /** The candidates of the preparations not yet committed or cleared, and their tokens. */
  readonly candidates: Pick<Set<Candidate>, 'has' | 'delete'>;
  readonly candidateEntries: Pick<Map<Candidate, TokenState>, 'delete'>;
  readonly closed: () => boolean;
  /** Whether a preparation is in flight. */
  readonly busy: () => boolean;
  /** Whether a commit is being made, and the setting of it. */
  readonly committing: () => boolean;
  readonly setCommitting: (value: boolean) => void;
  readonly desired: () => number;
  readonly committed: () => number;
  readonly inputGeneration: () => number;
  readonly layerGeneration: () => number;
  /** The committed leaf bindings. */
  readonly leafBindings: () => ReadonlyMap<string, LeafBinding>;
  /** Disposes what a candidate staged and retires its token. */
  readonly clearCandidate: (candidate: Candidate, errors?: unknown[]) => void;
  readonly result: (kind: UiCommitResult['kind'], errors: unknown[]) => UiCommitResult;
  /** Makes a candidate the root's committed state. It calls no callback. */
  readonly publish: (c: Candidate) => void;
  /** Lets the root's pointer input see the stage as it is now. */
  readonly sync: (errors: unknown[]) => void;
  readonly retire: UiRootBindings['retire'];
  readonly retireLeaf: UiRootBindings['retireLeaf'];
}

/** Makes the commit of a root. */
export function createUiRootCommit(context: UiRootCommitContext): (preparation: UiPreparation) => UiCommitResult {
  const {
    port,
    display,
    keyboard,
    tokens,
    candidates,
    candidateEntries,
    closed,
    busy,
    committing,
    setCommitting,
    desired,
    committed,
    inputGeneration,
    layerGeneration,
    leafBindings,
    clearCandidate,
    result,
    publish,
    sync,
    retire,
    retireLeaf
  } = context;
  return function commitPreparation(preparation: UiPreparation): UiCommitResult {
    const entry = tokens.get(preparation);
    if (entry === undefined || entry.used) fail('UI_PREPARATION_INVALID');
    if (preparation.status === 'pending') fail('UI_NOT_READY');
    if (closed()) {
      entry.used = true;
      if (entry.candidate !== undefined) clearCandidate(entry.candidate);
      return result('closed', []);
    }
    port.assertIdle();
    if (busy() || committing()) failBusy(busy());
    display.assertStage();
    if (
      entry.retired === true ||
      (entry.candidate !== undefined && !candidates.has(entry.candidate)) ||
      preparation.desiredRevision !== desired() ||
      preparation.baseCommittedRevision !== committed() ||
      (entry.candidate !== undefined &&
        (entry.candidate.inputGeneration !== inputGeneration() ||
          entry.candidate.layerGeneration !== layerGeneration()))
    ) {
      entry.used = true;
      if (entry.candidate !== undefined) clearCandidate(entry.candidate);
      return result('stale', []);
    }
    if (preparation.status === 'unchanged') {
      entry.used = true;
      return result('unchanged', []);
    }
    const c = entry.candidate!;
    setCommitting(true);
    const errors: unknown[] = [];
    // All child arrays, pool membership, retire lists and the snapshot already exist.
    // Runtime publication and index/reference assignment contain no user callbacks.
    try {
      const keyboardRows: KeyboardRow[] = c.rows.map(row => ({
        key: row.key,
        content: c.bindings.get(row.key)!.content!,
        visible: row.visible
      }));
      const freshLeaves = [...c.preparedWindow.leafBindings.values()].filter(
        leaf => leafBindings().get(leaf.id) !== leaf
      );
      const restoreFocus = keyboard?.before(keyboardRows);
      // Cancellation callbacks may change or close the UI. Never publish their obsolete proposal.
      if (closed() || desired() !== preparation.desiredRevision || committed() !== preparation.baseCommittedRevision) {
        entry.used = true;
        clearCandidate(c, errors);
        return result(closed() ? 'closed' : 'stale', errors);
      }
      display.commit(c.displayToken);
      c.indexJournal?.apply();
      candidates.delete(c);
      candidateEntries.delete(c);
      delete entry.candidate;
      entry.used = true;
      publish(c);
      try {
        keyboard?.commit(keyboardRows, restoreFocus);
      } catch (cause) {
        errors.push(cause);
      }
      // Observers see the new complete revision before any old binding is retired.
      sync(errors);
      for (const leaf of c.retiringLeaves) retireLeaf(leaf, errors);
      for (const item of c.retiring) retire(item.binding, item.reason, errors);
      for (const s of c.discardedShells) {
        try {
          s.scope.dispose();
        } catch (e) {
          errors.push(e);
        }
      }
      for (const s of c.oldFills) {
        try {
          s.dispose();
        } catch (e) {
          errors.push(e);
        }
      }
      // These hooks are post-publication, so native keyboard targets are genuine attached descendants.
      // Old registrations have already been retired; replacing a leaf can safely reuse their IDs.
      for (const leaf of freshLeaves) {
        if (closed()) break;
        const source = leaf.source;
        if (leaf.terminal || source?.onAttach === undefined) continue;
        try {
          source.onAttach.call(
            source.identity,
            freeze({
              theme: leaf.theme,
              scope: leaf.scope.scope,
              signal: leaf.scope.signal,
              width: leaf.width,
              density: leaf.density,
              content: leaf.content!,
              committedRevision: committed()
            })
          );
        } catch (cause) {
          errors.push(cause);
        }
      }
      return result('committed', errors);
    } finally {
      setCommitting(false);
    }
  };
}
