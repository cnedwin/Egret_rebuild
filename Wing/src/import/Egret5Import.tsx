// SPDX-License-Identifier: Apache-2.0
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  askImports,
  type ImportCheck,
  type ImportProblem,
  type ImportReview,
  type Imports,
  type ImportSnapshot
} from './imports';
import './egret5-import.css';

/** What an old engine folder helps with. */
const NEEDS_ENGINE = new Set([
  'MODULES_MISSING',
  'ENGINE_TOO_OLD',
  'NOT_AN_ENGINE',
  'PORT_MODULES_MISSING',
  'PORT_MODULE_MISSING',
  'PORT_CLASSIC_MODULES',
  'PORT_ENGINE_UNSUPPORTED'
]);
const STATE_NAMES: Record<ImportSnapshot['state'], string> = {
  running: '进行中',
  stopped: '已停下',
  failed: '没有做成',
  waiting: '等你处理',
  made: '未重写完',
  done: '已完成'
};
const SCREEN_NAMES = { different: '不同', missing: '缺画面', explained: '有意不同', close: '接近' };
/** How many pictures a list shows before it is opened. */
const SHOWN_PICTURES = 24;

const fileOf = (one: ImportSnapshot, name: string) =>
  `/api/egret5/imports/${one.id}/files/${name.split('/').map(encodeURIComponent).join('/')}`;

export interface ImportHost {
  imports: Imports;
  /** Asks the system for a folder; `picking` names the field that waits for it. */
  pickFolder: (key: string, title: string, onPicked: (path: string) => void) => void;
  picking: string | null;
  /** The project on the stage. */
  activeId: string;
  /** Whether the creator is here to bring in another game, so that the form comes first. */
  fresh?: boolean;
  onOpen: (projectId: string) => void;
  /** Opens a project that was made while its creator looked on, behind the window of its import. */
  onMade: (projectId: string) => void;
  onAgents: () => void;
}

/**
 * Brings an Egret 5 game into Wing: a folder is picked and checked, the old game is read and played without a network,
 * a project of Egret 7 is made, and its logic is written anew and held against the original. The server does the work
 * and keeps it; this shows how far it is, says what is missing, and never calls a game finished that is not.
 */
export function Egret5Import(host: ImportHost) {
  const { imports: held, activeId, fresh = false } = host;
  const { imports, read } = held;
  // What the creator looks at: an import, or null for the form and the list. It is chosen once, when the list is here,
  // so that an import that ends stays in view, and nothing takes the place of a form that is being filled in.
  const [chosen, setChosen] = useState<string | null>();
  const [trouble, setTrouble] = useState('');
  useEffect(() => {
    read().then(
      list => {
        const first =
          list.find(one => one.state === 'running') ??
          (fresh ? undefined : list.find(one => one.project?.id === activeId));
        setChosen(first?.id ?? null);
      },
      error => {
        setTrouble(error.message);
        setChosen(null);
      }
    );
  }, [read]);
  const open = imports?.find(one => one.id === chosen);
  return (
    <div className="e5-import" data-testid="egret5-import">
      {trouble && (
        <p className="e5-trouble" role="alert">
          {trouble}
        </p>
      )}
      {open ? (
        <ImportView key={open.id} host={host} one={open} onBack={() => setChosen(null)} />
      ) : chosen === undefined ? (
        <p className="e5-hint" role="status">
          正在读取以前的导入…
        </p>
      ) : (
        <>
          <ImportForm
            host={host}
            onStarted={one => {
              held.take(one);
              setChosen(one.id);
            }}
          />
          {imports && imports.length > 0 && (
            <section className="e5-list" aria-label="以前的导入">
              <h3>以前的导入</h3>
              <ul>
                {imports.map(one => (
                  <li key={one.id}>
                    <button type="button" data-testid="egret5-import-row" onClick={() => setChosen(one.id)}>
                      <strong>{one.title}</strong>
                      <span className={`e5-state e5-state-${one.state}`}>{STATE_NAMES[one.state]}</span>
                      <small>{one.says}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** A folder of this computer, typed or picked. */
function FolderField({
  host,
  name,
  label,
  placeholder,
  value,
  onChange,
  onPicked = onChange,
  onEnter,
  children
}: {
  host: ImportHost;
  name: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (path: string) => void;
  /** Told of a folder that was picked, not typed. */
  onPicked?: (path: string) => void;
  onEnter?: () => void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="e5-field">
      <label htmlFor={id}>{label}</label>
      <div className="e5-row">
        <input
          id={id}
          type="text"
          className="field-input"
          data-testid={`egret5-${name}`}
          placeholder={placeholder}
          value={value}
          onChange={event => onChange(event.target.value)}
          onKeyDown={event => event.key === 'Enter' && !event.nativeEvent.isComposing && onEnter?.()}
        />
        <button
          type="button"
          data-testid={`egret5-${name}-browse`}
          disabled={Boolean(host.picking)}
          onClick={() => host.pickFolder(`egret5-${name}`, label, onPicked)}
        >
          {host.picking === `egret5-${name}` ? '等待选择…' : '浏览…'}
        </button>
        {children}
      </div>
    </div>
  );
}

function Problems({ list }: { list: ImportProblem[] }) {
  if (!list.length) return null;
  return (
    <ul className="e5-problems" data-testid="egret5-problems">
      {list.map((one, index) => (
        <li key={`${one.code}-${index}`}>
          <strong>{one.message}</strong>
          {one.help && <span>{one.help}</span>}
          {one.original && (
            <details>
              <summary>工具的原话</summary>
              <code>{one.original}</code>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Picks the folder of a game, says what is missing, and begins. */
function ImportForm({ host, onStarted }: { host: ImportHost; onStarted: (one: ImportSnapshot) => void }) {
  const [source, setSource] = useState('');
  const [engine, setEngine] = useState('');
  const [title, setTitle] = useState('');
  const [check, setCheck] = useState<ImportCheck | null>(null);
  const [busy, setBusy] = useState<'' | 'check' | 'start'>('');
  const [trouble, setTrouble] = useState('');
  const titleId = useId();
  // The last check asked for. The answer to one before it is about a folder that is no longer the one in the field.
  const asked = useRef(0);
  const look = async (folder = source, classicEngine = engine) => {
    if (busy === 'start' || !folder.trim()) return;
    const turn = ++asked.current;
    setBusy('check');
    setTrouble('');
    try {
      const found: ImportCheck = await askImports('check', { source: folder, classicEngine });
      if (turn !== asked.current) return;
      setCheck(found);
      // A name the creator gave stays when the same game is checked again.
      setTitle(title => (title && check?.source === found.source ? title : found.title));
    } catch (error) {
      if (turn === asked.current) setTrouble((error as Error).message);
    } finally {
      if (turn === asked.current) setBusy('');
    }
  };
  const change = (folder: string) => {
    asked.current++;
    setSource(folder);
    setCheck(null);
    setTrouble('');
    setBusy(busy => (busy === 'check' ? '' : busy));
  };
  const start = async (withoutPlaying: boolean) => {
    if (busy || !check?.source) return;
    setBusy('start');
    setTrouble('');
    try {
      const data = await askImports('imports', {
        source: check.source,
        title,
        classicEngine: check.classicEngine?.folder ?? '',
        withoutPlaying
      });
      onStarted(data.import);
    } catch (error) {
      setTrouble((error as Error).message);
      setBusy('');
    }
  };
  const pick = (folder: string) => {
    change(folder);
    void look(folder);
  };
  const wantsEngine = Boolean(engine || check?.problems.some(one => NEEDS_ENGINE.has(one.code)));
  return (
    <>
      <p className="e5-intro">
        选一个白鹭 5 工程的文件夹。Wing 读它的源码，断网运行一遍原来的游戏并拍下画面，再建一个白鹭 7
        工程：图片、声音、界面、骨骼和文字都转好。游戏的逻辑随后照着原作逐项重写，写完再和原作逐屏对照。原来的文件夹不会改动，Wing
        也不上传任何东西。
      </p>
      <FolderField
        host={host}
        name="source"
        label="白鹭 5 工程文件夹"
        placeholder="里面有 egretProperties.json 的那个文件夹"
        value={source}
        onChange={change}
        onPicked={pick}
        onEnter={() => void look()}
      >
        <button
          type="button"
          className={check ? '' : 'btn-primary'}
          data-testid="egret5-check"
          disabled={Boolean(busy) || !source.trim()}
          onClick={() => void look()}
        >
          {busy === 'check' ? '正在检查…' : '检查'}
        </button>
      </FolderField>
      {trouble && (
        <p className="e5-trouble" role="alert">
          {trouble}
        </p>
      )}
      {check && check.candidates.length > 0 && (
        <div className="section-card">
          <strong>里面有 {check.candidates.length} 个白鹭 5 工程，选一个：</strong>
          <div className="e5-choices">
            {check.candidates.map(one => (
              <button key={one.path} type="button" onClick={() => pick(one.path)}>
                {one.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {check && !check.candidates.length && (
        <div className="section-card" data-testid="egret5-found" role="status">
          {check.source ? (
            <strong>
              找到了《{check.title}》{check.engineVersion && `，白鹭 ${check.engineVersion}`}
              {check.playable
                ? '，可以导入。'
                : check.ready
                  ? '，可以建工程，但还不能运行原来的游戏。'
                  : '，还不能导入。'}
            </strong>
          ) : (
            <strong>还不能导入。</strong>
          )}
          {check.notes.map(note => (
            <span key={note}>{note}</span>
          ))}
          <Problems list={check.problems} />
          {wantsEngine && (
            <FolderField
              host={host}
              name="engine"
              label="白鹭 5 引擎文件夹（用它来运行原来的游戏）"
              placeholder="里面有 egret/egret.js 的那个文件夹，通常叫 build"
              value={engine}
              onChange={setEngine}
              onPicked={path => {
                setEngine(path);
                void look(source, path);
              }}
              onEnter={() => void look()}
            >
              <button type="button" disabled={Boolean(busy)} onClick={() => void look()}>
                重新检查
              </button>
            </FolderField>
          )}
          {check.ready && (
            <>
              <div className="e5-field">
                <label htmlFor={titleId}>新工程的名字</label>
                <input
                  id={titleId}
                  type="text"
                  className="field-input"
                  data-testid="egret5-title"
                  maxLength={40}
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                />
              </div>
              {check.tools.missing.length > 0 && (
                <span>第一次导入会先从 npm 下载：{check.tools.missing.join('、')}。以后不用再下。</span>
              )}
              <div className="e5-row">
                <button
                  type="button"
                  className="btn-primary"
                  data-testid="egret5-start"
                  disabled={Boolean(busy)}
                  onClick={() => void start(!check.playable)}
                >
                  {busy === 'start' ? '正在开始…' : check.playable ? '开始导入' : '先照源码建工程'}
                </button>
                {!check.playable && (
                  <span className="e5-hint">没有原来的画面，就没法逐屏对照，也不能算完成。补齐以后可以再补拍。</span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

/** One import: how far it is, what it waits for, what was made, and what is still different from the original. */
function ImportView({ host, one, onBack }: { host: ImportHost; one: ImportSnapshot; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [engine, setEngine] = useState(one.classicEngine);
  const [removing, setRemoving] = useState(false);
  const { take, drop, agent } = host.imports;
  const { state, project, study, ledger, review, progress } = one;
  const running = state === 'running';
  const act = async (action: string, body: object = {}) => {
    if (busy) return;
    setBusy(true);
    setTrouble('');
    try {
      const data = await askImports(`imports/${one.id}/${action}`, body);
      if (data.import) take(data.import);
      else {
        drop(one.id);
        onBack();
      }
    } catch (error) {
      setTrouble((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const lacks = [...(one.error ? [one.error] : []), ...one.problems];
  const stops = lacks.length ? lacks : study && !study.complete && !running ? study.stops : [];
  const wantsEngine = stops.some(stop => NEEDS_ENGINE.has(stop.code)) || (!study?.complete && Boolean(engine));
  const made = project?.exists ? project : null,
    stood = useRef(Boolean(made));
  useEffect(() => {
    if (made && !stood.current) host.onMade(made.id);
    stood.current = Boolean(made);
  }, [made?.id]);
  // The window may stand far down its list, and the button that was pressed is gone. An import is read from its top,
  // and the keyboard stays in the window.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.closest('.modal-card')?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  const again = (body: object = {}) => act('resume', { classicEngine: engine, ...body });
  return (
    <div className="e5-view" data-testid="egret5-view" data-state={state}>
      <div className="e5-row e5-head">
        <button type="button" onClick={onBack}>
          返回列表
        </button>
        <h3 ref={heading} tabIndex={-1}>
          {one.title}
          <small>白鹭 {one.engineVersion || 5}</small>
        </h3>
        <span className={`e5-state e5-state-${state}`}>{STATE_NAMES[state]}</span>
      </div>
      <ol className="e5-steps" aria-label="导入的步骤">
        {one.steps.map(step => (
          <li
            key={step.id}
            className={`e5-step-${step.state}`}
            aria-current={step.state === 'running' ? 'step' : undefined}
          >
            {step.name}
          </li>
        ))}
      </ol>
      <p className="e5-says" role="status" aria-live="polite" data-testid="egret5-says">
        {one.says}
      </p>
      {trouble && (
        <p className="e5-trouble" role="alert">
          {trouble}
        </p>
      )}
      {running && (
        <>
          <div className="agent-run-bar" aria-hidden="true">
            <span />
          </div>
          {progress?.latest && (
            <img className="e5-live" src={fileOf(one, progress.latest)} alt="原来的游戏刚拍下的画面" />
          )}
          <div className="e5-row">
            <button type="button" data-testid="egret5-stop" disabled={busy} onClick={() => void act('stop')}>
              停止
            </button>
            <span className="e5-hint">关掉这个窗口也会继续。停止以后，做好的部分都留着。</span>
          </div>
        </>
      )}
      <Problems list={running ? [] : stops} />
      {!running && wantsEngine && (
        <FolderField
          host={host}
          name="engine"
          label="白鹭 5 引擎文件夹（用它来运行原来的游戏）"
          placeholder="里面有 egret/egret.js 的那个文件夹，通常叫 build"
          value={engine}
          onChange={setEngine}
        />
      )}
      {!running && !made && (
        <div className="e5-row">
          <button
            type="button"
            className="btn-primary"
            data-testid="egret5-resume"
            disabled={busy}
            onClick={() => void again()}
          >
            接着做
          </button>
          {study && !study.complete && (
            <button
              type="button"
              data-testid="egret5-without"
              disabled={busy}
              onClick={() => void again({ withoutPlaying: true })}
            >
              先照源码建工程
            </button>
          )}
        </div>
      )}
      {made && (
        <>
          {ledger && ledger.entries > 0 && (
            <div className="e5-ledger">
              <label>
                台账 {ledger.entries} 条，有着落的 {ledger.entries - ledger.open} 条
                {ledger.changed + ledger.dropped > 0 && `（其中改动 ${ledger.changed}、去掉 ${ledger.dropped}）`}
                <progress max={ledger.entries} value={ledger.entries - ledger.open} />
              </label>
            </div>
          )}
          {!running && (
            <div className="e5-row">
              <button type="button" data-testid="egret5-open" onClick={() => host.onOpen(made.id)}>
                {made.id === host.activeId ? '去看工程' : '打开工程'}
              </button>
              {!one.complete && (
                <button
                  type="button"
                  className="btn-primary"
                  data-testid="egret5-rewrite"
                  disabled={busy || !agent?.ready}
                  onClick={() => void act('rewrite')}
                >
                  {one.rewrite ? '让 Agent 接着重写' : '交给 Agent 重写'}
                </button>
              )}
              {study?.complete ? (
                <button type="button" data-testid="egret5-review" disabled={busy} onClick={() => void act('review')}>
                  和原作对照一次
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="egret5-play-again"
                  disabled={busy}
                  onClick={() => void again({ withoutPlaying: false, playAgain: true })}
                >
                  补拍原来的画面
                </button>
              )}
            </div>
          )}
          {!running && !one.complete && agent && (
            <p className="e5-hint">
              {agent.ready ? (
                `由 ${agent.name} 照着台账一项项写，每一轮由 Wing 检查、测试、和原作对照。它会读到工程里的旧代码，并发给它自己的服务。可以随时停下，下次接着写。`
              ) : (
                <>
                  {agent.message}{' '}
                  <button type="button" data-testid="egret5-agents" onClick={host.onAgents}>
                    去设置
                  </button>
                </>
              )}
            </p>
          )}
          {one.rewrite?.ended && !running && !one.complete && <p className="e5-hint">{one.rewrite.ended}</p>}
          {one.rewrite?.said && !running && (
            <details className="e5-said">
              <summary>
                {one.rewrite.agent} 上次说的（第 {one.rewrite.rounds} 轮）
              </summary>
              <p>{one.rewrite.said}</p>
            </details>
          )}
          {review && <ReviewView one={one} review={review} />}
          <Made one={one} project={made} />
        </>
      )}
      {study && study.pictures.length > 0 && <Pictures one={one} pictures={study.pictures} />}
      {!running && (
        <div className="e5-row e5-foot">
          <small title={one.source}>原来的工程：{one.source}</small>
          {removing ? (
            <>
              <span>去掉原来的画面和对照结果？新工程和原来的工程都会留着。</span>
              <button type="button" className="btn-danger" disabled={busy} onClick={() => void act('remove')}>
                去掉
              </button>
              <button type="button" onClick={() => setRemoving(false)}>
                不去掉
              </button>
            </>
          ) : (
            <button type="button" data-testid="egret5-remove" onClick={() => setRemoving(true)}>
              从列表里去掉
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** What was converted, and what the old project lacked. */
function Made({ one, project }: { one: ImportSnapshot; project: NonNullable<ImportSnapshot['project']> }) {
  // What went wrong while the old game ran stands beside its pictures.
  const said = one.study?.notes.filter(note => note.code !== 'STUDY_TROUBLE') ?? [];
  const notes = [...said.map(note => note.message), ...project.problems];
  return (
    <details className="e5-made">
      <summary>
        转好了 {project.slots} 个素材槽位、{project.skins} 个界面、{project.tables} 张数据表；{project.kept}{' '}
        个规则文件原样保留，
        {project.anew} 个文件要重写
      </summary>
      {project.libraries.length > 0 && (
        <p>原来用的第三方库没有带过来，要换成别的写法：{project.libraries.join('、')}。</p>
      )}
      {notes.length > 0 && (
        <ul>
          {notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

function Pictures({ one, pictures }: { one: ImportSnapshot; pictures: { name: string; file: string }[] }) {
  const [all, setAll] = useState(false);
  const trouble = one.study?.notes.find(note => note.code === 'STUDY_TROUBLE');
  return (
    <section className="e5-pictures" aria-label="原来的画面">
      <h3>原来的画面，{pictures.length} 张</h3>
      {trouble && <p className="e5-hint">{trouble.message}</p>}
      <div>
        {(all ? pictures : pictures.slice(0, SHOWN_PICTURES)).map(picture => (
          <a key={picture.file} href={fileOf(one, picture.file)} target="_blank" rel="noreferrer" title={picture.name}>
            <img loading="lazy" src={fileOf(one, picture.file)} alt={picture.name} />
          </a>
        ))}
      </div>
      {!all && pictures.length > SHOWN_PICTURES && (
        <button type="button" onClick={() => setAll(true)}>
          全部显示
        </button>
      )}
    </section>
  );
}

/** A window of a comparison, which the tool writes as `390x844@3`, in words. */
function screenOf(view: string): string {
  const [size = '', density = '1'] = view.split('@');
  return `${size.replace('x', '×')}${density === '1' ? ' ' : `、${density} 倍清晰度`}`;
}

/** The last comparison: how many screens are alike, and the others side by side. */
function ReviewView({ one, review }: { one: ImportSnapshot; review: ImportReview }) {
  const { screens } = review;
  const total = screens.same + screens.close + screens.explained + screens.different + screens.missing;
  return (
    <section className="e5-review" aria-label="和原作的对照" data-testid="egret5-review-result">
      <h3>
        {review.outdated ? '上次对照（之后工程又改过）' : '和原作的对照'}
        {review.report && (
          <a href={fileOf(one, review.report)} target="_blank" rel="noreferrer">
            完整报告
          </a>
        )}
      </h3>
      <p>
        {review.compared
          ? `在 ${screenOf(review.view)}的屏幕上比了 ${total} 个画面：一致 ${screens.same}、接近 ${screens.close}、有意不同 ${screens.explained}、不同 ${screens.different}、缺 ${screens.missing}。`
          : review.lacks === 'steps'
            ? '还没有比过画面。要有能同时玩原作和重写版的步骤脚本，放在工程的 design/steps 里；Agent 重写时会写，也可以自己照 design/how.md 第 2 节写。'
            : '还没有比过画面。'}
        {review.passed &&
          (review.whole ? '换成更长的屏幕和手机的高清屏也通过了。' : '更长的屏幕和手机的高清屏还没有对照。')}
      </p>
      {review.failures.length > 0 && (
        <ul className="e5-problems">
          {review.failures.map((failure, index) => (
            <li key={index}>{failure}</li>
          ))}
        </ul>
      )}
      {review.refused.length > 0 && (
        <>
          <p>台账里这些条目填了，但不算数：</p>
          <ul className="e5-problems" data-testid="egret5-refused">
            {review.refused.map((entry, index) => (
              <li key={index}>{entry}</li>
            ))}
          </ul>
        </>
      )}
      {review.list.map(screen => (
        <figure key={screen.name} className={`e5-pair e5-pair-${screen.status}`}>
          <figcaption>
            <strong>{screen.name}</strong>
            <span>{SCREEN_NAMES[screen.status]}</span>
          </figcaption>
          <div>
            {(
              [
                ['原作', screen.old],
                ['重写', screen.new],
                ['差别', screen.diff]
              ] as const
            ).map(([label, file]) =>
              file ? (
                <a key={label} href={fileOf(one, file)} target="_blank" rel="noreferrer">
                  <img loading="lazy" src={fileOf(one, file)} alt={`${screen.name} ${label}`} />
                  <small>{label}</small>
                </a>
              ) : null
            )}
          </div>
          {screen.notes.length > 0 && (
            <ul>
              {screen.notes.map((note, index) => (
                <li key={index}>{note}</li>
              ))}
            </ul>
          )}
        </figure>
      ))}
    </section>
  );
}
