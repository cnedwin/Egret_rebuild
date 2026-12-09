/** Compact GPU rows are rebuilt from this frame's visible simulation IDs.
 * Every material of a model uses the same row for the same individual. */
export class InstanceRows {
  readonly byId = new Map<number, number>();

  begin() {
    this.byId.clear();
  }

  claim(id: number) {
    const prior = this.byId.get(id);
    if (prior !== undefined) return prior;
    const row = this.byId.size;
    this.byId.set(id, row);
    return row;
  }
}
