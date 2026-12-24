// SPDX-License-Identifier: Apache-2.0
// What a game asks of its phone: to vibrate, how it is held and moves, where it is, and to keep its screen awake. The
// native host hands the questions over frame by frame. SenseList has the senses that the game uses, and no package has
// the code of another. The screen is there for every game.
import type common from '@ohos.app.ability.common';

/** Answers a question of the game by its number, with JSON or with what went wrong. */
export type SenseReply = (request: number, ok: boolean, text: string) => void;

export interface SenseQuestion {
  /** Milliseconds to vibrate, to pause, to vibrate and so on. */
  pattern?: number[];
  orientation?: boolean;
  motion?: boolean;
  permission?: boolean;
  highAccuracy?: boolean;
  /** Whether the screen stays awake. */
  on?: boolean;
  /** The number of the last answer that the game has. It begins with none. */
  after?: number;
  stop?: boolean;
}
export interface PhoneSense {
  readonly name: string;
  ask(request: number, question: SenseQuestion): void;
  cancel(request: number): void;
  /** Rests, as the page is away or gone. */
  stop(): void;
  /**
   * The page is seen again, and its game asks anew. One that was still loading did not hear that its page was away: what
   * it asked goes on here.
   */
  resume(): void;
}
export interface SenseAnswer {
  at: number;
}
interface SenseJob {
  id: number;
  action?: string;
  json?: string;
  cancel?: boolean;
}

/** Answers with the newest that a sense has, as soon as that is newer than what the game has. */
export class SenseFeed {
  private readonly reply: SenseReply;
  private newest: SenseAnswer | undefined = undefined;
  private count: number = 0;
  private request: number = 0;
  private after: number = 0;

  constructor(reply: SenseReply) { this.reply = reply; }
  answer(request: number, after: number): void {
    this.request = request;
    this.after = after;
    this.tell();
  }
  publish(answer: SenseAnswer): void {
    answer.at = ++this.count;
    this.newest = answer;
    this.tell();
  }
  cancel(request: number): void { if (this.request === request) this.request = 0; }
  clear(): void {
    this.newest = undefined;
    this.request = 0;
  }
  private tell(): void {
    const request = this.request;
    if (request === 0 || this.newest === undefined || this.count <= this.after) return;
    this.request = 0;
    this.reply(request, true, JSON.stringify(this.newest));
  }
}

/** The screen, which does not dim while the game asks for that and is seen. */
export class PhoneAwake implements PhoneSense {
  readonly name: string = 'keepAwake';
  private readonly context: common.UIAbilityContext;
  private readonly reply: SenseReply;
  private on: boolean = false;

  constructor(context: common.UIAbilityContext, reply: SenseReply) {
    this.context = context;
    this.reply = reply;
  }
  ask(request: number, question: SenseQuestion): void {
    this.on = question.on === true;
    this.turn(this.on, (ok: boolean) => { this.reply(request, ok, ok ? 'true' : 'The window lets its screen dim'); });
  }
  cancel(_request: number): void { /* The window has been told already. */ }
  stop(): void { if (this.on) this.turn(false, () => {}); }
  resume(): void { if (this.on) this.turn(true, () => {}); }
  private turn(on: boolean, told: (ok: boolean) => void): void {
    try {
      this.context.windowStage.getMainWindowSync().setWindowKeepScreenOn(on).then(() => { told(true); }, () => { told(false); });
    } catch { told(false); }
  }
}

export class PhoneSenses {
  /** What the script may offer to the game. */
  readonly names: string;
  private readonly senses: PhoneSense[];
  private readonly reply: SenseReply;

  constructor(senses: PhoneSense[], reply: SenseReply) {
    this.senses = senses;
    this.reply = reply;
    this.names = senses.map((sense: PhoneSense) => sense.name).join(' ');
  }
  dispatch(json: string): void {
    const jobs: SenseJob[] = JSON.parse(json) as SenseJob[];
    for (const job of jobs) {
      if (job.cancel === true) {
        for (const sense of this.senses) sense.cancel(job.id);
        continue;
      }
      const sense = this.senses.find((sense: PhoneSense) => 'egret.' + sense.name === job.action);
      if (sense === undefined || job.json === undefined) this.reply(job.id, false, 'Invalid question to a sense');
      else sense.ask(job.id, JSON.parse(job.json) as SenseQuestion);
    }
  }
  stop(): void { for (const sense of this.senses) sense.stop(); }
  resume(): void { for (const sense of this.senses) sense.resume(); }
}
