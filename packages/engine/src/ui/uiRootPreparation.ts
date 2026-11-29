// SPDX-License-Identifier: Apache-2.0
// How a UI root prepares a revision: the window of rows and leaves it will show, laid out, bound and staged on detached
// display, and held as the candidate its commit publishes. Nothing here changes the stage.
import type { DisplayObjectContainer } from '@egret/runtime';
import { UiHeightIndex } from '@egret/runtime/ui';
import type { UiDisplayOperations, UiLayoutNode, UiLayoutPlan, UiLayoutTree, planUiLayout } from '@egret/runtime/ui';
import type { UiEnginePort } from '../internal/uiFactoryState.js';
import { leafConstraintTree, leafMeasuredTree } from './leafContent.js';
import type { CapturedLeafContent } from './leafContent.js';
import { sameThemeMetrics } from './theme.js';
import type { UiTheme } from './theme.js';
import type {
  RowUnbindInfo,
  UiCounters,
  UiInvalidationKind,
  UiPreparation,
  UiRowSnapshot,
  UiSnapshot
} from './types.js';
import type { UiRootBindings } from './uiRootBindings.js';
import { createUiRootDisplayDraft, stageUiRootDisplay } from './uiRootDisplay.js';
import { fail, number } from './uiRootModel.js';
import type { Binding, Candidate, LeafBinding, ScopePort, Shell, WindowState } from './uiRootModel.js';
import { revealScroll } from './virtualList.js';
import type { CapturedSource, RevealIntent } from './virtualList.js';

const freeze = Object.freeze;

/** What a root's preparation reads, each when it needs it, and the root's own steps it takes. */
export interface UiRootPreparationContext {
  readonly port: Pick<UiEnginePort, 'scope' | 'createScope'>;
  readonly display: Pick<UiDisplayOperations, 'createWrapper' | 'prepare'>;
  readonly id: string;
  readonly listId: string | undefined;
  /** Rows bound beyond the visible ones, on each side. */
  readonly overscan: number;
  /** The most rows bound or binding at once. */
  readonly residentCap: number;
  /** The most retained rows outside the rows in view and the overscan. */
  readonly retainedCap: number;
  readonly rootWrapper: DisplayObjectContainer;
  readonly listWrapper: DisplayObjectContainer | undefined;
  /** The rows kept for focus or composition. */
  readonly retentions: ReadonlyMap<string, ReadonlySet<object>>;
  /** The measured row heights not yet committed. */
  readonly heightUpdates: ReadonlyMap<string, { key: string; height: number; contentVersion: number }>;
  /** The invalidations not yet committed. */
  readonly dirty: ReadonlyMap<string, UiInvalidationKind>;
  /** Whether a retained row's content and metrics must not change. */
  readonly bindingLocked: (key: string) => boolean;
  readonly desired: () => number;
  readonly committed: () => number;
  /** The window being prepared, if any. */
  readonly preparedWindow: () => WindowState | undefined;
  readonly setPreparedWindow: (w: WindowState) => void;
  readonly theme: () => UiTheme | undefined;
  /** Whether every change since the last commit was a theme that keeps the metrics. */
  readonly paintThemeOnly: () => boolean;
  readonly tree: () => UiLayoutTree;
  readonly leafContents: () => ReadonlyMap<string, CapturedLeafContent>;
  readonly source: () => CapturedSource | undefined;
  readonly size: () => Readonly<{ width: number; height: number }>;
  readonly density: () => number;
  readonly position: () => Readonly<{ x: number; y: number }>;
  readonly explicitScroll: () => number | undefined;
  readonly revealIntent: () => RevealIntent | undefined;
  /** The layout the last commit showed. */
  readonly plan: () => UiLayoutPlan | undefined;
  readonly committedTheme: () => UiTheme | undefined;
  readonly committedSource: () => CapturedSource | undefined;
  readonly committedIndex: () => UiHeightIndex | undefined;
  readonly snapshot: () => UiSnapshot;
  readonly bindings: () => ReadonlyMap<string, Binding>;
  readonly leafBindings: () => ReadonlyMap<string, LeafBinding>;
  readonly pool: () => readonly Shell[];
  readonly shells: () => ReadonlyMap<string, Shell>;
  readonly fills: () => ScopePort[];
  /** How the root is presented as a layer now. */
  readonly layerOrigin: () => Readonly<{ x: number; y: number }> | undefined;
  readonly layerVisible: () => boolean;
  readonly layerPointer: () => boolean;
  readonly inputGeneration: () => number;
  readonly layerGeneration: () => number;
  /** Plans a layout, and counts the pass. */
  readonly layout: (...args: Parameters<typeof planUiLayout>) => UiLayoutPlan;
  /** Refuses when the root is closed or a newer revision is wanted. */
  readonly check: (revision: number) => void;
  /** Issues a preparation, and holds its candidate until it is committed or cleared. */
  readonly token: (status: UiPreparation['status'], candidate?: Candidate) => UiPreparation;
  /** Retires the window being prepared, and what it bound that nothing committed holds. */
  readonly discardWindow: () => void;
  readonly counters: (rows: readonly UiRowSnapshot[], index: UiHeightIndex | undefined) => UiCounters;
  readonly compatible: UiRootBindings['compatible'];
  readonly makeBinding: UiRootBindings['makeBinding'];
  readonly makeLeafBinding: UiRootBindings['makeLeafBinding'];
}

/** Makes the preparation of a root: given the revision wanted, it prepares that revision one round further. */
export function createUiRootPreparation(
  context: UiRootPreparationContext
): (revision: number) => Promise<UiPreparation> {
  const {
    port,
    display,
    id,
    listId,
    overscan,
    residentCap,
    retainedCap,
    rootWrapper,
    listWrapper,
    retentions,
    heightUpdates,
    dirty,
    bindingLocked,
    desired,
    committed,
    preparedWindow,
    setPreparedWindow,
    theme,
    paintThemeOnly,
    tree,
    leafContents,
    source,
    size,
    density,
    position,
    explicitScroll,
    revealIntent,
    plan,
    committedTheme,
    committedSource,
    committedIndex,
    snapshot,
    bindings,
    leafBindings,
    pool,
    shells,
    fills,
    layerOrigin,
    layerVisible,
    layerPointer,
    inputGeneration,
    layerGeneration,
    layout,
    check,
    token,
    discardWindow,
    counters,
    compatible,
    makeBinding,
    makeLeafBinding
  } = context;
  function selected(
    index: UiHeightIndex | ReturnType<UiHeightIndex['stageHeights']>,
    scroll: number,
    height: number
  ): string[] {
    const selected: string[] = [];
    if (index.size === 0) return selected;
    const range = index.range(scroll, height, overscan);
    for (let i = range.start; i < range.end; i++) selected.push(index.keyAt(i));
    for (const key of retentions.keys()) if (!selected.includes(key)) selected.push(key);
    if (selected.length > residentCap) fail('UI_LIMIT');
    let retainedOnly = 0;
    for (const key of retentions.keys()) {
      const i = index.indexOf(key);
      if (i < range.start || i >= range.end) retainedOnly++;
    }
    if (retainedOnly > retainedCap) fail('UI_LIMIT');
    return selected;
  }
  function makeWindow(revision: number): WindowState {
    return {
      theme: theme(),
      paintOnly: paintThemeOnly() && plan() !== undefined,
      cleanupErrors: [],
      revision,
      source: source(),
      index: undefined,
      plan: undefined,
      box: undefined,
      width: 0,
      height: 0,
      scroll: 0,
      round: 0,
      heights: new Map(heightUpdates),
      bindings: new Map(),
      leafBindings: new Map()
    };
  }
  function initializeWindow(w: WindowState): void | Promise<void> {
    const baseTree = tree(),
      sources = leafContents(),
      widths = new Map<string, number>();
    if (sources.size !== 0) {
      if (w.paintOnly) {
        for (const box of plan()!.boxes) if (sources.has(box.id)) widths.set(box.id, box.innerWidth);
      } else layout(leafConstraintTree(baseTree, sources, widths), size(), density());
      check(w.revision);
      const work: Promise<LeafBinding>[] = [],
        force = new Set<string>();
      function collectMeasureDirty(node: UiLayoutNode, ancestorDirty: boolean): void {
        const measureDirty =
          ancestorDirty || dirty.get(node.id) === 'measure' || !sameThemeMetrics(committedTheme(), w.theme);
        if (node.kind === 'leaf' && measureDirty) force.add(node.id);
        for (const child of node.children ?? []) collectMeasureDirty(child, measureDirty);
      }
      collectMeasureDirty(baseTree.root, false);
      for (const [name, captured] of sources) {
        const width = number(widths.get(name)!, Number.MIN_VALUE, 16384),
          prior = leafBindings().get(name);
        if (
          !force.has(name) &&
          prior !== undefined &&
          !prior.terminal &&
          prior.theme === w.theme &&
          prior.source?.identity === captured.identity &&
          prior.source.revision === captured.revision &&
          prior.source.prepare === captured.prepare &&
          prior.source.onAttach === captured.onAttach &&
          prior.width === width &&
          prior.density === density()
        ) {
          w.leafBindings.set(name, prior);
          continue;
        }
        const promise = makeLeafBinding(w, name, captured, width);
        void promise.catch(() => {});
        work.push(promise);
        check(w.revision);
      }
      return Promise.all(work).then(() => {
        check(w.revision);
        completeWindow(w, baseTree);
      });
    }
    completeWindow(w, baseTree);
  }
  function completeWindow(w: WindowState, baseTree: UiLayoutTree): void {
    const measures = new Map<string, NonNullable<UiLayoutNode['measure']>>();
    for (const [name, binding] of w.leafBindings) measures.set(name, binding.measure!);
    const layoutDirty = !sameThemeMetrics(committedTheme(), w.theme)
      ? new Map(dirty).set(baseTree.root.id, 'measure' as const)
      : dirty;
    const nextPlan = w.paintOnly
      ? plan()!
      : layout(
          measures.size === 0 ? baseTree : leafMeasuredTree(baseTree, measures),
          size(),
          density(),
          plan(),
          layoutDirty
        );
    check(w.revision);
    const box = nextPlan.boxes.find(b => b.id === listId),
      width = box?.innerWidth ?? 0,
      height = box?.innerHeight ?? 0;
    if (box !== undefined && (width <= 0 || height <= 0)) fail('UI_VALUE_INVALID');
    const index =
      w.source === undefined
        ? undefined
        : sameThemeMetrics(committedTheme(), w.theme) &&
            w.source === committedSource() &&
            committedIndex() !== undefined &&
            snapshot().boxes.find(b => b.id === listId)?.innerWidth === width &&
            snapshot().density === density()
          ? committedIndex()
          : new UiHeightIndex(
              w.source.records,
              width,
              density(),
              sameThemeMetrics(committedTheme(), w.theme) ? committedIndex() : undefined
            );
    for (const key of retentions.keys()) {
      const b = bindings().get(key);
      if (
        !w.source?.byKey.has(key) ||
        (bindingLocked(key) &&
          b !== undefined &&
          (b.theme !== w.theme ||
            w.source?.byKey.get(key)?.contentVersion !== b.version ||
            width !== b.width ||
            density() !== b.density))
      )
        fail('UI_ROW_RETAINED');
    }
    const scrollTo = explicitScroll(),
      base = committedIndex();
    const scroll =
      index === undefined
        ? 0
        : scrollTo !== undefined
          ? index.clampScroll(scrollTo, height)
          : base === undefined
            ? 0
            : index.preserveAnchor(snapshot().anchor, base, height);
    w.plan = nextPlan;
    w.box = box;
    w.width = width;
    w.height = height;
    w.index = index;
    w.scroll = scroll;
  }
  // Where a round scrolls the window: where a reveal puts its row, where the list was asked to scroll, where the window
  // already is before the first commit, or where the committed anchor falls.
  function scrollOf(view: UiHeightIndex | ReturnType<UiHeightIndex['stageHeights']>, w: WindowState): number {
    const intent = revealIntent(),
      scrollTo = explicitScroll(),
      base = committedIndex();
    return intent !== undefined
      ? revealScroll(view, intent, snapshot().scrollOffset, w.height)
      : scrollTo !== undefined
        ? view.clampScroll(scrollTo, w.height)
        : base === undefined
          ? view.clampScroll(w.scroll, w.height)
          : view.preserveAnchor(snapshot().anchor, base, w.height);
  }
  // Each explicit prepare expands the detached preparedWindow once, with a hard eight-round limit.
  async function prepareWork(revision: number): Promise<UiPreparation> {
    if (desired() === committed()) return token('unchanged');
    const kept = preparedWindow();
    const w = kept === undefined || kept.revision !== revision ? makeWindow(revision) : kept;
    if (w !== kept) setPreparedWindow(w);
    if (w.plan === undefined) {
      const initialization = initializeWindow(w);
      if (initialization !== undefined) await initialization;
    }
    check(revision);
    w.round++;
    if (w.round > 8) {
      discardWindow();
      fail('UI_LAYOUT_UNSTABLE');
    }
    let journal = w.index?.stageHeights([...w.heights.values()]);
    let view = journal ?? w.index;
    if (view !== undefined) w.scroll = scrollOf(view, w);
    const keys = view === undefined ? [] : selected(view, w.scroll, w.height);
    const work: Promise<Binding>[] = [];
    for (const key of keys) {
      if (compatible(w.bindings.get(key), w, key)) continue;
      const live = bindings().get(key);
      if (compatible(live, w, key)) {
        w.bindings.set(key, live);
        continue;
      }
      const promise = makeBinding(w, key);
      void promise.catch(() => {});
      work.push(promise);
      check(revision);
    }
    // Do not retain Fenwick base/journal references across ignored callbacks.
    journal = undefined;
    view = undefined;
    await Promise.all(work);
    check(revision);
    journal = w.index?.stageHeights([...w.heights.values()]);
    view = journal ?? w.index;
    if (view !== undefined) w.scroll = scrollOf(view, w);
    const finalKeys = view === undefined ? [] : selected(view, w.scroll, w.height);
    if (finalKeys.some(key => !compatible(w.bindings.get(key), w, key))) {
      if (w.round >= 8) {
        discardWindow();
        fail('UI_LAYOUT_UNSTABLE');
      }
      return token('pending');
    }
    const draft = createUiRootDisplayDraft(pool(), shells(), finalKeys);
    const { updates, nextBindings, nextShells, freshShells, fillScopes, rows } = draft;
    try {
      stageUiRootDisplay(draft, {
        w,
        finalKeys,
        view,
        shells: shells(),
        port,
        display,
        tree: tree(),
        listWrapper,
        listId,
        rootWrapper,
        layerOrigin: layerOrigin(),
        position: position(),
        size: size(),
        layerVisible: layerVisible(),
        layerPointer: layerPointer()
      });
      const displayToken = display.prepare(rootWrapper, updates);
      check(revision);
      const nextSnapshot: UiSnapshot = freeze({
        theme: w.theme,
        id: listId ?? id,
        rootId: id,
        committedRevision: revision,
        desiredRevision: revision,
        origin: position(),
        viewport: size(),
        density: density(),
        boxes: w.plan!.boxes,
        rows: freeze(rows),
        scrollOffset: w.scroll,
        scrollExtent: view?.totalHeight ?? 0,
        anchor: view?.anchor(w.scroll),
        counters: counters(rows, w.index)
      });
      const used = new Set(nextShells.values()),
        availablePool = [...pool(), ...shells().values()].filter((s, i, a) => !used.has(s) && a.indexOf(s) === i),
        nextPool = availablePool.slice(0, residentCap - nextShells.size),
        discardedShells = availablePool.slice(residentCap - nextShells.size);
      const retiring: {
        binding: Binding;
        reason: RowUnbindInfo['reason'];
      }[] = [];
      for (const [key, b] of bindings())
        if (nextBindings.get(key) !== b)
          retiring.push({
            binding: b,
            reason: w.source?.byKey.has(key)
              ? w.source.byKey.get(key)!.contentVersion === b.version
                ? 'recycle'
                : 'replace'
              : 'delete'
          });
      for (const b of w.bindings.values())
        if (nextBindings.get(b.key) !== b && !retiring.some(r => r.binding === b))
          retiring.push({
            binding: b,
            reason: 'recycle'
          });
      return token('ready', {
        nextPool,
        discardedShells,
        retiring,
        oldFills: fills(),
        retiringLeaves: [...leafBindings().values()].filter(binding => w.leafBindings.get(binding.id) !== binding),
        preparedWindow: w,
        rows: nextSnapshot.rows,
        bindings: nextBindings,
        shells: nextShells,
        freshShells,
        fillScopes,
        displayToken,
        indexJournal: journal,
        snapshot: nextSnapshot,
        inputGeneration: inputGeneration(),
        layerGeneration: layerGeneration()
      });
    } catch (e) {
      for (const s of freshShells) s.scope.dispose();
      for (const s of fillScopes) s.dispose();
      throw e;
    }
  }
  return prepareWork;
}
