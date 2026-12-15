// SPDX-License-Identifier: Apache-2.0
export interface MotionReport {
  direction?: {
    bone: string;
    point: string;
    marks: {
      time: number;
      kind: 'start' | 'before' | 'event' | 'counter' | 'warning' | 'peak' | 'follow' | 'end' | 'sample';
    }[];
    peakTime: number;
    excursionDegrees: number;
    returnDegrees: number;
    pathPercent: number | null;
    gapPercent: number | null;
    followMs: number | null;
    truncated: boolean;
  };
  samples: number;
  skin: string | null;
  triangles: number;
  complete: boolean;
  peakDegreesPerSecond: number;
  issues: { kind: string; bone: string; time: number; slot?: string }[];
}
export function sampleMotion(
  rig: object,
  animation: string,
  skin?: string,
  clip?: object,
  focus?: string
): MotionReport;
