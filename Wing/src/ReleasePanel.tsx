// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

type Pair = { zh: string; en: string };
type PlatformIds = { appId: string; rewardedAdUnit: string };

/** A game's release as Wing reads it from its `release.json` (see `server/release-kit.mjs`). */
export type ReleaseInfo = {
  version: string;
  egs?: { enabled: boolean; gateway: string; lobby: string; sessionPath: string; socketPath: string };
  egsRequired?: boolean;
  mobile: { appId: string; versionCode: number };
  name: Pair;
  summary: Pair;
  description: Pair;
  keywords: { zh: string[]; en: string[] };
  storeUrl: string;
  privacyContact: string;
  analyticsUrl: string;
  servers: string[];
  pc: { post: boolean };
  wechat: PlatformIds;
  douyin: PlatformIds;
  given: { version: boolean; name: boolean; summary: boolean; description: boolean };
};

type ReleaseState = {
  release: ReleaseInfo;
  icon: { name: string; drawn: boolean; src: string };
  shots: string[];
  problems: { target: string; text: string }[];
};

// Compare each language and platform field independently. EGS endpoints form one validated configuration.
function releaseChanges(base: ReleaseInfo, draft: ReleaseInfo) {
  const release: Record<string, unknown> = {};
  const expected: Record<string, unknown> = {};
  for (const key of ['version', 'egs', 'storeUrl', 'privacyContact', 'analyticsUrl', 'servers', 'pc'] as const) {
    if (JSON.stringify(base[key]) === JSON.stringify(draft[key])) continue;
    release[key] = draft[key];
    expected[key] = base[key] ?? null;
  }
  for (const key of ['mobile', 'name', 'summary', 'description', 'wechat', 'douyin'] as const) {
    const before: Record<string, unknown> = base[key];
    const changed = Object.entries(draft[key]).filter(([field, value]) => value !== before[field]);
    if (!changed.length) continue;
    release[key] = Object.fromEntries(changed);
    expected[key] = Object.fromEntries(changed.map(([field]) => [field, before[field]]));
  }
  return { release, expected };
}

function withLaterChanges(saved: ReleaseInfo, submitted: ReleaseInfo, current: ReleaseInfo) {
  const { release } = releaseChanges(submitted, current);
  if (!Object.keys(release).length) return saved;
  for (const key of ['mobile', 'name', 'summary', 'description', 'wechat', 'douyin'] as const) {
    if (release[key]) release[key] = { ...saved[key], ...release[key] };
  }
  return { ...saved, ...release };
}

// A template save switches the editor to its new physical project, remounting this panel.
let forkDraft: { key: string; state: ReleaseState; draft: ReleaseInfo } | undefined;

const TARGETS: Record<string, string> = {
  all: '所有平台',
  wechat: '微信',
  douyin: '抖音',
  playable: '试玩广告',
  native: '安装包'
};

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  padding: '6px 8px',
  borderRadius: 8,
  border: '1px solid rgba(148,163,184,0.3)',
  background: 'rgba(15,23,42,0.6)',
  color: 'var(--text-primary, #f8fafc)',
  fontSize: 12.5,
  fontFamily: 'inherit'
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-secondary)' }}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/**
 * The game's release in the publish panel: the name, summary and store page a store shows of it, its version and
 * icon, the ids its platforms gave the creator, and what still keeps it from a store. The agent writes the store page
 * as it finishes the game; the creator fills the ids, which every export then uses.
 */
export function ReleasePanel({
  projectId,
  projectKey,
  notify,
  onOnline,
  onSaved
}: {
  projectId: string;
  projectKey?: string | null;
  notify: (text: string) => void;
  onOnline?: (status: 'off' | 'missing' | 'configured') => void;
  onSaved?: (data: unknown) => void;
}) {
  const [state, setState] = useState<ReleaseState | null>(null);
  const [draft, setDraft] = useState<ReleaseInfo | null>(null);
  const latest = useRef(draft);
  latest.current = draft;
  const active = useRef(false);
  const headers: Record<string, string> = projectKey ? { 'X-Wing-Project-Key': projectKey } : {};
  const [saving, setSaving] = useState(false);
  // What players did with the game once it was out, as Wing reads their reports (`server/live-insights.mjs`).
  const [played, setPlayed] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    active.current = true;
    setState(null);
    setPlayed([]);
    fetch(`/api/projects/${encodeURIComponent(projectId)}/release`, { headers })
      .then(response => response.json())
      .then((data: ReleaseState) => {
        if (!live || !data?.release) return;
        if (forkDraft && forkDraft.key === projectKey) {
          setState(forkDraft.state);
          setDraft(forkDraft.draft);
          forkDraft = undefined;
        } else {
          setState(data);
          setDraft(data.release);
        }
      })
      .catch(() => {});
    fetch(`/api/projects/${encodeURIComponent(projectId)}/live`, { headers })
      .then(response => (response.ok ? response.json() : null))
      .then(data => {
        if (live && Array.isArray(data?.lines)) setPlayed(data.lines);
      })
      .catch(() => {});
    return () => {
      live = false;
      active.current = false;
    };
  }, [projectId, projectKey]);

  useEffect(() => {
    if (!state || !onOnline) return;
    onOnline(
      !state.release.egs?.enabled
        ? 'off'
        : state.problems.some(row => row.text.includes('配置 EGS'))
          ? 'missing'
          : 'configured'
    );
  }, [state, onOnline]);

  async function importPlayers(file: File) {
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/live/import`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: await file.text() })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '导入失败');
      setPlayed(data.lines || []);
      notify(`导入了 ${data.kept} 批玩家数据${data.refused ? `，${data.refused} 条不是上报的格式` : ''}`);
    } catch (error: any) {
      notify(`${error?.message || '导入失败'}`);
    }
  }

  if (!state || !draft) {
    return <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>正在读取上架信息…</div>;
  }

  const text = (read: (value: string) => ReleaseInfo) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDraft(read(event.target.value));
  const pair = (key: 'name' | 'summary' | 'description', lang: 'zh' | 'en') =>
    text(value => ({ ...draft, [key]: { ...draft[key], [lang]: value } }));
  const ids = (host: 'wechat' | 'douyin', field: keyof PlatformIds) =>
    text(value => ({ ...draft, [host]: { ...draft[host], [field]: value } }));

  async function save() {
    if (!draft || !state || saving) return;
    const changes = releaseChanges(state.release, draft);
    if (!Object.keys(changes.release).length) {
      notify('上架信息没有改动');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/release`, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(changes)
      });
      const data = await response.json();
      if (!active.current) return;
      if (!response.ok) throw new Error(data.error || '保存失败');
      const next = withLaterChanges(data.release, draft, latest.current ?? draft);
      const pending = next !== data.release;
      if (pending && data.autoForked && data.projectKey) forkDraft = { key: data.projectKey, state: data, draft: next };
      setState(data);
      setDraft(next);
      onSaved?.(data);
      notify(pending ? '上架信息已保存，保存期间的改动请再保存一次' : '上架信息已保存，导出时会用上');
    } catch (error: any) {
      notify(`${error?.message || '保存失败'}`);
    } finally {
      setSaving(false);
    }
  }

  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 };
  return (
    <div
      data-testid="release-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 14,
        borderRadius: 12,
        border: '1px solid rgba(148,163,184,0.22)',
        background: 'rgba(15,23,42,0.35)'
      }}
    >
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <img
          src={state.icon.src}
          alt="游戏图标"
          width={56}
          height={56}
          style={{ borderRadius: 12, flexShrink: 0, objectFit: 'cover' }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <strong style={{ fontSize: 14 }}>上架信息</strong>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            {state.icon.drawn ? '图标来自 icon 槽位的画。' : '还没有画好的图标，暂用游戏名的第一个字。'}
            导出的网页、试玩广告和小游戏都用这里的名字、图标和编号；源码包的 <code>store/</code>{' '}
            里有商店介绍、隐私说明和 {state.shots.length} 张截图。
          </span>
        </div>
      </div>

      <div style={grid}>
        <Field label="中文名">
          <input style={inputStyle} value={draft.name.zh} onChange={pair('name', 'zh')} />
        </Field>
        <Field label="英文名">
          <input style={inputStyle} value={draft.name.en} onChange={pair('name', 'en')} data-testid="release-name-en" />
        </Field>
        <Field label="版本号">
          <input
            style={inputStyle}
            value={draft.version}
            onChange={text(value => ({ ...draft, version: value }))}
            placeholder="1.0.0"
          />
        </Field>
      </div>
      <div style={grid}>
        <Field label="移动应用标识">
          <input
            style={inputStyle}
            value={draft.mobile?.appId ?? ''}
            onChange={text(appId => ({ ...draft, mobile: { ...draft.mobile, appId } }))}
            placeholder="com.studio.game"
            data-testid="release-app-id"
          />
        </Field>
        <Field label="移动构建号">
          <input
            type="number"
            min={1}
            max={2100000000}
            step={1}
            style={inputStyle}
            value={draft.mobile?.versionCode ?? 1}
            onChange={text(value => ({ ...draft, mobile: { ...draft.mobile, versionCode: Number(value) } }))}
            data-testid="release-build-number"
          />
        </Field>
      </div>
      <div className="egs-form" data-testid="egs-form">
        <label className="egs-choice">
          <input
            type="checkbox"
            data-testid="release-egs-enabled"
            disabled={draft.egsRequired}
            checked={draft.egs?.enabled === true}
            onChange={e =>
              setDraft({
                ...draft,
                egs: {
                  gateway: '',
                  lobby: '',
                  sessionPath: '/v1/session',
                  socketPath: '/v1/socket',
                  ...draft.egs,
                  enabled: e.target.checked
                }
              })
            }
          />
          联机服务 · EGS{draft.egsRequired ? '（此项目必填）' : ''}
        </label>
        {draft.egs?.enabled && (
          <>
            <small>
              填写玩家可以访问的正式地址。请将对局接口代理到游戏同源域名，启用 HTTPS 和
              WebSocket。不要填写密钥、令牌或内网地址。
            </small>
            {(
              [
                ['gateway', '对局服务器 · HTTPS 域名，可带端口', 'https://play.example.com'],
                ['lobby', '登录与大厅 · HTTPS 地址', 'https://play.example.com/lobby'],
                ['sessionPath', '换票接口 · HTTPS', '/v1/session'],
                ['socketPath', '实时通信接口 · WSS', '/v1/socket']
              ] as const
            ).map(([key, label, placeholder]) => (
              <Field key={key} label={label}>
                <input
                  style={inputStyle}
                  data-testid={'release-egs-' + key}
                  autoComplete="off"
                  required
                  maxLength={400}
                  spellCheck={false}
                  placeholder={placeholder}
                  value={draft.egs![key]}
                  onChange={e => {
                    const value = e.target.value;
                    const egs = { ...draft.egs!, [key]: value };
                    if (
                      key === 'gateway' &&
                      (!egs.lobby || egs.lobby === draft.egs!.gateway.replace(/\/$/, '') + '/lobby')
                    )
                      egs.lobby = value ? value.replace(/\/$/, '') + '/lobby' : '';
                    setDraft({ ...draft, egs });
                  }}
                />
              </Field>
            ))}
            {draft.egs.gateway.startsWith('https://') && (
              <small>
                通信地址 {draft.egs.gateway.replace(/^https:/, 'wss:').replace(/\/$/, '') + draft.egs.socketPath}
              </small>
            )}
            <small>
              网页和小游戏可通过 wing.egs 读取地址。上线前请部署大厅与对局服务。原生导出和离线应用暂不支持 EGS。
            </small>
          </>
        )}
      </div>
      <div style={grid}>
        <Field label="一句话简介（中文）">
          <input style={inputStyle} value={draft.summary.zh} onChange={pair('summary', 'zh')} />
        </Field>
        <Field label="一句话简介（英文）">
          <input style={inputStyle} value={draft.summary.en} onChange={pair('summary', 'en')} />
        </Field>
      </div>
      <div style={grid}>
        <Field label="商店详细介绍（中文）">
          <textarea
            style={{ ...inputStyle, minHeight: 72, resize: 'vertical' }}
            value={draft.description.zh}
            onChange={pair('description', 'zh')}
          />
        </Field>
        <Field label="商店详细介绍（英文）">
          <textarea
            style={{ ...inputStyle, minHeight: 72, resize: 'vertical' }}
            value={draft.description.en}
            onChange={pair('description', 'en')}
          />
        </Field>
      </div>
      <div style={grid}>
        <Field label="微信 AppID">
          <input
            style={inputStyle}
            value={draft.wechat.appId}
            onChange={ids('wechat', 'appId')}
            placeholder="wx 开头的 18 位"
            data-testid="release-wechat-appid"
          />
        </Field>
        <Field label="微信激励视频广告单元 ID">
          <input
            style={inputStyle}
            value={draft.wechat.rewardedAdUnit}
            onChange={ids('wechat', 'rewardedAdUnit')}
            placeholder="adunit-…"
          />
        </Field>
        <Field label="抖音 AppID">
          <input style={inputStyle} value={draft.douyin.appId} onChange={ids('douyin', 'appId')} placeholder="tt…" />
        </Field>
        <Field label="抖音激励视频广告单元 ID">
          <input style={inputStyle} value={draft.douyin.rewardedAdUnit} onChange={ids('douyin', 'rewardedAdUnit')} />
        </Field>
      </div>
      <div style={grid}>
        <Field label="商店链接（试玩广告的下载按钮去这里）">
          <input
            style={inputStyle}
            value={draft.storeUrl}
            onChange={text(value => ({ ...draft, storeUrl: value }))}
            placeholder="https://"
          />
        </Field>
        <Field label="隐私说明里的联系方式">
          <input
            style={inputStyle}
            value={draft.privacyContact}
            onChange={text(value => ({ ...draft, privacyContact: value }))}
            placeholder="邮箱或网址"
          />
        </Field>
        <Field label="数据上报地址（可选：玩家到达的画面、记下的时刻和出错，匿名发送）">
          <input
            style={inputStyle}
            value={draft.analyticsUrl}
            onChange={text(value => ({ ...draft, analyticsUrl: value }))}
            placeholder="https://"
            data-testid="release-analytics-url"
          />
        </Field>
        <Field label="服务器地址（联网的游戏填写，一行一个；安装包只能连接这里列出的服务器）">
          <textarea
            style={{ ...inputStyle, resize: 'vertical' }}
            rows={2}
            value={(draft.servers ?? []).join('\n')}
            onChange={text(value => ({ ...draft, servers: value.split('\n') }))}
            placeholder={'https://api.example.com\nwss://game.example.com'}
            data-testid="release-servers"
          />
        </Field>
        <label className="egs-choice">
          <input
            type="checkbox"
            data-testid="release-pc-post"
            checked={draft.pc?.post !== false}
            onChange={e => setDraft({ ...draft, pc: { post: e.target.checked } })}
          />
          PC 版画面增强：亮处发光，四角压暗，颜色更浓。取消勾选后，PC 版与网页版的画面一样。
        </label>
      </div>

      <div
        data-testid="release-players"
        style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}
      >
        <strong style={{ fontSize: 13, color: 'var(--text-primary, #f8fafc)' }}>玩家数据</strong>
        {played.length ? (
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
            {played.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <span>
            还没有玩家数据。导出的游戏会把匿名的游玩记录发到上面的上报地址；也可以先让 Wing
            收集本机的试玩记录，或导入自己服务器上存下的记录。副导演会据此建议怎么改。
          </span>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="btn-collect-here"
            onClick={() =>
              setDraft({
                ...draft,
                analyticsUrl: `${window.location.origin}/api/projects/${encodeURIComponent(projectId)}/live`
              })
            }
            style={{ padding: '6px 10px' }}
          >
            用 Wing 收集本机试玩数据
          </button>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <span style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(148,163,184,0.3)' }}>
              导入玩家数据（JSON / JSONL）
            </span>
            <input
              type="file"
              accept=".json,.jsonl,.txt,application/json"
              style={{ display: 'none' }}
              data-testid="input-import-players"
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) void importPlayers(file);
                event.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {state.problems.length > 0 && (
        <ul
          data-testid="release-problems"
          style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: '#fcd34d', lineHeight: 1.6 }}
        >
          {state.problems.map(problem => (
            <li key={`${problem.target}-${problem.text}`}>
              {TARGETS[problem.target] ?? problem.target}：{problem.text}
            </li>
          ))}
        </ul>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          data-testid="btn-save-release"
          disabled={saving}
          onClick={() => void save()}
          style={{ padding: '8px 14px' }}
        >
          {saving ? '正在保存…' : '保存上架信息'}
        </button>
      </div>
    </div>
  );
}
