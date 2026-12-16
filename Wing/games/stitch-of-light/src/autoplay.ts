import { bossMoveOf, bossOf, content, enemyOf, gridQuery, heroOf, ultimateOf, type Point } from './data.ts';
import { currentLevel, type GameState } from './state.ts';
import type { FrameEvent, Input } from './rules.ts';
import { shuttleAt } from './movement.ts';
import { canLift } from './silk-lift.ts';
import { ventAt } from './wind.ts';
// One normal action per fixed tick. The driver observes the same actors, pickups and terrain as a player.
// The seed varies reaction timing. It never writes a position, deals damage, or awards a collectible.

export function steer(s: GameState, seed = 1, takeSecret = true, approach: 'jump' | 'thread' = 'jump'): Input {
  if (!s.levelId || s.outcome !== 'playing')
    return { move: 0 };
  const level = currentLevel(s), tile = gridQuery(level), p = s.player, size = level.tileSize;
  if (s.ultimate) return {move: 0};
  const art = ultimateOf(heroOf(s.heroId).ultimateId);
  const boss = s.boss;
  if (boss && boss.hp > 0) {
    const dx = boss.x - p.x, dir = Math.sign(dx) || p.facing;
    const second = s.foes.find(f => f.id === boss.id + '/peg-2' && f.hp > 0);
    if (boss.phase === 2 && !s.lastUltimateId && second && p.energy >= art.cost) {
      // Both beats of the first double stroke must land. Stand in sight of the drum
      // while the wings unfold; line up the newly released puppet during the warning.
      const opening = bossOf(level.arena!.bossId).phases[1].moves[0];
      const ready = !!boss.moveId && (boss.moveId !== opening || boss.intent === 'recover');
      const distance = second.x - p.x, facing = Math.sign(distance) || p.facing;
      const reach = Math.min(art.front * .65, 104);
      if (Math.abs(distance) > reach) return {move: facing};
      return {move: facing * .025, ultimate: ready && !p.attack && p.grounded};
    }
    const first = s.foes.find(f => f.id === boss.id + '/peg-1' && f.hp > 0);
    if (!first || Math.abs(dx) + 16 < Math.abs(first.x - p.x)) {
      const move = boss.moveId && bossMoveOf(boss.moveId);
      const evade = move && boss.intent === 'windup' && boss.clock <= .1 && Math.abs(dx) < move.reach && !p.dodgeCooldown;
      if (evade) return {move:dir, dodge:true};
      const close = Math.abs(dx) < 57, press = close && !p.attack && boss.intent !== 'flip';
      return {move: Math.abs(dx) > 31 ? dir : dir * .025,
        light: press && s.lastStrike !== 'light', heavy: press && s.lastStrike === 'light'};
    }
    if (Math.abs(first.x - p.x) > 70) return {move: Math.sign(first.x - p.x)};
  }
  if (!level.arena && p.energy >= art.cost && !p.attack && p.grounded) {
    // Aim at a living silhouette. At the bridge, punish an opened shield after demonstrating the heavy blow.
    const target = s.foes.find(f => f.hp > 0 && (enemyOf(f.kind)?.behavior !== 'shield' || f.guardBroken > 0)
      && Math.abs(f.x - p.x) < art.front * .7 && f.y >= p.y - art.height + 8 && f.y - enemyOf(f.kind).height <= p.y - 4);
    if (target) {
      const face = Math.sign(target.x - p.x) || p.facing;
      return face === p.facing ? {move: 0, ultimate: true} : {move: face};
    }
  }
  const reaction = Math.round(6 + Math.abs((seed * 7919) % 11));
  const incoming = s.projectiles.find(shot => (p.x - shot.x) * shot.facing > 0 && Math.abs(p.x - shot.x) < 68 && Math.abs(p.y - 24 - shot.y) < 25);
  if (incoming && !p.dodgeCooldown) return {move:-incoming.facing, dodge:true};
  const enemy = s.foes.filter(f => f.hp > 0 && Math.abs(f.y - p.y) < 36 && Math.abs(f.x - p.x) < 110)
    .sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
  if (enemy) {
    const dx = enemy.x - p.x, dir = Math.sign(dx) || p.facing, close = Math.abs(dx) < 57;
    const press = close && !p.attack && (s.comboTime > 0 || s.ticks % reaction === 0);
    const heavy = enemyOf(enemy.kind)?.behavior === 'shield' && enemy.guardBroken <= 0 || s.lastStrike === 'light';
    const wallAhead = tile(Math.floor((p.x + dir * 20) / size), Math.floor((p.y - 1) / size)) === '#';
    return { move: Math.abs(dx) > 31 ? dir : dir * .025, jump: p.grounded && wallAhead, light: press && !heavy, heavy: press && heavy,
      dodge: enemyOf(enemy.kind)?.behavior === 'ranged' && enemy.intent === 'aim' && enemy.clock <= .17 && !p.dodgeCooldown };
  }
  const secret = content.secrets.find(route => route.levelId === level.id)!;
  const target = level.wicks.filter(w => !s.pickedIds.includes(w.id) && (takeSecret || w.id !== secret.wickId)).sort((a, b) => a.x - b.x)[0];
  if (approach === 'thread' && level.showOpening && target?.id === secret.wickId &&
      s.secretRouteId && !p.grounded && p.y <= secret.entry.y + secret.entry.height)
    return {move: Math.abs(target.x - p.x) < 8 ? 0 : Math.sign(target.x - p.x)};
  // Catch the curtain with a final forward dash when the ground to it is clear.
  if (!target && p.grounded && !p.dodgeCooldown && level.goal.y === p.y
    && level.goal.x - p.x > 70 && level.goal.x - p.x < 145) return {move: 1, dodge: true};
  let foot: Point = target ? { x: target.x, y: target.y + content.rules.motion.height / 2 } : level.goal;
  // Wait at the bank, step aboard when the shuttle arrives, then ride it to the opposite lip.
  const shuttle = level.shuttles?.find(deck => Math.abs(p.y - deck.y) < 12 && foot.x > deck.x
    && p.x > deck.x - 54 && p.x < deck.x + content.hazards[deck.kind].distance + 12);
  if (shuttle) {
    const deck = shuttleAt(shuttle, s.elapsed);
    if (s.ridingMechanismId) {
      const {distance, travel, rest} = content.hazards[shuttle.kind];
      const phase = s.elapsed % (2 * (travel + rest));
      if (phase >= travel + rest && phase < travel + 2 * rest) return {move: 1};
      // Brake after boarding, then stand back from the leading edge until the deck docks.
      // On a narrow gap the forward foot would otherwise touch the opposite bank halfway across.
      const stance = Math.max(shuttle.x + content.rules.motion.width / 2 + 3, deck.x - 22);
      return {move: p.x > stance + 3 ? -.24 : 0};
    }
    if (p.x < shuttle.x + 10 && deck.x > shuttle.x + 22) return {move:0};
    return {move:1};
  }
  if (target?.id === secret.wickId && !s.secretRouteId) {
    const entrance = secret.entry;
    // The opening performance runs under the first plank and taps the same dodge
    // as a thumb. Other runs can still show the original two jumps.
    if (level.showOpening && approach === 'thread' && (p.liftTick || canLift(s, level))) {
      return { move: 1, dodge: !p.liftTick && p.x >= entrance.x - 3 * size };
    }
    foot = { x: entrance.x + entrance.width / 2, y: Math.min(entrance.y + entrance.height, foot.y) };
    if (foot.y > p.y + 25 && Math.abs(foot.x - p.x) < 16 && p.grounded)
      return {move:0, down:true, jump:!p.jumpHeld};
  }
  if (s.pickedIds.includes(secret.wickId) && p.y > secret.exit.y + 8) foot = secret.exit;
  // Look for a reachable first rung if the intended perch is two jumps above the floor.
  const launchHeight = p.grounded ? p.y : p.takeoffY;
  if (target && launchHeight - foot.y > 100) {
    const minCol = Math.max(0, Math.floor(Math.min(p.x, foot.x) / size) - 5), maxCol = Math.floor(Math.max(p.x, foot.x) / size);
    let nearest = Infinity;
    for (let c = minCol; c <= maxCol; c++) {
      for (let row = Math.ceil((launchHeight - 90) / size); row < Math.floor(launchHeight / size); row++) {
        if (tile(c, row) === '.' || tile(c, row - 1) !== '.' || tile(c - 1, row) === '.' || tile(c + 1, row) === '.')
          continue;
        const x = (c + .5) * size, distance = Math.abs(x - target.x);
        if (distance < nearest) {
          nearest = distance;
          foot = { x, y: row * size };
        }
      }
    }
  }
  const dx = foot.x - p.x, dir = Math.sign(dx) || p.facing;
  // A wind tooth glows before it blows. On the exposed platform, clear the mouth
  // with a jump. Ignore the fans on other storeys and on the far side of a wick.
  const fan = level.vents?.find(v => {
    const distance = (v.x - p.x) * dir;
    return Math.abs(p.y - v.y) < 10 && distance > 14 && distance < 68
      && Math.abs(dx) > distance + 30 && ventAt(v,s.elapsed).phase !== 'closed';
  });
  if (fan && p.grounded && !p.jumpHeld) return {move: dir, jump: true};
  const ahead = Math.floor((p.x + dir * (content.rules.motion.width / 2 + 14)) / size);
  const row = Math.floor((p.y + .1) / size);
  const onPlank = tile(Math.floor(p.x / size), row) === '=';
  // A lit wick can lie directly under the dye loft's landing beam.
  if (onPlank && p.grounded && foot.y > p.y + 25 && Math.abs(dx) < 15)
    return {move:0, down:true, jump:!p.jumpHeld};
  const leavingPlank = p.grounded && onPlank && tile(ahead, row) === '.';
  const rising = foot.y < p.y - 6 && (Math.abs(dx) < 83 || leavingPlank && Math.abs(dx) < 165);
  const wall = tile(ahead, row - 1) === '#';
  const gap = row >= 0 && tile(ahead, row) === '.' && tile(ahead, row + 1) === '.' && p.y <= foot.y + 2;
  const highCurtain = target?.id === secret.wickId && !s.secretRouteId && secret.entry.y < p.takeoffY - 64
    && p.y > secret.entry.y + 8 && Math.abs(secret.entry.x - p.x) < 225;
  const airHop = !p.grounded && p.vy >= -90 && p.jumpsRemaining === 1
    && (highCurtain || foot.y < p.y - 32 && Math.abs(dx) < 98);
  return { move: Math.abs(dx) > 8 ? dir : 0, jump: !p.jumpHeld && (airHop || p.grounded && (rising || wall || gap)) };
}

/** The demo changes the playback clock, never the rule step or the player's resources.
 * The fixed-step loop yields on a close-up's first tick so a slow device still renders its entrance. */
export function previewPacing(seen = new Set<string>(), fullShow = false) {
  let watchUntil = 0, riding = false, airPull = false;
  let entranceUntil = -1, lampUntil = -1;
  function feature(key: string, until: number) {
    if (seen.has(key)) return;
    seen.add(key);
    watchUntil = Math.max(watchUntil, until);
  }
  return (s: GameState, events: FrameEvent[]) => {
    for (const e of events) {
      if (e.type === 'warning' && (enemyOf(e.kind)?.behavior === 'fly' || enemyOf(e.kind)?.behavior === 'burst')) {
        const spec = enemyOf(e.kind);
        feature(e.kind, s.elapsed + (fullShow ? .25 : spec.windup + (spec.diveTime ?? .2)));
      }
      if (e.type === 'jump' && currentLevel(s).showOpening && s.pickedIds.length && !airPull) {
        watchUntil = Math.max(watchUntil, s.elapsed + .65);
        airPull = e.kind === 'air';
      }
      if (e.type === 'dodge' && e.kind === 'thread') feature('thread', s.elapsed + .94);
      if (e.type === 'bossFlip' && !seen.has('flip')) {
        const flip = bossOf(s.boss!.id).flipTime;
        lampUntil = s.elapsed + flip;
        feature('flip', s.elapsed + flip + .48);
      }
      if (!fullShow && e.type === 'bossWarning' && s.boss?.phase === 2 && !s.lastUltimateId)
        feature('second-warning', s.elapsed + 1.25);
      if (e.type === 'ultimate') {
        const key = !fullShow && s.boss ? 'boss-trio' : 'trio';
        if (!seen.has(key)) {
          const art = ultimateOf(e.id!);
          entranceUntil = s.elapsed + art.entryEnd;
          feature(key, s.elapsed + art.duration + .46);
        }
      }
      if (e.type === 'trioShred') feature('shredding', s.elapsed + .8);
      if (e.type === 'ride' && !seen.has('ride')) { riding = true; seen.add('ride'); }
      if (e.type === 'dodge' && currentLevel(s).showDodge) feature('dodge', s.elapsed + (fullShow ? .28 : .9));
    }
    if (fullShow && currentLevel(s).showOpening && canLift(s, currentLevel(s)))
      feature('approach', s.elapsed + .65);
    if (!s.ridingMechanismId) riding = false;
    // Follow the first crossing until the bank actually supports the puppet again.
    if (riding) return fullShow ? .5 : 1;
    if (fullShow) {
      // Thirteen game ticks cover an entire three-way entrance. Show the approach
      // across distinct display frames before returning to the normal strike rhythm.
      if (s.elapsed < entranceUntil) return .25;
      if (s.elapsed < lampUntil) return .50;
      if (currentLevel(s).showOpening && s.elapsed < .65) return 1;
    }
    if (s.elapsed < watchUntil) return 1;
    if (fullShow && !seen.has('flip')) return 32;
    return 84;
  };
}
