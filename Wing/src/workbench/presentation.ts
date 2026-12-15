// SPDX-License-Identifier: Apache-2.0

/** Words Wing shows in its own chrome, without the picture characters some of them arrive with. */
export function plainText(text: string) {
  return String(text ?? '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** A new build's id, which the server takes for its own. */
export function newBuildId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `build-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** The answer of a request stopped by the creator: no failure, the game as it was. */
export function wasStopped(status: number, data: any) {
  return status === 409 && data?.code === 'BUILD_STOPPED';
}

/**
 * The kind of a new slot as the game can use it: a 3D game takes models and pictures for its interface, a 2D game
 * pictures. A kind not picked, or one the game cannot show, becomes the game's usual one.
 */
export function slotKindFor(kind: string, is3d: boolean) {
  if (kind.startsWith('audio')) return kind;
  if (is3d) return kind === 'sprite2d' ? 'sprite2d' : 'model3d';
  return 'sprite2d';
}

/**
 * What the creator is told of the main model, the model with an API key that writes when no local agent does: that
 * there is none, that it has not been tested, or that its last test failed. Nothing when it works or when AI Center
 * asks for the offline templates.
 */
export function mainModelNotice(status: any): { kind: 'missing' | 'untested' | 'failed'; text: string } | null {
  const main = status?.mainModel;
  if (!main) return null;
  if (!main.configured) {
    return main.offline
      ? null
      : {
          kind: 'missing',
          text: '还没有设置主模型。主模型是一个大模型的 API 密钥（如 DeepSeek、通义千问、OpenAI、Gemini）：本机 AI 不在或失败时由它来写游戏，分步创作、美术和音效也会用到它。'
        };
  }
  if (!main.checked) return { kind: 'untested', text: `主模型 ${main.name} 还没有测试过，测一下能不能用。` };
  if (!main.checked.ok) {
    return { kind: 'failed', text: `主模型 ${main.name} 上次测试没有通过：${main.checked.message || '没有回应'}` };
  }
  return null;
}

/**
 * Why a request to Wing failed, in the creator's words. A request that never got an answer ("Failed to fetch") lost
 * its connection: Wing was closed or restarted while it worked, and what it was doing stopped with it.
 */
export function requestFailure(err: any, fallback: string) {
  const message = String(err?.message || '');
  if (err instanceof TypeError && /fetch|network|load failed/i.test(message)) {
    return '与 Wing 的连接断开了：Wing 在处理时被关闭或重启，这次没有完成。等 Wing 重新运行后再试一次。';
  }
  return message || fallback;
}

/** When a test was, in the creator's words. */
export function checkedWhen(at: string) {
  const time = new Date(at);
  return Number.isNaN(time.getTime())
    ? ''
    : time.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
