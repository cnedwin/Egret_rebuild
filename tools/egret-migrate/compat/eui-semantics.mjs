// SPDX-License-Identifier: Apache-2.0
// Live DOM accessibility & AI-Agent semantic projection for migrated EUI scenes.
// Projects interactive EUI controls (Button, CheckBox, RadioButton, Slider, ProgressBar, TextInput, Label)
// into a transparent ARIA overlay aligned with the canvas so screen readers and browser agents can inspect and act by role/label.

export function installEuiSemanticsOverlay({ doc, canvas, stage, eui, TouchEvent, scope }) {
  if (!doc?.createElement || !canvas?.parentElement || !eui) return undefined;

  const host = doc.createElement('div');
  host.setAttribute('data-egret-migrate-semantics', 'true');
  host.setAttribute('role', 'region');
  host.setAttribute('aria-label', 'Egret Game Interface');
  Object.assign(host.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: '0px',
    height: '0px',
    pointerEvents: 'none',
    overflow: 'hidden',
    zIndex: '1'
  });
  canvas.parentElement.appendChild(host);

  const elementsByNode = new Map();

  function classifyNode(node) {
    if (!node || node.isDisposed || !node.visible || node.alpha <= 0) return null;
    if (eui.CheckBox && node instanceof eui.CheckBox) {
      return {
        tag: 'button',
        role: 'checkbox',
        label: node.label || node.name || 'checkbox',
        checked: Boolean(node.selected),
        disabled: !node.enabled,
        interactive: true
      };
    }
    if (eui.RadioButton && node instanceof eui.RadioButton) {
      return {
        tag: 'button',
        role: 'radio',
        label: node.label || String(node.value ?? '') || node.name || 'radio',
        checked: Boolean(node.selected),
        disabled: !node.enabled,
        interactive: true
      };
    }
    if (eui.ToggleButton && node instanceof eui.ToggleButton) {
      return {
        tag: 'button',
        role: 'switch',
        label: node.label || node.name || 'toggle',
        checked: Boolean(node.selected),
        disabled: !node.enabled,
        interactive: true
      };
    }
    if (eui.Button && node instanceof eui.Button) {
      return {
        tag: 'button',
        role: 'button',
        label: node.label || node.name || 'button',
        disabled: !node.enabled,
        interactive: true
      };
    }
    if (eui.SliderBase && node instanceof eui.SliderBase) {
      return {
        tag: 'div',
        role: 'slider',
        label: node.name || 'slider',
        valueNow: node.value,
        valueMin: node.minimum,
        valueMax: node.maximum,
        disabled: !node.enabled,
        interactive: false
      };
    }
    if (eui.ProgressBar && node instanceof eui.ProgressBar) {
      return {
        tag: 'div',
        role: 'progressbar',
        label: node.name || 'progress',
        valueNow: node.value,
        valueMin: node.minimum,
        valueMax: node.maximum,
        interactive: false
      };
    }
    if ((eui.TextInput && node instanceof eui.TextInput) || (eui.EditableText && node instanceof eui.EditableText)) {
      return {
        tag: 'div',
        role: 'textbox',
        label: node.prompt || node.name || 'input',
        valueText: node.displayAsPassword ? '' : node.text || '',
        interactive: true
      };
    }
    if (eui.Panel && node instanceof eui.Panel && node.title) {
      return {
        tag: 'div',
        role: 'dialog',
        label: node.title,
        interactive: false
      };
    }
    return null;
  }

  function syncTree() {
    if (scope.signal.aborted || stage.isDisposed) return;
    const rect = canvas.getBoundingClientRect?.() ?? {
      left: 0,
      top: 0,
      width: stage.stageWidth,
      height: stage.stageHeight
    };
    const scaleX = stage.stageWidth > 0 ? rect.width / stage.stageWidth : 1;
    const scaleY = stage.stageHeight > 0 ? rect.height / stage.stageHeight : 1;
    host.style.left = `${rect.left}px`;
    host.style.top = `${rect.top}px`;
    host.style.width = `${rect.width}px`;
    host.style.height = `${rect.height}px`;

    const seen = new Set();
    const stack = [stage];
    while (stack.length) {
      const node = stack.pop();
      if (!node || node.isDisposed || !node.visible || node.alpha <= 0) continue;
      const spec = classifyNode(node);
      if (spec) {
        seen.add(node);
        let el = elementsByNode.get(node);
        if (!el || el.tagName.toLowerCase() !== spec.tag) {
          el?.remove();
          el = doc.createElement(spec.tag);
          Object.assign(el.style, {
            position: 'absolute',
            background: 'transparent',
            border: '0',
            padding: '0',
            margin: '0',
            color: 'transparent',
            pointerEvents: 'none'
          });
          if (spec.interactive) {
            el.addEventListener('click', ev => {
              ev.preventDefault();
              if (node.isDisposed || !node.visible || node.enabled === false) return;
              if (typeof node.setFocus === 'function') {
                node.setFocus();
                return;
              }
              const center = node.localToGlobal((node.width || 0) / 2, (node.height || 0) / 2);
              TouchEvent.dispatchTouchEvent(node, TouchEvent.TOUCH_TAP, true, false, center.x, center.y, 1, false);
            });
          }
          elementsByNode.set(node, el);
          host.appendChild(el);
        }
        el.setAttribute('role', spec.role);
        el.setAttribute('aria-label', spec.label);
        if (spec.checked !== undefined) el.setAttribute('aria-checked', String(spec.checked));
        if (spec.disabled !== undefined) {
          if (spec.disabled) el.setAttribute('aria-disabled', 'true');
          else el.removeAttribute('aria-disabled');
        }
        if (spec.valueNow !== undefined) {
          el.setAttribute('aria-valuenow', String(spec.valueNow));
          el.setAttribute('aria-valuemin', String(spec.valueMin));
          el.setAttribute('aria-valuemax', String(spec.valueMax));
        }
        if (spec.valueText !== undefined) el.setAttribute('data-value', spec.valueText);
        const tl = node.localToGlobal(0, 0);
        const br = node.localToGlobal(node.width || 1, node.height || 1);
        const x = Math.min(tl.x, br.x) * scaleX;
        const y = Math.min(tl.y, br.y) * scaleY;
        const w = Math.max(1, Math.abs(br.x - tl.x) * scaleX);
        const h = Math.max(1, Math.abs(br.y - tl.y) * scaleY);
        el.style.left = `${Math.round(x)}px`;
        el.style.top = `${Math.round(y)}px`;
        el.style.width = `${Math.round(w)}px`;
        el.style.height = `${Math.round(h)}px`;
      }
      if (typeof node.numChildren === 'number') {
        for (let i = node.numChildren - 1; i >= 0; i--) stack.push(node.getChildAt(i));
      }
    }
    for (const [node, el] of [...elementsByNode.entries()]) {
      if (!seen.has(node)) {
        el.remove();
        elementsByNode.delete(node);
      }
    }
  }

  function dispose() {
    for (const el of elementsByNode.values()) el.remove();
    elementsByNode.clear();
    host.remove();
  }
  scope.signal.addEventListener('abort', dispose, { once: true });
  return { sync: syncTree, dispose, element: host };
}
