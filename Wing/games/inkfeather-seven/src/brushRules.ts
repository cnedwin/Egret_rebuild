/** Limits apply to the painted afterimages. The weapon simulation runs independently. */
const budgets = {
  low:  { sweeps: 1, gusts: 1, darts: 3, links: 3, impacts: 2, vortices: 1 },
  mid:  { sweeps: 2, gusts: 1, darts: 4, links: 4, impacts: 3, vortices: 2 },
  high: { sweeps: 2, gusts: 2, darts: 6, links: 6, impacts: 4, vortices: 2 }
};

export function brushBudget(tier: keyof typeof budgets, calm: boolean) {
  return budgets[calm ? 'low' : tier];
}

/** Pressure swells behind the tip and runs dry at both ends. */
export function nibPressure(u: number): number {
  if (u <= 0 || u >= 1) return 0;
  return Math.sin(Math.PI * u ** .82) ** .68;
}

export function trailClock(tick: number, previous: number, hz: number) {
  return Math.max(0, tick - previous) / hz;
}

const inkTones = [.59, 1.12, .77, 1.53, .9, 1.29];
const bodySizes = [.78, .91, .84, 1.02, .86, .95, .81];
export function foeTone(id: number, gate: number): number {
  return inkTones[(id + gate * 2) % inkTones.length];
}
export function foeSize(id: number, crowded: boolean): number {
  return bodySizes[id % bodySizes.length] * (crowded ? .91 : 1.05);
}
