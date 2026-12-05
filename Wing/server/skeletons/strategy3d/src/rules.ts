// The rules: how a turn passes, how armies move and fight, and who wins. The player and the AI use the same ones.
import { faction, note, region, state } from './state.ts';

/** Each region feeds its troops and grows a little at the start of its owner's turn. */
export function income(owner: string): void {
  for (const entry of state.regions.filter(item => item.owner === owner)) {
    entry.food += 8;
    entry.troops += Math.min(4, Math.floor(entry.food / 20));
  }
}

/** Sends half the troops of `from` to a linked region: a move to one's own, a battle against another's. */
export function order(from: string, to: string): 'moved' | 'battle' | 'refused' {
  const source = region(from);
  const target = region(to);
  if (!source || !target || !source.links.includes(to) || source.troops < 4) return 'refused';
  const sent = Math.floor(source.troops / 2);
  if (target.owner === source.owner) {
    source.troops -= sent;
    target.troops += sent;
    note(`${source.name} 调兵 ${sent} 至 ${target.name}`);
    return 'moved';
  }
  source.troops -= sent;
  state.battle = {
    from,
    to,
    attacker: source.owner,
    defender: target.owner,
    attackers: sent,
    defenders: target.troops
  };
  return 'battle';
}

/** The leader of a faction in a region adds to its side's strength. */
function might(owner: string, where: string): number {
  return state.leaders.find(entry => entry.faction === owner && entry.region === where)?.might || 0;
}

/** Ends the waiting battle. The battle scene may play it out and pass what is left of each side. */
export function settleBattle(attackersLeft?: number, defendersLeft?: number): boolean {
  const battle = state.battle;
  if (!battle) return false;
  const target = region(battle.to);
  if (!target) return false;
  let attackers = attackersLeft;
  let defenders = defendersLeft;
  if (attackers === undefined || defenders === undefined) {
    // Without a played battle, the stronger side wins and both lose men.
    const attack = battle.attackers * (1 + might(battle.attacker, battle.from) / 10);
    const defend = battle.defenders * (1.2 + might(battle.defender, battle.to) / 10);
    attackers = attack > defend ? Math.max(1, Math.round(battle.attackers - battle.defenders * 0.6)) : 0;
    defenders = attack > defend ? 0 : Math.max(1, Math.round(battle.defenders - battle.attackers * 0.5));
  }
  const won = attackers > 0 && defenders <= 0;
  if (won) {
    target.owner = battle.attacker;
    target.troops = attackers;
  } else {
    target.troops = Math.max(1, defenders);
  }
  note(`${faction(battle.attacker)?.name} ${won ? '攻下' : '未能攻下'} ${target.name}`);
  state.battle = null;
  checkWinner();
  return won;
}

/** The game ends when one faction holds every region, when the player holds none, or when the turns run out. */
export function checkWinner(): void {
  const owners = new Set(state.regions.map(entry => entry.owner));
  if (owners.size === 1) state.winner = [...owners][0];
  else if (!owners.has(state.player)) state.winner = [...owners][0];
  else if (state.turn > state.maxTurns) {
    const counts = new Map<string, number>();
    for (const entry of state.regions) counts.set(entry.owner, (counts.get(entry.owner) || 0) + 1);
    state.winner = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
}

/** Ends the player's turn: the AI factions act, then a new turn begins with income for everyone. */
export function endTurn(aiTurn: (owner: string) => void): void {
  for (const entry of state.factions.filter(item => item.ai)) {
    if (!state.winner) aiTurn(entry.id);
  }
  state.turn += 1;
  for (const entry of state.factions) income(entry.id);
  state.selected = null;
  checkWinner();
}
