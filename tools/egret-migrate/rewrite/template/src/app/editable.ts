/**
 * Lets the editor of Wing change what the skins made: where a part of a view stands, how large it is shown, and the
 * words, the colour and the size of its labels and buttons. What is changed there is kept in layout.json and put on each
 * part as the view opens, on Wing's stage and in every export.
 *
 * A part is known by the names of its view and of itself, as `Shop-btnClose`; leave them as they are once something was
 * changed. One without a name is counted, as `Shop-text-2`: name it in its skin if the skin is likely to change. A view
 * without a name, and the rows of a list, are left alone.
 */
import type { DisplayObject, SkinBox, SkinPart } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

const kindOf = (part: object): string => ('reveal' in part ? 'text' : 'label' in part ? 'button' : 'sprite');

/** The line of the game that opens the view, as `src/home/HomeScene.ts:50`: the editor goes there from each part. */
const opener = (): string | undefined =>
  /\/(src\/(?!app\/)[^?:()\s]+\.ts)(?:\?[^:()\s]*)?:(\d+)/.exec(new Error().stack ?? '')?.slice(1).join(':');

export function letWingEdit(wing: WingContext, view: SkinBox, parts: Readonly<Record<string, SkinPart>>): void {
  const { name: screen } = view;
  if (screen === '') return;
  const source = opener(),
    place = source === undefined ? {} : { source };
  const found = new Map<object, string>(Object.entries(parts).map(([name, part]) => [part, name])),
    counts = new Map<string, number>();
  /** Those that the skin gave no name. What a control is made of belongs to the control. */
  const look = (box: SkinBox): void => {
    for (let i = 0; i < box.numChildren; i++) {
      const part: DisplayObject = box.getChildAt(i),
        kind = 'text' in part ? kindOf(part) : 'picture' in part ? 'picture' : undefined;
      if (kind !== undefined && !found.has(part)) {
        const count = (counts.get(kind) ?? 0) + 1;
        counts.set(kind, count);
        found.set(part, `${kind}-${count}`);
      }
      if (kind === undefined && !('parts' in part) && !('items' in part) && 'numChildren' in part) look(part as SkinBox);
    }
  };
  look(view);
  // What the code that opens the view writes into it comes first, and what was changed in the editor over that.
  void Promise.resolve().then(() => {
    if (view.isDisposed) return;
    for (const [part, name] of found) {
      if ('isDisposed' in part && part.isDisposed) continue;
      // The editor of Wing 1.7.0 shows plain words only, and fails on a list of runs.
      if ('text' in part && Array.isArray(part.text)) continue;
      wing.tag(part, { id: `${screen}-${name}`, label: name, role: 'ui', kind: kindOf(part), ...place });
    }
  });
}
