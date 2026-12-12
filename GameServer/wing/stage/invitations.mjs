// SPDX-License-Identifier: Apache-2.0
const invitation = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/\?roomId=([a-zA-Z0-9_-]{1,64})&game=(buzzer|dribble|firefly)#ticket=(p1|p2|spectator)\.[a-zA-Z0-9_.-]{1,256}$/;

/** Only the dev host can authenticate a ticket. Limit where a fragment can navigate this stage. */
export function parseInvitations(fragment) {
  const params = new URLSearchParams(fragment.slice(1));
  const urls = {};
  let room;
  for (const seat of ['p1', 'p2', 'spectator']) {
    const url = params.get(seat);
    const parts = invitation.exec(url);
    if (params.size !== 3 || !parts || Number(parts[1]) > 65535 || parts[4] !== seat ||
        (room && !url.startsWith(room))) throw new Error('Invalid local EGS invitation');
    room = url.slice(0, url.indexOf('#') + 1);
    urls[seat] = url;
  }
  return urls;
}
