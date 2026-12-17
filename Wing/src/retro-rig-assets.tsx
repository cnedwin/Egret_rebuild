// SPDX-License-Identifier: Apache-2.0
// Retargeting only prepares a draft. The project writer checks both revisions again on save.
import React, { useEffect, useRef, useState } from 'react';
import { BoneMapping } from './retro-rig-map';
import { planRetarget } from '../server/retro-retarget.mjs';
import type { RigCommand } from '../server/retro-rig-edit.mjs';
import { nativeRig, readableRig, type Animations, type Document } from './retro-rig-model';

import { SingleArtwork } from './retro-rig-joints';
import { useRigDesign } from './retro-rig-create';
import { portraitArtwork, portraitReady, type Prepared } from './retro-rig-portrait';
import { base64, readArtwork, readBundle, selectArtwork, type Bundle, type Artwork } from './retro-rig-import';

type CreateMode = 'archive' | 'generate' | 'dragonBones' | 'artwork' | 'single';
type Role = { id: string; label?: string };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const label = (s: Role) => (s.label && s.label !== s.id ? s.label + ' · ' + s.id : s.id);

type CreateProps = {
  projectId: string;
  projectKey: string;
  empty: Role[];
  initialPrompt?: string;
  initialTarget?: string;
  busy: boolean;
  create: (
    target: string,
    body: {
      create: true;
      slotId?: string;
      prompt?: string;
      baseRig?: 'human';
      bonesArchive?: string;
      dragonBones?: Bundle;
      artwork?: Artwork;
    }
  ) => void;
};

export function CreateRig(props: CreateProps) {
  return <CreateRigForm key={JSON.stringify([props.projectId, props.projectKey])} {...props} />;
}

function CreateRigForm({ projectId, projectKey, empty, busy, create, initialPrompt, initialTarget }: CreateProps) {
  // Occupied slots are immutable creation targets. Start a separate version.
  const [target, setTarget] = useState(empty.find(s => s.id === initialTarget)?.id ?? '');
  const [mode, setMode] = useState<CreateMode>('generate');
  const [previewing, setPreviewing] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const archive = mode === 'archive',
    single = mode === 'single',
    legacy = mode === 'dragonBones',
    artwork = mode === 'artwork';
  const [files, setFiles] = useState<File[]>([]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const generating = mode === 'generate';
  const design = useRigDesign(projectId, projectKey, generating, busy || reading, initialPrompt);
  const ready = generating ? !!design.body : single ? !previewing && portraitReady(prepared) : files.length > 0;
  const sending = useRef(false);
  useEffect(() => {
    if (!busy) sending.current = false;
  }, [busy]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function choose(next: CreateMode) {
    if (next === mode) return;
    setMode(next);
    setPrepared(null);
    setError('');
    setFiles([]);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (reading || busy || sending.current || !ready) return;
    sending.current = true;
    setError('');
    try {
      setReading(true);
      if (
        archive &&
        (files.length !== 1 ||
          !files[0].size ||
          files[0].size > 48 * 1024 * 1024 ||
          !files[0].name.toLowerCase().endsWith('.zip'))
      )
        throw Error('请选择一个 48 MiB 以内的白鹭龙骨角色包。');
      const body = archive
        ? { bonesArchive: 'data:application/zip;base64,' + (await base64(files[0])) }
        : single && prepared
          ? { artwork: portraitArtwork(prepared.data, prepared.joints, prepared.guides) }
          : artwork
            ? { artwork: await readArtwork(files) }
            : legacy
              ? { dragonBones: await readBundle(files) }
              : design.body;
      if (mounted.current && body) create(target, { create: true, slotId: target || undefined, ...body });
    } catch (error) {
      sending.current = false;
      setError(message(error));
    } finally {
      setReading(false);
    }
  }
  return (
    <form className="rr-welcome rr-create" data-single={single} data-generating={generating} onSubmit={submit}>
      <div className="rr-brand">
        <svg viewBox="0 0 84 72" aria-hidden="true">
          <path
            d="M39 15L34 44L19 60M34 44L60 60M11 23L37 27L60 19L72 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
          />
          {[
            [39, 15],
            [34, 44],
            [19, 60],
            [60, 60],
            [11, 23],
            [37, 27],
            [60, 19],
            [72, 6]
          ].map(([x, y]) => (
            <circle key={x + ':' + y} cx={x} cy={y} r="4" />
          ))}
        </svg>
        <div>
          <h2>白鹭龙骨</h2>
          <small>2D 角色 · 骨骼与动作</small>
        </div>
      </div>
      <div className="rr-row rr-create-modes">
        <button
          type="button"
          disabled={reading || busy}
          aria-pressed={mode === 'generate'}
          onClick={() => choose('generate')}
        >
          生成角色
        </button>
        <button
          type="button"
          disabled={reading || busy}
          data-testid="retro-import-single"
          aria-pressed={single}
          onClick={() => choose('single')}
        >
          单张原画
        </button>
        <button
          type="button"
          disabled={reading || busy}
          data-testid="retro-import-artwork"
          aria-pressed={artwork}
          onClick={() => choose('artwork')}
        >
          导入分层原画
        </button>
        <button
          type="button"
          disabled={reading || busy}
          data-testid="retro-import-dragonbones"
          aria-pressed={legacy}
          onClick={() => choose('dragonBones')}
        >
          旧版 DragonBones
        </button>
        <button
          type="button"
          disabled={reading || busy}
          data-testid="retro-import-archive"
          aria-pressed={archive}
          onClick={() => choose('archive')}
        >
          角色包
        </button>
      </div>
      {archive ? (
        <label
          className="rr-drop"
          key="archive"
          onDragOver={e => e.preventDefault()}
          onDrop={e => {
            e.preventDefault();
            if (!busy && !reading) {
              setFiles(Array.from(e.dataTransfer.files));
              setError('');
            }
          }}
        >
          选择或拖入白鹭龙骨 ZIP
          <input
            type="file"
            accept=".zip"
            data-testid="retro-bones-archive"
            disabled={busy || reading}
            onChange={e => {
              setFiles(Array.from(e.target.files ?? []));
              setError('');
            }}
          />
          <small>
            {files.length
              ? files.map(f => f.name).join(' · ')
              : '选择「导出角色包」生成的文件，最大 48 MiB。只导入骨架、动作与图集素材。'}
          </small>
        </label>
      ) : single ? (
        <SingleArtwork
          onPreview={setPreviewing}
          projectId={projectId}
          projectKey={projectKey}
          prepared={prepared}
          update={setPrepared}
          busy={reading || busy}
        />
      ) : artwork ? (
        <label className="rr-drop" key="artwork">
          选择 MotionForge 角色文件夹
          <input
            ref={input => {
              input?.setAttribute('webkitdirectory', '');
            }}
            type="file"
            multiple
            data-testid="retro-artwork-folder"
            disabled={busy || reading}
            onChange={e => {
              setFiles([]);
              setError('');
              const selected = Array.from(e.currentTarget.files ?? []);
              if (!selected.length) return;
              try {
                setFiles([...selectArtwork(selected).values()]);
              } catch (error) {
                setError(message(error));
              }
            }}
          />
          <small>
            {files.length
              ? '已选择 ' +
                files.length +
                ' 个素材文件 · ' +
                (files.reduce((n, f) => n + f.size, 0) / 1024 / 1024).toFixed(2) +
                ' MiB'
              : '包含 source/character.png、parts/manifest.json 和各层 PNG，也可用 cut-plan.json 裁切原图。'}
          </small>
        </label>
      ) : legacy ? (
        <label
          key="dragonBones"
          className="rr-drop"
          onDragOver={e => e.preventDefault()}
          onDrop={e => {
            e.preventDefault();
            if (!reading && !busy) {
              setFiles(Array.from(e.dataTransfer.files));
              setError('');
            }
          }}
        >
          选择或拖入骨架 JSON、图集 JSON 和 PNG
          <input
            data-testid="retro-dragonbones-files"
            type="file"
            multiple
            accept=".json,.png"
            disabled={busy || reading}
            onChange={e => {
              setFiles(Array.from(e.target.files ?? []));
              setError('');
            }}
          />
          <small>
            {files.length ? files.map(f => f.name).join(' · ') : '将三个文件转换为可编辑的白鹭龙骨角色。保留原文件。'}
          </small>
        </label>
      ) : (
        design.content
      )}
      <div className="rr-row">
        <select
          aria-label="创建到槽位"
          value={target}
          onChange={e => setTarget(e.target.value)}
          disabled={busy || reading}
        >
          <option value="">新建独立角色槽</option>
          {empty.map(s => (
            <option key={s.id} value={s.id}>
              {label(s)}
            </option>
          ))}
        </select>
        <button data-testid="retro-create-rig" className="btn-primary" disabled={busy || reading || !ready}>
          {reading || busy
            ? '处理中…'
            : artwork || single
              ? '用原画创建骨架'
              : archive
                ? '导入角色包'
                : legacy
                  ? '转换并导入'
                  : design.label}
        </button>
      </div>
      {error && (
        <small className="rr-error" role="alert">
          {error}
        </small>
      )}
      <small>创建后可用「用于场景」插入游戏代码。Spine 角色仅供预览。</small>
    </form>
  );
}

export type RetargetResult = {
  animations: Animations;
  events?: Document['events'];
  warnings: string[];
  command: Extract<RigCommand, { type: 'retarget' }>;
};

type RetargetProps = {
  projectId: string;
  projectKey: string;
  roles: Role[];
  target: { slotId: string; version: string; document: Document };
  close: () => void;
  apply: (result: RetargetResult) => void;
};
export function RetargetPanel({ projectId, projectKey, roles, target, close, apply }: RetargetProps) {
  const endpoint = '/api/projects/' + encodeURIComponent(projectId);
  const [source, setSource] = useState(roles[0]?.id ?? '');
  const [clips, setClips] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<{ document: Document; version: string; id: string } | null>(null);
  const [manual, setManual] = useState<Record<string, string>>({});
  const [clip, setClip] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const duplicate = Object.hasOwn(target.document.animations, name.trim());
  const plan =
    loaded && loaded.id === source && clip ? planRetarget(loaded.document, target.document, clip, manual) : null;
  function dismiss() {
    active.current?.abort();
    close();
  }
  useEffect(() => {
    ref.current?.showModal();
    return () => active.current?.abort();
  }, []);
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    const { signal } = controller;
    setError('');
    setLoading(true);
    setLoaded(null);
    setManual({});
    setClips([]);
    setClip('');
    setName('');
    async function load() {
      const response = await fetch(endpoint + '/retro-rig?slotId=' + encodeURIComponent(source), {
        signal,
        headers: { 'x-wing-project-key': projectKey }
      });
      const body = await response.json();
      if (signal.aborted) return;
      if (!response.ok) throw Error(body.error || '读取来源动作失败。');
      if (
        body.slotId !== source ||
        body.projectId !== projectId ||
        !readableRig(body.document) ||
        !nativeRig(body.document)
      )
        throw Error('来源角色已变化，请重新选择。');
      const actions = Object.keys(body.document.animations);
      setLoaded({ document: body.document, version: body.version, id: source });
      setClips(actions);
      setClip(actions[0]);
      setName(freeName(actions[0], target.document.animations));
    }
    void load()
      .catch(e => {
        if (!signal.aborted) setError(message(e));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [source, endpoint, projectId, projectKey, target.document]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!loaded || !plan || plan.error || !clips.includes(clip) || pending || loading || duplicate || !name.trim())
      return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setPending(true);
    setError('');
    try {
      const response = await fetch(endpoint + '/retro-retarget', {
        method: 'POST',
        signal,
        headers: { 'x-wing-project-key': projectKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId: target.slotId,
          version: target.version,
          sourceSlotId: source,
          sourceVersion: loaded.version,
          boneMap: plan.boneMap,
          sourceClip: clip,
          name: name.trim()
        })
      });
      const result: RetargetResult & { error?: string } = await response.json();
      if (signal.aborted) return;
      if (!response.ok) throw Error(result.error || '无法重定向动作。');
      const cmd = result.command;
      if (
        cmd?.type !== 'retarget' ||
        cmd.sourceSlotId !== source ||
        cmd.sourceVersion !== loaded.version ||
        cmd.sourceClip !== clip ||
        cmd.name !== name.trim() ||
        !readableRig({ ...target.document, animations: result.animations }) ||
        !Object.hasOwn(result.animations, cmd.name)
      )
        throw Error('重定向返回的数据不完整，请重新载入。');
      apply(result);
    } catch (error) {
      if (!signal.aborted) setError(message(error));
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }
  return (
    <dialog ref={ref} className="rr-panel rr-transfer" aria-label="动作重定向" onCancel={dismiss}>
      <header>
        <strong>动作重定向</strong>
        <button onClick={dismiss} aria-label="关闭重定向">
          ×
        </button>
      </header>
      <small>从当前项目的其他角色复制动作，映射到 {target.slotId} 的骨架。生成可撤销的草稿。</small>
      {roles.length ? (
        <form onSubmit={submit}>
          <label>
            来源角色
            <select disabled={pending} value={source} onChange={e => setSource(e.target.value)}>
              {roles.map(role => (
                <option key={role.id} value={role.id}>
                  {label(role)}
                </option>
              ))}
            </select>
          </label>
          <label>
            来源动作
            <select
              data-testid="retro-source-clip"
              value={clip}
              disabled={loading || pending}
              onChange={e => {
                setManual({});
                setError('');
                setClip(e.target.value);
                setName(freeName(e.target.value, target.document.animations));
              }}
            >
              {clips.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label>
            新动作名
            <input
              required
              maxLength={80}
              value={name}
              disabled={loading || pending}
              onChange={e => setName(e.target.value)}
            />
          </label>
          {plan && (
            <BoneMapping
              key={clip}
              plan={plan}
              target={target.document}
              manual={manual}
              disabled={pending}
              update={next => {
                setError('');
                setManual(next);
              }}
            />
          )}
          {(duplicate || error) && (
            <small className="rr-error" role="alert">
              {duplicate ? '当前角色已有同名动作，请改名。' : error}
            </small>
          )}
          <button
            className="btn-primary"
            data-testid="retro-retarget-apply"
            disabled={!plan || !!plan.error || !name.trim() || duplicate || pending || loading}
          >
            {loading ? '载入动作…' : pending ? '正在映射…' : '生成动作草稿'}
          </button>
        </form>
      ) : (
        <p>请先新建或导入另一个白鹭龙骨角色。</p>
      )}
    </dialog>
  );
}

function freeName(clip: string, animations: Animations) {
  if (!Object.hasOwn(animations, clip)) return clip;
  let i = 1;
  while (Object.hasOwn(animations, clip.slice(0, 60) + '_' + i)) i++;
  return clip.slice(0, 60) + '_' + i;
}

export function ClipCreator({
  animations,
  source,
  apply,
  close
}: {
  animations: Animations;
  source?: string;
  apply: (command: Extract<RigCommand, { type: 'clip' }>) => void;
  close: () => void;
}) {
  const [name, setName] = useState(() => (source === undefined ? '' : freeName(source, animations)));
  const [error, setError] = useState('');
  const value = name.trim();
  const duplicate = Object.hasOwn(animations, value);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!value || duplicate) return;
    try {
      apply(source === undefined ? { type: 'clip', name: value } : { type: 'clip', name: value, source });
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <form className="rr-row rr-clip-create" onSubmit={submit}>
      <label className="rr-row">
        {source === undefined ? '新建动作' : '复制动作'}
        <input
          required
          autoFocus
          data-testid="retro-clip-name"
          aria-label="动作名称"
          value={name}
          maxLength={80}
          onFocus={e => e.currentTarget.select()}
          placeholder="输入动作名称"
          onChange={e => {
            setName(e.target.value);
            setError('');
          }}
        />
      </label>
      <button type="submit" data-testid="retro-clip-confirm" className="btn-primary" disabled={!value || duplicate}>
        确定
      </button>
      <button type="button" onClick={close}>
        取消
      </button>
      {error || duplicate ? (
        <span className="rr-clip-error" role="alert">
          {duplicate ? '动作名称已存在' : error}
        </span>
      ) : (
        <small>{source === undefined ? '创建 1 秒空动作，可继续打帧。' : '复制当前动作的关键帧和事件。'}</small>
      )}
    </form>
  );
}
