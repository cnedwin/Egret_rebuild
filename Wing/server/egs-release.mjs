// SPDX-License-Identifier: Apache-2.0
// A release contains only public endpoints. Local invitations and server credentials
// never cross this allowlist, even when a project comes from outside Wing.
import { isIP } from 'node:net';

const keys = ['gateway', 'lobby', 'sessionPath', 'socketPath'];

function publicHttps(value, field) {
  let u;
  try {
    u = new URL(value);
  } catch {}
  if (
    !u ||
    u.protocol !== 'https:' ||
    !value.startsWith('https://') ||
    /[\s\\@?#%]/.test(value) ||
    /\/\.{1,2}(?:\/|$)/.test(value) ||
    value.length > 400 ||
    u.username ||
    u.password ||
    isIP(u.hostname) ||
    !u.hostname.includes('.') ||
    !u.hostname.split('.').every((part) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(part)) ||
    /\.(?:local|internal|localhost|invalid|test|lan|home|example)$/i.test(u.hostname)
  ) {
    throw new Error(field + '请使用公开的 HTTPS 域名，不能包含账号、密钥、查询参数或本机地址');
  }
  return u;
}

function route(value, name) {
  if (!/^\/[a-z0-9_~-]+(?:\/[a-z0-9_~-]+)*$/i.test(value) || value.length > 180)
    throw new Error(name + '请填写以 / 开头的接口路径，如 /v1/socket');
  return value;
}

export function onlineSettings(input, required = false) {
  if (!required && input?.enabled !== true) return undefined;
  const result = { enabled: true };
  for (const key of keys) {
    const value = input?.[key];
    result[key] = typeof value === 'string' ? value.trim() : '';
  }
  result.sessionPath ||= '/v1/session';
  result.socketPath ||= '/v1/socket';
  return result;
}

export function endpoints(config) {
  if (!config) return undefined;
  const gateway = publicHttps(config.gateway, '对局服务器');
  if (gateway.pathname !== '/') throw new Error('对局服务器只填域名和可选端口，接口路径请分开填写');
  const lobby = publicHttps(config.lobby, '大厅地址');
  if (lobby.pathname !== '/') route(lobby.pathname, '大厅地址');
  const session = route(config.sessionPath, '换票接口');
  const socket = route(config.socketPath, '通信接口');
  if (session === socket) throw new Error('换票和 WebSocket 通信需要不同的路径');
  return {
    protocol: 1,
    lobbyUrl: lobby.href,
    sessionUrl: gateway.origin + session,
    socketUrl: 'wss://' + gateway.host + socket
  };
}

export function onlineProblem(config) {
  if (!config) return '';
  try {
    endpoints(config);
    return '';
  } catch (error) {
    return '请先在「发布与测试 → 联机服务」配置 EGS。' + error.message;
  }
}

// Incomplete drafts are allowed when no endpoints have been entered. Publishing
// still fails closed. Never copy arbitrary fields from an agent or an import.
export function updateOnlineSettings(input, required) {
  if (input?.enabled === false && !required) return undefined;
  const safe = onlineSettings(input, required);
  if (!safe) throw new Error('联机服务配置不完整');
  if (safe.gateway || safe.lobby || safe.sessionPath !== '/v1/session' || safe.socketPath !== '/v1/socket')
    endpoints(safe);
  return safe;
}
