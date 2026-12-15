// SPDX-License-Identifier: Apache-2.0
type Update = {
  slotId: string;
  stageUrl: string | null;
  operationId: string;
  seq: number;
  epoch: string;
  projectId: string;
};
type Snapshot = Pick<Update, 'projectId' | 'epoch' | 'seq'> & { slots: Update[] };
type Command = Update & { type: 'slot-update'; stage: string; url: string | null };

/** One live game per inbox. Only a subscribed snapshot can replace the stream epoch. */
export class SlotInbox {
  private latest = new Map<string, Update>();
  private sent = new Map<string, string>();
  private pending = new Map<string, Command>();
  private retries = new Map<string, number>();
  private epoch = '';
  private cursor = 0;
  private stage = '';
  private initial: Record<string, string> = {};
  private initialIds: Record<string, string> = {};
  private checked = new Set<string>();
  private project: string;
  private send: (item: Command) => void;
  private request: () => void;

  constructor(project: string, send: (item: Command) => void, request: () => void) {
    this.project = project;
    this.send = send;
    this.request = request;
  }

  bind(stage: string, slots: Record<string, string>, ids: Record<string, string> = {}) {
    if (stage === this.stage) return;
    this.stage = stage;
    this.sent.clear();
    this.pending.clear();
    this.initial = slots;
    this.initialIds = ids;
    this.checked.clear();
    this.retries.clear();
    for (const change of this.latest.values()) this.apply(change, true);
  }

  private apply(change: Update, boot = false) {
    if (!this.stage || this.sent.get(change.slotId) === change.operationId) return;
    const previous = this.sent.get(change.slotId);
    if (previous) this.checked.delete(previous);
    this.sent.set(change.slotId, change.operationId);
    const bootId = this.initialIds[change.slotId];
    if (boot && (!bootId || bootId === change.operationId) && (this.initial[change.slotId] ?? null) === change.stageUrl)
      return;
    const command: Command = { ...change, type: 'slot-update', stage: this.stage, url: change.stageUrl };
    this.pending.set(change.slotId, command);
    this.retries.set(change.slotId, 0);
    this.send(command);
  }

  acknowledge(stage: string, slotId: string, operationId: string) {
    if (stage !== this.stage || this.pending.get(slotId)?.operationId !== operationId) return false;
    this.pending.delete(slotId);
    this.retries.delete(slotId);
    return true;
  }

  retry() {
    let unknown = false;
    for (const item of this.pending.values()) {
      const tries = this.retries.get(item.slotId) ?? 0;
      if (tries >= 2) {
        this.pending.delete(item.slotId);
        this.retries.delete(item.slotId);
        unknown = true;
        if (!this.checked.has(item.operationId)) {
          this.checked.add(item.operationId);
          this.sent.delete(item.slotId);
        }
        continue;
      }
      this.retries.set(item.slotId, tries + 1);
      this.send(item);
    }
    if (unknown) this.request();
    return unknown;
  }

  snapshot(snapshot: Snapshot) {
    if (snapshot.projectId !== this.project || !snapshot.epoch || !Array.isArray(snapshot.slots)) return;
    if (this.epoch === snapshot.epoch && snapshot.seq < this.cursor) return;
    if (this.epoch !== snapshot.epoch) {
      this.latest.clear();
      this.pending.clear();
    }
    this.epoch = snapshot.epoch;
    this.cursor = snapshot.seq;
    for (const change of snapshot.slots) {
      if (change.epoch !== this.epoch || change.projectId !== this.project) continue;
      const newer = this.latest.get(change.slotId);
      if (newer && newer.seq > change.seq) continue;
      this.latest.set(change.slotId, change);
      this.apply(change, !this.sent.has(change.slotId));
    }
    return true;
  }

  watermark(epoch: string, seq: number) {
    if (this.epoch !== epoch || this.cursor < seq) this.request();
  }

  receive(change: Update) {
    if (change.projectId !== this.project || !Number.isSafeInteger(change.seq) || !change.operationId) return false;
    if (!this.epoch && change.epoch) this.epoch = change.epoch;
    if (this.epoch !== change.epoch) {
      this.request();
      return false;
    }
    if (change.seq > this.cursor + 1) this.request();
    else if (change.seq === this.cursor + 1) this.cursor++;
    const prior = this.latest.get(change.slotId);
    if (prior && prior.seq >= change.seq) return prior.operationId === change.operationId;
    this.latest.set(change.slotId, change);
    this.apply(change);
    return true;
  }
}
