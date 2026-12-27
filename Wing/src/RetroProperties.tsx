// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { canParent, widgetName, type Box, type DisplayStatus, type Widget } from './retro-layout';

type Properties = { item: Widget; patch: (next: Partial<Widget>) => void; box?: Box };

export function Numeric({
  id,
  title,
  value,
  update,
  min = -99999,
  max = 99999,
  step = 1,
  integer = false
}: {
  id: string;
  title: string;
  value: number;
  update: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
}) {
  const [text, set] = useState<string | null>(null);
  const valid = (n: number) => Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n));
  return (
    <label>
      {title}
      <input
        data-testid={'retro-' + id}
        type="number"
        min={min}
        max={max}
        step={step}
        title={min + ' ～ ' + max + (integer ? '（整数）' : '')}
        aria-invalid={text !== null && (!text || !valid(Number(text)))}
        value={text ?? (Number.isFinite(value) ? Number(value.toFixed(2)) : '')}
        onChange={e => {
          set(e.target.value);
          const n = e.target.valueAsNumber;
          if (valid(n)) update(n);
        }}
        onBlur={() => set(null)}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function ColorField({
  id,
  title,
  value,
  fallback,
  update
}: {
  id: string;
  title: string;
  value?: string;
  fallback: string;
  update: (color: string) => void;
}) {
  return (
    <label>
      {title}
      <input
        aria-label={title}
        type="color"
        data-testid={'retro-' + id}
        value={value ?? fallback}
        onChange={e => update(e.target.value)}
      />
      <small>{value ?? '默认'}</small>
    </label>
  );
}

export function ParentField({ item, widgets, patch }: Properties & { widgets: Widget[] }) {
  const parents = widgets.filter(parent => canParent(widgets, item, parent));
  return (
    <>
      <label>
        父容器
        <select
          aria-label="父容器"
          data-testid="retro-parentId"
          value={item.parentId ?? ''}
          onChange={e => patch({ parentId: e.target.value || undefined })}
        >
          <option value="">根层</option>
          {item.parentId && !parents.some(parent => parent.id === item.parentId) && (
            <option disabled value={item.parentId}>
              父容器不可用
            </option>
          )}
          {parents.map(parent => (
            <option key={parent.id} value={parent.id}>
              {parent.text || widgetName(parent.kind)} · {parent.id}
            </option>
          ))}
        </select>
      </label>
      {item.parentId && <small>X、Y 从父容器中心算起。分组沿用根层控件的设置。</small>}
    </>
  );
}

export function ScrollProperties({ item, patch, box }: Properties) {
  const list = item.kind === 'list';
  const items = Array.isArray(item.items) ? item.items : [];
  const [error, fail] = useState('');
  const { scrollY, maxScrollY, selectedIndex } = box?.props ?? {};
  return (
    <>
      <h4>{list ? '列表内容' : '滚动区域'}</h4>
      {list ? (
        <>
          <label className="rw-list-items">
            每行一项 · {items.length} / 200
            <textarea
              aria-label="列表内容"
              data-testid="retro-items"
              rows={4}
              value={items.join('\n')}
              onChange={e => {
                const lines = e.target.value ? e.target.value.split('\n', 201) : [];
                if (lines.length > 200 || lines.some(line => line.length > 120)) {
                  fail('本次输入未采用。最多 200 行，每行最多 120 个字符。');
                  return;
                }
                fail('');
                patch({ items: lines });
              }}
            />
          </label>
          {error && (
            <small className="rw-input-error" role="alert">
              {error}
            </small>
          )}
          <Numeric
            title="行高"
            id="rowHeight"
            value={item.rowHeight ?? 36}
            min={12}
            max={256}
            update={rowHeight => patch({ rowHeight })}
          />
        </>
      ) : (
        <Numeric
          title="内容高度"
          id="contentHeight"
          value={item.contentHeight ?? item.height}
          min={1}
          max={100000}
          update={contentHeight => patch({ contentHeight })}
        />
      )}
      <Numeric
        title="初始滚动 Y"
        id="scrollY"
        value={item.scrollY ?? 0}
        min={0}
        max={100000}
        update={scrollY => patch({ scrollY })}
      />
      {scrollY != null && maxScrollY != null && (
        <small data-testid="retro-scroll-status">
          当前偏移 {scrollY} / {maxScrollY}
          {list &&
            selectedIndex != null &&
            (selectedIndex < 0 ? ' · 未选中' : ' · 选中第 ' + (selectedIndex + 1) + ' 行')}
        </small>
      )}
    </>
  );
}

export function TextEffects({ item, patch }: Properties) {
  return (
    <>
      <h4>文字描边与阴影</h4>
      <Numeric
        title="描边宽度"
        id="strokeWidth"
        value={item.strokeWidth ?? 0}
        min={0}
        max={16}
        update={strokeWidth => patch({ strokeWidth })}
      />
      <ColorField
        title="描边色"
        id="strokeColor"
        value={item.strokeColor}
        fallback="#000000"
        update={strokeColor => patch({ strokeColor })}
      />
      <Numeric
        title="阴影模糊"
        id="shadowBlur"
        value={item.shadowBlur ?? 0}
        min={0}
        max={64}
        update={shadowBlur => patch({ shadowBlur })}
      />
      <div className="rw-pair rw-shadow">
        <Numeric
          title="偏移 X"
          id="shadowX"
          value={item.shadowX ?? 0}
          min={-128}
          max={128}
          update={shadowX => patch({ shadowX })}
        />
        <Numeric
          title="偏移 Y"
          id="shadowY"
          value={item.shadowY ?? 0}
          min={-128}
          max={128}
          update={shadowY => patch({ shadowY })}
        />
      </div>
      <ColorField
        title="阴影色"
        id="shadowColor"
        value={item.shadowColor}
        fallback="#000000"
        update={shadowColor => patch({ shadowColor })}
      />
    </>
  );
}

const switches = {
  cacheAsBitmap: '位图缓存',
  pixelHit: '像素命中',
  observeDisplay: '监听显示事件',
  renderTexture: '渲染纹理'
};
const states: Record<string, string> = {
  off: '未开启',
  unsupported: '不支持',
  unavailable: '不可用',
  error: '失败',
  pending: '等待中',
  active: '已启用',
  ready: '已就绪',
  updating: '更新中',
  direct: '直接绘制',
  disposed: '已释放',
  fallback: '兼容排序'
};
const reasons: Record<string, string> = {
  'widget-only': '仅限自建控件',
  'display-module': '缺少显示模块',
  host: '当前宿主不支持',
  'button-only': '仅限静态按钮',
  pointer: '缺少指针支持',
  'authored-order': '按深度调整绘制顺序',
  budget: '超出资源预算',
  canvas: '画布不可用',
  'render-target': '渲染目标不可用',
  dependency: '裁剪、遮罩或复杂内容等会阻止缓存',
  nested: '内层控件已启用缓存',
  warming: '等待画面稳定',
  changed: '内容已变化，等待画面稳定',
  transform: '当前变换或透明度不适合缓存',
  subpixel: '未对齐设备像素',
  'pixel-ratio': '像素比发生变化',
  pressure: '缓存已回收',
  session: '图形设备状态已变化',
  unsupported: '宿主不支持缓存',
  unavailable: '缓存暂不可用',
  refresh: '等待刷新',
  detached: '已离开舞台',
  hit: '正在使用缓存',
  'missing-source': '缺少源图',
  'invalid-lease': '图片引用已失效',
  'mask-required': '需要命中图',
  'mask-size': '命中图尺寸不匹配',
  'stale-mask': '源图已变化，请重建命中图',
  HIT_TEST_PIXEL_UNAVAILABLE: '缺少可读像素或匹配的命中图',
  HIT_TEST_MASK_INVALID: '命中图无效',
  RENDER_TARGET_UNSUPPORTED: '当前宿主不支持离屏绘制',
  RENDER_TARGET_BOUNDS: '请检查控件尺寸与缩放',
  RENDER_TARGET_LIMIT: '渲染纹理单边不能超过 2048 像素',
  RENDER_TARGET_CANCELLED: '已取消绘制',
  RENDER_TARGET_PENDING: '上次绘制尚未结束',
  RENDER_TARGET_DISPOSED: '渲染目标已释放',
  RENDER_TARGET_STALE: '渲染纹理需要重绘',
  RENDER_TARGET_DEPENDENCY: '绘制依赖尚未就绪或无法离屏使用',
  RENDER_TARGET_SHADER_UNSUPPORTED: '当前材质不支持离屏绘制',
  RENDER_TARGET_FEEDBACK: '渲染纹理不能采样自身',
  WEBGL2_BACKPRESSURE: 'WebGL 2 绘制队列繁忙',
  WEBGPU_BACKPRESSURE: 'WebGPU 绘制队列繁忙'
};
const eventNames: Record<string, string> = {
  attached: '加入容器',
  detached: '移出容器',
  addedToStage: '进入舞台',
  removedFromStage: '离开舞台',
  disposed: '已释放'
};

function Status({ name, status }: { name: keyof typeof switches | 'zIndex'; status?: DisplayStatus }) {
  const details: string[] = [];
  const state = status?.state;
  const reason = status?.reason;
  let tooltip = reason;
  if (reason && reason !== 'display-module' && reason !== state)
    details.push(Object.hasOwn(reasons, reason) ? reasons[reason] : String(reason));
  if (name === 'cacheAsBitmap' && status) {
    if (status.hits != null) details.push('命中 ' + status.hits);
    if (status.rebuilds != null) details.push('重建 ' + status.rebuilds);
  }
  if (name === 'zIndex' && status) {
    if (status.value != null) details.push('深度 ' + status.value);
    if (status.index != null) details.push('索引 ' + status.index);
    if (status.sorts != null) details.push('排序 ' + status.sorts + ' 次');
    if (status.sortedChildren != null) details.push('累计排序 ' + status.sortedChildren + ' 项');
  }
  if (name === 'observeDisplay' && status) {
    if (status.count != null) details.push(status.count + ' 次');
    const events =
      Array.isArray(status.events) && status.events.length ? status.events.slice(-8) : status.last ? [status.last] : [];
    if (events.length) {
      tooltip = events.join(' → ');
      details.push(events.map(event => (Object.hasOwn(eventNames, event) ? eventNames[event] : event)).join(' → '));
    }
  }
  if (name === 'pixelHit' && status?.bytes != null) details.push(status.bytes + ' B');
  if (name === 'renderTexture' && status) {
    if (status.width && status.height) details.push(status.width + ' × ' + status.height);
    if (status.revision != null) details.push('版本 ' + status.revision);
  }
  // The stage is a game frame. Never resolve a project-supplied URL in the workbench.
  const picture = name === 'renderTexture' && status?.picture;
  return (
    <div id={'retro-status-' + name} data-testid={'retro-status-' + name} className="rw-display-status">
      <small data-state={state}>{state && Object.hasOwn(states, state) ? states[state] : '等待回报'}</small>
      {details.length > 0 && <small title={tooltip}>{details.join(' · ')}</small>}
      {typeof picture === 'string' &&
        picture.length <= 1024 * 1024 &&
        /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(picture) && (
          <img alt="渲染纹理预览" src={picture} />
        )}
    </div>
  );
}

export function DisplayProperties({ item, patch, box }: Properties) {
  const display = box?.display;
  const noModule = display?.cacheAsBitmap?.reason === 'display-module';
  const pixelButton = ['scale9-btn', 'hp-bar', 'currency-bar'].includes(item.kind) && !item.dataKey;
  return (
    <>
      <h4>显示与层级</h4>
      {(!display || noModule) && (
        <small data-testid="retro-display-fallback" className="rw-display-note">
          {noModule
            ? '当前引擎缺少显示模块（如 7.5）。深度按绘制顺序生效，其他选项仅保存预设。'
            : '等待舞台回报。缺少显示模块时（如 7.5），可保存预设。'}
        </small>
      )}
      {(Object.keys(switches) as (keyof typeof switches)[]).map(name => (
        <div className="rw-display-option" key={name}>
          <label>
            <input
              type="checkbox"
              data-testid={'retro-' + name}
              aria-describedby={'retro-status-' + name}
              checked={!!item[name]}
              disabled={name === 'pixelHit' && !pixelButton && !item.pixelHit}
              onChange={e => patch({ [name]: e.target.checked })}
            />
            {switches[name]}
          </label>
          <Status name={name} status={display?.[name]} />
          {name === 'pixelHit' && !pixelButton && <small>仅限固定文字的按钮、进度条和货币栏。</small>}
        </div>
      ))}
      <Numeric title="显示深度" id="zIndex" integer value={item.zIndex ?? 0} update={zIndex => patch({ zIndex })} />
      <Status name="zIndex" status={display?.zIndex} />
      <small>深度越大越靠前。上移和下移调整同一容器内相同深度的顺序。</small>
    </>
  );
}
