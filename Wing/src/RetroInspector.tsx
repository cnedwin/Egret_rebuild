// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import {
  popupTargets,
  type Box,
  type Override,
  type Size,
  type Widget,
  type Frame,
  type SourceLink
} from './retro-layout';
import type { LayerFlag } from './RetroLayers';
import { RetroAssistant } from './RetroAssistant';
import { Icon } from './RetroIcon';

const anchors = {
  free: '自由定位',
  center: '居中',
  'top-left-safe': '左上安全区',
  'top-center-safe': '顶部居中',
  'top-right-capsule-safe': '右上避让胶囊',
  'left-center-safe': '左侧居中',
  'right-center-safe': '右侧居中',
  'bottom-center-safe': '底部居中',
  'bottom-left-safe': '左下安全区',
  'bottom-right-safe': '右下安全区'
};
const actions = {
  none: '无动作',
  'open-popup': '打开弹窗',
  'goto-scene': '切换场景',
  'emit-event': '发送 UI 事件',
  'close-popup': '关闭弹窗',
  'claim-popup': '示例 · 领取 88 星币',
  'rewarded-ad': '示例 · 激励广告',
  'buff-burst': '示例 · 增益特效'
};
type Patch = Partial<Widget> & Override;

function Numeric({
  id,
  title,
  value,
  update,
  min = -99999,
  max = 99999,
  step = 1
}: {
  id: string;
  title: string;
  value: number;
  update: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [text, set] = useState<string | null>(null);
  return (
    <label>
      {title}
      <input
        data-testid={'retro-' + id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={text ?? Number(value.toFixed(2))}
        onChange={e => {
          set(e.target.value);
          const n = e.target.valueAsNumber;
          if (Number.isFinite(n) && n >= min && n <= max) update(n);
        }}
        onBlur={() => set(null)}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function Inspector({
  title,
  item,
  box,
  size,
  patch,
  locked,
  editable,
  changed,
  restore,
  duplicate,
  remove,
  reorder,
  frame,
  widgets,
  align,
  link,
  onOpenSource,
  mask,
  unlock,
  group,
  groups,
  assignGroup,
  copyStyle,
  pasteStyle,
  reuse,
  context
}: {
  frame: Frame | null;
  widgets: Widget[];
  align: (edge: string) => void;
  link?: SourceLink;
  onOpenSource: (path: string, line: number, code?: string) => void;
  mask?: LayerFlag;
  unlock: () => void;
  group: string;
  groups: string[];
  assignGroup: (group: string) => void;
  copyStyle: () => void;
  pasteStyle?: () => void;
  reuse: () => void;
  context?: { style: string; tree: string; picture: () => Promise<string> };
  title?: string;
  item?: Widget;
  box?: Box;
  size: Size;
  patch: (next: Patch) => void;
  locked: boolean;
  editable: boolean;
  changed: boolean;
  restore: () => void;
  duplicate: () => void;
  remove: () => void;
  reorder: (delta: number) => void;
}) {
  if (!item && !box)
    return (
      <div className="rw-intro">
        <h3>
          <Icon name="cursor" />
          属性
        </h3>
        <p>在舞台上点选文字或按钮，也可以从组件库拖入新的控件。</p>
        <h4>快捷操作</h4>
        <div>
          微调位置 <kbd>↑ ↓ ← →</kbd>
        </div>
        <div>
          移动十像素 <kbd>Shift + 方向键</kbd>
        </div>
        <div>
          复制控件 <kbd>⌘ / Ctrl + D</kbd>
        </div>
        <div>
          保存布局 <kbd>⌘ / Ctrl + S</kbd>
        </div>
      </div>
    );
  const props = box?.props;
  const targets = popupTargets(widgets, item?.sceneId);
  const scenes = frame?.scenes ?? [];
  const defaultScene = scenes.find(s => s.id !== frame?.currentScene)?.id ?? scenes[0]?.id;
  const dataKeys = item?.dataSource ? (frame?.dataKeys?.[item.dataSource] ?? []) : [];
  const kind = item?.kind ?? box?.kind;
  const popup = kind === 'popup-panel';
  const supportsText = !!item || typeof props?.text === 'string';
  const skin = popup || kind === 'scale9-btn';
  const supportsFill = !!item && kind !== 'label';
  const selection = {
    kind,
    text: item?.text ?? props?.text,
    color: item?.color ?? props?.color,
    backgroundColor: item?.backgroundColor,
    width: item?.width,
    height: item?.height,
    fontSize: item?.fontSize ?? props?.fontSize,
    bodyText: item?.bodyText,
    buttonText: item?.buttonText,
    accentColor: item?.accentColor,
    radius: item?.radius,
    editable: [
      'color',
      'fontSize',
      'text',
      ...(supportsFill ? ['backgroundColor'] : []),
      ...(skin ? ['accentColor', 'radius'] : []),
      ...(popup ? ['bodyText', 'buttonText'] : [])
    ]
  };
  const x = item?.anchor === 'free' ? item.x : (props?.x ?? item?.x);
  const y = item?.anchor === 'free' ? item.y : (props?.y ?? item?.y);
  return (
    <div className="rw-properties">
      <h3>
        <Icon name={kind ?? 'cursor'} />
        {title}
      </h3>
      <code>{item?.id ?? box?.id}</code>
      {link && (
        <button
          type="button"
          className="rw-open-source"
          data-testid="retro-open-source"
          disabled={locked}
          title={link.path + ' · ' + link.line}
          onClick={() => onOpenSource(link.path, link.line, link.code)}
        >
          <Icon name="source" size={14} />
          {link.code ? '插入事件监听…' : '前往源码'} · {link.path.split('/').pop()}:{link.line}
        </button>
      )}
      {(mask?.locked || mask?.hidden) && (
        <button type="button" className="rw-open-source" onClick={unlock}>
          显示并解锁此图层
        </button>
      )}
      {!editable ? (
        <>
          <p>
            {box?.dynamic
              ? '游戏运行中接管了这段文字。还原会移除已保存的场景覆盖，保留游戏中的实时数值。'
              : '这是游戏动态生成或变换的节点。请在源代码中编辑。'}
          </p>
          {changed && (
            <button type="button" className="rw-open-source" disabled={locked} onClick={restore}>
              还原场景设置
            </button>
          )}
        </>
      ) : (
        <fieldset disabled={locked}>
          {supportsText && (
            <RetroAssistant kind="widget" context={context} selection={selection} onApply={patch} disabled={locked} />
          )}
          <label>
            分组
            <input
              aria-label="图层分组"
              placeholder="本次编辑 · 可新建"
              maxLength={28}
              list="retro-groups"
              value={group}
              onChange={e => assignGroup(e.target.value)}
            />
          </label>
          <datalist id="retro-groups">
            {groups.map(name => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <h4>位置与尺寸</h4>
          <div className="rw-align">
            {[
              ['left', '左'],
              ['middle-x', '水平居中'],
              ['right', '右'],
              ['top', '上'],
              ['middle-y', '垂直居中'],
              ['bottom', '下']
            ].map(([edge, label]) => (
              <button
                type="button"
                key={edge}
                disabled={!box}
                title={label + '对齐画布'}
                data-testid={'retro-align-' + edge}
                onClick={() => align(edge)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="rw-pair">
            <Numeric title="X" id="x" value={x ?? size.width / 2} update={x => patch({ x, y })} />
            <Numeric title="Y" id="y" value={y ?? size.height / 2} update={y => patch({ x, y })} />
            {item ? (
              <>
                <Numeric
                  title="宽"
                  id="width"
                  value={item.width ?? 144}
                  min={popup ? 180 : 16}
                  max={size.width}
                  update={width => patch({ width })}
                />
                <Numeric
                  title="高"
                  id="height"
                  value={item.height ?? 44}
                  min={popup ? 128 : 12}
                  max={size.height}
                  update={height => patch({ height })}
                />
              </>
            ) : (
              <>
                <Numeric
                  title="缩放 X"
                  id="scaleX"
                  value={props?.scaleX ?? 1}
                  step={0.05}
                  min={0.01}
                  update={scaleX => patch({ scaleX })}
                />
                <Numeric
                  title="缩放 Y"
                  id="scaleY"
                  value={props?.scaleY ?? 1}
                  step={0.05}
                  min={0.01}
                  update={scaleY => patch({ scaleY })}
                />
              </>
            )}
          </div>
          {item && (
            <label>
              停靠
              <select
                aria-label="停靠"
                value={item.anchor ?? 'free'}
                onChange={e => patch(e.target.value === 'free' ? { x, y, anchor: 'free' } : { anchor: e.target.value })}
              >
                {Object.entries(anchors).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {item && (
            <Numeric
              title="整体缩放"
              id="scale"
              value={item.scale ?? 1}
              min={0.05}
              max={8}
              step={0.05}
              update={scale => patch({ scale })}
            />
          )}
          {supportsText && (
            <>
              <h4>外观</h4>
              <div className="rw-row">
                <button type="button" onClick={copyStyle}>
                  复制样式
                </button>
                <button type="button" disabled={!pasteStyle} onClick={pasteStyle}>
                  粘贴样式
                </button>
              </div>
              {skin && (
                <div className="rw-row">
                  {[
                    ['青瓷', '#103249', '#a0f0dc', '#ecfcfc', 12],
                    ['朱砂', '#651f2c', '#ffd68f', '#fff6df', 3],
                    ['星夜', '#2e2053', '#caafff', '#fffaff', 22]
                  ].map(([title, backgroundColor, accentColor, color, radius]) => (
                    <button
                      type="button"
                      key={title}
                      style={{
                        backgroundColor: String(backgroundColor),
                        color: String(color),
                        borderColor: String(accentColor)
                      }}
                      onClick={() =>
                        patch({
                          backgroundColor: String(backgroundColor),
                          accentColor: String(accentColor),
                          color: String(color),
                          radius: Number(radius)
                        })
                      }
                    >
                      {title}
                    </button>
                  ))}
                </div>
              )}
              <label>
                {popup ? '标题' : '文字'}
                <input
                  data-testid="retro-text"
                  maxLength={120}
                  value={selection.text ?? ''}
                  onChange={e => patch({ text: e.target.value })}
                />
              </label>
              {popup && (
                <>
                  <label>
                    正文
                    <textarea
                      data-testid="retro-popup-body"
                      rows={2}
                      maxLength={220}
                      value={item?.bodyText ?? ''}
                      onChange={e => patch({ bodyText: e.target.value })}
                    />
                  </label>
                  <label>
                    按钮
                    <input
                      data-testid="retro-popup-button"
                      maxLength={40}
                      value={item?.buttonText ?? ''}
                      onChange={e => patch({ buttonText: e.target.value })}
                    />
                  </label>
                </>
              )}
              <Numeric
                title="字号"
                id="fontSize"
                value={selection.fontSize ?? 18}
                min={1}
                max={256}
                update={fontSize => patch({ fontSize })}
              />
              {skin && (
                <Numeric
                  title="圆角"
                  id="radius"
                  value={item?.radius ?? (popup ? 12 : 10)}
                  min={0}
                  max={64}
                  update={radius => patch({ radius })}
                />
              )}
              {(['color', 'backgroundColor', 'accentColor'] as const).map(field =>
                field === 'color' || (field === 'backgroundColor' ? supportsFill : skin) ? (
                  <label key={field}>
                    {field === 'color' ? '字色' : field === 'accentColor' ? '强调' : '底色'}
                    <input
                      type="color"
                      data-testid={'retro-' + field}
                      value={
                        selection[field] ??
                        (field === 'color' ? '#ffffff' : field === 'accentColor' ? '#65dcd1' : '#16314a')
                      }
                      onChange={e => patch({ [field]: e.target.value })}
                    />
                    <small>{selection[field] ?? '默认'}</small>
                  </label>
                ) : null
              )}
            </>
          )}
          {item ? (
            <>
              {kind === 'scale9-btn' && (
                <label>
                  角标
                  <input maxLength={20} value={item.badge ?? ''} onChange={e => patch({ badge: e.target.value })} />
                </label>
              )}
              <h4>数据绑定</h4>
              <label>
                来源
                <select
                  data-testid="retro-data-source"
                  value={item.dataSource ?? ''}
                  onChange={e =>
                    patch({ dataSource: (e.target.value || undefined) as Widget['dataSource'], dataKey: undefined })
                  }
                >
                  <option value="">固定文字</option>
                  <option value="state">游戏状态 · state</option>
                  <option value="save">存档 · save</option>
                  <option value="tuning">调参 · tune</option>
                </select>
              </label>
              {item.dataSource && (
                <>
                  <label>
                    键名
                    <input
                      data-testid="retro-data-key"
                      value={item.dataKey ?? ''}
                      placeholder="选择或填入键名"
                      maxLength={100}
                      list="retro-data-keys"
                      onChange={e => patch({ dataKey: e.target.value })}
                    />
                  </label>
                  <datalist id="retro-data-keys">
                    {dataKeys.map(k => (
                      <option value={k} key={k} />
                    ))}
                  </datalist>
                  <small>可在文字中放入 {'{value}'} 指定数值位置。未就绪时显示「—」。</small>
                </>
              )}
              {kind !== 'panel' && kind !== 'label' && (
                <>
                  <h4>交互</h4>
                  <label>
                    点击
                    <select
                      data-testid="retro-action"
                      value={item.action || 'none'}
                      onChange={e => {
                        const action = e.target.value;
                        patch({
                          action,
                          popupId: action === 'open-popup' ? targets[0]?.id : undefined,
                          sceneTarget: action === 'goto-scene' ? defaultScene : undefined,
                          eventName: action === 'emit-event' ? 'tap_' + item.id : undefined
                        });
                      }}
                    >
                      {Object.entries(actions)
                        .filter(([id]) => (popup ? id !== 'open-popup' : id !== 'close-popup'))
                        .map(([id, label]) => (
                          <option key={id} value={id} disabled={id === 'goto-scene' && !scenes.length}>
                            {label}
                          </option>
                        ))}
                    </select>
                  </label>
                  {item.action === 'open-popup' && (
                    <label>
                      目标
                      <select
                        data-testid="retro-popup-id"
                        value={item.popupId ?? ''}
                        onChange={e => patch({ popupId: e.target.value || undefined })}
                      >
                        <option value="">{targets.length ? '首个弹窗（自动）' : '请先添加弹窗'}</option>
                        {targets.map(target => (
                          <option key={target.id} value={target.id}>
                            {target.text || '弹窗'} · {target.id.slice(-5)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {item.action === 'goto-scene' && (
                    <label>
                      目标
                      <select
                        data-testid="retro-scene-target"
                        value={item.sceneTarget ?? ''}
                        onChange={e => patch({ sceneTarget: e.target.value })}
                      >
                        {scenes.map(target => (
                          <option key={target.id} value={target.id}>
                            {target.label || target.id}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {item.action === 'emit-event' && (
                    <>
                      <label>
                        事件名
                        <input
                          data-testid="retro-event-name"
                          value={item.eventName ?? ''}
                          maxLength={100}
                          onChange={e => patch({ eventName: e.target.value })}
                        />
                      </label>
                      <small>保存后可在上方跳转到 TypeScript，通过 wing.onUiEvent 接收。</small>
                    </>
                  )}
                  {popup && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!!item.initialHidden}
                        data-testid="retro-hidden"
                        onChange={e => patch({ initialHidden: e.target.checked })}
                      />
                      运行时默认隐藏
                    </label>
                  )}
                </>
              )}
              <div className="rw-row">
                <button onClick={() => reorder(1)}>上移一层</button>
                <button onClick={() => reorder(-1)}>下移一层</button>
              </div>
              <div className="rw-row">
                <button onClick={duplicate}>复制</button>
                <button onClick={reuse} title="保留本次编辑中的组件，可切换场景后再次添加">
                  存为组件
                </button>
                <button onClick={remove}>删除</button>
              </div>
            </>
          ) : (
            <button disabled={!changed} onClick={restore}>
              还原场景设置
            </button>
          )}
        </fieldset>
      )}
    </div>
  );
}
