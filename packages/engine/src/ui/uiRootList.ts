// SPDX-License-Identifier: Apache-2.0
// The handle of a UI root's virtual list. Each change it accepts is wanted by the root's next revision, which
// prepare() and commit() make; the handle itself changes nothing that is shown.
import type { DisplayObjectContainer } from '@egret/runtime';
import type { KeyboardFocusOptions } from '../input/keyboardInputTypes.js';
import type { createUiKeyboardFocus } from './keyboardFocus.js';
import type {
  RowRetention,
  UiSnapshot,
  VirtualDataSource,
  VirtualListHandle,
  VirtualListRevealOptions
} from './types.js';
import { fail, number } from './uiRootModel.js';
import type { Binding } from './uiRootModel.js';
import { captureReveal, captureSource } from './virtualList.js';
import type { CapturedSource, RevealIntent } from './virtualList.js';

const freeze = Object.freeze;

/** What a root's list handle reads and sets, each when it needs it, and the root's own steps it takes. */
export interface UiRootListContext {
  /** The container of the list's rows; a root without a list gives no handle, and has none. */
  readonly target: DisplayObjectContainer | undefined;
  /** The keyboard focus of the list's rows, if the root has a keyboard. */
  readonly keyboard: Pick<ReturnType<typeof createUiKeyboardFocus>, 'validate' | 'focus' | 'getFocus'> | undefined;
  /** The rows kept for focus or composition. */
  readonly retentions: ReadonlyMap<string, ReadonlySet<object>>;
  /** The measured row heights not yet committed. */
  readonly heightUpdates: Pick<Map<string, { key: string; height: number; contentVersion: number }>, 'set'>;
  /** Whether a retained row's content and metrics must not change. */
  readonly bindingLocked: (key: string) => boolean;
  readonly desired: () => number;
  readonly committed: () => number;
  /** The committed snapshot. */
  readonly snapshot: () => UiSnapshot;
  /** The committed row bindings. */
  readonly bindings: () => ReadonlyMap<string, Binding>;
  /** The list's source, its reveal and its scroll, as the next revision wants them, and the setting of each. */
  readonly source: () => CapturedSource | undefined;
  readonly setListSource: (value: CapturedSource) => void;
  readonly revealIntent: () => RevealIntent | undefined;
  readonly setRevealIntent: (value: RevealIntent | undefined) => void;
  readonly explicitScroll: () => number | undefined;
  readonly setExplicitScroll: (value: number | undefined) => void;
  /** Runs a change of one kind, refusing one of the same kind inside it. */
  readonly admit: <T>(name: string, action: () => T) => T;
  /** Refuses when the root or its engine is closed. */
  readonly open: () => void;
  /** Refuses when the root is closed or a newer revision is wanted. */
  readonly check: (revision: number) => void;
  /** Wants a new revision, and retires what was prepared for the one before. */
  readonly change: () => void;
  readonly retainRow: (key: string, reason: 'focus' | 'composition') => RowRetention;
  /** The root's snapshot, as its snapshot() gives it. */
  readonly currentSnapshot: () => UiSnapshot;
}

/** Makes the handle of a root's virtual list. */
export function createUiRootList(context: UiRootListContext): VirtualListHandle<unknown> {
  const {
    target,
    keyboard,
    retentions,
    heightUpdates,
    bindingLocked,
    desired,
    committed,
    snapshot,
    bindings,
    source,
    setListSource,
    revealIntent,
    setRevealIntent,
    explicitScroll,
    setExplicitScroll,
    admit,
    open,
    check,
    change,
    retainRow,
    currentSnapshot
  } = context;
  return freeze({
    target: target as DisplayObjectContainer,
    setSource(value: VirtualDataSource<unknown>) {
      admit('source', () => {
        const revision = desired();
        const captured = captureSource(value);
        keyboard?.validate(captured.byKey.keys());
        check(revision);
        const current = source();
        if (current?.identity === value && current.revision === captured.revision) {
          if (
            current.bind !== captured.bind ||
            current.unbind !== captured.unbind ||
            current.records.length !== captured.records.length ||
            current.records.some((r, i) => {
              const other = captured.records[i]!;
              return (
                r.key !== other.key ||
                r.contentVersion !== other.contentVersion ||
                r.estimatedHeight !== other.estimatedHeight ||
                r.value !== other.value
              );
            })
          )
            fail('UI_SOURCE_REVISION');
          return;
        }
        if (current !== undefined && captured.revision <= current.revision) fail('UI_SOURCE_REVISION');
        for (const key of retentions.keys())
          if (
            !captured.byKey.has(key) ||
            (bindingLocked(key) && captured.byKey.get(key)?.contentVersion !== bindings().get(key)?.version)
          )
            fail('UI_ROW_RETAINED');
        setListSource(captured);
        setRevealIntent(undefined);
        change();
      });
    },
    reveal(key: string | undefined, options?: VirtualListRevealOptions) {
      admit('reveal', () => {
        const revision = desired(),
          intent = captureReveal(key, options);
        check(revision);
        if (intent !== undefined && !source()?.byKey.has(intent.key)) fail('UI_UNKNOWN_KEY');
        if (intent === undefined && revealIntent() === undefined) return;
        setRevealIntent(intent);
        // Cancelling restores ordinary committed-anchor preservation, never a staged offset.
        setExplicitScroll(undefined);
        change();
      });
    },
    setScrollOffset(value: number) {
      admit('scroll', () => {
        const scroll = number(value, -Number.MAX_VALUE, Number.MAX_VALUE);
        // A scroll to where the list is changes nothing while nothing else waits. After a new source in the same turn it is not
        // nothing: the list would follow its anchor to another offset, and this says where it is to be instead.
        if (
          revealIntent() === undefined &&
          (explicitScroll() === scroll ||
            (explicitScroll() === undefined && snapshot().scrollOffset === scroll && desired() === committed()))
        )
          return;
        setRevealIntent(undefined);
        setExplicitScroll(scroll);
        change();
      });
    },
    updateHeights(
      values: readonly {
        key: string;
        height: number;
        contentVersion: number;
      }[]
    ) {
      admit('heights', () => {
        const revision = desired(),
          seen = new Set<string>(),
          accepted: {
            key: string;
            height: number;
            contentVersion: number;
          }[] = [];
        for (const v of values) {
          const key = v.key,
            height = number(v.height, 1, 1048576),
            contentVersion = v.contentVersion;
          const current = source();
          if (seen.has(key) || !current?.byKey.has(key)) fail('UI_VALUE_INVALID');
          seen.add(key);
          if (current.byKey.get(key)!.contentVersion === contentVersion)
            accepted.push({
              key,
              height,
              contentVersion
            });
        }
        check(revision);
        if (accepted.length === 0) return;
        for (const v of accepted) heightUpdates.set(v.key, v);
        change();
      });
    },
    focus(key: string | undefined, options?: KeyboardFocusOptions) {
      open();
      if (keyboard === undefined) fail('UI_KEYBOARD_UNAVAILABLE');
      keyboard.focus(key, options);
    },
    getFocus() {
      return keyboard?.getFocus() ?? freeze({ key: undefined, focusVisible: false });
    },
    retain(key: string, reason: 'focus' | 'composition') {
      return retainRow(key, reason);
    },
    snapshot() {
      return currentSnapshot();
    }
  });
}
