import type { Input } from '../state.ts';

export const AIM_TRIGGER = .84;
// The held trigger and the drawn button must share a hit area.
export const triggerArea={x:706,y:284,width:101,height:76};
type Axis = { x: number; y: number };
export const northOfferArea=(touch:boolean)=>touch?{x:143,y:247,width:249,height:76}:{x:151,y:179,width:250,height:76};
export function insideControl(p:Axis,b:{x:number;y:number;width:number;height:number}){
  return Math.abs(p.x-b.x)<=b.width/2 && Math.abs(p.y-b.y)<=b.height/2;
}

/** A press that starts on paper belongs to the interface until release, even if its button vanishes. */
export function worldMouse(blocked:(p:Axis)=>boolean){
  let point:Axis|undefined,changed=false,held=false,tap=false,consumed=false;
  function reset(){point=undefined;changed=held=tap=consumed=false;}
  function move(p:Axis){point=consumed||blocked(p)?undefined:p;changed=!!point;}
  return {reset,move,down(p:Axis){consumed=blocked(p);move(p);held=tap=!consumed;},
    up(){held=false;consumed=false;},leave(){point=undefined;changed=tap=held=false;},
    read(){const sample={point,changed,held,tap};changed=tap=false;return sample;}};
}
export interface AimMemory { source: 'walk' | 'stick' | 'mouse'; angle: number }
export interface ControlsFrame {
  movement: Axis; look: Axis; leftThumb?: Axis; rightThumb?: Axis;
  manualFire?: boolean;
  mouseAngle?: number; mouseChanged: boolean; trigger: boolean;
}

// 键盘、手柄和触控只产生意图，所有设备共用规则中的加速、射速与碰撞。
export function readControls(memory: AimMemory, frame: ControlsFrame): Input {
  const move = frame.leftThumb ?? frame.movement;
  const look = frame.rightThumb ?? frame.look;
  const command: Input = { moveX: move.x, moveZ: move.y, fire: frame.trigger || !!(frame.manualFire && frame.rightThumb && Math.hypot(look.x,look.y)>=AIM_TRIGGER) };
  if (Math.hypot(look.x, look.y) > .14) {
    memory.source = 'stick';
    memory.angle = Math.atan2(look.x, look.y);
  } else if (frame.mouseAngle !== undefined && (frame.mouseChanged || memory.source === 'mouse')) {
    // 即使鼠标静止，角色和镜头也可能移动。每帧重投射到地面。
    memory.source = 'mouse';
    memory.angle = frame.mouseAngle;
  }
  if (memory.source !== 'walk') {
    command.aimX = Math.sin(memory.angle);
    command.aimZ = Math.cos(memory.angle);
  }
  return command;
}
