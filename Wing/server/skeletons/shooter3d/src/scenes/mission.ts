// The mission, seen through the player's eyes: WASD or the arrows to move, the mouse to look (a click locks it; a drag
// looks on a touch screen), a click or Space to fire, R to reload. Foes come in waves near the objective ahead and
// fire back; each objective is held until it is done, and then the exit. Later systems (weapons to switch, grenades,
// loot, crouching, a weapon model in view) plug in here.
import type { Play3DGame, PlayText, PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { aim } from '../autoplay.ts';
import { foeModel } from '../models.ts';
import { advance, fire, hit, hurt, reload } from '../rules.ts';
import { foeKindOf, type FoeKind, goal, state } from '../state.ts';
import { H, W } from '../stage.ts';

const EYE = 1.6;
const FOE_MIDDLE = 0.9;

interface Foe {
  body: PlayThing3D;
  kind: FoeKind;
  hp: number;
  ready: number;
}

/** The way the player looks, from its turn and its tilt in degrees: a turn of 0 looks away from the start. */
export function lookOf(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const turn = (yaw * Math.PI) / 180;
  const tilt = (pitch * Math.PI) / 180;
  return { x: -Math.sin(turn) * Math.cos(tilt), y: Math.sin(tilt), z: -Math.cos(turn) * Math.cos(tilt) };
}

export function registerMission(wing: WingContext<Play3DGame>): void {
  let foes: Foe[] = [];
  let player = { x: 0, z: 0 };
  let yaw = 0;
  let pitch = 0;
  let cooldown = 0;
  let reloading = 0;
  let wave = 0;
  let marker: PlayThing3D | null = null;
  let status: PlayText | null = null;
  let task: PlayText | null = null;

  wing.scenes.register('mission', {
    label: '任务',
    icon: '🎯',
    setup(game: Play3DGame) {
      foes = [];
      player = { ...state.start };
      yaw = 0;
      pitch = 0;
      cooldown = 0;
      reloading = 0;
      wave = 0;
      game.look('dusk');
      game.ground(140, 0x5d6d5b);
      for (const crate of state.cover) {
        game.box(crate.size, crate.size, crate.size, 0x8d7b5a, { x: crate.x, y: crate.size / 2, z: crate.z });
      }
      for (const objective of state.objectives) {
        game.cylinder(0.5, 1.4, 0x546e7a, { x: objective.x, y: 0.7, z: objective.z });
      }
      game.cylinder(3, 0.1, 0x43a047, { x: state.exit.x, y: 0.05, z: state.exit.z });
      marker = game.sphere(0.4, 0xffd54f, { x: 0, y: 3, z: 0 });
      // The camera is the player's eyes: it follows nothing, and is placed each frame.
      game.follow();
      game.text('+', { x: W / 2, y: H / 2, size: 28, align: 'center', baseline: 'middle', color: 0xffffff });
      status = game.text('', { x: 16, y: 12, size: 18, retainLastText: true });
      task = game.text('', { x: W - 16, y: 12, size: 18, align: 'right', color: 0xffd54f, retainLastText: true });
      game.text('WASD 移动 · 鼠标看 · 点击或空格开火 · R 换弹', { x: W / 2, y: H - 30, size: 14, align: 'center', color: 0xcfd8dc });
    },
    update(seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      if (state.outcome !== 'playing') {
        if (w.scenes.current === 'mission') void w.scenes.goto('end');
        return;
      }
      // Foes come with their waves, near where the player makes for.
      while (wave < state.waves.length && state.waves[wave].at <= state.time) {
        const coming = state.waves[wave];
        const kind = foeKindOf(coming.kind);
        wave += 1;
        if (!kind) continue;
        const at = goal();
        for (let i = 0; i < coming.count; i++) {
          const angle = game.random.next() * Math.PI * 2;
          // A foe in the colour of its kind (src/models.ts), standing on the ground, until the slot holds a model.
          const body = w.slot3d('foe', {
            label: '敌人',
            width: 0.8,
            height: 1.8,
            depth: 0.6,
            fallback: () =>
              foeModel(kind.color).add(game, { x: at.x + Math.cos(angle) * 9, z: at.z + Math.sin(angle) * 9 })
          });
          foes.push({ body, kind, hp: kind.hp, ready: kind.cooldown });
        }
      }

      // Looking: the mouse while locked or held down, or the self-play's aim; a click locks the mouse.
      const auto = w.autoplay ? aim(player, yaw, pitch, foes.map(foe => foe.body)) : null;
      const sense = w.tune('lookSense', 0.18);
      if (auto) {
        const most = 240 * seconds;
        yaw += Math.max(-most, Math.min(most, ((((auto.yaw - yaw) % 360) + 540) % 360) - 180));
        pitch += Math.max(-most, Math.min(most, auto.pitch - pitch));
      } else if (game.pointer.locked || game.pointer.down) {
        yaw -= game.pointer.dx * sense;
        pitch = Math.max(-60, Math.min(60, pitch - game.pointer.dy * sense));
      }
      if (!w.autoplay && game.pointer.pressed && !game.pointer.locked && !game.pointer.lockPending) {
        void game.pointer.lock().catch(() => {});
      }

      // Moving, round the crates.
      const axis = auto ? auto.move : game.keys.axis();
      const speed = w.tune('walkSpeed', 6);
      const look = lookOf(yaw, 0);
      const step = { x: (look.x * -axis.y - look.z * axis.x) * speed * seconds, z: (look.z * -axis.y + look.x * axis.x) * speed * seconds };
      player.x = Math.max(-60, Math.min(60, player.x + step.x));
      player.z = Math.max(-60, Math.min(20, player.z + step.z));
      for (const crate of state.cover) {
        const half = crate.size / 2 + 0.4;
        const dx = player.x - crate.x;
        const dz = player.z - crate.z;
        if (Math.abs(dx) < half && Math.abs(dz) < half) {
          if (half - Math.abs(dx) < half - Math.abs(dz)) player.x = crate.x + Math.sign(dx || 1) * half;
          else player.z = crate.z + Math.sign(dz || 1) * half;
        }
      }
      const eye = lookOf(yaw, pitch);
      game.camera.x = player.x;
      game.camera.y = EYE;
      game.camera.z = player.z;
      game.camera.lookAt(player.x + eye.x, EYE + eye.y, player.z + eye.z);

      // Firing: a round goes where the player looks, and strikes the nearest foe on its way.
      cooldown -= seconds;
      if (reloading > 0) {
        reloading -= seconds;
        if (reloading <= 0) reload();
      } else if (game.keys.pressed('r') || state.ammo <= 0 || auto?.reload) {
        reloading = w.tune('reloadSeconds', 1.5);
        game.sfx.play('click');
      }
      const trigger = auto ? auto.fire : game.keys.down('space') || (game.pointer.down && game.pointer.locked);
      if (trigger && cooldown <= 0 && reloading <= 0 && fire()) {
        cooldown = w.tune('fireSeconds', 0.12);
        game.sfx.play('shoot');
        let struck: Foe | null = null;
        let nearest = Infinity;
        for (const foe of foes) {
          const v = { x: foe.body.x - player.x, y: FOE_MIDDLE - EYE, z: foe.body.z - player.z };
          const along = v.x * eye.x + v.y * eye.y + v.z * eye.z;
          if (along <= 0 || along >= nearest) continue;
          const off = Math.hypot(v.x - eye.x * along, v.y - eye.y * along, v.z - eye.z * along);
          if (off < 0.7) {
            struck = foe;
            nearest = along;
          }
        }
        if (struck) {
          struck.hp = hit(struck.hp, w.tune('damage', 12));
          game.burst(struck.body.x, FOE_MIDDLE + 0.4, struck.body.z, { color: 0xffab40, count: 6 });
          if (struck.hp <= 0) {
            game.remove(struck.body);
            foes = foes.filter(foe => foe !== struck);
            w.emitEvent('hit', '击倒');
          }
        }
      }

      // Foes close in and fire back when the player is in their range.
      for (const foe of foes) {
        const dx = player.x - foe.body.x;
        const dz = player.z - foe.body.z;
        const away = Math.hypot(dx, dz) || 1;
        if (away > foe.kind.range * 0.6) {
          foe.body.x += (dx / away) * foe.kind.speed * seconds;
          foe.body.z += (dz / away) * foe.kind.speed * seconds;
        }
        foe.body.rotationY = (Math.atan2(dx, dz) * 180) / Math.PI;
        foe.ready -= seconds;
        if (away <= foe.kind.range && foe.ready <= 0) {
          foe.ready = foe.kind.cooldown;
          if (game.random.next() < 0.6) {
            hurt(foe.kind.damage);
            game.shake(0.15, 0.15);
            w.emitEvent('miss', '中弹');
          }
        }
      }

      if (advance(player.x, player.z, seconds, 2.5)) {
        game.sfx.play('powerup');
        w.emitEvent('milestone', '完成目标');
      }
      const at = goal();
      if (marker) {
        marker.x = at.x;
        marker.z = at.z;
      }
      if (status) {
        status.text = `生命 ${state.hp}/${state.maxHp} · 弹药 ${reloading > 0 ? '换弹中' : `${state.ammo}/${state.clip}`} · 击倒 ${state.kills}`;
      }
      if (task) {
        task.text =
          state.done < state.objectives.length
            ? `${state.objectives[state.done].name} ${state.done + 1}/${state.objectives.length} · 下载 ${Math.min(100, Math.round((state.held / state.holdSeconds) * 100))}%`
            : '去撤离点';
      }
    }
  });
}
