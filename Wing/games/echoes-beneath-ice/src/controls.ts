import {canExecute} from './execution.ts';
import {state as live} from './state.ts';
import {catalog,enemyMove,openingSword,sword} from './data.ts';
import {formValue} from './forms.ts';
import {floodPush} from './phase.ts';
import {compactLandscape,guideDevice,guidedStep,guardCue,primaryAction,shotArrival,type RiposteCue} from './duelGuide.ts';
import { duelKey,moveFromCamera,projectGuide,ultimateInput, type GuideDevice,type GuideHeading } from './actionBindings.ts';
import type { Play3DGame } from '@egret/3d';
import type { Sprite as UiSprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { installArt } from './hudArt.ts';
import {choosingDeparture} from './shellLayout.ts';
import {duelButtonSize} from './interfaceLayout.ts';
import { outline,screenEdges,strokeOf } from './presentation.ts';
type Action = 'light' | 'heavy' | 'dodge' | 'guard';
type Owner = Action | 'stick' | 'look';
type Edge = Exclude<Action, 'guard'> | 'art';
const limit = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
const radians = Math.PI / 180;
const lastInput = new WeakMap<object, GuideDevice>();
function currentGuideDevice(game:Play3DGame):GuideDevice {
    const coarse=typeof matchMedia==='function' && matchMedia('(pointer: coarse)').matches;
    return guideDevice(lastInput.get(game.canvas) ?? (game.device==='gamepad'?'gamepad':undefined),
        coarse || game.device==='touch', typeof window==='undefined'?0:window.innerWidth,
        typeof window==='undefined'?0:window.innerHeight);
}

/** 选谱与翻谱也会切换设备，最后一次真实操作随角色进入下一场。 */
export function watchPageInput(game:Play3DGame) {
    const key=()=>lastInput.set(game.canvas,'keyboard');
    const pointer=(e:PointerEvent)=>lastInput.set(game.canvas,e.pointerType==='mouse'?'keyboard':'touch');
    if(typeof window!=='undefined'){
        window.addEventListener('keydown',key);
        game.canvas.addEventListener('pointerdown',pointer);
    }
    return {
        read(){
            if(game.keys.pressed('pad:left','pad:right','pad:a','pad:b','pad:x','pad:y','pad:l1'))
                lastInput.set(game.canvas,'gamepad');
            return currentGuideDevice(game);
        },
        dispose(){
            if(typeof window!=='undefined'){
                window.removeEventListener('keydown',key);
                game.canvas.removeEventListener('pointerdown',pointer);
            }
        }
    };
}

/**
 * poll once per displayed frame. take once per simulated tick, including in accelerated play.
 * On the front (the landing) only keys, the gamepad and the look drag act: the touch stick and the four keys belong
 * to the duel and are neither shown nor touched there, so the landing's own menu is the only control on it.
 */
export function createControls(game: Play3DGame, wing: WingContext<Play3DGame>, options: {
    front?: boolean;
} = {}) {
    const feel = catalog.inputFeel[0];
    const layer = game.sprite(undefined, game.ui);
    // All look contacts start on a genuine pick target. The front leaves its menu column free.
    const lookArea = game.rect(options.front ? 627 : 480, 227, options.front ? 595 : 960, 314, 0x10232e, layer);
    lookArea.alpha = .001;
    lookArea.touchEnabled = true;
    const movePad = game.sprite(g => {
        g.lineStyle(1, 0x84bdc7, .40).drawCircle(0, 0, 35);
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
            g.moveTo(41 * c - 3 * s, 41 * s + 3 * c).lineTo(46 * c, 46 * s).lineTo(41 * c + 3 * s, 41 * s - 3 * c);
        }
    }, layer);
    movePad.touchEnabled = movePad.visible = !options.front;
    movePad.touchChildren = false;
    const thumb = game.circle(0, 0, 19, 0x47759a, movePad);
    thumb.graphics.lineStyle(1.6, 0xcfddd7, .8).drawCircle(0, 0, 18);
    thumb.alpha = .82;
    const pointer = game.browser.pointer;
    const contacts = new Map<number, {
        owner: Owner;
        x: number;
        y: number;
        startY: number;
        cancelled?: boolean;
    }>();
    const edges = new Set<Edge>();
    let artSource:'U'|'RB'|'swipe'='U';
    const inputDevice = () => currentGuideDevice(game);
    const guardQueue: boolean[] = [];
    let keyboardGuard = false, guardTarget = false, guardDown = false;
    let stickX = 0, stickY = 0, axisX = 0, axisY = 0;
    let yawOffset = 0, pitch = feel.restPitch, sinceLook = 0, dragX = 0, dragY = 0;
    let disposed = false;
    const held = (name: Owner) => [...contacts.values()].some(contact => contact.owner === name && !contact.cancelled);
    const syncGuard = () => {
        const next = keyboardGuard || held('guard');
        if (next !== guardTarget) {
            guardQueue.push(next);
            guardTarget = next;
        }
    };
    const art = { light: wing.asset('key-light'), heavy: wing.asset('key-heavy'),
        dodge: wing.asset('key-dodge'), guard: wing.asset('key-guard') };
    // Wing 的层级在创建时确定。两张面只显示一张，共用固定热区和同一个动作。
    function faces(parent:typeof layer, name:string, radius:number, tap:()=>void, pad=false){
        const make=(role:'primary'|'secondary')=>{
            const primary=role==='primary';
            const size=duelButtonSize(radius,primary,pad,wing.ui.tokens.height.secondary);
            const rim=size/2;
            const control=wing.ui.button(name,{x:0,y:0,width:size,height:size,size:wing.ui.tokens.font.caption,layer:parent as unknown as UiSprite,role},tap);
            const face=control.sprite;
            for(let i=0;i<face.numChildren;i++)face.getChildAt(i).visible=false;
            face.touchChildren=false;
            const g=face.graphics.clear();
            // Copper inlay echoes the lake markings. Reserve vermilion for the health bar.
            g.lineStyle(primary?3:1.25,primary?0xffcf87:0xadd7e2,.94)
                .beginFill(primary?0x0c545a:0x0b2038,pad?.67:.92).drawCircle(0,0,rim-2).endFill();
            if(primary) {
                g.lineStyle(1,0xffe8b0,.8).drawCircle(0,0,rim-7);
                for(let i=0;i<8;i++){
                    const x=Math.cos(i*Math.PI/4),y=Math.sin(i*Math.PI/4);
                    g.moveTo(x*(rim-6),y*(rim-6)).lineTo(x*(rim-1),y*(rim-1));
                }
            }
            for(const side of [-1,1]){
                const x=(rim-5)*side;
                g.lineStyle(1.4,0xf6d8a7,.9).moveTo(x-side*5,-7).lineTo(x,0).lineTo(x-side*5,7);
            }
            const hit=Math.max(78,size);
            face.hitArea={x:-hit/2,y:-hit/2,width:hit,height:hit};
            return control;
        };
        const secondary=make('secondary'),primary=make('primary');
        primary.sprite.visible=false;
        return {secondary,primary,show(on:boolean){primary.sprite.visible=on;secondary.sprite.visible=!on;},
            owns(target:unknown){return target===secondary.sprite||target===primary.sprite;}};
    }
    let assistedSteps=0,physicalStick=false;
    const stickFaces=faces(movePad,wing.text('duelMove'),52,()=>{
        if(!physicalStick&&!options.front)assistedSteps=feel.assistFrames;
    },true);
    movePad.touchChildren=!options.front;
    movePad.addChild(thumb);
    const arrow=game.sprite(g=>{
        for(const [width,color] of [[7,wing.ui.tokens.palette.onPrimary],[3,0xffdc95]])
            g.lineStyle(width,color).moveTo(0,-20).lineTo(0,-42).moveTo(-8,-33).lineTo(0,-43).lineTo(8,-33);
    },movePad);
    arrow.touchEnabled=false;arrow.visible=false;thumb.touchEnabled=false;
    const physicalTap = new Set<Action>();
    // Explain a press without discarding a held guard or a buffered input as its window opens.
    function unavailable(action:Action,s=live){
        if(options.front)return '';
        const p=catalog.playerStats[0],rules=catalog.duelRules[0];
        if(s.bossStage==='execution'||s.bossStage==='submerged')return 'waitLake';
        if((s.defenseMode==='hurt' && s.defenseFrame<s.hurtLength) ||
            (s.defenseMode==='dodge' && s.defenseFrame<p.dodgeFrames))return 'waitFooting';
        const current=sword(s.comboNode);
        if(current){
            const remaining=current.windup+current.active+current.recovery+formValue(s,'recovery',current.id)-s.heroActionFrame;
            if(remaining>0){
                if(action==='dodge' && remaining>rules.dodgeCancel || action==='guard')return 'waitSword';
                if(action==='light'||action==='heavy')
                    return (s.swordHit || remaining<=rules.comboBuffer) && (action==='heavy'?current.nextHeavy:current.nextLight)?'':'waitSword';
            }
        }
        if(action==='guard')return s.frame+1<s.guardReady?'waitGuard':'';
        if(action==='dodge')return s.frame+1<s.dodgeReady?'waitDodge':s.stamina<p.dodgeCost?'lowStamina':'';
        if(action==='heavy' && canExecute(s))return '';
        if(guardTarget && !(action==='light' && s.riposteBonusDamage>0 && s.frame<s.riposteUntil))return 'releaseGuard';
        const chain=s.frame+1<=s.chainUntil?sword(s.lastNode):undefined;
        const move=sword((action==='heavy'?chain?.nextHeavy:chain?.nextLight)??'')??openingSword(action);
        return s.stamina+1e-8<Math.max(0,move.cost+formValue(s,'cost',move.id))?'lowStamina':'';
    }
    // Input buffering still accepts every tap. Repeated taps share one brief cue.
    let noticeUntil=0;
    function explainOnce(reason:string) {
        const now=performance.now();
        if(now<noticeUntil)return;
        noticeUntil=now+810;
        wing.ui.toast(wing.text(reason),{seconds:reason==='waitSword'?.14:.38});
    }
    const explain=(action:Action)=>{
        const reason=unavailable(action);
        if(reason)explainOnce(reason);
    };
    const buttons = catalog.touchButtons.map(row => {
        const spec = { ...row, id: row.id as Action };
        const button=game.sprite(undefined,layer);
        button.touchEnabled=false;
        button.visible=button.touchChildren=!options.front;
        const pair=faces(button,wing.text(spec.text),spec.r,()=>{
            if(disposed||wing.pause.paused||physicalTap.has(spec.id))return;
            explain(spec.id);
            if(spec.id==='guard'){
                if(!guardTarget)guardQueue.push(true,false);
            }else edges.add(spec.id);
        });
        const baseArt=installArt(game, button, art[spec.id], 'key-' + spec.id, 0, -8, spec.r * 1.02);
        // The lit rings lie under the words: an English name such as "Guard" is wider than the inner ring.
        const halo=game.sprite(g=>g.lineStyle(4,0xffca76,1).drawCircle(0,0,spec.r+3)
            .lineStyle(1.5,0xffedc8,.95).drawCircle(0,0,spec.r+7),button);halo.touchEnabled=false;halo.visible=false;
        // Draw words after the art layer so they remain legible across replacement slots.

        const label=game.text(wing.text(spec.text), { x: 0, y: spec.r * .43, size: 23, retainLastText:true, color: 0xf0f5ef, align: 'center', baseline: 'middle', layer: button, bold: true, stroke: strokeOf(23), strokeColor: outline, fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif' });
        label.touchEnabled=false;
        const executionArt=spec.id==='heavy'?installArt(game,button,wing.asset('key-execute'),'key-execute',0,-10,32):undefined;
        const fullArt=spec.id==='heavy'?installArt(game,button,wing.asset('key-art'),'key-art',0,-10,32):undefined;
        if(executionArt)executionArt.visible=false;if(fullArt)fullArt.visible=false;
        // Inset the current binding into the seal. Keep the art as a watermark on desktop
        // and restore its full contrast for touch without changing the target or its label.
        const keyText=game.text('',{x:0,y:-13,size:spec.id==='dodge'?16:21,bold:true,
            color:0xffdf9c,align:'center',baseline:'middle',layer:button,stroke:strokeOf(21),strokeColor:outline});
        keyText.touchEnabled=keyText.visible=false;
        return { spec, button, pair, label,baseArt,executionArt,fullArt,halo,keyText };
    });
    const position = () => {
        const { left, right, bottom: floor } = screenEdges(game);
        // A drag to look round may begin anywhere on the lake, out to the edges of the screen.
        const from = options.front ? 330 : left;
        lookArea.x = (from + right) / 2;
        lookArea.scaleX = (right - from) / (options.front ? 595 : 960);
        movePad.x = left + 88;
        movePad.y = floor - 95;
        for (const { spec, button } of buttons) {
            button.x = spec.x + right - 960;
            button.y = spec.y + floor - 540;
        }
    };
    position();
    const clear = () => {
        assistedSteps=0;
        contacts.clear();
        edges.clear();
        guardQueue.length = 0;
        guardTarget = guardDown = keyboardGuard = false;
        stickX = stickY = axisX = axisY = dragX = dragY = 0;
    };
    const setStick = (x: number, y: number) => {
        const dx = (x - movePad.x) / feel.stickRadius, dy = (y - movePad.y) / feel.stickRadius;
        const magnitude = Math.hypot(dx, dy), length = Math.max(1, magnitude);
        stickX = magnitude > feel.stickDeadzone ? dx / length : 0;
        stickY = magnitude > feel.stickDeadzone ? dy / length : 0;
    };
    const unsubscribe = pointer?.observe(({ kind, contact, target, reason }) => {
        if (disposed || wing.pause.paused || choosingDeparture(game) || !layer.parent || layer.isDisposed) {
            clear();
            return;
        }
        if (kind === 'cancel' && (reason === 'blur' || reason === 'hidden' || reason === 'pagehide' || reason === 'viewport')) {
            clear();
            return;
        }
        const id = contact.session.id, pos = game.fromStage(contact.globalX, contact.globalY);
        if (kind === 'begin') {
            lastInput.set(game.canvas, contact.session.pointerType === 'mouse' ? 'keyboard' : 'touch');
            const key = options.front ? undefined : buttons.find(row => row.pair.owns(target));
            let owner: Owner;
            if (key)
                owner = key.spec.id;
            else if (!options.front && (stickFaces.owns(target) || target === movePad))
                owner = 'stick';
            // Never let dragging a menu button turn the camera. Front artwork may be a pickable sibling.
            else if (target === lookArea || (!target && (!options.front || pos.x > 315) && pos.y > 72 && pos.y < 475))
                owner = 'look';
            else
                return;
            if (held(owner))
                return;
            contacts.set(id, { owner, x: pos.x, y: pos.y, startY: pos.y });
            if(owner!=='look' && owner!=='stick' && owner!=='heavy')explain(owner);
            if (owner === 'stick')
                setStick(pos.x, pos.y);
            if (owner === 'light' || owner === 'dodge')
                edges.add(owner);
            if (owner === 'guard')
                syncGuard();
            return;
        }
        const entry = contacts.get(id);
        if (!entry)
            return;
        const owner = entry.owner;
        if (kind === 'move') {
            if (owner === 'stick')
                setStick(pos.x, pos.y);
            if (owner === 'look') {
                dragX += pos.x - entry.x;
                dragY += pos.y - entry.y;
            }
            if (owner === 'guard') {
                const b = buttons.find(row => row.spec.id === 'guard')!;
                if (Math.max(Math.abs(pos.x-b.button.x),Math.abs(pos.y-b.button.y)) > Math.max(52,wing.ui.tokens.height.secondary/2)+8) {
                    entry.cancelled = true;
                    syncGuard();
                }
            }
            entry.x = pos.x;
            entry.y = pos.y;
            return;
        }
        if (owner !== 'stick' && owner !== 'look') {
            physicalTap.add(owner);
            queueMicrotask(() => physicalTap.delete(owner));
            if (owner === 'heavy' && kind === 'end') {
                const b = buttons.find(row => row.spec.id === 'heavy')!;
                if (entry.startY - pos.y >= feel.swipeDistance) {
                    const reason=unavailable('heavy');
                    if(reason && reason!=='lowStamina')explainOnce(reason);
                    artSource='swipe';edges.add('art');
                }
                else if (Math.max(Math.abs(pos.x-b.button.x),Math.abs(pos.y-b.button.y)) <= Math.max(52,wing.ui.tokens.height.secondary/2)+8){
                    explain('heavy');
                    edges.add('heavy');
                }
            }
        }
        contacts.delete(id);
        if (owner === 'guard')
            syncGuard();
        if (owner === 'stick'){
            physicalStick=true;queueMicrotask(()=>physicalStick=false);
            stickX=stickY=0;
        }
    });
    let guide:GuideHeading|undefined;
    function present(bearing:number,state=live,counter?:RiposteCue){
        layer.visible=state.campaignStage==='duel' && state.outcome==='playing';
        const canMove=state.campaignStage==='duel' && state.outcome==='playing' &&
            state.bossStage!=='execution' && state.bossStage!=='submerged' &&
            state.comboNode==='idle' && (state.defenseMode==='idle'||state.defenseMode==='guard');
        const primary=options.front?undefined:primaryAction(state,counter)??(canMove&&counter?.kind!=='rest'?(guardTarget?'guard':'stick'):undefined);
        const defense=primary==='guard' && guardCue(state);
        stickFaces.show(primary==='stick'||primary==='hold');
        const threatened=state.bossStage==='windup'||state.bossStage==='active';
        const shot=Number.isFinite(shotArrival(state)),move=enemyMove(state.bossMoveId);
        let stepName=wing.text('duelMove');
        if(primary==='hold')stepName=wing.text('glazeStand');
        else if(state.floodStage!=='clear'&&floodPush(state,state.heroX,state.heroZ))stepName=wing.text('surgeMove');
        else if(shot)stepName=wing.text('sideStep');
        else if(threatened && move){
            const family=catalog.moveFamilies.find(row=>row.id===move.family),beat=move.beats?.[state.signatureBeat];
            const caption=wing.language==='en'?'cueEn':'cueZh';
            stepName=move.family==='sweep'||move.family==='charge'?wing.text('leaveFan'):
                beat?.[caption]??family?.[caption]??wing.text('sideStep');
        }
        if(stickFaces.primary.text!==stepName){stickFaces.primary.text=stepName;stickFaces.secondary.text=stepName;}
        arrow.visible=primary==='stick'||primary==='dodge';
        guide=arrow.visible?projectGuide(guidedStep(state),bearing):undefined;
        if(guide){
            arrow.scaleX=arrow.scaleY=primary==='dodge'||counter?.kind==='step'?1.22:1;
            arrow.rotation=guide.rotation;
        }
        const queued=state.queuedNode?sword(state.queuedNode)?.kind:undefined;
        const device=inputDevice();
        for (const row of buttons) {
            const {spec,button,label,baseArt,executionArt,fullArt,halo}=row;
            const execute=primary==='heavy' && spec.id==='heavy' && canExecute(state);
            const full=spec.id==='heavy' && primary==='ultimate';
            if(executionArt)executionArt.visible=execute;if(fullArt)fullArt.visible=full;baseArt.visible=!full&&!execute;
            const rawCaption=wing.text(execute?'executeCue':full?'swipeArt':spec.text);
            const caption=full && device!=='touch'?rawCaption.replace(/^↑\s*/, ''):rawCaption;
            if(label.text!==caption)label.text=caption;
            const leading=primary===spec.id || full;
            row.pair.show(leading);
            const key=duelKey(device,full?'ultimate':spec.id);
            row.keyText.visible=key!=='';
            if(key && row.keyText.text!==key)row.keyText.text=key;
            const labelSize=key ? (wing.language==='en'?16:19) : 23;
            if(label.size!==labelSize)label.size=labelSize;
            if(row.pair.primary.text!==caption){row.pair.primary.text=caption;row.pair.secondary.text=caption;}
            const guarding=spec.id==='guard' && !!defense;
            const pulse=guarding && defense==='parry';
            const buffered=queued===spec.id;
            halo.visible=guarding || buffered || (leading && (device==='touch' || counter?.kind==='ready'));
            halo.alpha=buffered||pulse?1:leading?.88:.72;
            const calm=wing.settings.values.calm||game.reducedMotion;
            halo.scaleX=halo.scaleY=leading&&counter?.kind==='ready'?1.18:pulse?(calm?1.18:1.12+.12*Math.cos(state.bossActionFrame*.8)):1;
            // Keep the caption texture stable. The rim and scale already carry emphasis.
            label.color=wing.ui.tokens.palette.onSecondary;
            const on = held(spec.id) || (spec.id === 'guard' ? guardTarget : edges.has(spec.id));
            // A key that cannot act keeps its disc: only its picture and words dim, still legible over bright ice.
            const resting = !full && !!unavailable(spec.id,state);
            button.alpha = on||leading||buffered ? 1 : device==='touch'?.88:.80;
            const opacity=key ? .21 : resting ? .45 : 1;
            baseArt.alpha=opacity;
            if(executionArt)executionArt.alpha=opacity;
            if(fullArt)fullArt.alpha=opacity;
            label.alpha=resting?.62:1;
            label.scaleX=label.scaleY=buffered&&!calm?1.14:leading?1.1:1;
        }
    }
    const claims = ['space', 'up', 'down', 'left', 'right'].map(key => game.keys.claim(key, () => !disposed && !!layer.parent && !wing.pause.paused));
    return {
        get inputDevice(){return inputDevice();},
        get directionGuide(){return guide;},
        get compactLayout(){return typeof window!=='undefined' && compactLandscape(window.innerWidth,window.innerHeight);},
        get yawOffset() { return yawOffset; }, get pitch() { return pitch; },
        get active() { return Math.hypot(axisX, axisY) > .08 || edges.size > 0 || guardTarget || guardQueue.includes(true); },
        present, reset:clear,
        poll(realSeconds: number) {
            if (disposed || layer.isDisposed || !layer.parent || wing.pause.paused) {
                clear();
                return;
            }
            position();
            const k = game.keys, axis = k.axis(), look = k.look();
            axisX = axis.x + stickX;
            axisY = axis.y + stickY;
            if (k.pressed('j', 'pad:x'))
                edges.add('light');
            if (k.pressed('k', 'pad:y'))
                edges.add('heavy');
            if (k.pressed('space', 'pad:b'))
                edges.add('dodge');
            if(k.pressed('u')){artSource='U';edges.add('art');}
            if(k.pressed('pad:r1')){artSource='RB';edges.add('art');}
            if(k.pressed('j','k','l','u','space','w','a','s','d','up','down','left','right'))
                lastInput.set(game.canvas,'keyboard');
            if(k.pressed('pad:x','pad:y','pad:b','pad:l1','pad:r1') ||
                (game.device==='gamepad' && Math.max(Math.hypot(axis.x,axis.y), Math.hypot(look.x,look.y))>.25))
                lastInput.set(game.canvas,'gamepad');
            const nowGuard = k.down('l', 'pad:l1');
            if (!keyboardGuard && !nowGuard && k.pressed('l', 'pad:l1') && !guardTarget)
                guardQueue.push(true, false);
            keyboardGuard = nowGuard;
            syncGuard();
            const dt = limit(realSeconds, 0, .12);
            const dx = dragX * feel.dragYaw + look.x * feel.padYaw * dt, dy = dragY * feel.dragPitch + look.y * feel.padPitch * dt;
            dragX = dragY = 0;
            if (dx || dy) {
                yawOffset = limit(yawOffset - dx, -feel.maxYaw, feel.maxYaw);
                pitch = limit(pitch + dy, feel.minPitch, feel.maxPitch);
                sinceLook = 0;
            }
            else if (!held('look') && (sinceLook += dt) > feel.returnDelay)
                yawOffset -= Math.sign(yawOffset) * Math.min(Math.abs(yawOffset), feel.returnSpeed * dt);
            thumb.x = stickX * 27;
            thumb.y = stickY * 27;
        },
        take(cameraBearingDegrees: number) {
            if (guardQueue.length)
                guardDown = guardQueue.shift()!;
            const result = { ...moveFromCamera(axisX, axisY, cameraBearingDegrees*radians), light: edges.has('light'),
                heavy: edges.has('heavy'), dodge: edges.has('dodge'), guard: guardDown, ...(edges.has('art')?ultimateInput(artSource,live.qi,catalog.playerStats[0].qi):{}) };
            if(assistedSteps>0){
                assistedSteps--;
                if(!axisX&&!axisY)Object.assign(result,guidedStep(live));
            }
            edges.clear();
            return result;
        },
        dispose() {
            if (disposed)
                return;
            disposed = true;
            unsubscribe?.();
            claims.forEach(release => release());
            clear();
            if (!layer.isDisposed && layer.parent)
                game.remove(layer);
        }
    };
}
