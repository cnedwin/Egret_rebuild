import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingSlotOptions } from '@egret/wing/runtime';

/** Wing indexes literal slot names and the declared prefix of a family.
 * An additional creator-defined slot may also supply an image directly. */
export function mountArt(game:PlayGame, wing:WingContext, id:string, options:WingSlotOptions):Sprite {
  switch (id) {
    case 'reef': return wing.slot2d('reef',options);
    case 'socket-prism': return wing.slot2d('socket-prism',options);
    case 'light-source': return wing.slot2d('light-source',options);
    case 'crystal': return wing.slot2d('crystal',options);
    case 'stone': return wing.slot2d('stone',options);
    case 'prism': return wing.slot2d('prism',options);
    case 'mirror': return wing.slot2d('mirror',options);
    case 'filter': return wing.slot2d('filter',options);
    case 'portal': return wing.slot2d('portal',options);
    case 'shell-single': return wing.slot2d('shell-single',options);
    case 'shell-double': return wing.slot2d('shell-double',options);
    case 'mark-red': return wing.slot2d('mark-red',options);
    case 'mark-green': return wing.slot2d('mark-green',options);
    case 'mark-blue': return wing.slot2d('mark-blue',options);
    case 'album-frame': return wing.slot2d('album-frame',options);
    case 'ui-star': return wing.slot2d('ui-star',options);
    case 'ui-lock': return wing.slot2d('ui-lock',options);
    case 'ui-hint': return wing.slot2d('ui-hint',options);
    case 'ui-move': return wing.slot2d('ui-move',options);
    case 'ui-reset': return wing.slot2d('ui-reset',options);
    case 'ui-undo': return wing.slot2d('ui-undo',options);
    case 'ui-map': return wing.slot2d('ui-map',options);
    case 'kit-tray': return wing.slot2d('kit-tray',options);
    case 'harbor-night': return wing.slot2d('harbor-night',options);
    case 'sail-dock': return wing.slot2d('sail-dock',options);
    case 'salt-garden': return wing.slot2d('salt-garden',options);
    case 'tide-station': return wing.slot2d('tide-station',options);
  }
  if (id.startsWith('plate-')) return wing.slot2d('plate-' + id.slice(6),options);

  const url=wing.slots[id];
  if (!url) throw new Error('图像槽位未配置：'+id);
  const frame=game.sprite(undefined,options.layer);
  frame.x=options.x ?? 0;
  frame.y=options.y ?? 0;
  wing.tag(frame,{id:options.id ?? id,role:options.role});
  const ready=game.image(url,{width:options.width,height:options.height,layer:frame}).then(
    ()=>{},
    ()=>{if (!frame.isDisposed) options.fallbackDraw?.(frame.graphics);}
  );
  pendingImages.set(frame,ready);
  return frame;
}

const pendingImages=new WeakMap<Sprite,Promise<void>>();
export function pendingImage(frame:Sprite) {
  return pendingImages.get(frame);
}
