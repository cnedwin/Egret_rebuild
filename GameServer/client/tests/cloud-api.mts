// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '@egret/engine';
import { createGameTicketProvider } from '../index.mjs';
import { createGameCloud, type GameCloud, type GameCloudRequest, type GameSave } from '../cloud.mjs';

export async function pair(scope: Scope, primary: string, request: GameCloudRequest) {
  const url = 'https://game.example.invalid/lobby';
  const owner = scope.use(createGameCloud({ url, request }));
  const device = scope.use(createGameCloud({ url, request }));
  await owner.login(primary);
  const { linkCode } = await owner.linkDevice();
  const { deviceId, credential } = await device.claimDevice(linkCode);
  await device.login(credential);
  await owner.login(primary);
  const rows = await owner.listDevices();
  // @ts-expect-error Lists never disclose reusable credentials.
  rows[0].credential;
  // @ts-expect-error Device identifiers are strings.
  await owner.revokeDevice(42);
  await owner.revokeDevice(deviceId);
  await owner.logout();
}

export async function resume(scope: Scope, credential: string, request: GameCloudRequest) {
  const cloud = scope.use(createGameCloud({ url: 'https://game.example.invalid/lobby', request }));
  const player = await cloud.login(credential);
  // @ts-expect-error The session stays private.
  player.session;
  if (player.rooms.length) {
    const grant = await cloud.getRoomGrant(player.rooms[0].roomId);
    createGameTicketProvider({ ...grant, url: 'https://game.example.invalid/v1/session' });
    // @ts-expect-error Summaries exclude private invitation codes.
    player.rooms[0].joinCode;
  }
  const save: GameSave = await cloud.readSave(0);
  const next = await cloud.writeSave(0, save.version, { level: 2, items: ['key', null, true] });
  await cloud.deleteSave(0, next.version);
  // @ts-expect-error A version must preserve its full decimal precision.
  await cloud.writeSave(0, 1, {});
  // @ts-expect-error Only deleteSave writes a tombstone.
  await cloud.writeSave(0, save.version, null);
  // @ts-expect-error The root is an object, never an array.
  await cloud.writeSave(0, save.version, [1]);
  // @ts-expect-error A function cannot be preserved in JSON.
  await cloud.writeSave(0, save.version, { callback: () => false });
  await cloud.logout();
  return player.playerId;
}

export async function playTogether(scope: Scope, loginCode: string, request: GameCloudRequest) {
  const api = scope.use(createGameCloud({ url: 'https://game.example.invalid/lobby', request }));
  const account = await api.claimLogin(loginCode);
  // @ts-expect-error The single-use login also keeps the session private.
  account.session;
  const friend = { playerId: 'friend' };
  await api.friendRequest(friend);
  await api.friendAccept(friend);
  const page = await api.friends({ limit: 10 });
  if (page.next) await api.friends({ before: page.next });
  const guild = await api.createGuild({ requestId: 'open', name: 'Stars' });
  await api.joinGuild(guild);
  await api.guildMembers(guild);
  await api.guilds({});
  await api.sendMessage({ ...friend, requestId: 'invite', text: 'Join?' });
  await api.messages(guild);
  const notices = await api.inbox({});
  for (const item of notices.items) {
    if (item.kind === 'guildMessage') await api.messages({ guildId: item.guildId });
    await api.readNotification({ id: item.id });
  }
  await api.removeGuildMember({ ...guild, ...friend });
  await api.leaveGuild(guild);
  await api.friendRemove(friend);
  await api.blockPlayer(friend);
  await api.unblockPlayer(friend);
  // @ts-expect-error A message has exactly one destination.
  await api.messages({ ...friend, ...guild });
  // @ts-expect-error A message requires a destination.
  await api.sendMessage({ requestId: 'chat', text: 'Hi' });
  const { seasons } = await api.seasons({ boardId: 'stars' });
  for (const { boardId, seasonId } of seasons) {
    await api.joinTournament({ boardId, seasonId });
    const { mine } = await api.leaderboard({ boardId, seasonId, offset: 1 });
    if (mine) Math.max(0, mine.score);
    // @ts-expect-error Awarding points is reserved to the trusted backend.
    await api.recordScore({ playerId: account.playerId, boardId, seasonId, score: 100 });
  }
  const party = await api.createParty({ requestId: 'team' });
  if (party.status === 'forming' && party.leader) {
    await api.joinParty({ requestId: 'join', code: party.code });
  }
  const status = await api.partyStatus({});
  if (status.status === 'matched') {
    const grant = await api.getRoomGrant(status.roomId);
    if (grant.seat !== status.seat) throw new Error('Wrong party seat');
  } else if (status.status !== 'idle') {
    const { partyId } = status;
    await api.matchParty({ requestId: 'match', partyId, mode: 'ranked', region: 'asia' });
    await api.cancelParty({ requestId: 'cancel', partyId });
    await api.leaveParty({ requestId: 'leave', partyId });
    await api.disbandParty({ requestId: 'disband', partyId });
    // @ts-expect-error Only a forming party's leader receives a code.
    if (!status.leader) status.code;
  }
}

export function watch(scope: Scope, request: GameCloudRequest) {
  const cloud = scope.use(createGameCloud({ url: 'https://game.example.invalid/lobby', request }));
  const subscription = scope.use(cloud.watchSocial({
    onChange({ reason, items, next }) {
      if (reason === 'resumed' && next) void cloud.inbox({ before: next });
      for (const notice of items) {
        if (notice.kind === 'guildMessage') void cloud.messages({ guildId: notice.guildId });
      }
    },
    onError(error) { void error.code; }
  }));
  // @ts-expect-error The subscription cannot authenticate another player's session.
  cloud.watchSocial({ session: 'other', onChange() {} });
  subscription.dispose();
}

export async function roomCycle(cloud: GameCloud, guest: GameCloud, observer: GameCloud,
  signal: Parameters<GameCloudRequest>[3]) {
  const created = await cloud.createRoom({ requestId: 'host', room: { playerCount: 8, minPlayers: 2 } }, signal);
  const host: 'p1' = created.seat;
  const teams: 0 | 2 | undefined = created.room?.teamCount;
  if (created.joinCode) {
    const expires: number = created.codeExpiresAt;
    const watchCode: string = created.watchCode;
    const joined = await guest.joinRoomByCode({ requestId: 'join', code: created.joinCode }, signal);
    // @ts-expect-error An invited player cannot redistribute a private code.
    joined.watchCode;
  }
  if (created.watchCode) {
    const viewer = await observer.watchRoom({ requestId: 'watch', code: created.watchCode }, signal);
    const seat: 'spectator' = viewer.seat;
    // @ts-expect-error The spectator has no lobby session in the receipt.
    viewer.session;
  }
  const match = await cloud.matchRoom({ requestId: 'queue', room: { playerCount: 4, teamCount: 2 } }, signal);
  if (match.watchCode) {
    const seat: 'p1' = match.seat;
    const full: 'matched' = match.status;
    const expires: number = match.codeExpiresAt;
  }
  const key = { roomId: match.roomId };
  const details = await cloud.getRoomDetails(key, signal);
  if (details.canCancel) {
    const status: 'waiting' = details.status;
    const cancelled: 'cancelled' = (await cloud.cancelMatch(key, signal)).status;
  } else if (details.canRequestGrant) {
    const admitted: 'admitted' = details.phase;
    await cloud.getRoomGrant(details.roomId);
  } else if (details.phase === 'finished') {
    const result = await cloud.getRoomResult({ ...key, matchId: details.matchId }, signal);
    const seq: string = result.seq;
    if (result.phase === 'finished') {
      const winner: string = result.winner;
      // @ts-expect-error Spectators cannot win.
      const spectator: typeof result.winner = 'spectator';
    } else {
      const pending: null = result.winner;
    }
  }
  // @ts-expect-error No caller-selected seat.
  await cloud.createRoom({ requestId: 'intent', seat: host });
  // @ts-expect-error Two teams or individual scoring.
  await cloud.matchRoom({ requestId: 'intent', room: { playerCount: 4, teamCount: 1 } });
  // @ts-expect-error A request ID is required when joining.
  await cloud.joinRoomByCode({ code: 'A123456789' });
  // @ts-expect-error The cancellation signal is a separate argument.
  await cloud.watchRoom({ requestId: 'see', code: 'A123456789', signal });
  // @ts-expect-error Only the server can report a winner.
  await cloud.getRoomResult({ ...key, matchId: 'match', winner: 'p1' });
  // @ts-expect-error No positional room IDs for the new methods.
  await cloud.getRoomDetails(created.roomId);
  // @ts-expect-error A grant still takes a room ID.
  await cloud.getRoomGrant(key);
  return teams;
}
