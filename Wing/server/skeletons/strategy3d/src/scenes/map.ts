// The map: the regions as cities in a 3D land, who holds them and the armies in them. The player picks a city of
// their own, then a linked city to move to or attack, and ends the turn. Each city is a thing of the kind `city`
// (`'city-' + id`), so one model made for the slot `city` stands in every city until a city has its own. Later
// systems add their own screens and panels to this one.
import type { Play3DGame, PlayText, PlayThing3D, Sprite } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { aiTurn } from '../ai.ts';
import { endTurn, order } from '../rules.ts';
import { faction, region, state, type Region } from '../state.ts';
import { H, W } from '../stage.ts';

/**
 * Where a region stands on the land: its place on the table's map, scaled so that every region fits the view, a
 * narrower land on a portrait stage.
 */
function place(entry: Region): { x: number; z: number } {
  const xs = state.regions.map(other => other.x);
  const ys = state.regions.map(other => other.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const across = W < H ? 6 : 13;
  const scale = across / Math.max(1, right - left, bottom - top);
  return { x: (entry.x - (left + right) / 2) * scale, z: (entry.y - (top + bottom) / 2) * scale };
}

export function registerMap(wing: WingContext<Play3DGame>): void {
  let cities: { id: string; body: PlayThing3D; flag: PlayThing3D }[] = [];
  let hud: PlayText | null = null;
  let log: PlayText | null = null;
  let panel: PlayText | null = null;
  let face: Sprite | null = null;
  let shown: string | null = null;
  /** The latest portrait asked for: a picture that arrives after a later one was asked for is not shown. */
  let asking = 0;

  wing.scenes.register('map', {
    label: '天下地图',
    icon: '🗺️',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      cities = [];
      shown = null;
      face = null;
      game.look('day');
      const land = game.ground(40, 0x6b8f4e);
      game.follow(land, W < H ? { y: 15, z: 9, smooth: 0 } : { y: 13, z: 10, smooth: 0 });
      // The roads between regions, as stones along the way.
      for (const from of state.regions) {
        for (const id of from.links) {
          const to = region(id);
          if (!to || from.id > to.id) continue;
          const [a, b] = [place(from), place(to)];
          const steps = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 0.7));
          for (let step = 1; step < steps; step++) {
            const t = step / steps;
            game.cylinder(0.14, 0.05, 0x9c8a66, { x: a.x + (b.x - a.x) * t, y: 0.03, z: a.z + (b.z - a.z) * t });
          }
        }
      }
      for (const entry of state.regions) {
        const { x, z } = place(entry);
        // The city's own model stands in until the slot of its kind, `city`, or its own holds one.
        const body = w.slot3d('city-' + entry.id, {
          label: entry.name,
          width: 1.6,
          height: 1.8,
          depth: 1.6,
          fallback: () =>
            game.group(
              [
                game.box(1.6, 0.8, 1.6, 0xc8b89a, { y: 0.4 }),
                game.box(0.7, 0.7, 0.7, 0xb29d7c, { y: 1.15 }),
                game.cone(0.6, 0.5, 0x7a3b2e, { y: 1.75 })
              ],
              { x, z }
            )
        });
        w.tag(body, { id: `region-${entry.id}`, label: entry.name, role: 'region' });
        const flag = game.box(0.55, 0.32, 0.05, faction(entry.owner)?.color || 0x888888, { x: x + 0.95, y: 1.7, z });
        game.cylinder(0.04, 1.9, 0x5b4a3a, { x: x + 0.7, y: 0.95, z });
        cities.push({ id: entry.id, body, flag });
        game.onTap(body, () => {
          const picked = state.selected ? region(state.selected) : undefined;
          if (entry.owner === state.player && (!picked || !picked.links.includes(entry.id) || picked.owner !== state.player)) {
            state.selected = entry.id;
            game.sfx.play('click');
            return;
          }
          if (!picked) return;
          const result = order(picked.id, entry.id);
          state.selected = null;
          if (result === 'battle') void w.scenes.goto('battle');
          else if (result === 'moved') game.sfx.play('pop');
          else game.toast('只能派兵到相邻的城池，且至少要有 4 名士兵');
        });
      }
      hud = game.text('', { x: 16, y: 12, size: 20 });
      log = game.text('', { x: 16, y: H - 120, size: 15, color: 0xf1f3f5 });
      panel = game.text('', { x: W - 16, y: 12, size: 17, align: 'right', color: 0xf1f3f5 });
      game.button('结束回合', { x: W - 100, y: H - 40, width: 160, height: 48, color: 0x3a6ea5 }, () => {
        endTurn(aiTurn);
        game.sfx.play('coin');
        if (state.winner) void w.scenes.goto('end');
      });
    },
    update(_seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      for (const city of cities) {
        const entry = region(city.id);
        if (!entry) continue;
        // The picked city stands a little larger; its model, once made, follows the stand-in's scale.
        city.body.scale = state.selected === entry.id ? 1.15 : 1;
        city.flag.color = faction(entry.owner)?.color || 0x888888;
      }
      const mine = state.regions.filter(entry => entry.owner === state.player);
      if (hud) {
        hud.text = `第 ${state.turn}/${state.maxTurns} 回合 · ${faction(state.player)?.name} · 城 ${mine.length} · 兵 ${mine.reduce((sum, entry) => sum + entry.troops, 0)}`;
      }
      if (log) log.text = state.log.join('\n');
      // The picked city, and the portrait of the leader in it when its picture slot holds one.
      const picked = region(state.selected);
      if (panel) {
        panel.text = picked
          ? `${picked.name} · ${faction(picked.owner)?.name}\n兵 ${picked.troops} · 粮 ${picked.food}`
          : '点选自己的城池，再点相邻的城池出兵';
      }
      const leader = state.leaders.find(entry => entry.region === picked?.id);
      if ((leader?.id || null) !== shown) {
        shown = leader?.id || null;
        if (face) game.remove(face);
        face = null;
        const picture = leader ? w.asset('portrait-' + leader.id) : null;
        const asked = ++asking;
        if (picture && w.scenes.current === 'map') {
          void game
            .image(picture, { x: W - 76, y: 120, width: 120 })
            .then(sprite => {
              if (asked === asking && w.scenes.current === 'map') face = sprite;
              else game.remove(sprite);
            })
            .catch(() => {});
        }
      }
      if (state.winner && w.scenes.current === 'map') void w.scenes.goto('end');
    }
  });
}
