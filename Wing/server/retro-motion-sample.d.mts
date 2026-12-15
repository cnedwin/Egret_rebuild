// SPDX-License-Identifier: Apache-2.0
export interface MotionReport {
  samples: number;
  skin: string | null;
  triangles: number;
  complete: boolean;
  peakDegreesPerSecond: number;
  issues: { kind: string; bone: string; time: number; slot?: string }[];
}
export function sampleMotion(rig: object, animation: string, skin?: string): MotionReport;
