// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import './wing-privacy.css';

type Consent = {
  revision: string;
  channel: 'desktop' | 'npm';
  enabled: boolean;
  decided: boolean;
  optedIn: boolean;
  disabledByEnvironment: boolean;
  withdrawalPending?: boolean;
};

type Usage = ['project_open' | 'play' | 'edit'] | ['feature', 'bones' | 'multiplayer' | 'shader' | 'skin' | 'gameplay'];

const messages = {
  zh: {
    title: '隐私与使用统计',
    notice: '使用统计默认关闭。你可以选择分享使用情况，帮助改进 Wing。',
    learn: '了解与选择',
    purpose: '帮助白鹭团队了解哪些功能常用、哪些步骤容易失败。分享完全自愿，关闭不影响使用。',
    shared:
      '同意后，Wing 会为本渠道生成随机安装标识来统计活跃的安装环境。Wing 会向白鹭发送启动、创建或打开项目、编辑、功能使用、试玩、Agent 任务、导出平台与成功情况，以及 Wing 版本、操作系统类别和启动渠道。',
    private:
      '统计不采集项目内容、提示词、文件路径或详细系统信息。接收方可见来源地址，按统计规则不得记录原始 IP，事件最多保留 35 天。',
    withdraw: '桌面版和 npm 版分别设置。可随时在「更多 → 隐私与使用统计」关闭当前渠道的统计，停止发送并删除本地标识。',
    blocked: '环境或本机设置已禁用统计。',
    desktop: '桌面版',
    npm: 'npm 版',
    on: '已开启',
    off: '已关闭',
    allow: '同意并开启',
    decline: '保持关闭',
    revoke: '关闭并删除本地标识',
    withdrawalPending:
      '仅当前进程已暂停发送，关闭设置未保存。其他工作台或重启后仍可能发送统计。请重试关闭并删除本地标识。',
    withdrawalError: '无法确认是否已关闭统计。Wing 可能仍在发送统计。请重新读取设置或重试关闭并删除本地标识。',
    retryWithdrawal: '重试关闭并删除本地标识',
    checking: '正在读取设置…',
    saving: '正在保存…',
    error: '无法确认当前设置。请重新读取，确认你的选择是否生效。',
    retry: '重新读取',
    close: '关闭隐私设置'
  },
  en: {
    title: 'Privacy and usage statistics',
    notice: 'Usage statistics are off by default. You can share usage data to help improve Wing.',
    learn: 'Review options',
    purpose:
      'Help Egret see which tools people use and which steps fail. Sharing is optional. All features work with it off.',
    shared:
      'With your consent, Wing sends Egret a random installation ID to count active installations on this channel. It reports launches, creating, opening and editing projects, feature use, playtests, Agent tasks, export platforms and outcomes, Wing version, OS family and launch channel.',
    private:
      'Statistics exclude project contents, prompts, paths and detailed system information. The receiving network sees your IP address. The service must exclude raw IP addresses from logs and keep events for up to 35 days.',
    withdraw:
      'Desktop and npm have separate settings. Use More → Privacy and usage statistics at any time to stop sharing on this channel and delete its local ID.',
    blocked: 'The environment or local settings disable sharing.',
    desktop: 'Desktop',
    npm: 'npm',
    on: 'On',
    off: 'Off',
    allow: 'Agree and turn on',
    decline: 'Keep off',
    revoke: 'Turn off and delete local ID',
    withdrawalPending:
      'Only this process has paused sharing. The change was not saved. Other workbenches may still send data, and sharing may resume after a restart. Try turning it off and deleting the local ID again.',
    withdrawalError:
      'Could not confirm that sharing stopped. Wing may still send data. Reload the setting or try turning it off and deleting the local ID again.',
    retryWithdrawal: 'Retry turning off and deleting local ID',
    checking: 'Checking settings…',
    saving: 'Saving…',
    error: 'Could not confirm the current setting. Reload it to check whether your choice took effect.',
    retry: 'Reload setting',
    close: 'Close privacy settings'
  }
};

const pageLanguage = () => (document.documentElement.lang.startsWith('en') ? 'en' : 'zh');
const post = (data: object, revision?: string) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(revision ? { 'X-Wing-Consent': revision } : {}) },
  body: JSON.stringify(data)
});
const local = { cache: 'no-store', mode: 'same-origin', redirect: 'error', referrerPolicy: 'origin' } as const;

export function useWingPrivacy() {
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState<Consent>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  const revision = useRef('');
  const writing = useRef(false);
  const withdrawing = useRef(false);
  const pending = useRef<AbortController | null>(null);

  // The local host alone owns the choice and the installation ID. An old read must never undo a withdrawal.
  const request = useCallback(async (enabled?: boolean) => {
    if (writing.current || (enabled === true && (withdrawing.current || !revision.current))) return;
    if (enabled === false) withdrawing.current = true;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    writing.current = enabled !== undefined;
    setSaving(writing.current);
    setFailed(false);
    if (writing.current) active.current = false;
    try {
      const response = await fetch('/api/insights/consent', {
        ...local,
        ...(enabled === undefined ? {} : post({ enabled }, enabled ? revision.current : undefined)),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
      });
      if (!response.ok) throw Error();
      const state: Consent = await response.json();
      if (
        typeof state.revision !== 'string' ||
        !/^[0-9a-f-]{36}$/.test(state.revision) ||
        !['desktop', 'npm'].includes(state.channel) ||
        [state.enabled, state.decided, state.optedIn, state.disabledByEnvironment].some(
          value => typeof value !== 'boolean'
        ) ||
        (state.withdrawalPending !== undefined && typeof state.withdrawalPending !== 'boolean') ||
        state.enabled !==
          (state.decided && state.optedIn && !state.disabledByEnvironment && !state.withdrawalPending) ||
        (enabled !== undefined && !state.withdrawalPending && (!state.decided || state.optedIn !== enabled))
      )
        throw Error();
      if (controller.signal.aborted) return;
      // A lost withdrawal request can leave the host running with the old consent. Do not resume reporting
      // in this page on a subsequent read until the host confirms a durable opt-out.
      if (withdrawing.current && !state.withdrawalPending && (!state.decided || state.optedIn)) throw Error();
      withdrawing.current = state.withdrawalPending === true;
      revision.current = state.revision;
      active.current = state.enabled;
      setConsent(state);
    } catch {
      if (controller.signal.aborted) return;
      revision.current = '';
      active.current = false;
      setConsent(undefined);
      setFailed(true);
      if (writing.current) setOpen(true);
    } finally {
      if (!controller.signal.aborted) {
        writing.current = false;
        setSaving(false);
      }
    }
  }, []);

  useEffect(() => {
    void request();
    const refresh = () => {
      if (document.visibilityState === 'visible') void request();
    };
    document.addEventListener('visibilitychange', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      pending.current?.abort();
      active.current = false;
    };
  }, [request]);

  // No backlog, retries, project identifiers or user-supplied fields. The host rechecks consent on every event.
  const report = useCallback(
    (...[event, dimension]: Usage) => {
      if (!active.current) return;
      const expected = revision.current;
      void fetch('/api/insights/event', {
        ...local,
        ...post({ event, dimension }, expected),
        signal: AbortSignal.timeout(3000)
      })
        .then(response => {
          if ((response.status === 409 || response.status === 503) && active.current && revision.current === expected) {
            active.current = false;
            void request();
          }
        })
        .catch(() => {});
    },
    [request]
  );
  const text = messages[pageLanguage()];
  return {
    text,
    open,
    consent,
    saving,
    failed,
    retryWithdrawal: withdrawing.current,
    report,
    request,
    show() {
      setOpen(true);
      void request();
    },
    close() {
      setOpen(false);
    }
  };
}

type Props = { privacy: ReturnType<typeof useWingPrivacy> };

export function PrivacyNotice({ privacy }: Props) {
  const { consent, text, saving } = privacy;
  if (!consent || consent.decided || consent.disabledByEnvironment || consent.withdrawalPending) return null;
  return (
    <aside className="wing-privacy-notice" data-testid="privacy-notice">
      <p>{text.notice}</p>
      <button type="button" disabled={saving} onClick={() => void privacy.request(false)}>
        {text.decline}
      </button>
      <button type="button" disabled={saving} aria-haspopup="dialog" onClick={privacy.show}>
        {text.learn}
      </button>
    </aside>
  );
}

export function WingPrivacy({ privacy }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const { consent, saving, failed, retryWithdrawal, request } = privacy;
  const [language, setLanguage] = useState<'en' | 'zh'>(pageLanguage);
  const text = messages[language];
  const otherLanguage = language === 'en' ? 'zh' : 'en';
  function status() {
    if (failed) return retryWithdrawal ? text.withdrawalError : text.error;
    if (saving) return text.saving;
    if (!consent) return text.checking;
    const channel = text[consent.channel] + ' · ';
    if (consent.withdrawalPending) return channel + text.withdrawalPending;
    return channel + (consent.disabledByEnvironment ? text.blocked : consent.enabled ? text.on : text.off);
  }
  return (
    <dialog
      className="wing-privacy"
      lang={language}
      ref={dialog}
      data-testid="wing-privacy"
      aria-labelledby="wing-privacy-title"
      onCancel={privacy.close}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => {
        if (event.currentTarget === event.target) privacy.close();
      }}
    >
      <div>
        <header>
          <h2 id="wing-privacy-title" style={{ flex: 1 }}>
            {text.title}
          </h2>
          <button
            type="button"
            lang={otherLanguage}
            data-testid="privacy-language"
            style={{ width: 'auto', fontSize: 13, paddingInline: 4 }}
            onClick={() => setLanguage(otherLanguage)}
          >
            {otherLanguage === 'en' ? 'English' : '中文'}
          </button>
          <button type="button" aria-label={text.close} onClick={privacy.close}>
            ×
          </button>
        </header>
        <p role="status" data-testid="privacy-status">
          {status()}
        </p>
        <section tabIndex={0}>
          <p>{text.purpose}</p>
          <p>{text.shared}</p>
          <p>{text.private}</p>
          <p>{text.withdraw}</p>
        </section>
        <footer>
          {failed && (
            <button type="button" onClick={() => void request()}>
              {text.retry}
            </button>
          )}
          {(retryWithdrawal ||
            failed ||
            (consent && (consent.optedIn || (!consent.disabledByEnvironment && !consent.decided)))) && (
            <button type="button" disabled={saving} data-testid="privacy-disable" onClick={() => void request(false)}>
              {retryWithdrawal ? text.retryWithdrawal : failed || consent?.optedIn ? text.revoke : text.decline}
            </button>
          )}
          {consent && !retryWithdrawal && !consent.optedIn && !consent.disabledByEnvironment && (
            <button
              type="button"
              disabled={saving}
              data-testid="privacy-enable"
              onClick={event => {
                if (event.detail < 2) void request(true);
              }}
            >
              {text.allow}
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
