// SPDX-License-Identifier: Apache-2.0
export function isGame3d(brief: string, dimension?: 'auto' | '2d' | '3d'): boolean;
export function requestedMotion(brief: string): 'bones' | 'spine' | 'frames' | 'static' | undefined;
export function characterInstructions(brief: string): string[];
