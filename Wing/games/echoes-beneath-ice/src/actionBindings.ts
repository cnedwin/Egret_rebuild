import { sword } from './data.ts';
import type { RiposteCue } from './duelGuide.ts';
import type {CombatInput} from './duelInput.ts';
export type GuideDevice = 'touch' | 'keyboard' | 'gamepad';
export interface GuideHeading {
    rotation:number;
    keys:string;
    arrow:string;
}
const headings=[
    ['W','↑'],['W+D','↗'],['D','→'],['S+D','↘'],
    ['S','↓'],['S+A','↙'],['A','←'],['W+A','↖']
] as const;

/** 绕世界竖轴转动。镜头方位用弧度，从 +Z 朝 +X 量。 */
function turn(x:number,z:number,bearing:number) {
    const c=Math.cos(bearing),s=Math.sin(bearing);
    return {x:x*c+z*s,z:z*c-x*s};
}
export function moveFromCamera(right:number,down:number,bearing:number) {
    const length=Math.max(1,Math.hypot(right,down));
    return turn(right/length,down/length,bearing);
}
export function projectGuide(step:{x:number;z:number},bearing:number):GuideHeading {
    const screen=turn(step.x,step.z,-bearing);
    const rotation=Math.atan2(screen.x,-screen.z)*180/Math.PI;
    const [keys,arrow]=headings[(Math.round(rotation/45)+8)%8];
    return {rotation,keys,arrow};
}
export function dodgePrompt(device:GuideDevice,shape:string,beat:number,guide:GuideHeading,
    text:(key:string,values?:Record<string,string>)=>string) {
    const lateral=shape==='line'||shape==='grab'||shape==='hook'||shape==='projectile';
    const id=device==='keyboard'?(lateral?'sideDodgeKeys':'exitDodgeKeys'):
        device==='gamepad'?(lateral?'sideDodgePad':'exitDodgePad'):(lateral?'sideDodgeTouch':'exitDodgeTouch');
    const controls=text(id,{keys:guide.keys,arrow:guide.arrow});
    return beat?text('beatDodge',{beat:String(beat),controls}):controls;
}
/** 三个入口共享绝技意图；未蓄满的重键上划仍保留原本的重斩。 */
export function ultimateInput(source:'U'|'RB'|'swipe',qi:number,capacity:number):CombatInput {
    return {ultimate:true,...(source==='swipe'&&qi<capacity?{heavy:true}:{})};
}

// The same legends drive the action discs and the move list. Touch keeps the authored icon.
const bindings = {
    keyboard: { light: 'J', heavy: 'K', guard: 'L', dodge: 'Space', ultimate: 'U' },
    gamepad: { light: 'X', heavy: 'Y', guard: 'LB', dodge: 'B', ultimate: 'RB' }
} as const;
export function duelKey(device: GuideDevice, action: keyof typeof bindings.keyboard) {
    return device === 'touch' ? '' : bindings[device][action];
}

export function formButtons(device:GuideDevice,text:(key:string)=>string) {
    const [light,heavy,guard]=device==='touch'?[text('duelLight'),text('duelHeavy'),text('duelGuard')]:
        [duelKey(device, 'light'),duelKey(device, 'heavy'),duelKey(device, 'guard')];
    const parry=text('parryTitle')+' ('+guard+')';
    function sequence(node:string) {
        if(node==='parry')return parry;
        if(node==='riposte')return parry+' → '+light;
        const steps:string[]=[], seen=new Set<string>();
        let move=sword(node);
        while(move && !seen.has(move.id)){
            seen.add(move.id);
            steps.unshift(move.kind==='heavy'?heavy:light);
            move=sword(move.after);
        }
        return steps.join(' → ');
    }
    return {light,heavy,guard,sequence};
}

export function ripostePrompt(device:GuideDevice,cue:RiposteCue,guide:GuideHeading|undefined,
    text:(key:string,values?:Record<string,string>)=>string) {
    if(cue.kind==='rest')return text('lowStamina');
    if(cue.kind==='ready'){
        const button=device==='touch'?'':' ('+formButtons(device,text).light+')';
        return text('riposteNow')+button;
    }
    if(!guide)return text('duelMove');
    const direction=(device==='keyboard'?guide.keys:text('duelStick'))+' '+guide.arrow;
    if(!cue.gap)return direction+' · '+text('duelMove');
    return text('riposteStep',{direction,gap:cue.gap<.1?'<0.1':cue.gap.toFixed(1)});
}

export function recoveryPrompt(device:GuideDevice,attack:'light'|'heavy',fullQi:boolean,
    text:(key:string,values?:Record<string,string>)=>string) {
    if(attack==='heavy'&&fullQi)return text(device==='touch'?'artTouch':device==='gamepad'?'artPad':'artKey');
    const action=text(attack==='light'?'duelLight':'duelHeavy');
    if(device==='touch')return text('recoveryTap',{action});
    return text('recoveryPress',{action,button:formButtons(device,text)[attack]});
}
