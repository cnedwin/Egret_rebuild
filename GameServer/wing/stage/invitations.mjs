// SPDX-License-Identifier: Apache-2.0
const invitation = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/\?roomId=([a-zA-Z0-9_-]{1,64})&game=(buzzer|dribble|firefly|quest)#ticket=(p(?:[1-9]|1[0-6])|spectator)\.[a-zA-Z0-9_.-]{1,256}$/;

/** Only the dev host can authenticate a ticket. Limit where a fragment can navigate this stage. */
export function parseInvitations(fragment) {
  if (typeof fragment !== 'string' || !fragment.startsWith('#') || fragment.length > 8192) {
    throw new Error('Invalid local EGS invitation');
  }
  const params = new URLSearchParams(fragment.slice(1));
  const count = params.size - 1;
  if (count < 2 || count > 16) throw new Error('Invalid local EGS invitation');
  const urls = {};
  let room;
  // Requiring every one of these distinct keys exactly once excludes gaps, duplicates and extra fields.
  for (let i = 1; i <= count + 1; i++) {
    const seat = i <= count ? 'p' + i : 'spectator';
    const url = params.get(seat);
    const parts = invitation.exec(url);
    if (!parts || Number(parts[1]) > 65535 || parts[4] !== seat ||
        (count > 2 && !['buzzer', 'quest'].includes(parts[3])) || (room && !url.startsWith(room))) {
      throw new Error('Invalid local EGS invitation');
    }
    room = url.slice(0, url.indexOf('#') + 1);
    urls[seat] = url;
  }
  return urls;
}
