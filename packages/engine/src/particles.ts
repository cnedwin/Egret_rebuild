// SPDX-License-Identifier: Apache-2.0
/** Optional 2D particles: emitters drawn as one mesh each, moved by the time a game gives them. */
export { createParticleEmitter } from './particles/particleEmitter.js';
export type {
  ParticleBurstSite,
  ParticleEmitter,
  ParticleEmitterOptions,
  ParticleRange,
  ParticleShape,
  ParticleSnapshot,
  ParticleView
} from './particles/particleTypes.js';
/** A 2D trail: a ribbon that follows a moving point, drawn as one mesh over its texture or as plain shapes. */
export { createTrail2D } from './particles/trail2D.js';
export type { Trail2D, Trail2DOptions, Trail2DPoint, Trail2DSnapshot } from './particles/trail2DTypes.js';
