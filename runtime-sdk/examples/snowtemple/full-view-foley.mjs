// SPDX-License-Identifier: Apache-2.0
// Contact strengths and foot joints belong to the posed original figure. Restored
// poses establish a baseline before any new simulation step can sound a contact.
export function createPoseFoley(send, paved, fallContact) {
  const feet = ['L', 'R'];
  const position = [0, 0, 0];
  const previous = { L: 0, R: 0 };
  let landed = new WeakSet();

  function emit(type, x, z) {
    send({ type, x, z, surface: paved(x, z) ? 'stone' : 'snow' });
  }

  function body(figure, fighter, fallTime, advanced) {
    if (fighter.state !== 'dead' || fallTime < fallContact) {
      landed.delete(figure);
    } else if (!landed.has(figure)) {
      landed.add(figure);
      if (advanced) emit('bodyLand', fighter.x, fighter.z);
    }
  }

  return {
    hero(figure, target, game, advanced = true) {
      for (const side of feet) {
        const contact = target['contact' + side] ?? 0;
        if (advanced && contact >= 0.55 && previous[side] < 0.55) {
          const point = figure.joints['foot' + side].getWorldPosition(position);
          emit('footstep', point[0], point[2]);
        }
        previous[side] = contact;
      }
      body(figure, game.hero, game.deadFor, advanced);
    },
    foe(figure, foe, advanced = true) {
      body(figure, foe, foe.t, advanced);
    },
    reset() {
      previous.L = 0;
      previous.R = 0;
      landed = new WeakSet();
    }
  };
}
