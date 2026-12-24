// SPDX-License-Identifier: Apache-2.0
// Buttons and switches. How one looks is its skin: a function that puts parts in it and may tell its states apart.
import { createActionControl } from '@egret/engine/ui';
import { hitTestStage } from '../internal/stageQueries.js';
import { SkinBox, type SkinBoxOptions } from './box.js';
import type { SkinLayout } from './layout.js';
import { wait } from './moves.js';
import { merge, type SkinPart, type SkinPlace } from './part.js';
import type { SkinArt } from './pictures.js';
import { takesTaps, whenTaken } from './touch.js';
import type { SkinUi } from './ui.js';

/** `'down'` while a finger holds it, and `'disabled'` while it takes no taps. */
export type SkinPressState = 'up' | 'down' | 'disabled';
/** What a skin gives a button or a switch. What it leaves out, the button does without. */
export interface SkinButtonParts {
  /** Shows the words of the button. */
  readonly label?: (SkinPart & { set(changes: { text: string | number | undefined }): void }) | undefined;
  /** Shows the icon of the button. */
  readonly icon?: (SkinPart & { set(changes: { picture: string | SkinArt | undefined }): void }) | undefined;
  /** Changes the look to that of a state. `on` is for a switch that is on. */
  show?(state: SkinPressState, on?: boolean): void;
}
/** Parts that a control knows, among others that only the game knows. */
export type SkinAmong<Parts> = Parts | (Parts & { readonly [name: string]: unknown });
/** Puts parts in a box, and gives back by name those that the control, or the game, has to know. */
export type Skin<Parts = SkinButtonParts> = (ui: SkinUi, root: SkinBox) => SkinAmong<Parts> | void;

/** What a button shows and whether it can be tapped. */
export interface SkinButtonLook {
  /** The words that its skin shows as `label`. */
  readonly text?: string | number | undefined;
  /** The picture that its skin shows as `icon`, or its name. */
  readonly icon?: string | SkinArt | undefined;
  /** Whether it takes taps. True unless given; its skin shows one that does not as `'disabled'`. */
  readonly enabled?: boolean | undefined;
}
/** With what a button is made. */
export interface SkinButtonOptions extends SkinBoxOptions, SkinButtonLook {
  /** How it looks: as the `skins` of the interface say unless given. */
  readonly skin?: Skin | undefined;
  /** Called when a finger that came down on it is lifted over it. */
  readonly onTap?: (() => void) | undefined;
  /** Called when a finger has rested on it for `holdSeconds`. Lifting it is then no tap. */
  readonly onHold?: (() => void) | undefined;
  /** How long a finger has to rest for `onHold`: 0.42 unless given. */
  readonly holdSeconds?: number | undefined;
  /** Played with each tap instead of the sound of the interface; false for silence. */
  readonly sound?: false | (() => void) | undefined;
}
/** How far a finger may stray while it holds a button down for `onHold`. */
const STRAY = 12;

/** Something to tap. It is held down while a finger is on it, and tapped when the finger is lifted there. */
export class SkinButton extends SkinBox {
  /** Called when a finger that came down on it is lifted over it. */
  onTap: (() => void) | undefined;
  /** Called when a finger has rested on it for `holdSeconds`. Lifting it is then no tap. */
  onHold: (() => void) | undefined;
  /** Played with each tap instead of the sound of the interface; false for silence. */
  sound: false | (() => void) | undefined;
  /** The parts that its skin gave, by their names. */
  parts: SkinButtonParts = {};
  protected readonly ui: SkinUi;
  #look: SkinButtonLook = {};
  #skin: Skin | undefined;
  #pressed = false;
  #shown = '';
  readonly #control: ReturnType<typeof createActionControl>;

  constructor(ui: SkinUi, options: SkinButtonOptions) {
    super(ui, options, false);
    this.ui = ui;
    this.onTap = options.onTap;
    this.onHold = options.onHold;
    this.sound = options.sound;
    let held = false,
      isOver = false,
      from = { globalX: 0, globalY: 0 },
      endHold = (): void => {};
    const input = ui.game.browser.pointer!;
    this.touchChildren = false;
    takesTaps(this);
    this.onSize(({ width, height }) => void (this.hitArea = { x: 0, y: 0, width, height }));
    this.on(input.events.begin, ({ payload }) => {
      if (this.#pressed) return;
      from = payload;
      whenTaken(payload.session, () => this.letGo());
    });
    // Something else may lie over it by then, as a window that another finger has opened. Heard before the control hears it.
    this.on(input.events.end, ({ payload: { globalX, globalY } }) => {
      isOver = hitTestStage(ui.game.browser.stage, globalX, globalY) === this;
    });
    this.#control = createActionControl({
      input,
      target: this,
      activation: 'releaseInside',
      onPressChange: pressed => {
        this.#pressed = pressed;
        endHold();
        if (pressed) held = false;
        if (pressed && this.onHold !== undefined) {
          const waiting = wait(this, options.holdSeconds ?? 0.42, () => {
            held = true;
            ui.call(this.onHold);
          });
          endHold = () => waiting.stop();
        }
        this.paint();
      },
      onActivate: () => void (held || !isOver || this.tap())
    });
    this.on(input.events.move, ({ payload: at }) => {
      if (Math.hypot(at.globalX - from.globalX, at.globalY - from.globalY) > STRAY) endHold();
    });
    this.own(() => this.#control.dispose());
    this.skin = options.skin;
    this.set({ text: options.text, icon: options.icon, enabled: options.enabled ?? true });
    this.begin(options);
  }
  /** The words that its skin shows as `label`. */
  get text(): string | number | undefined {
    return this.#look.text;
  }
  set text(text: string | number | undefined) {
    this.set({ text });
  }
  /** The part of its skin that shows its words. */
  get label(): SkinButtonParts['label'] {
    return this.parts.label;
  }
  /** The picture that its skin shows as `icon`, or its name. */
  get icon(): string | SkinArt | undefined {
    return this.#look.icon;
  }
  set icon(icon: string | SkinArt | undefined) {
    this.set({ icon });
  }
  /** Whether it takes taps. */
  get enabled(): boolean {
    return this.#look.enabled !== false;
  }
  set enabled(enabled: boolean) {
    this.set({ enabled });
  }
  /** Whether a finger holds it down. */
  get pressed(): boolean {
    return this.#pressed;
  }
  /** The state that its skin shows. */
  get state(): SkinPressState {
    return !this.enabled ? 'disabled' : this.#pressed ? 'down' : 'up';
  }
  /** The skin it wears. Another one takes its place, and shows the same words and the same state. */
  get skin(): Skin | undefined {
    return this.#skin;
  }
  set skin(skin: Skin | undefined) {
    if (skin === this.#skin && this.numChildren > 0) return;
    this.#skin = skin;
    this.together(() => {
      this.clear();
      this.natural({}, true);
      this.parts = this.ui.dress(this, skin ?? this.bare);
      this.#shown = '';
      this.write();
      this.paint();
    });
  }
  /** Changes its words, its icon, whether it is enabled, or its place; what is left out stays. */
  override set(changes: SkinButtonLook & SkinPlace & SkinLayout): void {
    this.#look = merge(this.#look, changes, ['text', 'icon', 'enabled']);
    super.set(changes);
    if ('text' in changes || 'icon' in changes) this.write();
    if (!('enabled' in changes)) return;
    this.touchEnabled = this.enabled;
    this.#control.setEnabled(this.enabled);
    this.paint();
  }
  /** What was never said is left to the skin. */
  private write(): void {
    const look = this.#look;
    if ('text' in look) this.parts.label?.set({ text: look.text });
    if ('icon' in look) this.parts.icon?.set({ picture: look.icon });
  }
  /** The finger that holds it down scrolls what it lies on: it comes up at once, and there is no tap. */
  private letGo(): void {
    if (this.isDisposed) return;
    this.#control.setEnabled(false);
    this.#control.setEnabled(this.enabled);
  }
  /** What it wears without a skin of its own. */
  protected get bare(): Skin {
    return this.ui.skins.button;
  }
  /** Whether it is on, for a switch. */
  protected get lit(): boolean {
    return false;
  }
  protected paint(): void {
    const key = `${this.state} ${this.lit}`;
    if (key === this.#shown) return;
    this.#shown = key;
    this.ui.call(() => this.parts.show?.(this.state, this.lit));
  }
  /** Does what a tap does, for a key or a script. */
  tap(): void {
    if (!this.enabled) return;
    if (this.sound !== false) this.ui.call(this.sound ?? this.ui.sound);
    this.act();
    this.ui.call(this.onTap);
  }
  protected act(): void {}
}

/** What a switch shows. */
export interface SkinToggleLook extends SkinButtonLook {
  /** Whether it is on: off unless given. */
  readonly on?: boolean | undefined;
}
/** With what a switch is made. */
export interface SkinToggleOptions extends SkinButtonOptions, SkinToggleLook {
  /** Called when a tap has turned it on or off, before `onTap`. */
  readonly onChange?: ((on: boolean) => void) | undefined;
}
/** A switch, or a box to tick. */
export class SkinToggle extends SkinButton {
  /** Called when a tap has turned it on or off, before `onTap`. */
  onChange: ((on: boolean) => void) | undefined;
  #on = false;
  constructor(ui: SkinUi, options: SkinToggleOptions) {
    super(ui, options);
    this.onChange = options.onChange;
    this.turn(options.on === true);
  }
  /** Whether it is on. Setting it calls nothing back. It is not called `on`, because that is how a sprite listens. */
  get isOn(): boolean {
    return this.#on;
  }
  set isOn(on: boolean) {
    this.turn(on);
  }
  /** Changes its words, its icon, whether it is on or enabled, or its place; what is left out stays. */
  override set(changes: SkinToggleLook & SkinPlace & SkinLayout): void {
    super.set(changes);
    if (changes.on !== undefined) this.isOn = changes.on;
  }
  protected turn(on: boolean): void {
    this.#on = on;
    this.paint();
  }
  protected override get bare(): Skin {
    return this.ui.skins.toggle;
  }
  protected override get lit(): boolean {
    // Asked while the button that it is made of is dressed, too.
    return #on in this && this.#on;
  }
  protected override act(): void {
    this.isOn = !this.#on;
    this.ui.call(this.onChange, this.#on);
  }
}

/** With what a radio button is made. */
export interface SkinRadioOptions extends SkinToggleOptions {
  /** The name of the group of which one is on. The same name is the same group in the whole interface. */
  readonly group: string;
  /** What the group is worth while this one is on: its words unless given. */
  readonly value?: string | number | undefined;
}
/** One of several of which one is on. */
export class SkinRadio extends SkinToggle {
  /** What the group is worth while this one is on. */
  readonly value: string | number | undefined;
  /** The group it belongs to: `radio.group.onChange` hears of every choice in it. */
  readonly group: SkinGroup;
  constructor(ui: SkinUi, options: SkinRadioOptions) {
    super(ui, options);
    this.value = options.value ?? options.text;
    this.group = ui.group(options.group);
    this.group.join(this, on => this.turn(on));
    this.own(() => this.group.leave(this));
    if (options.on === true) this.isOn = true;
  }
  override get isOn(): boolean {
    return super.isOn;
  }
  /** Turning one on turns the others of its group off. */
  override set isOn(on: boolean) {
    if (on) this.group.choose(this);
    else this.turn(false);
  }
  protected override get bare(): Skin {
    return this.ui.skins.radio;
  }
  protected override act(): void {
    if (this.isOn) return;
    super.act();
    this.ui.call(this.group.onChange, this.value);
  }
}
/** Several radio buttons of which one is on. */
export class SkinGroup {
  /** Called with the value of the one that a tap has turned on. */
  onChange: ((value: string | number | undefined) => void) | undefined;
  readonly #members = new Map<SkinRadio, (on: boolean) => void>();
  /** Takes a radio button in, with what turns it on and off. One does this by itself. */
  join(member: SkinRadio, turn: (on: boolean) => void): void {
    this.#members.set(member, turn);
  }
  /** Lets a radio button go, as when it is disposed. */
  leave(member: SkinRadio): void {
    this.#members.delete(member);
  }
  /** Turns one on and the others off; without one, all of them off. Calls nothing back. */
  choose(chosen: SkinRadio | undefined): void {
    for (const [member, turn] of this.#members) turn(member === chosen);
  }
  /** Its radio buttons, in the order in which they were made. */
  get members(): readonly SkinRadio[] {
    return [...this.#members.keys()];
  }
  /**
   * The value of the one that is on. Setting it turns that one on and calls nothing back. Of several with the value it is
   * the one made last: a panel that is opened again stands beside the old one until that has left.
   */
  get value(): string | number | undefined {
    return this.members.find(member => member.isOn)?.value;
  }
  set value(value: string | number | undefined) {
    this.choose([...this.members].reverse().find(member => member.value === value));
  }
}
