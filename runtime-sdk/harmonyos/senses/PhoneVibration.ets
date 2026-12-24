// SPDX-License-Identifier: Apache-2.0
import type common from '@ohos.app.ability.common';
import vibrator from '@ohos.vibrator';
import { PhoneSense, SenseQuestion, SenseReply } from './PhoneSenses';

export class PhoneVibration implements PhoneSense {
  readonly name: string = 'vibrate';
  private readonly reply: SenseReply;
  private timer: number = -1;

  constructor(_context: common.UIAbilityContext, reply: SenseReply) { this.reply = reply; }
  ask(request: number, question: SenseQuestion): void {
    this.stop();
    this.play(question.pattern ?? [], 0);
    this.reply(request, true, 'true');
  }
  cancel(_request: number): void { /* A vibration has its answer at once. */ }
  stop(): void {
    if (this.timer === -1) return;
    clearTimeout(this.timer);
    this.timer = -1;
    try { vibrator.stopVibration().catch(() => {}); } catch { /* A device without a motor. */ }
  }
  resume(): void { /* What it did not see is over. */ }
  /** The systems before version 18 take no pattern, so the clock begins each of its times. */
  private play(pattern: number[], at: number): void {
    this.timer = -1;
    if (at >= pattern.length) return;
    if (pattern[at] > 0) {
      try {
        vibrator.startVibration({ type: 'time', duration: pattern[at] }, { id: 0, usage: 'physicalFeedback' }).catch(() => {});
      } catch { /* As for a page, no game hears that a device has no motor. */ }
    }
    const pause = at + 1 < pattern.length ? pattern[at + 1] : 0;
    this.timer = setTimeout(() => { this.play(pattern, at + 2); }, pattern[at] + pause);
  }
}
