// SPDX-License-Identifier: Apache-2.0
export function planRetarget(
  source: unknown,
  target: unknown,
  clip: string,
  manual?: Record<string, string>
): {
  names: string[];
  boneMap: Record<string, string>;
  ratios: Record<string, number>;
  warnings: string[];
  error: string;
};
