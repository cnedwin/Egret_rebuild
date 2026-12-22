// The road: the course drawn from its gates, the car in a replaceable model slot with the camera behind it, the
// hazards, and the clock. Up or W drives, down or S brakes, left and right steer. The core milestone makes the car,
// the land and the road the game's own; later systems (cargo, rivals, weather, a camp) plug in here.
import type { Play3DGame, PlayText, PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { drive as autoDrive } from '../autoplay.ts';
import { carModel } from '../models.ts';
import { hitHazard, move, onRoad, passGate, step, tick } from '../rules.ts';
import { state } from '../state.ts';
import { W } from '../stage.ts';

const ROAD_WIDTH = 9;

export function registerRoad(wing: WingContext<Play3DGame>): void {
  let car: PlayThing3D | null = null;
  let marker: PlayThing3D | null = null;
  let hazards: PlayThing3D[] = [];
  let hud: PlayText | null = null;
  let heading = 0;
  let hurtFor = 0;

  wing.scenes.register('road', {
    label: '赛道',
    icon: '🚙',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      game.look('day');
      game.ground(160, 0x6a994e);
      // The road: a flat stretch from each gate to the next, and two posts at each gate.
      state.gates.forEach((gate, index) => {
        const next = state.gates[(index + 1) % state.gates.length];
        const length = Math.hypot(next.x - gate.x, next.z - gate.z);
        const stretch = game.box(ROAD_WIDTH, 0.06, length + ROAD_WIDTH * 0.6, 0x8d7b68, {
          x: (gate.x + next.x) / 2,
          y: 0.03,
          z: (gate.z + next.z) / 2
        });
        const angle = Math.atan2(next.x - gate.x, next.z - gate.z);
        stretch.rotationY = (angle * 180) / Math.PI;
        // The posts stand across the road, on either side of it.
        const across = { x: Math.cos(angle) * (ROAD_WIDTH / 2 + 0.4), z: -Math.sin(angle) * (ROAD_WIDTH / 2 + 0.4) };
        game.cylinder(0.3, 3, 0xbc4749, { x: gate.x - across.x, y: 1.5, z: gate.z - across.z });
        game.cylinder(0.3, 3, 0xbc4749, { x: gate.x + across.x, y: 1.5, z: gate.z + across.z });
      });
      hazards = state.hazards.map(hazard =>
        game.sphere(hazard.size, 0x6c757d, { x: hazard.x, y: hazard.size * 0.6, z: hazard.z })
      );
      marker = game.sphere(0.6, 0xffd166, { x: 0, y: 4, z: 0 });
      const start = state.gates[state.gates.length - 1] ?? { x: 0, z: 0 };
      const first = state.gates[0] ?? { x: 0, z: -10 };
      heading = (Math.atan2(-(first.x - start.x), -(first.z - start.z)) * 180) / Math.PI;
      // The car's model (src/models.ts) stands in until the slot holds one.
      car = w.slot3d('car', {
        label: '车',
        width: 1.8,
        height: 1.1,
        depth: 3.2,
        fallback: () => carModel.add(game, { x: start.x, z: start.z })
      });
      car.rotationY = heading;
      w.tag(car, { id: 'car', label: '车', role: 'player', tunableKeys: ['topSpeed', 'accel', 'turnRate'] });
      game.follow(car, { y: 4, z: 9, turn: true, lookY: 1 });
      hud = game.text('', { x: 16, y: 12, size: 20, retainLastText: true });
      game.text('↑ 油门 · ↓ 刹车 · ←→ 转向', { x: W - 16, y: 12, size: 16, align: 'right', color: 0xf1faee });
      hurtFor = 0;
    },
    update(seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      if (!car) return;
      if (state.outcome !== 'playing') {
        if (w.scenes.current === 'road') void w.scenes.goto('end');
        return;
      }
      // While Wing checks the game, it drives itself towards the next gate.
      const axis = game.keys.axis();
      const input = w.autoplay
        ? autoDrive(car, heading)
        : { throttle: axis.y < 0 ? 1 : 0, brake: axis.y > 0 ? 1 : 0, steer: axis.x };
      const handling = { top: w.tune('topSpeed', 18), accel: w.tune('accel', 9), turn: w.tune('turnRate', 90) };
      const moved = move(heading, input, handling, onRoad(car.x, car.z, ROAD_WIDTH), seconds);
      heading = moved.heading;
      const { dx, dz } = step(heading, moved.speed, seconds);
      car.x += dx;
      car.z += dz;
      car.rotationY = heading;
      if (passGate(car.x, car.z, ROAD_WIDTH * 0.7)) {
        game.sfx.play('pickup');
        w.emitEvent('milestone', '过关口');
      }
      hurtFor -= seconds;
      if (hurtFor <= 0 && hazards.some(hazard => game.near(car as PlayThing3D, hazard, 2.2))) {
        hurtFor = 1;
        hitHazard();
        game.shake(0.3, 0.2);
        game.sfx.play('hurt');
        w.emitEvent('miss', '撞上石头');
      }
      tick(seconds);
      const gate = state.gates[state.gate];
      if (marker && gate) {
        marker.x = gate.x;
        marker.z = gate.z;
      }
      if (hud) {
        hud.text = `第 ${Math.min(state.lap, state.laps)}/${state.laps} 圈 · 关口 ${state.gate + 1}/${state.gates.length} · ${Math.round(state.speed * 3.6)} km/h · ${state.time.toFixed(1)} 秒`;
      }
    }
  });
}
