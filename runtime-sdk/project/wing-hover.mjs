// SPDX-License-Identifier: Apache-2.0
// The hover and the wheel of a computer's mouse over what a game shows: what createBrowserHoverInput is in a page, with
// the events of the player's surface in place of those of a canvas. A phone has neither.
import {EgretError} from '@egret/engine';
import {createHoverInput} from '@egret/engine/input/hover';

const UNITS = ['pixel', 'line', 'page'];

/** Makes the input that the options of `createBrowserHoverInput` ask for, over `surface`. `report` is told what `onError` is not. */
export function surfaceHoverInput(options, surface, report) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new EgretError('HOVER_INPUT_OPTIONS_INVALID');
  // The surface has the size of the stage, whatever that is now, and there is no page around it to scroll.
  const {canvas, size, wheelPage, onError = report, ...configuration} = options;
  if (typeof onError !== 'function') throw new EgretError('HOVER_INPUT_OPTIONS_INVALID');
  const input = createHoverInput(configuration), removers = [];
  let latest = 0, told = false;
  const time = ({timeStamp}) => latest = Math.max(latest, Number.isFinite(timeStamp) ? timeStamp : 0);
  /** A refused sample is told once, until one is taken again. One that ended the input ends this as well. */
  function guarded(action) {
    try {
      const result = action();
      told = false;
      return result;
    } catch (cause) {
      if (input.state === 'closed') close();
      if (!told || input.state === 'closed') onError(cause);
      told = true;
      return undefined;
    }
  }
  function listen(type, action) {
    const listener = event => { if (input.state === 'active') guarded(() => action(event)); };
    surface.addEventListener(type, listener);
    removers.push(() => surface.removeEventListener(type, listener));
  }
  function close() { for (const remove of removers.splice(0)) remove(); }
  const isOver = ({clientX, clientY}) => clientX >= 0 && clientY >= 0 && clientX < surface.clientWidth && clientY < surface.clientHeight;
  const canHover = ({pointerType}) => pointerType === 'mouse' || pointerType === 'pen';
  function hover(event) {
    if (!canHover(event)) return;
    const {pointerId, pointerType, clientX, clientY, buttons} = event;
    // A pressed pointer belongs to the contact that began with the press.
    if (buttons !== 0) input.leave(pointerId, 'contact');
    else if (!isOver(event)) input.leave(pointerId, 'outside');
    else input.sample({pointerId, pointerType, globalX:clientX, globalY:clientY, timestamp:time(event)});
  }
  const leave = reason => event => { if (canHover(event)) input.leave(event.pointerId, reason); };
  listen('pointermove', hover);
  listen('pointerup', hover);
  listen('pointerdown', leave('contact'));
  listen('pointerleave', leave('outside'));
  listen('pointercancel', leave('pointercancel'));
  listen('blur', () => input.leaveAll('blur'));
  listen('resize', () => input.setViewportRevision(input.viewportRevision + 1));
  listen('wheel', event => {
    if (!isOver(event)) return;
    const {clientX, clientY, deltaX, deltaY, deltaZ, deltaMode, ctrlKey} = event;
    if (input.wheel({globalX:clientX, globalY:clientY, deltaX, deltaY, deltaZ, unit:UNITS[deltaMode], timestamp:time(event),
      zoom:ctrlKey === true})) event.preventDefault();
  });
  input.onClose(close);
  return input;
}
