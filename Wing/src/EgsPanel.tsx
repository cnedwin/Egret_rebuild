// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import './egs-panel.css';

const stages = {
  idle: '未连接',
  discovering: '正在查找本机的 EGS',
  downloading: '正在下载并校验 EGS',
  building: '正在构建本机服务，首次准备可能需要几分钟',
  starting: '正在创建房间并检查通信',
  ready: '本地服务已连通',
  error: '连接未完成'
};

type Status = {
  phase: keyof typeof stages;
  source?: 'custom' | 'external' | 'managed';
  version?: string;
  latest?: string;
  checked?: number;
  update?: boolean;
  game?: string;
  port?: number;
  protocol?: number;
  error?: string;
  warning?: string;
  canPlay?: boolean;
  instance?: string;
};

type Links = { p1: string; p2: string; spectator: string };
type Notify = (text: string, duration?: number) => void;
const busy = (s: Status) => !['idle', 'ready', 'error'].includes(s.phase);

async function request(action: string) {
  const response = await fetch('/api/egs/' + action, {
    method: action === 'status' ? 'GET' : 'POST',
    headers: { 'X-Wing-EGS': '1' },
    cache: 'no-store'
  });
  const reply = await response.json();
  if (!response.ok) throw new Error(reply.error || '联机服务不可用');
  return reply;
}

export function suggestsOnline(text: string) {
  return (
    !/(?:单机|同屏|离线|不(?:需要|要|用|做)?(?:网络|联网|联机)|offline|single.player)/i.test(text) &&
    /(?:联机|联网对战|多人在线|在线对战|在线匹配|网络对战|跨设备对战|\b(?:egs|multiplayer|online co-?op)\b)/i.test(text)
  );
}

export function useEgs(notify: Notify) {
  const [state, setState] = useState<Status>({ phase: 'idle' });
  const [opened, setOpen] = useState(false);
  const [links, setLinks] = useState<Links>();
  const seq = useRef(0);
  const announce = useRef(false);
  const announceUpdate = useRef(false);

  async function action(kind: string) {
    // An earlier poll must not restore a room after the creator stops it.
    const id = ++seq.current;
    if (['start', 'update', 'stop'].includes(kind)) {
      setLinks(undefined);
      announce.current = kind !== 'stop';
      setState({ phase: 'discovering' });
    }
    try {
      const reply = await request(kind);
      if (seq.current !== id) return;
      if (kind === 'play') {
        setState(reply.status);
        setLinks(reply.status.phase === 'ready' && reply.status.canPlay ? reply.links : undefined);
        return;
      }
      if (!reply.canPlay || reply.phase !== 'ready' || reply.instance !== state.instance || reply.port !== state.port)
        setLinks(undefined);
      setState(reply);
      if (kind === 'inspect' && reply.version && !reply.checked) void action('check');
      if (announce.current && !busy(reply)) {
        announce.current = false;
        if (reply.phase === 'ready' && !reply.error) {
          notify('EGS 已连通 · 更多 → 联机服务可查看房间', 6500);
          if (!reply.checked || Date.now() - reply.checked > 21600000) void action('check');
        } else notify(reply.error || '请从更多 → 联机服务重试', 8500);
      }
      if (reply.update && !announceUpdate.current) {
        notify('EGS ' + reply.latest + ' 已可用，可在「联机服务」查看更新', 7000);
        announceUpdate.current = true;
      }
    } catch (e) {
      if (seq.current !== id) return;
      const error = e instanceof Error ? e.message : '工作台连接中断';
      setLinks(undefined);
      if (kind !== 'play') setState({ phase: 'error', error });
      else void action('inspect');
      notify(error, 6500);
    }
  }
  useEffect(() => {
    // The room can stop and start in another window between polls, including while we see it idle.
    if (!busy(state) && !opened) return;
    const t = window.setTimeout(
      () => void action(state.phase === 'ready' ? 'inspect' : 'status'),
      busy(state) ? 750 : 15000
    );
    return () => window.clearTimeout(t);
  }, [state, opened]);
  return {
    state,
    links,
    opened,
    action,
    open() {
      setOpen(true);
      void action('inspect');
    },
    close() {
      setOpen(false);
      setLinks(undefined);
    },
    prepare() {
      if (!busy(state)) void action('start');
    }
  };
}

export function EgsPanel({ service }: { service: ReturnType<typeof useEgs> }) {
  const { state, action, links } = service;
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [state.instance, state.port]);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const ready = state.phase === 'ready';
  const managed = state.source === 'managed';
  const external = state.source === 'external';
  return (
    <dialog ref={dialog} className="egs-panel" aria-labelledby="egs-title" onCancel={service.close}>
      <header>
        <h2 id="egs-title">联机服务</h2>
        <button type="button" aria-label="关闭联机服务面板" onClick={service.close}>
          ✕
        </button>
      </header>
      <section className="egs-summary" data-ready={ready}>
        <strong role="status">{stages[state.phase]}</strong>
        <span>{state.version ? 'EGS ' + state.version : external ? '外部服务 · 版本未知' : 'Egret Game Server'}</span>
        {ready && (
          <p>
            127.0.0.1:{state.port}　·　协议 {state.protocol}　·　{state.game}
          </p>
        )}
        <p>
          {ready
            ? external
              ? '已复用本机服务。房间和进程仍由原来的程序管理。'
              : '健康检查和 WebSocket 握手均已通过。关闭此面板仍可联机，退出 Wing 时释放本机房间。'
            : '先查找本机服务和安装版自带的 EGS。缺少时下载兼容正式版，从源码构建需要 Rust、Cargo 和系统链接器。'}
        </p>
      </section>
      {state.error && <p role="alert">{state.error}</p>}
      <div className="egs-actions">
        {!busy(state) && (
          <button className="egs-main" onClick={() => void action('start')}>
            {ready ? '重新检测' : '连接本地服务'}
          </button>
        )}
        {ready && state.canPlay && !links && <button onClick={() => void action('play')}>双人试玩</button>}
        {(busy(state) || ready) && (
          <button onClick={() => void action('stop')}>
            {busy(state) ? '取消准备' : external ? '断开连接' : '停止本机房间'}
          </button>
        )}
      </div>
      {ready && links && (
        <section>
          <h3>
            {managed ? 'EGS 联通示例' : '自定义 EGS 工程'} · {state.game}
          </h3>
          <p>分别打开两个玩家窗口，在玩家一的窗口开始。试玩链接只在本机使用，请勿分享。</p>
          <div className="egs-actions">
            {(['p1', 'p2', 'spectator'] as const).map((seat, i) => (
              <a key={seat} href={links[seat]} target="_blank" rel="noreferrer">
                {['玩家一', '玩家二', '旁观'][i]} ↗
              </a>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3>版本管理</h3>
        <p>
          {state.latest ? '最新正式版 ' + state.latest : '尚未查询正式版本'}
          {state.update && !managed && ' · 请更新自行管理的 EGS 程序'}
        </p>
        {state.warning && <p>{state.warning}</p>}
        <div className="egs-actions">
          <button disabled={busy(state)} onClick={() => void action('check')}>
            检查更新
          </button>
          {ready && managed && state.update && !state.warning && (
            <button
              onClick={() => {
                if (confirm) {
                  setConfirm(false);
                  void action('update');
                } else setConfirm(true);
              }}
            >
              {confirm ? '确认更新并结束当前对局' : '更新 EGS'}
            </button>
          )}
        </div>
      </section>
      <p>本机服务仅用于开发。正式服务器和通信接口请到项目的「发布与测试 → 联机服务」配置。</p>
    </dialog>
  );
}
