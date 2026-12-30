// SPDX-License-Identifier: Apache-2.0
// Editable words. A browser field covers the label while typing. A desktop
// overlay or a mini game keeps the label visible behind its keyboard.
import { createBrowserTextInput } from '../textInput.js';
import type { BrowserTextInput, BrowserTextInputRequest } from '../textInput.js';
import { createWechatTextInput } from '../wechatTextInput.js';
import { createTextFieldControl } from '@egret/engine/ui';
import type { TextFieldControl } from '@egret/engine/ui';
import type { DisplayObject, Engine } from '@egret/engine';
import { SkinBox, type SkinBoxOptions } from './box.js';
import type { Skin } from './button.js';
import { takesTaps, whenTaken } from './touch.js';
import { SkinLabel, lookOf, type SkinLabelLook } from './label.js';
import type { SkinLayout } from './layout.js';
import type { Move } from './moves.js';
import { merge, SkinPart, type SkinPartOptions, type SkinPlace, type SkinSize } from './part.js';
import type { SkinUi } from './ui.js';
import { overlayInput, OverlayInput } from './overlayInput.js';

/** What can be typed. */
export interface SkinTyping {
  /** Shows dots in place of the characters. */
  readonly password?: boolean | undefined;
  /** The most characters it takes; one Chinese character counts once. */
  readonly maxLength?: number | undefined;
  /** The characters it takes: `'0-9a-z'`, with `^` before those that it does not take. Or a test of one character. */
  readonly restrict?: string | RegExp | undefined;
  /** Whether it takes several lines. */
  readonly lines?: boolean | undefined;
  /** Whether it can be typed in. True unless given. */
  readonly enabled?: boolean | undefined;
  /** The keyboard that a phone shows, such as `'numeric'`. */
  readonly inputMode?: BrowserTextInputRequest['inputMode'] | undefined;
  /** What the Enter key of a phone says, such as `'send'`. */
  readonly enterKeyHint?: BrowserTextInputRequest['enterKeyHint'] | undefined;
}
/** What a field shows. */
export interface SkinFieldLook extends Omit<SkinLabelLook, 'text' | 'onLink' | 'maxLines'>, SkinTyping {
  /** What stands in it. */
  readonly text?: string | undefined;
  /** Shown while nothing stands in it and nobody types. */
  readonly prompt?: string | undefined;
  /** The colour of the prompt: grey unless given. */
  readonly promptColor?: number | undefined;
}
/** What a field calls back. */
export interface Heard {
  /** Called when somebody begins to type. */
  readonly onFocus?: (() => void) | undefined;
  /** Called with what stands in it whenever a character is typed or taken away. */
  readonly onInput?: ((value: string) => void) | undefined;
  /** Called when typing has ended: by Enter, by a press elsewhere, or by the keyboard being put away. */
  readonly onBlur?: ((value: string) => void) | undefined;
}
/** With what a field is made. */
export interface SkinFieldOptions extends SkinPartOptions, SkinFieldLook, Heard {}
const TYPING: readonly (keyof SkinTyping)[] = [
    'password',
    'maxLength',
    'restrict',
    'lines',
    'enabled',
    'inputMode',
    'enterKeyHint'
  ],
  FIELD: readonly (keyof SkinFieldLook)[] = [...TYPING, 'text', 'prompt', 'promptColor'];

/** What each game types into: a field of the page, which stands over one box at a time, or in a mini game the keyboard of WeChat or Douyin. */
const editors = new WeakMap<Engine, BrowserTextInput>();
/** Whether the keyboard of a mini game is typed into. It has a field of its own, so nothing stands over the box. */
function hasPlatformKeyboard(): boolean {
  const { wx, tt } = globalThis as { wx?: { showKeyboard?: unknown }; tt?: { showKeyboard?: unknown } };
  return typeof (wx ?? tt)?.showKeyboard === 'function';
}
function editorOf({ game: { engine, scope, canvas, browser }, textInput }: SkinUi): BrowserTextInput {
  let editor = textInput ?? editors.get(engine);
  if (editor === undefined) {
    const made = (editor = scope.use(
      overlayInput(canvas, browser.frame.width, browser.frame.height) ??
        (hasPlatformKeyboard()
          ? createWechatTextInput()
          : createBrowserTextInput({ canvas, logicalWidth: browser.frame.width, logicalHeight: browser.frame.height }))
    ));
    editors.set(engine, made);
    const stop = browser.onScreenChange(() => made.resize(browser.frame.width, browser.frame.height));
    if (made instanceof OverlayInput) scope.use({ dispose: stop });
  }
  return editor;
}
/** Whether a character is taken. A string holds ranges as a regular expression does; what follows `^` is not taken. */
function testOf(restrict: string | RegExp | undefined): ((character: string) => boolean) | undefined {
  if (restrict === undefined || restrict === '') return undefined;
  if (typeof restrict !== 'string') {
    // A search that goes on where the last one ended would miss every other character.
    const test = new RegExp(restrict, restrict.flags.replace(/[gy]/g, ''));
    return character => test.test(character);
  }
  const [, yes, no] = restrict.match(/^((?:\\.|[^\\^])*)\^?(.*)$/s)!,
    [taken, refused] = [yes, no].map(set => (set === '' ? undefined : new RegExp(`[${set}]`)));
  return character => taken?.test(character) !== false && refused?.test(character) !== true;
}

/** The room of a field whose place gives it no size, whatever stands in it. */
const ROOM: SkinSize = { width: 100, height: 30 };

/** Words that are typed, without a frame. */
export class SkinField extends SkinPart {
  /** Called when somebody begins to type. */
  onFocus: (() => void) | undefined;
  /** Called with what stands in it whenever a character is typed or taken away. */
  onInput: ((value: string) => void) | undefined;
  /** Called when typing has ended: by Enter, by a press elsewhere, or by the keyboard being put away. */
  onBlur: ((value: string) => void) | undefined;
  /** Told whenever it shows something else: the frame around it changes its look there. */
  onLook: (() => void) | undefined;
  protected readonly ui: SkinUi;
  readonly #words: SkinLabel;
  #look: SkinFieldLook;
  #target: SkinPart = this;
  #control!: TextFieldControl;
  #overlay: OverlayInput | undefined;
  #steps: Move | undefined;

  constructor(ui: SkinUi, options: SkinFieldOptions) {
    super(ui);
    this.ui = ui;
    this.#look = this.lookOf({}, options);
    this.onFocus = options.onFocus;
    this.onInput = options.onInput;
    this.onBlur = options.onBlur;
    this.#words = new SkinLabel(ui, { ...lookOf(options as SkinLabelLook), text: '', in: this });
    this.hear(this);
    this.#control = this.control(options.text ?? '');
    this.own(() => {
      this.#control.commit();
      this.#control.dispose();
    });
    this.begin(options);
    this.paint();
  }
  private lookOf(before: SkinFieldLook, changes: SkinFieldLook): SkinFieldLook {
    return { ...merge(before, changes, FIELD), ...(lookOf(changes as SkinLabelLook) as SkinFieldLook) };
  }
  protected override measure(_room: number | undefined): SkinSize {
    return ROOM;
  }
  protected override layOut(): void {
    const { width, height } = this.area;
    this.clipRect = this.hitArea = { x: 0, y: 0, width, height };
    this.#words.fit(width, height);
    this.#words.moveTo(0, 0);
  }
  protected override childChanged(): void {
    if (this.isPlaced) this.layOut();
  }
  override layOutAgain(): void {
    super.layOutAgain();
    this.#words.layOutAgain();
  }
  /** Opens when another part is tapped, as the frame around the field. */
  connect(target: SkinPart): void {
    this.#target = target;
    this.hear(target);
    this.again();
  }
  private hear(target: SkinPart): void {
    target.touchChildren = false;
    target.touchEnabled = true;
    takesTaps(target);
    target.on(this.ui.game.browser.pointer!.events.begin, ({ payload }) =>
      // A drag that scrolls the area around it does not open it.
      whenTaken(payload.session, () => {
        if (this.#target !== target || this.editing) return;
        this.#control.setEnabled(false);
        this.#control.setEnabled(this.enabled);
      })
    );
  }
  /** Listens to its target with what can be typed now. */
  private again(): void {
    this.#control.commit();
    const { text } = this;
    this.#control.dispose();
    this.#control = this.control(text);
  }
  private control(value: string): TextFieldControl {
    const { lines = false, password = false, maxLength = 0, restrict, prompt, inputMode, enterKeyHint } = this.#look,
      editor = editorOf(this.ui),
      taken = testOf(restrict),
      control = createTextFieldControl({
        input: this.ui.game.browser.pointer!,
        target: this.#target,
        editor,
        field: () => {
          const { scale, ...box } = this.where(),
            {
              size = 30,
              color = 0xffffff,
              align = 'left',
              fontFamily = this.ui.game.fontFamily,
              bold = false,
              lineSpacing = 0
            } = this.#look;
          return {
            ...{
              ...box,
              fontSize: size * scale,
              padding: 0,
              color,
              textAlign: align,
              fontFamily,
              fontWeight: bold ? 700 : 400,
              locale: this.ui.locale
            },
            ...(editor instanceof OverlayInput
              ? { accept: taken, preview: () => this.paint(), measure: this.ui.measureText }
              : {}),
            ...(lines ? { lineHeight: Math.max(1, (size + lineSpacing) * scale) } : {}),
            ...(inputMode === undefined ? {} : { inputMode }),
            ...(enterKeyHint === undefined ? {} : { enterKeyHint })
          };
        },
        multiline: lines,
        password,
        value,
        ...(maxLength > 0 ? { maxLength } : {}),
        // Said by a screen reader; the prompt itself goes once somebody types.
        ...(prompt === undefined ? {} : { label: prompt }),
        onInput: ({ value, composing }) => {
          if (composing) return;
          const isTaken = taken === undefined || [...value].every(taken);
          if (!isTaken) {
            // Characters that it does not take go again, and the caret stays where it was among the others.
            const field = globalThis.document?.activeElement as Partial<HTMLInputElement> | null | undefined,
              kept = (words: string): string => [...words].filter(taken).join(''),
              caret = kept(value.slice(0, field?.selectionStart ?? value.length)).length;
            control.setValue(kept(value));
            field?.setSelectionRange?.(caret, caret);
          }
          if (this.#overlay || hasPlatformKeyboard()) this.paint();
          if (isTaken) this.ui.call(this.onInput, value);
        },
        onEditingChange: editing => {
          this.paint();
          if (editing) this.follow();
          else {
            this.#steps?.stop();
            this.#steps = undefined;
          }
          if (editing) this.ui.call(this.onFocus);
          else this.ui.call(this.onBlur, this.text);
        }
      });
    this.#overlay = editor instanceof OverlayInput ? editor : undefined;
    control.setEnabled(this.enabled);
    return control;
  }
  /** While somebody types, the browser's field goes where this one goes, and closes when this one is not seen any more. */
  private follow(): void {
    const { time } = this.ui,
      editor = editorOf(this.ui);
    let was = this.where();
    this.#steps = time.follow(() => {
      const at = this.where();
      if (!this.isSeen) this.commit();
      else if (at.x !== was.x || at.y !== was.y || at.width !== was.width || at.height !== was.height)
        editor.move((was = at));
    });
  }
  private get isSeen(): boolean {
    let on: DisplayObject = this;
    while (on.visible && on.parent !== undefined) on = on.parent;
    return on.visible && on === this.ui.game.browser.stage;
  }
  /** Where the field is on the stage, whatever it lies in. */
  private where(): { x: number; y: number; width: number; height: number; scale: number } {
    const { width, height } = this.area,
      { lines = false, lineSpacing = 0 } = this.#look,
      // A browser stands the letters in the middle of a line, and the canvas has the space between two lines below them.
      above = lines ? lineSpacing / 2 : 0,
      from = this.localToGlobal(0, -above),
      to = this.localToGlobal(width, height + above);
    return { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y, scale: (to.x - from.x) / (width || 1) };
  }
  private paint(): void {
    const { editing } = this,
      value = editing && this.#overlay ? this.#overlay.getSnapshot().value : this.text,
      { prompt = '', color = 0xffffff, promptColor = 0x666666, password = false } = this.#look,
      empty = value === '',
      words = password ? '•'.repeat([...value].length) : value,
      text = editing ? (this.#overlay || hasPlatformKeyboard() ? words : '') : empty ? prompt : words;
    this.#words.set({ text, color: empty ? promptColor : color });
    this.onLook?.();
  }
  /** What stands in it, also while it is typed. Setting it calls nothing back. */
  get text(): string {
    return this.#control.draft;
  }
  set text(text: string) {
    this.set({ text });
  }
  /** Whether somebody types in it. */
  get editing(): boolean {
    return this.#control.editing;
  }
  /** Whether it can be typed in. */
  get enabled(): boolean {
    return this.#look.enabled !== false;
  }
  set enabled(enabled: boolean) {
    this.set({ enabled });
  }
  /** Changes words, look, what can be typed, or its place; what is left out stays. */
  set(changes: SkinFieldLook & SkinPlace): void {
    this.#look = this.lookOf(this.#look, changes);
    const { text: _, onLink: _link, ...look } = lookOf(changes as SkinLabelLook);
    this.#words.set(look);
    this.place(changes);
    if (changes.text !== undefined) this.#control.setValue(changes.text);
    if ('prompt' in changes || TYPING.some(key => key in changes)) this.again();
    this.paint();
  }
  /** Opens it as a tap does. A phone shows its keyboard only when this comes from a touch. */
  edit(): void {
    this.#control.edit();
  }
  /** Ends typing and keeps the words. */
  commit(): void {
    this.#control.commit();
  }
}

/** What a skin gives a box to type in. */
export interface SkinInputParts {
  /** Where the words are typed. */
  readonly text?: SkinField | undefined;
  /** Shows the prompt; `show` hides it while there are words. */
  readonly prompt?: (SkinPart & { text: unknown; set(changes: { text: string | undefined }): void }) | undefined;
  /** Changes the look to that of a state. `prompts` while there is a prompt, no words, and nobody types. */
  show?(state: 'normal' | 'disabled', prompts?: boolean): void;
}
/** What a box to type in shows and takes. */
export interface SkinInputLook extends SkinTyping {
  /** What stands in it. */
  readonly text?: string | undefined;
  /** What its skin shows as `prompt` while nothing stands in it and nobody types. */
  readonly prompt?: string | undefined;
  /** The colour of the words: that of the skin unless given. */
  readonly color?: number | undefined;
}
/** With what a box to type in is made. */
export interface SkinInputOptions extends SkinBoxOptions, SkinInputLook, Heard {
  /** How it looks: as the `skins` of the interface say unless given. */
  readonly skin?: Skin<SkinInputParts> | undefined;
}
/** A box to type in, with a frame. */
export class SkinInput extends SkinBox {
  /** Called when somebody begins to type. */
  onFocus: (() => void) | undefined;
  /** Called with what stands in it whenever a character is typed or taken away. */
  onInput: ((value: string) => void) | undefined;
  /** Called when typing has ended: by Enter, by a press elsewhere, or by the keyboard being put away. */
  onBlur: ((value: string) => void) | undefined;
  /** The parts that its skin gave, by their names. */
  parts: SkinInputParts = {};
  protected readonly ui: SkinUi;
  #shown = '';
  constructor(ui: SkinUi, options: SkinInputOptions) {
    super(ui, options, false);
    this.ui = ui;
    this.onFocus = options.onFocus;
    this.onInput = options.onInput;
    this.onBlur = options.onBlur;
    this.parts = ui.dress(this, options.skin ?? ui.skins.input);
    const { text } = this.parts;
    if (text !== undefined) {
      text.connect(this);
      text.onFocus = () => this.onFocus?.();
      text.onInput = value => this.onInput?.(value);
      text.onBlur = value => this.onBlur?.(value);
      text.onLook = () => this.paint();
    }
    this.onSize(({ width, height }) => void (this.hitArea = { x: 0, y: 0, width, height }));
    this.hitArea = { x: 0, y: 0, width: this.area.width, height: this.area.height };
    this.write(options);
    this.paint();
    this.begin(options);
  }
  /** Hands on what is said of the words. */
  private write(look: SkinInputLook): void {
    const given = ([...TYPING, 'text', 'color'] as const).filter(key => look[key] !== undefined);
    if (look.prompt !== undefined) this.parts.prompt?.set({ text: look.prompt });
    if (given.length > 0) this.parts.text?.set(merge<SkinFieldLook>({}, look, given));
  }
  private paint(): void {
    const { state, prompts } = this,
      key = `${state} ${prompts}`;
    // A look that changes the words is not asked for again by them.
    if (key === this.#shown) return;
    this.#shown = key;
    this.ui.call(() => this.parts.show?.(state, prompts));
  }
  /** What stands in it. Setting it calls nothing back. */
  get text(): string {
    return this.parts.text?.text ?? '';
  }
  set text(text: string) {
    this.set({ text });
  }
  /** Whether somebody types in it. */
  get editing(): boolean {
    return this.parts.text?.editing ?? false;
  }
  /** Whether it can be typed in. */
  get enabled(): boolean {
    return this.parts.text?.enabled ?? true;
  }
  set enabled(enabled: boolean) {
    this.set({ enabled });
  }
  /** The state that its skin shows. */
  get state(): 'normal' | 'disabled' {
    return this.enabled ? 'normal' : 'disabled';
  }
  /** Whether its prompt is seen: there is one, nothing stands in the box, and nobody types. */
  get prompts(): boolean {
    const { text, prompt } = this.parts;
    return text !== undefined && text.text === '' && !text.editing && (prompt?.text ?? '') !== '';
  }
  /** Changes its words, what can be typed, or its place; what is left out stays. */
  override set(changes: SkinInputLook & SkinPlace & SkinLayout): void {
    super.set(changes);
    this.write(changes);
    this.paint();
  }
  /** Opens it as a tap does. A phone shows its keyboard only when this comes from a touch. */
  edit(): void {
    this.parts.text?.edit();
  }
  /** Ends typing and keeps the words. */
  commit(): void {
    this.parts.text?.commit();
  }
}
