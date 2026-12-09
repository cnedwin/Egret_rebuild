// SPDX-License-Identifier: Apache-2.0
// The demonstration characters of a MotionForge delivery: original art drawn by lib/procedural.mjs, and motion briefs
// written for three kinds of game, so each shows clips a project asked for rather than a fixed set.

export const DEMOS = Object.freeze([
  {
    name: 'swordsman',
    title: { zh: '剑士 · 战斗动作', en: 'Swordsman · combat' },
    style: { held: 'blade' },
    brief: {
      events: { hit: {} },
      clips: [
        { name: 'idle', preset: 'idle', loop: true, keys: [{ at: 0.5, pose: { cape: { rotate: 2 } } }] },
        {
          name: 'run',
          duration: 0.6,
          loop: true,
          keys: [
            {
              at: 0.25,
              pose: {
                front_leg: { rotate: 26 },
                back_leg: { rotate: -26 },
                arm: { rotate: -22 },
                back_arm: { rotate: 22 },
                body: { y: 0.035 },
                cape: { rotate: -10 }
              }
            },
            { at: 0.5, pose: { body: { y: -0.01 } } },
            {
              at: 0.75,
              pose: {
                front_leg: { rotate: -26 },
                back_leg: { rotate: 26 },
                arm: { rotate: 22 },
                back_arm: { rotate: -22 },
                body: { y: 0.035 },
                cape: { rotate: -10 }
              }
            }
          ]
        },
        {
          name: 'slash',
          duration: 0.6,
          // Facing right, a positive rotation swings an arm forward: the blade rises behind the shoulder and comes
          // down in front. It is aimed by its own bone, which bends no mesh.
          keys: [
            {
              at: 0.35,
              pose: { body: { rotate: 4, x: -0.02 }, arm: { rotate: 130 }, item: { rotate: 20 }, head: { rotate: 4 } },
              ease: 'out'
            },
            {
              at: 0.5,
              pose: {
                body: { rotate: -6, x: 0.03 },
                arm: { rotate: 30 },
                wrist: { rotate: -10 },
                item: { rotate: -110 },
                cape: { rotate: 6 }
              },
              ease: 'sharp',
              events: ['hit']
            },
            { at: 0.78, pose: { arm: { rotate: 15 }, item: { rotate: -60 } } }
          ]
        },
        {
          name: 'hurt',
          duration: 0.4,
          keys: [
            {
              at: 0.18,
              // Struck from the front: knocked back, leaning away.
              pose: { body: { rotate: 9, x: -0.035 }, head: { rotate: 12 }, cape: { rotate: 8 } },
              ease: 'sharp'
            }
          ]
        },
        {
          name: 'die',
          duration: 1,
          settle: false,
          keys: [
            { at: 0.25, pose: { body: { rotate: -8 }, head: { rotate: 12 } }, ease: 'out' },
            {
              at: 0.85,
              pose: {
                root: { rotate: 86 },
                body: { rotate: 4 },
                head: { rotate: -10 },
                arm: { rotate: 40 },
                back_arm: { rotate: 25 }
              },
              ease: 'in'
            },
            { at: 1, pose: { root: { rotate: 82 }, head: { rotate: -6 } }, ease: 'out' }
          ]
        }
      ]
    }
  },
  {
    name: 'mage',
    title: { zh: '法师 · 表演动作', en: 'Mage · performance' },
    style: { held: 'staff', coat: '#5B3E8C', trim: '#E9C46A', cape: '#2A4D69', hair: '#C8553D' },
    brief: {
      events: { cast: {} },
      clips: [
        { name: 'idle', preset: 'idle', loop: true },
        // The hand turns the staff against the raised arm, so it stays upright instead of swinging over.
        {
          name: 'greet',
          preset: 'greet',
          keys: [
            { at: 0.3, pose: { item: { rotate: -125 } }, ease: 'out' },
            { at: 0.78, pose: { item: { rotate: -120 } } }
          ]
        },
        {
          name: 'victory',
          preset: 'victory',
          keys: [
            { at: 0.35, pose: { item: { rotate: -115 } }, ease: 'sharp' },
            { at: 0.55, pose: { item: { rotate: -112 } } },
            { at: 0.85, pose: { item: { rotate: -105 } } }
          ]
        },
        { name: 'defeat', preset: 'defeat', settle: false },
        {
          name: 'cast',
          duration: 1.1,
          keys: [
            {
              at: 0.25,
              pose: { body: { rotate: 4, y: -0.02 }, arm: { rotate: 40 }, head: { rotate: 4 } },
              ease: 'out'
            },
            {
              at: 0.45,
              pose: {
                body: { rotate: -5, y: 0.03 },
                arm: { rotate: 95 },
                wrist: { rotate: 15 },
                head: { rotate: -3 },
                cape: { rotate: -8 }
              },
              ease: 'sharp',
              events: ['cast']
            },
            { at: 0.7, pose: { arm: { rotate: 80 }, body: { y: 0.01 } } }
          ]
        }
      ]
    }
  },
  {
    name: 'guard',
    title: { zh: '盾卫 · 平台游戏动作', en: 'Shield guard · platformer' },
    style: { held: 'shield', coat: '#8C2F39', trim: '#D9D9D9', cape: '#1F3A5F', hair: '#2B2B2B' },
    brief: {
      events: { bash: {}, land: {} },
      clips: [
        { name: 'idle', preset: 'idle', loop: true },
        {
          name: 'walk',
          duration: 0.9,
          loop: true,
          keys: [
            {
              at: 0.25,
              pose: {
                front_leg: { rotate: 18 },
                back_leg: { rotate: -18 },
                back_arm: { rotate: 14 },
                body: { y: 0.015 },
                cape: { rotate: -5 }
              }
            },
            { at: 0.5, pose: { body: { y: -0.005 } } },
            {
              at: 0.75,
              pose: {
                front_leg: { rotate: -18 },
                back_leg: { rotate: 18 },
                back_arm: { rotate: -14 },
                body: { y: 0.015 },
                cape: { rotate: -5 }
              }
            }
          ]
        },
        {
          name: 'block',
          duration: 0.5,
          settle: false,
          keys: [
            {
              at: 0.6,
              pose: {
                body: { rotate: 6, x: -0.02 },
                arm: { rotate: 70 },
                front_leg: { rotate: 10 },
                back_leg: { rotate: -8 }
              },
              ease: 'out'
            }
          ]
        },
        {
          name: 'bash',
          duration: 0.8,
          keys: [
            { at: 0.3, pose: { body: { rotate: 8, x: -0.03 }, arm: { rotate: 30 } }, ease: 'out' },
            {
              at: 0.45,
              pose: { body: { rotate: -8, x: 0.05 }, arm: { rotate: 85 }, front_leg: { rotate: -14 } },
              ease: 'sharp',
              events: ['bash']
            },
            { at: 0.7, pose: { body: { rotate: -3, x: 0.02 }, arm: { rotate: 40 } } }
          ]
        },
        {
          name: 'jump',
          duration: 0.9,
          keys: [
            {
              at: 0.2,
              pose: { body: { y: -0.05 }, front_leg: { rotate: 18 }, back_leg: { rotate: -18 } },
              ease: 'out'
            },
            {
              at: 0.5,
              pose: {
                body: { y: 0.18 },
                front_leg: { rotate: -20 },
                back_leg: { rotate: 20 },
                arm: { rotate: 45 },
                cape: { rotate: -18 }
              },
              ease: 'out'
            },
            {
              at: 0.8,
              pose: { body: { y: -0.03 }, front_leg: { rotate: 10 }, back_leg: { rotate: -10 }, cape: { rotate: 8 } },
              ease: 'in',
              events: ['land']
            }
          ]
        }
      ]
    }
  }
]);
