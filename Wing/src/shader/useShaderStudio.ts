// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { beginWait, workbenchFetch as fetch, workbenchId } from '../workbench/request';
import { lf, requestHeaders, type SourceFile } from '../retro-documents';
import {
  copiedFrom,
  expectWrite,
  forgetCopy,
  nextShaderRequest,
  replayShader,
  shaderReply,
  shaderSaved,
  type Asked,
  type Given
} from './own-writes';
import { t } from './text';
import {
  answer,
  blankShader,
  copiesPerFrame,
  effectSource,
  fileOf,
  freeName,
  hasErrors,
  SHADER_DIR,
  wornNote,
  type Effect,
  type Problem,
  type ShaderItem,
  type Stats,
  type Value,
  type Words
} from './model';

export type StudioProject = {
  id: string;
  projectKey: string;
  title?: string;
  isTemplate?: boolean;
  isModularTs?: boolean;
  mode?: string;
};
export type StudioEntity = { id: string; label: string } | null;
export type StudioLayout = { overrides?: Record<string, Record<string, any> | undefined> } | undefined;
export type StudioSaved = {
  projectId: string;
  autoForked?: boolean;
  projects?: any[];
  bundle?: any;
  filePath?: string;
  layout?: any;
};
export type StudioHost = {
  project: StudioProject;
  files: SourceFile[];
  layout: StudioLayout;
  /** Where the game plays: the frame and the origin its messages come from. */
  frame: React.RefObject<HTMLIFrameElement | null>;
  origin: string;
  entity?: StudioEntity;
  onSaved: (result: StudioSaved) => void;
  onReload: () => void;
  /** Hands a request to the agent. Called from a button only, never by itself. */
  onAsk: (request: string) => void;
};
export type LiveState = {
  requestId?: number;
  state: 'compiling' | 'ready' | 'failed';
  problems: Problem[];
  compileMs?: number;
  kept?: boolean;
  reload?: boolean;
  unused?: boolean;
};
type SavedSource = { source: string; checked?: boolean };
type Draft = { base: string; content: string };
type Carry = { projectId: string; key: string; arm?: Record<string, Value> | true };

// Drafts outlive the panel: another tab of the desk or another mode may be opened in between.
const drafts = new Map<string, Map<string, Draft>>();
// A template becomes a copy on the first save, and the panel opens anew for that copy.
let carried: Carry | undefined;
/** The project the panel showed last, for a copy made of it. */
let shown: { id: string; key: string; selected: string } | undefined;
const draftsOf = (project: string) => {
  let own = drafts.get(project);
  if (!own) drafts.set(project, (own = new Map()));
  return own;
};
/** Moves the drafts of a template to the copy just made of it, and gives the file that was open. */
function followCopy(project: StudioProject) {
  if (!shown || shown.key === project.projectKey || copiedFrom(project.id) !== shown.id) return '';
  const from = draftsOf(shown.key),
    to = draftsOf(project.projectKey);
  for (const [path, draft] of from) if (!to.has(path)) to.set(path, draft);
  from.clear();
  return shown.selected;
}
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What the layout keeps for an object: under its own id, or under the scene it stands in. */
export function keptFor(layout: StudioLayout, id: string, scene?: string) {
  const all = layout?.overrides ?? {};
  return all[id] ?? all[`${scene}:${id}`] ?? undefined;
}

export function useShaderStudio(host: StudioHost) {
  const { project, files, layout, frame, origin } = host;
  const latest = useRef(host);
  latest.current = host;
  const url = '/api/projects/' + encodeURIComponent(project.id) + '/shaders';
  const [list, setList] = useState<ShaderItem[]>();
  const [supported, setSupported] = useState(true);
  const [effects, setEffects] = useState<Effect[]>([]);
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [selected, select] = useState(() => {
    const before = followCopy(project);
    return carried?.projectId === project.id ? carried.key : before;
  });
  const [arm, setArm] = useState<{ key: string; values?: Record<string, Value> } | undefined>(() => {
    if (carried?.projectId !== project.id || !carried.arm) return undefined;
    return { key: carried.key, values: carried.arm === true ? undefined : carried.arm };
  });
  const [picking, setPicking] = useState(false);
  const [version, redraw] = useState(0);
  const [checked, setChecked] = useState<{ path: string; source: string; item: ShaderItem }>();
  const [checking, setChecking] = useState(false);
  const [live, setLive] = useState<Record<string, LiveState | undefined>>({});
  const [stats, setStats] = useState<Stats | null>(null);
  const [change, setChange] = useState<Words | null>(null);
  /** The frame before a shader was put on, and how many more answers to wait for the frame after. */
  const compare = useRef<{ before: Stats; wait: number } | undefined>(undefined);
  const counted = useRef<{ at: number; copies: number } | undefined>(undefined);
  const [fps, setFps] = useState<number>();
  const [entity, setEntity] = useState<StudioEntity>(host.entity ?? null);
  const [tuned, setTuned] = useState<Record<string, Record<string, Value>>>({});
  const [saving, setSaving] = useState<'' | 'code' | 'values' | 'values-done'>('');
  type Worn = { key: string | null; values?: Record<string, Value>; textures?: Record<string, string> };
  const [worn, setWorn] = useState<Record<string, Worn>>({});
  const statsNow = useRef<Stats | null>(null);
  const paused = useRef(false);
  const scene = useRef<string | undefined>(undefined);
  const own = draftsOf(project.projectKey);
  /** The source the running stage was last given for a file; it draws with this until it starts anew. */
  const staged = useRef(new Map<string, { source: string; requestId: number }>());
  const pendingSaves = useRef(new Map<string, SavedSource>());
  useEffect(() => {
    if (carried?.projectId === project.id) carried = undefined;
    forgetCopy(project.id);
  }, [project.id]);
  useEffect(() => {
    shown = { id: project.id, key: project.projectKey, selected };
  }, [project.id, project.projectKey, selected]);

  const send = useCallback(
    (message: Record<string, unknown>) =>
      frame.current?.contentWindow?.postMessage({ target: 'egret-wing-stage', ...message }, origin),
    [frame, origin]
  );

  /**
   * The stage may rest while the panel waits: drawn without a graphics card, it leaves the server little time. The world
   * of a 3D game rests in a way of its own.
   */
  const flat = project.mode !== '3d';
  const wait = useCallback(
    () => (flat ? beginWait(project.id, project.projectKey) : undefined),
    [flat, project.id, project.projectKey]
  );
  const call = useCallback(
    async (at: string, init?: RequestInit) => {
      const done = wait();
      try {
        return await answer(await fetch(url + at, { ...init, headers: requestHeaders(project.projectKey) }));
      } finally {
        done?.();
      }
    },
    [url, project.projectKey, wait]
  );

  // ——— what the project has ———
  const diskOf = (path: string) => {
    const file = files.find(one => one.path === path);
    return file ? lf(file.content) : undefined;
  };
  const signature = useMemo(
    () => JSON.stringify(files.filter(one => one.path.startsWith(SHADER_DIR)).map(one => [one.path, one.content])),
    [files]
  );
  const refresh = useCallback(async () => {
    try {
      const data = await call('');
      setList(data.shaders);
      setSupported(data.engine?.supported !== false);
      fail('');
      return data.shaders as ShaderItem[];
    } catch (err) {
      setList(old => old ?? []);
      fail(reason(err));
    }
  }, [call]);
  useEffect(() => void refresh(), [refresh, signature]);
  useEffect(() => {
    let gone = false;
    fetch('/api/shader-effects')
      .then(answer)
      .then(data => gone || setEffects(data.effects ?? []))
      .catch(err => gone || fail(reason(err)));
    return () => {
      gone = true;
    };
  }, []);

  // ——— the open file ———
  const path = selected ? fileOf(selected) : '';
  const disk = path ? diskOf(path) : undefined;
  const draft = path ? own.get(path) : undefined;
  const code = draft?.content ?? disk ?? '';
  const dirty = !!draft && draft.content !== draft.base;
  const dirtyFiles = [...own.entries()].filter(([, one]) => one.content !== one.base).map(([name]) => name);
  const conflict = dirty && disk !== undefined && disk !== draft!.base;
  /** The file was removed or renamed elsewhere. A draft of it stays, and saving writes the file again. */
  const gone = !!path && list !== undefined && disk === undefined && !list.some(one => one.path === path);
  useEffect(() => {
    if (!gone || dirty) return;
    own.delete(path);
    select('');
    notify(t('gone'));
  }, [gone, dirty, own, path]);
  const give = useCallback(
    (name: string, source: string) => {
      const requestId = nextShaderRequest();
      staged.current.set(name, { source, requestId });
      send({ type: 'shader-source', path: name, source, requestId });
    },
    [send]
  );
  function edit(text: string) {
    if (!path) return;
    // The driver's words were about the text before this one.
    if (live[path]?.state === 'failed') setLive(old => ({ ...old, [path]: undefined }));
    if (!own.has(path)) own.set(path, { base: disk ?? '', content: text });
    else own.get(path)!.content = text;
    if (own.get(path)!.content === own.get(path)!.base) own.delete(path);
    redraw(n => n + 1);
  }
  useEffect(() => {
    if (!path || !code) return;
    let gone = false;
    setChecking(true);
    const timer = setTimeout(
      async () => {
        try {
          const item: ShaderItem = await call('/check', {
            method: 'POST',
            body: JSON.stringify({ path, source: code })
          });
          if (gone) return;
          setChecked({ path, source: code, item });
          fail('');
          // The stage takes a draft only once it is free of mistakes; until then it keeps what it draws. A draft that
          // went back to the saved text, or was saved at once, may differ from what the stage was given before.
          if (
            (own.has(path) || staged.current.has(path)) &&
            staged.current.get(path)?.source !== code &&
            !hasErrors(item.problems)
          )
            give(path, code);
        } catch (err) {
          if (!gone) fail(t('checkFailed') + ' · ' + reason(err));
        } finally {
          if (!gone) setChecking(false);
        }
      },
      own.has(path) ? 420 : 0
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [call, path, code, own, give]);
  const current = checked?.path === path ? checked : undefined;
  const full = current?.item.items?.find(one => one.key === selected) ?? current?.item;
  const listed = list?.find(one => one.key === selected);
  const shaped = full ?? listed;
  const item = shaped && {
    ...shaped,
    params: shaped.params.map(param => {
      const value = tuned[selected]?.[param.name];
      const saved = dirty ? undefined : listed?.params.find(one => one.name === param.name)?.value;
      return { ...param, value: value ?? saved ?? param.value };
    })
  };
  const preview = staged.current.get(path);
  const currentLive =
    preview && (preview.source !== code || preview.requestId !== live[path]?.requestId) ? undefined : live[path];
  const driver = currentLive?.state === 'failed' ? currentLive.problems : [];
  const problems = [...(current?.item.problems ?? listed?.problems ?? [])];
  for (const one of driver)
    if (!problems.some(known => known.line === one.line && known.column === one.column && known.code === one.code))
      problems.push(one);

  // ——— the stage ———
  // Saving and compiling can finish in either order. Only a matching, successful preview
  // can ask for a restart. Consume it once, even if the project bundle is refreshed twice.
  useEffect(() => {
    for (const [name, save] of pendingSaves.current) {
      if (own.has(name) || diskOf(name) !== save.source) {
        pendingSaves.current.delete(name);
        continue;
      }
      const stagedFile = staged.current.get(name);
      if (stagedFile?.source !== save.source) {
        // A first save can beat the draft check. Only this mounted panel can send the checked source.
        const item = checked?.path === name && checked.source === save.source ? checked.item : undefined;
        if (!item && save.checked === undefined) continue;
        if (item ? hasErrors(item.problems) : !save.checked) pendingSaves.current.delete(name);
        else give(name, save.source);
        continue;
      }
      const reply = live[name];
      if (reply?.requestId !== stagedFile.requestId || reply.state === 'compiling') continue;
      pendingSaves.current.delete(name);
      if (reply.state !== 'ready') continue;
      const needsBinding =
        reply.unused &&
        Object.values(layout?.overrides ?? {}).some(item => fileOf(String(item?.shader ?? '')) === name);
      if (reply.reload || needsBinding) {
        pendingSaves.current.clear();
        latest.current.onReload();
        break;
      }
    }
  }, [live, files, version, own, layout, checked, give]);
  const heard = useRef<(d: any) => void>(() => {});
  heard.current = (d: any) => {
    if (d.type === 'shader-state') {
      if (d.requestId !== staged.current.get(d.path)?.requestId) return;
      setLive(old => ({ ...old, [d.path]: d }));
    } else if (d.type === 'shader-stats') {
      const count = { at: performance.now(), copies: d.screenCopies ?? 0 };
      const next: Stats = { ...d, screenCopies: copiesPerFrame(counted.current, count, fps ?? 60) };
      counted.current = count;
      statsNow.current = next;
      setStats(next);
      if (compare.current && --compare.current.wait <= 0) {
        setChange(wornNote(compare.current.before, next));
        compare.current = undefined;
      }
    } else if (d.type === 'telemetry') {
      setFps(Math.round(d.fps));
      scene.current = d.currentScene;
    } else if (d.type === 'pause-changed') paused.current = !!d.paused;
    else if (d.type === 'entity-selected') {
      setEntity(d.entity ?? null);
      if (d.entity && arm) wear(arm.key, { id: d.entity.id, label: d.entity.label }, arm.values);
      if (d.entity && (picking || arm)) endPick();
    } else if (d.type === 'shader-applying') {
      // The stage already found the target. Leave it time to compile the material.
      if (shaderReply(unsaved.current, asked.current, d)?.drop) window.clearTimeout(dropTimer.current);
    } else if (d.type === 'shader-applied') applied(d);
    else if (d.type === 'ready') {
      setStats(null);
      setLive({});
      // A stage that starts anew has the saved files: give it the drafts again.
      staged.current.clear();
      pendingSaves.current.clear();
      for (const [name, one] of own) if (one.content !== one.base) give(name, one.content);
      if (arm) beginPick();
      putAgain();
    }
  };
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== origin) return;
      if (event.data?.source === 'egret-wing-stage') heard.current(event.data);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [frame, origin]);
  useEffect(() => {
    const ask = () => {
      if (!document.hidden) send({ type: 'shader-stats' });
    };
    ask();
    const timer = setInterval(ask, 1000);
    return () => clearInterval(timer);
  }, [send]);

  function beginPick() {
    setPicking(true);
    send({ type: 'set-paused', paused: true, inspect: true });
  }
  function endPick() {
    setPicking(false);
    setArm(undefined);
    send({ type: 'set-paused', paused: false, inspect: false });
  }
  const asked = useRef<Asked | undefined>(undefined);
  const dropTimer = useRef<number | undefined>(undefined);
  /** What objects were given and the layout does not hold yet. A stage that starts anew knows nothing of it. */
  const unsaved = useRef(new Map<string, Given>());
  function put(object: string, asking: Omit<Asked, 'requestId'>, more: Record<string, unknown> = {}) {
    const requestId = nextShaderRequest();
    const message = { type: 'shader-apply', requestId, path: asking.key, object, ...more };
    const request = { ...asking, requestId, object };
    unsaved.current.set(object, { message, request });
    asked.current = request;
    send(message);
  }
  useEffect(() => {
    for (const [id, given] of unsaved.current) {
      const kept = keptFor(layout, given.place?.at ?? id, scene.current);
      // A save that was under way when the stage had it may be without it. A later one without it took it off again.
      if (given.saves && (shaderSaved(given.message, kept) || given.saves++ > 1)) unsaved.current.delete(id);
    }
  }, [layout]);
  /** Gives the new stage once more what the one before it did not live to save, or says that it is lost. */
  function putAgain() {
    const drop = asked.current?.drop;
    if (drop) chooseFor(drop.key, drop.values);
    for (const [id, given] of [...unsaved.current]) {
      // Once is enough for a stage that dies of it. A number alone may be another object's now.
      if (given.again || (!given.place && /^ent_\d+$/.test(id))) {
        unsaved.current.delete(id);
        if (asked.current === given.request) asked.current = undefined;
        setWorn(old => Object.fromEntries(Object.entries(old).filter(([worn]) => worn !== id)));
        notify(t('wearLost'));
        continue;
      }
      const current = asked.current === given.request;
      const message = replayShader(given);
      if (current) asked.current = given.request;
      send(message);
    }
  }
  useEffect(() => () => window.clearTimeout(dropTimer.current), []);
  function wear(
    key: string | null,
    target: { id: string; label?: string },
    values?: Record<string, Value>,
    textures?: Record<string, string>
  ) {
    const pictures = !!textures && Object.keys(textures).length > 0;
    put(
      target.id,
      { key, before: statsNow.current, pictures },
      { ...(values ? { values } : {}), ...(pictures ? { textures } : {}) }
    );
    setWorn(old => ({ ...old, [target.id]: { key, values, textures } }));
  }
  /** Puts a shader on what stands at a point of the stage. One that gives no sign lets the creator click the object. */
  function drop(key: string, at: { x: number; y: number }, values?: Record<string, Value>) {
    const requestId = nextShaderRequest();
    asked.current = { requestId, key, before: statsNow.current, drop: { key, values } };
    send({ type: 'shader-apply', requestId, path: key, at, ...(values ? { values } : {}) });
    window.clearTimeout(dropTimer.current);
    dropTimer.current = window.setTimeout(() => {
      if (asked.current?.requestId === requestId) chooseFor(key, values);
    }, 5000);
  }
  function chooseFor(key: string, values?: Record<string, Value>) {
    asked.current = undefined;
    setArm({ key, values });
    notify(t('dropPick'));
    beginPick();
  }
  function applied(d: {
    requestId?: number;
    path: string | null;
    object?: string;
    label?: string;
    place?: Given['place'];
    ok: boolean;
    pictures?: boolean;
    lasts?: boolean;
    seen?: boolean;
    problems?: Problem[];
  }) {
    // A new stage may be asked for several objects at once, each with the request that it was given.
    const object = d.object ?? asked.current?.object;
    const kept = object ? unsaved.current.get(object) : undefined;
    const again = !!kept?.again;
    const request = shaderReply(unsaved.current, asked.current, d, d.ok);
    if (!request) return;
    const current = request === asked.current;
    if (current) {
      window.clearTimeout(dropTimer.current);
      asked.current = undefined;
    }
    if (!d.ok) {
      if (request.drop) return chooseFor(request.drop.key, request.drop.values);
      if (object) setWorn(old => Object.fromEntries(Object.entries(old).filter(([id]) => id !== object)));
      // One that came up later in the game is not there yet when the stage starts anew.
      if (again) return notify(t('wearLost'));
      if (!current) return;
      const said = d.problems?.[0]?.message;
      return notify(t('wearFailed') + (said ? ' · ' + (said.zh || said.en) : ''));
    }
    if (d.object && request.drop) {
      // What it was dropped on is what the panel goes on with.
      const { values } = request.drop;
      setEntity({ id: d.object, label: d.label || d.object });
      setWorn(old => ({ ...old, [d.object!]: { key: request.key, values } }));
      const requestId = nextShaderRequest();
      const message = {
        type: 'shader-apply',
        requestId,
        path: request.key,
        object: d.object,
        ...(values ? { values } : {})
      };
      const later: Asked = { requestId, object: d.object, key: request.key, before: null, held: true };
      unsaved.current.set(d.object, { message, request: later, place: d.place, saves: 1 });
    }
    if (!current) return;
    if (!request.held) {
      setChange(null);
      compare.current = request.key !== null && request.before ? { before: request.before, wait: 3 } : undefined;
      const said = t(request.key === null ? 'off' : d.lasts === false ? 'wornByNumber' : 'worn');
      notify(d.seen === false ? said + ' ' + t('notSeen') : said);
    }
    // A stage from before chosen pictures draws with its own noise, and does not say otherwise.
    if (request.pictures && !d.pictures) notify(t('picturesLater'));
  }
  /** What the chosen object wears: what was just put on it, or what the layout keeps. */
  const wearing = useMemo(() => {
    if (!entity) return undefined;
    if (worn[entity.id]) return worn[entity.id].key ? worn[entity.id] : undefined;
    const kept = keptFor(layout, entity.id, scene.current);
    return typeof kept?.shader === 'string'
      ? ({ key: kept.shader, values: kept.shaderValues, textures: kept.shaderTextures } as Worn)
      : undefined;
  }, [entity, worn, layout]);

  // ——— values ———
  const waiting = useRef(new Map<string, Record<string, Value | null>>());
  const valueTimer = useRef<number | undefined>(undefined);
  const holding = useRef(false);
  const flushing = useRef<Promise<void> | undefined>(undefined);
  async function flushValues() {
    window.clearTimeout(valueTimer.current);
    if (flushing.current) await flushing.current;
    flushing.current = (async () => {
      for (const [key, values] of [...waiting.current]) {
        waiting.current.delete(key);
        setSaving('values');
        try {
          const data = await call('/params', { method: 'PUT', body: JSON.stringify({ path: key, values }) });
          setSaving('values-done');
          if (data.autoForked) {
            carried = { projectId: data.projectId, key };
            latest.current.onSaved(data);
            return;
          }
        } catch (err) {
          setSaving('');
          fail(reason(err));
        }
      }
      if (waiting.current.size === 0) void refresh();
    })();
    await flushing.current;
    flushing.current = undefined;
  }
  // Another window changed values of this project: take them over here and on this stage.
  const others = useRef<(d: any) => void>(() => {});
  others.current = async (d: { projectId?: string }) => {
    if (d?.projectId !== project.id || flushing.current || holding.current || waiting.current.size) return;
    const before = list ?? [];
    const next = (await refresh()) ?? [];
    setTuned({});
    for (const { key, params } of next) {
      const old = before.find(one => one.key === key)?.params;
      const values = params.filter(
        one => JSON.stringify(old?.find(known => known.name === one.name)?.value) !== JSON.stringify(one.value)
      );
      if (values.length)
        send({
          type: 'shader-params',
          path: key,
          values: Object.fromEntries(values.map(one => [one.name, one.value]))
        });
    }
  };
  useEffect(() => {
    const listen = (event: Event) => others.current((event as CustomEvent).detail);
    window.addEventListener('wing-shader-params', listen);
    return () => window.removeEventListener('wing-shader-params', listen);
  }, []);
  const flush = useRef(flushValues);
  flush.current = flushValues;
  useEffect(
    () => () => {
      if (waiting.current.size) void flush.current();
    },
    []
  );
  /** Known to the saved file: only those values can be kept in `params.json`. A new file is checked before it is listed. */
  const saved = listed ?? (current?.source === disk ? full : undefined);
  const keeps = (name: string) => !!saved?.params.some(one => one.name === name);
  function setValues(values: Record<string, Value | null>) {
    const key = selected;
    const real = Object.fromEntries(
      Object.entries(values).map(([name, value]) => {
        const param = item?.params.find(one => one.name === name);
        return [name, value ?? param?.declared ?? param?.value ?? 0];
      })
    ) as Record<string, Value>;
    setTuned(old => ({ ...old, [key]: { ...old[key], ...real } }));
    send({ type: 'shader-params', path: key, values: real });
    const kept = Object.fromEntries(Object.entries(values).filter(([name]) => keeps(name)));
    if (Object.keys(kept).length === 0) return;
    waiting.current.set(key, { ...waiting.current.get(key), ...kept });
    window.clearTimeout(valueTimer.current);
    if (!holding.current) valueTimer.current = window.setTimeout(() => void flush.current(), 450);
  }
  const objectTimer = useRef<number | undefined>(undefined);
  const latestObject = useRef<typeof setObjectValues>(() => {});
  latestObject.current = setObjectValues;
  useEffect(() => () => window.clearTimeout(objectTimer.current), []);
  /** Values of the chosen object alone. The layout keeps them, once the slider is let go. */
  function setObjectValues(values: Record<string, Value>, done: boolean, textures?: Record<string, string>) {
    if (!entity || !selected) return;
    const next = { ...wearing?.values, ...values };
    const chosen = textures ?? wearing?.textures;
    const hasPictures = !!chosen && Object.keys(chosen).length > 0;
    setWorn(old => ({ ...old, [entity.id]: { key: selected, values: next, textures: chosen } }));
    window.clearTimeout(objectTimer.current);
    if (!done) {
      const commit = () => latestObject.current({}, true);
      if (!holding.current) objectTimer.current = window.setTimeout(commit, 450);
      return send({ type: 'shader-params', path: selected, object: entity.id, values });
    }
    put(
      entity.id,
      { key: selected, before: null, held: true, pictures: hasPictures },
      { values: next, ...(hasPictures ? { textures: chosen } : {}) }
    );
  }
  function hold(on: boolean) {
    holding.current = on;
    if (!on && waiting.current.size) {
      window.clearTimeout(valueTimer.current);
      valueTimer.current = window.setTimeout(() => void flush.current(), 120);
    }
  }

  // ——— files ———
  const names = () => [...files.map(one => one.path), ...(list ?? []).map(one => one.path)];
  async function create(id: string, content: string, wears?: Record<string, Value> | true) {
    const to = SHADER_DIR + freeName(id, names()) + '.ts';
    setSaving('code');
    fail('');
    const operation = workbenchId();
    const written = expectWrite(project.id, operation);
    const done = wait();
    try {
      const data = await answer(
        await fetch('/api/projects/' + encodeURIComponent(project.id) + '/ts-files', {
          method: 'POST',
          headers: { ...requestHeaders(project.projectKey), 'x-wing-operation': operation },
          body: JSON.stringify({ edits: [], creates: [{ filePath: to, content }], renames: [] })
        })
      );
      written(!data.autoForked);
      if (data.autoForked) carried = { projectId: data.projectId, key: to, arm: wears };
      latest.current.onSaved({ ...data, filePath: undefined });
      if (!data.autoForked) {
        // The answer holds the files of the project, so the editor need not wait for the list.
        const here = data.bundle?.sourceFiles?.some((file: SourceFile) => file.path === to);
        if (here) select(to);
        await refresh();
        if (!here) select(to);
      }
      return { key: to, moved: !!data.autoForked };
    } catch (err) {
      written(false);
      fail(reason(err));
    } finally {
      done?.();
      setSaving('');
    }
  }
  const addEffect = (effect: Effect, wears?: Record<string, Value> | true) =>
    create(effect.id, effectSource(effect), wears);
  const addBlank = (id: string, kind: 'material' | 'filter') => create(id, blankShader(freeName(id, names()), kind));
  async function save() {
    const one = path ? own.get(path) : undefined;
    if (!one || one.content === one.base || saving === 'code') return;
    const base = files.find(file => file.path === path);
    const sent = one.content;
    setSaving('code');
    fail('');
    const operation = workbenchId();
    const written = expectWrite(project.id, operation);
    const done = wait();
    try {
      const data = await answer(
        await fetch('/api/projects/' + encodeURIComponent(project.id) + (gone ? '/ts-files' : '/files'), {
          method: 'POST',
          headers: { ...requestHeaders(project.projectKey), 'x-wing-operation': operation },
          body: JSON.stringify(
            gone
              ? { edits: [], creates: [{ filePath: path, content: sent }], renames: [] }
              : { filePath: path, baseContent: conflict ? one.base : (base?.content ?? one.base), content: sent }
          )
        })
      );
      written(!data.autoForked);
      if (one.content === sent) own.delete(path);
      else one.base = sent;
      if (data.autoForked) carried = { projectId: data.projectId, key: selected };
      latest.current.onSaved({ ...data, filePath: undefined });
      if (!data.autoForked) {
        const pending: SavedSource = { source: sent };
        pendingSaves.current.set(path, pending);
        // The list also checks a file that the user leaves before its draft check finishes.
        const items = (await refresh())?.filter(item => item.path === path);
        if (items) pending.checked = items.length > 0 && !items.some(item => hasErrors(item.problems));
      }
      redraw(n => n + 1);
      return data as StudioSaved;
    } catch (err) {
      written(false);
      fail((err as { code?: string }).code === 'MODULE_STALE' ? t('conflict') : reason(err));
    } finally {
      done?.();
      setSaving('');
    }
  }
  /** Answers a conflict: the draft now stands on what the file holds, so that saving writes over it. */
  function keepMine() {
    const one = path ? own.get(path) : undefined;
    if (!one || disk === undefined) return;
    one.base = disk;
    fail('');
    if (one.content === disk) own.delete(path);
    redraw(n => n + 1);
  }
  function discard() {
    const one = path ? own.get(path) : undefined;
    if (!one) return;
    own.delete(path);
    setLive(({ [path]: _gone, ...rest }) => rest);
    if (staged.current.has(path)) give(path, disk ?? one.base);
    redraw(n => n + 1);
  }
  useEffect(() => {
    if (dirtyFiles.length === 0) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirtyFiles.length > 0]);

  return {
    project,
    version,
    list,
    supported,
    effects,
    error,
    fail,
    notice,
    notify,
    selected,
    select: (key: string) => {
      if (picking && !arm) endPick();
      select(key);
      fail('');
      notify('');
      setChange(null);
      compare.current = undefined;
    },
    path,
    code,
    dirty,
    dirtyFiles,
    conflict,
    gone,
    keepMine,
    edit,
    save,
    discard,
    saving,
    item,
    problems,
    checking: checking || (!!path && current?.source !== code),
    live: path ? currentLive : undefined,
    stats,
    change,
    fps,
    entity,
    wearing,
    kept: entity ? keptFor(layout, entity.id, scene.current) : undefined,
    wear,
    drop,
    picking,
    pick: beginPick,
    stopPick: endPick,
    setValues,
    setObjectValues,
    hold,
    keeps,
    addEffect,
    addBlank,
    refresh,
    reload: () => latest.current.onReload(),
    ask: (request: string) => latest.current.onAsk(request)
  };
}
export type Studio = ReturnType<typeof useShaderStudio>;
