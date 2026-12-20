// SPDX-License-Identifier: Apache-2.0
// Backend only. Use the AccessToken2 service API from agora-token 2.0.7.
// Importing this module does not install a dependency or contact Agora.
const TTL = 90;

export function createWorldMediaIssuer({ port, realm, adminKey, appId, certificate, rtc, cohostEnabled }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof realm !== 'string' || !/^[A-Za-z0-9_-]{1,24}$/.test(realm)
      || !/^[a-f0-9]{32}$/.test(appId) || !/^[a-f0-9]{32}$/.test(certificate)
      || typeof adminKey !== 'string' || adminKey.length < 32 || cohostEnabled !== true) {
    throw new Error('MEDIA_NOT_CONFIGURED');
  }
  const { AccessToken2, ServiceRtc } = rtc;

  // The caller obtains player from the authenticated account, never the request body.
  // EGS, not the browser, resolves the current party, mute flag and broadcast role.
  return async function issue(player, { handle, kind }) {
    if (!Number.isInteger(player) || player < 1 || player > 0xffffffff || typeof handle !== 'string' || !/^[0-9a-f]{64}$/.test(handle)
        || !['voice', 'live'].includes(kind)) throw new Error('INVALID_MEDIA_REQUEST');
    const res = await fetch('http://127.0.0.1:' + port + '/world/v1/media', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminKey },
      body: JSON.stringify({ player, handle, kind }),
    });
    if (!res.ok) throw new Error('MEDIA_REFUSED');
    const grant = await res.json();
    const prefix = 'egs-' + realm + '-';
    if (grant.uid !== player || grant.kind !== kind || typeof grant.channel !== 'string'
        || !grant.channel.startsWith(prefix)
        || (kind === 'live'
          ? grant.channel !== prefix + 'live' || !['host', 'audience'].includes(grant.role)
          : !/^party-[1-9][0-9]{0,9}$/.test(grant.channel.slice(prefix.length)) || !['speaker', 'audience'].includes(grant.role))) {
      throw new Error('INVALID_MEDIA_GRANT');
    }
    const now = Math.floor(Date.now() / 1000);
    const token = new AccessToken2(appId, certificate, now, TTL);
    const service = new ServiceRtc(grant.channel, player);
    service.add_privilege(ServiceRtc.kPrivilegeJoinChannel, TTL);
    // Omit ungranted privileges. A duration of zero is not an explicit denial.
    if (grant.role !== 'audience') service.add_privilege(ServiceRtc.kPrivilegePublishAudioStream, TTL);
    if (grant.role === 'host') service.add_privilege(ServiceRtc.kPrivilegePublishVideoStream, TTL);
    token.add_service(service);
    const value = token.build();
    if (!value?.startsWith('007')) throw new Error('TOKEN_NOT_ISSUED');
    return { appId, uid: player, channel: grant.channel, kind, role: grant.role,
      token: value, expiresAt: now + TTL };
  };
}
