// SPDX-License-Identifier: Apache-2.0
/**
 * Custom 2D shaders in the workbench. The simple desk shows effects and sliders and never code; the professional desk
 * adds the editor, the mistakes and every platform; the retro workspace lays the same parts out in three columns.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { hasErrors, makeBrief, repairBrief, same, type Effect, type Value } from './model';
import { say, t } from './text';
import { BlankShader, DRAG_TYPE, EffectLibrary, OwnShaders, type Dragged } from './ShaderCards';
import { ShaderEditor } from './ShaderEditor';
import { ShaderParams } from './ShaderParams';
import { everywhere, ShaderCost, ShaderTargets } from './ShaderReport';
import { ShaderSample, type Picture } from './ShaderSample';
import { useShaderStudio, type StudioHost } from './useShaderStudio';
import './shader.css';

type Props = StudioHost & {
  mode: 'simple' | 'pro' | 'retro';
  slots: { id: string; label?: string; kind?: string; url?: string | null }[];
  /** A build works on the project: nothing is written meanwhile. */
  busy?: boolean;
  onState?: (dirty: boolean, busy: boolean) => void;
  onContext?: (summary: string) => void;
  /** The stage of the retro workspace, above the parameters. */
  children?: React.ReactNode;
};
const pictureOf = (slot: Props['slots'][number]): Picture[] =>
  slot.url && /\.(?:png|webp|jpe?g|svg)(?:\?|$)/i.test(slot.url)
    ? [{ id: slot.id, label: slot.label || slot.id, url: slot.url }]
    : [];

export function ShaderStudio(props: Props) {
  const { mode, project, onState, onContext } = props;
  const studio = useShaderStudio(props);
  const { item, selected, entity, wearing, list } = studio;
  const busy = !!props.busy || studio.saving === 'code';
  const pictures = props.slots.flatMap(pictureOf);
  const [creating, setCreating] = useState(false);
  const [wide, setWide] = useState(false);
  const [wish, setWish] = useState('');
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [scope, setScope] = useState<'all' | 'one'>('all');
  const [touched, touch] = useState('');
  const [chosen, choose] = useState<Record<string, Record<string, string>>>({});
  const dirty = studio.dirtyFiles.length > 0;
  useEffect(() => onState?.(dirty, busy), [dirty, busy, onState]);
  useEffect(() => onContext?.(selected ? t('studio') + ' ' + selected : ''), [selected, onContext]);
  const worn = !!wearing && wearing.key === selected;
  // Values of its own hide those of the shader, so the sliders start with what the object shows.
  useEffect(() => setScope(worn && wearing?.values ? 'one' : 'all'), [entity?.id, selected, worn]);
  const retro = mode === 'retro';
  useEffect(() => {
    if (retro && !selected && list?.length) studio.select(list[0].key);
  }, [retro, selected, list]);

  const effect = studio.effects.find(one => one.id === item?.name);
  const suggested = (from: Effect | undefined, params = item?.params) =>
    Object.fromEntries(
      Object.entries(from?.suggested ?? {}).filter(([name, value]) => {
        const param = params?.find(one => one.name === name);
        return !params || (param && !same(param.value, value) && same(param.value, param.declared ?? param.value));
      })
    ) as Record<string, Value>;
  const orNone = (values: Record<string, Value>) => (Object.keys(values).length ? values : undefined);
  const own = worn && scope === 'one' ? wearing?.values : undefined;
  const values = item ? Object.fromEntries(item.params.map(one => [one.name, own?.[one.name] ?? one.value])) : {};
  const demo = item && touched !== selected && !own ? suggested(effect) : {};
  const kept = studio.kept?.shaderTextures as Record<string, string> | undefined;
  const textures = { ...(worn ? kept : undefined), ...chosen[selected] };
  const textureUrls = Object.fromEntries(
    Object.entries(textures).map(([name, id]) => [name, pictures.find(one => one.id === id)?.url ?? ''])
  );

  function change(name: string, value: Value) {
    touch(selected);
    if (scope === 'one' && worn) studio.setObjectValues({ [name]: value }, false);
    else studio.setValues({ [name]: value });
  }
  function letGo(on: boolean) {
    studio.hold(on);
    if (!on && scope === 'one' && worn && touched === selected) studio.setObjectValues({}, true);
  }
  function chooseTexture(name: string, id: string) {
    const next = { ...textures, [name]: id };
    choose(old => ({ ...old, [selected]: next }));
    if (worn) studio.setObjectValues({}, true, next);
  }
  const putOn = () =>
    entity && studio.wear(selected, entity, orNone(suggested(effect)), item?.textures.length ? textures : undefined);
  async function onDrop(e: React.DragEvent, frame: DOMRect) {
    e.preventDefault();
    const what = dragged;
    setDragged(null);
    if (!what || busy) return;
    const width = props.frame.current?.clientWidth || frame.width;
    const at = {
      x: ((e.clientX - frame.left) * width) / frame.width,
      y: ((e.clientY - frame.top) * width) / frame.width
    };
    if ('key' in what) {
      const from = list?.find(one => one.key === what.key);
      studio.select(what.key);
      studio.drop(
        what.key,
        at,
        orNone(
          suggested(
            studio.effects.find(one => one.id === from?.name),
            from?.params
          )
        )
      );
      return;
    }
    const from = studio.effects.find(one => one.id === what.effect);
    if (!from) return;
    const there = list?.find(one => one.path === from.path);
    if (there) {
      studio.select(there.key);
      return studio.drop(there.key, at, orNone(suggested(from, there.params)));
    }
    const first = orNone(from.suggested ?? {});
    const made = await studio.addEffect(from, first ?? true);
    if (made && !made.moved) studio.drop(made.key, at, first);
  }

  if (!project.isModularTs)
    return (
      <div className="sh-studio" data-testid="shader-studio">
        <p className="sh-quiet">{t('noModules')}</p>
      </div>
    );

  const wishBox = (
    <form
      className="sh-wish"
      onSubmit={e => {
        e.preventDefault();
        if (!wish.trim() || busy) return;
        studio.ask(makeBrief(wish, entity));
        setWish('');
      }}
    >
      <label htmlFor="shader-wish">{t('wish')}</label>
      <div>
        <input
          id="shader-wish"
          data-testid="shader-wish"
          value={wish}
          placeholder={t('wishHint')}
          maxLength={500}
          onChange={e => setWish(e.target.value)}
        />
        <button type="submit" disabled={!wish.trim() || busy} data-testid="shader-wish-send">
          {t('wishSend')}
        </button>
      </div>
    </form>
  );
  const catalog = (
    <>
      {project.mode === '3d' && <p className="sh-quiet">{t('library3d')}</p>}
      {wishBox}
      <section>
        <h4>
          {t(mode === 'simple' ? 'mine' : 'mineShaders')}
          {mode !== 'simple' && (
            <button
              type="button"
              data-testid="shader-blank"
              disabled={!studio.supported}
              aria-expanded={creating}
              onClick={() => setCreating(!creating)}
            >
              ＋ {t('blank')}
            </button>
          )}
        </h4>
        {creating && (
          <BlankShader
            busy={busy}
            onClose={() => setCreating(false)}
            onCreate={async (id, kind) => {
              if (await studio.addBlank(id, kind)) setCreating(false);
            }}
          />
        )}
        {list === undefined ? (
          <p className="sh-quiet">{t('loading')}</p>
        ) : list.length ? (
          <OwnShaders
            list={list}
            effects={studio.effects}
            selected={selected}
            dirty={studio.dirtyFiles}
            onSelect={studio.select}
            onDrag={setDragged}
          />
        ) : (
          <p className="sh-quiet">{t('none')}</p>
        )}
      </section>
      <section>
        <h4>{t('library')}</h4>
        <p className="sh-quiet">
          {t('libraryAbout')} {t('dragHint')}
        </p>
        <EffectLibrary
          effects={studio.effects}
          list={list ?? []}
          busy={busy || !studio.supported}
          onAdd={one => {
            const there = list?.find(known => known.path === one.path);
            if (there) studio.select(there.key);
            else void studio.addEffect(one);
          }}
          onDrag={setDragged}
        />
      </section>
    </>
  );
  const messages = (
    <>
      {!studio.supported && (
        <p className="sh-error" role="alert">
          {t('noEngine')}
        </p>
      )}
      {studio.error && (
        <p className="sh-error" role="alert" data-testid="shader-error">
          {studio.error}{' '}
          <button type="button" onClick={() => void studio.refresh()}>
            {t('retry')}
          </button>
        </p>
      )}
      {(studio.picking || studio.notice) && (
        <p className="sh-notice" role="status" data-testid="shader-notice">
          {studio.picking ? studio.notice || t('picking') : studio.notice}
          {studio.picking && (
            <button type="button" onClick={studio.stopPick}>
              {t('cancel')}
            </button>
          )}
        </p>
      )}
    </>
  );
  const wearBox = item && (
    <section className="sh-box" data-testid="shader-wear">
      <h4>{t('wear')}</h4>
      <div className="sh-wear">
        <span>
          <small>{t('chosen')}</small>
          <strong data-testid="shader-entity">{entity ? entity.label : t('noObject')}</strong>
        </span>
        <button type="button" onClick={studio.pick} disabled={studio.picking} data-testid="shader-pick">
          {t('pick')}
        </button>
        {worn ? (
          <button type="button" data-testid="shader-take-off" onClick={() => studio.wear(null, entity!)}>
            {t('takeOff')}
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            data-testid="shader-put-on"
            disabled={
              !entity ||
              busy ||
              !studio.supported ||
              hasErrors(item.problems) ||
              !list?.some(one => one.key === selected)
            }
            onClick={putOn}
          >
            {t('put')}
          </button>
        )}
      </div>
    </section>
  );
  const paramBox = item && (
    <section className="sh-box">
      <h4>
        {t('params')}
        <small role="status" data-testid="shader-values-state">
          {studio.saving === 'values' ? t('saving') : studio.saving === 'values-done' ? t('saved') : ''}
        </small>
      </h4>
      {worn && (
        <div className="segmented sh-scope" role="group" aria-label={t('params')}>
          {(['all', 'one'] as const).map(one => (
            <button
              key={one}
              type="button"
              className={scope === one ? 'active' : ''}
              aria-pressed={scope === one}
              data-testid={'shader-scope-' + one}
              onClick={() => setScope(one)}
            >
              {t(one === 'all' ? 'scopeAll' : 'scopeOne')}
            </button>
          ))}
        </div>
      )}
      <ShaderParams
        params={item.params}
        own={scope === 'one' ? own : undefined}
        onChange={change}
        onHold={letGo}
        onReset={name => {
          touch(selected);
          const declared = item.params.find(one => one.name === name)?.declared;
          if (scope === 'one' && worn && declared !== undefined) studio.setObjectValues({ [name]: declared }, true);
          else studio.setValues({ [name]: null });
        }}
      />
      {item.params.some(one => !studio.keeps(one.name)) && <p className="sh-quiet">{t('saveFirst')}</p>}
      {item.textures.length > 0 && (
        <div className="sh-pictures">
          <h4>{t('textures')}</h4>
          {item.textures.map(({ name }) => (
            <label key={name}>
              <span>{name}</span>
              <select
                value={textures[name] ?? ''}
                data-testid={'shader-texture-' + name}
                onChange={e => chooseTexture(name, e.target.value)}
              >
                <option value="">{t('noise')}</option>
                {pictures.map(one => (
                  <option key={one.id} value={one.id}>
                    {one.label}
                  </option>
                ))}
              </select>
              {textureUrls[name] && <img src={textureUrls[name]} alt="" />}
            </label>
          ))}
        </div>
      )}
    </section>
  );
  const sample = item && (
    <ShaderSample
      key={selected}
      stageHost={{ frame: props.frame, origin: props.origin }}
      item={item}
      values={{ ...values, ...demo }}
      textures={textureUrls}
      pictures={pictures}
      choices={mode !== 'simple'}
      demo={Object.keys(demo ?? {}).length > 0}
    />
  );
  const rect = dragged ? props.frame.current?.getBoundingClientRect() : undefined;
  const dropZone =
    dragged &&
    rect &&
    createPortal(
      <div
        className="sh-drop"
        data-testid="shader-drop"
        style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
        onDragOver={e => {
          if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={e => void onDrop(e, rect)}
      >
        <span>{t('dropHere')}</span>
      </div>,
      document.body
    );

  if (retro)
    return (
      <div className="sh-studio sh-retro" data-testid="shader-studio" data-mode={mode}>
        <aside className="rw-pane sh-scroll" aria-label={t('mineShaders')}>
          {catalog}
        </aside>
        {selected ? <ShaderEditor key={studio.path} studio={studio} busy={busy} /> : <section className="rs-editor" />}
        <aside className="rw-pane sh-scroll" aria-label={t('params')}>
          {props.children}
          {messages}
          {wearBox}
          {paramBox}
          {sample}
          {item && <ShaderCost item={item} studio={studio} detailed />}
          {item && <ShaderTargets item={item} />}
        </aside>
        {dropZone}
      </div>
    );

  const title = (effect && say(effect.name)) || item?.name || studio.path.split('/').pop();
  return (
    <div
      className={'sh-studio dock-body' + (wide && selected ? ' sh-wide' : '')}
      data-testid="shader-studio"
      data-mode={mode}
    >
      <div className="scroll-pane sh-scroll">
        {messages}
        {!selected ? (
          catalog
        ) : (
          <>
            <header className="sh-title">
              <button type="button" onClick={() => studio.select('')} data-testid="shader-back" aria-label={t('back')}>
                ←
              </button>
              <strong>{title}</strong>
              {mode === 'pro' && (
                <button type="button" aria-pressed={wide} data-testid="shader-widen" onClick={() => setWide(!wide)}>
                  {t(wide ? 'narrow' : 'widen')}
                </button>
              )}
            </header>
            {mode === 'pro' && <ShaderEditor key={studio.path} studio={studio} busy={busy} />}
            {!item ? (
              <p className="sh-quiet">{t('loading')}</p>
            ) : (
              <div className="sh-side">
                {mode === 'simple' && effect && <p className="sh-quiet">{say(effect.about)}</p>}
                {mode === 'simple' && hasErrors(studio.problems) && (
                  <p className="sh-error" data-testid="shader-simple-problem">
                    {t('oneSimple')}{' '}
                    <button
                      type="button"
                      data-testid="shader-repair"
                      disabled={busy}
                      onClick={() => studio.ask(repairBrief(studio.path, studio.problems))}
                    >
                      {t('repair')}
                    </button>
                  </p>
                )}
                {sample}
                {wearBox}
                {paramBox}
                <ShaderCost item={item} studio={studio} detailed={mode === 'pro'} />
                {mode === 'pro' ? (
                  <ShaderTargets item={item} />
                ) : (
                  item.targets && everywhere(item) && <p className="sh-ok">✓ {t('everywhere')}</p>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {dropZone}
    </div>
  );
}
