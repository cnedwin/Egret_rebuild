import { learnedEffect } from './forms.ts';
import type { Play3DGame, PlayText, Sprite } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { bossFor,catalog, enemyMove, phaseFor, windupFor } from './data.ts';
import { floodBounds,floodFor,floodPush } from './phase.ts';
import { installArt } from './hudArt.ts';
import { guardCue, primaryAction,shotArrival,type RiposteCue } from './duelGuide.ts';
import { compactDuelLayout } from './arenaLayout.ts';
import { dodgePrompt,formButtons,recoveryPrompt,ripostePrompt,type GuideDevice,type GuideHeading } from './actionBindings.ts';
import { riposteFraction } from './posture.ts';
import type { GameState } from './state.ts';
import type { CombatEvent } from './duelInput.ts';
const fg = 0xfff7e7, muted = 0xc1d8e0, hudCopper = 0xfec986, ice = 0x7ce8ff, hudInk = 0x09192d;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const write = (label: PlayText, value: string) => { if (label.text !== value)
    label.text = value; };
/* Plates, notches and ink rules are UI geometry. The people and every action icon are painted slots. */
export function createHud(game: Play3DGame, wing: WingContext<Play3DGame>, initial:GameState, controls:{
    readonly inputDevice:GuideDevice;
    readonly compactLayout:boolean;
    readonly directionGuide:GuideHeading|undefined;
}) {
    const root = game.sprite(undefined, game.ui);
    root.touchEnabled = false;
    root.touchChildren = false;
    const sprite = (parent: Sprite) => game.sprite(undefined, parent);
    const boss = sprite(root), tell = sprite(root);
    function words(parent: Sprite, text: string, x: number, y: number, size: number, color: number, align: 'left' | 'center' | 'right' = 'left', bold = false, compactOnly = false) {
        const label = game.text(text, { x, y, size: Math.max(17, size), color, bold, align, baseline: 'middle', layer: parent,
            locale: wing.language, retainLastText: true, fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif' });
        if (!compactOnly && !controls.compactLayout) label.size = Math.max(14, size);
        return label;
    }
    function rect(parent: Sprite, x: number, y: number, w: number, h: number, color: number, alpha = 1) {
        const r = game.rect(x + w / 2, y + h / 2, w, h, color, parent);
        r.alpha = alpha;
        return r;
    }
    function plate(parent: Sprite, w: number, h: number) {
        parent.graphics.beginFill(hudInk, .80).moveTo(0, 7).lineTo(7, 0).lineTo(w - 3, 0)
            .lineTo(w, 3).lineTo(w, h - 7).lineTo(w - 7, h).lineTo(0, h).lineTo(0, 7).endFill()
            .lineStyle(1, 0xbf9f72, .72).moveTo(5, h - 1).lineTo(w - 8, h - 1).lineTo(w - 1, h - 8)
            .lineStyle(1.6, hudCopper, .82).moveTo(1, 20).lineTo(1, 8).lineTo(8, 1).lineTo(38, 1)
            .lineStyle(1, ice, .45).moveTo(41, 1).lineTo(w-10, 1)
            .moveTo(w-8, 4).lineTo(w-4, 8).lineTo(w-8, 12).lineTo(w-12, 8).lineTo(w-8, 4);
    }
    // A hand-lettered score occupies one graphics node. Exact meter values change on the
    // simulation tick, even when the browser is still rasterizing a new string of text.
    function score(parent: Sprite, x: number, y: number, size: number, color: number) {
        const ink=sprite(parent);
        ink.x=x;ink.y=y;ink.scaleX=ink.scaleY=size/17;
        let previous='', fallback:PlayText|undefined;
        return (value:string)=>{
            if(value===previous)return;
            previous=value;
            ink.visible=/^[0-9 /−]+$/.test(value);
            if(fallback)fallback.visible=!ink.visible;
            // Edited tables can replace the default fraction with localized words.
            if(!ink.visible){
                fallback??=words(parent,value,x,y,size,color,'right');
                write(fallback,value);
                return;
            }
            const g=ink.graphics.clear();
            g.smoothing=.85;
            let at=0;
            for(let i=value.length-1;i>=0;i--){
                const digit=value[i];
                if(digit===' '){at-=4;continue;}
                const u=at-5;
                at-=digit==='/'?7:10;
                g.lineStyle(1.15,color);
                switch(digit){
                    case '/':g.moveTo(u+3,-6.5).lineTo(u-2,6.5);break;
                    case '−':g.moveTo(u-3.5,0).lineTo(u+3.5,0);break;
                    case '0':g.moveTo(u,-6).curveTo(u+3.5,-6,u+3.5,0).curveTo(u+3.5,6,u,6)
                        .curveTo(u-3.5,6,u-3.5,0).curveTo(u-3.5,-6,u,-6);break;
                    case '1':g.moveTo(u-2.8,-3.5).lineTo(u+.5,-6).lineTo(u+.5,6).moveTo(u-2.5,6).lineTo(u+3.5,6);break;
                    case '2':g.moveTo(u-3.3,-3).curveTo(u-2.8,-6,u,-6).curveTo(u+3.3,-6,u+3.3,-3)
                        .curveTo(u+3.3,-.8,u-3.3,5).lineTo(u-3.3,6).lineTo(u+3.7,6);break;
                    case '3':g.moveTo(u-3.1,-5).curveTo(u+3,-8,u+3,-3.3).curveTo(u+3,0,u-1.8,0)
                        .curveTo(u+3.5,-.5,u+3.5,3).curveTo(u+3.5,7.5,u-3.5,5.3);break;
                    case '4':g.moveTo(u+1.8,6.5).lineTo(u+1.8,-6).lineTo(u+1,-6).lineTo(u-3.8,1.8).lineTo(u+4,1.8);break;
                    case '5':g.moveTo(u+3.4,-6).lineTo(u-2.6,-6).lineTo(u-3,-.7).curveTo(u+3.4,-2,u+3.4,2.6)
                        .curveTo(u+3.4,7.4,u-3.5,5.4);break;
                    case '6':case '9':{
                        const d=digit==='6'?1:-1;
                        g.moveTo(u+2.6*d,-6*d).curveTo(u-3.8*d,-6.4*d,u-3.4*d,2.3*d)
                            .curveTo(u-3.2*d,6*d,u,6*d).curveTo(u+3.4*d,6*d,u+3.4*d,2.4*d)
                            .curveTo(u+3.4*d,-1.1*d,u,-1.1*d).curveTo(u-2.1*d,-1.1*d,u-3.4*d,1.2*d);
                        break;
                    }
                    case '7':g.moveTo(u-3.6,-6).lineTo(u+3.6,-6).lineTo(u-1.9,6.5);break;
                    case '8':g.moveTo(u,0).curveTo(u-3.1,-1,u-3.1,-3.3).curveTo(u-3.1,-6,u,-6)
                        .curveTo(u+3.1,-6,u+3.1,-3.3).curveTo(u+3.1,-1,u,0)
                        .curveTo(u-3.5,1,u-3.5,3.2).curveTo(u-3.5,6,u,6)
                        .curveTo(u+3.5,6,u+3.5,3.2).curveTo(u+3.5,1,u,0);break;
                }
            }
        };
    }
    function meter(parent: Sprite, x: number, y: number, w: number, h: number, color: number) {
        rect(parent, x, y, w, h, 0x08161c);
        const back = rect(parent, x, y, w, h, 0xb4d0cb, .57);
        const fill = rect(parent, x, y, w, h, color);
        if(h>=4)for(let mark=1;mark<5;mark++)
            rect(parent,x+w*mark/5,y,1,h,0x09192d,.56);
        let display:number|undefined;
        const fit = (bar: Sprite, value: number) => { bar.scaleX = value; bar.x = x + w * value / 2; bar.visible = value > .001; };
        return (value: number, dt: number, immediate=false) => {
            value = clamp(value);
            display = immediate || display===undefined || value >= display ? value : Math.max(value, display - dt * .56);
            fit(back, display);
            fit(fill, value);
        };
    }
    const names = (row: {
        nameZh: string;
        nameEn: string;
    }) => wing.language === 'en' ? row.nameEn : row.nameZh;
    const portrait = (parent: Sprite, url: string | null, id: string, x: number, y: number, size: number) => {
        const frame = game.rect(x, y, size + 3, size + 3, 0xe5bb7c, parent);
        frame.alpha = .85;
        installArt(game, parent, url, id, x, y, size);
    };
    // 一条生命线上两段相连，中刻标出不可跨越的换相点。
    // English keeper and move names run longer ("Cup-Swallow Crone", "Temper the Glaze"): the plate widens for them.
    const english=wing.language==='en';
    const plateWidth=english?516:396, bossBarWidth=plateWidth-242;
    plate(boss, plateWidth, 82);
    portrait(boss, wing.asset('portrait-'+initial.bossId), 'portrait-'+initial.bossId, 32, 33, 47);
    words(boss, names(bossFor(initial.bossId)), 68, 19, 23, fg, 'left', true);
    const moveName=words(boss, wing.text('phaseOne'), plateWidth-14, 19, 15, muted, 'right');
    words(boss,wing.text('duelVital'),68,43,16,muted);
    const bossHp = meter(boss, 126, 40, bossBarWidth, 6, 0xff9472);
    // 中央刻痕与换相裁决共用生命比例。
    const split=phaseFor(initial.bossId,1).hpFraction;
    rect(boss,126+bossBarWidth*split-1,38,2,10,0xffe1aa);
    const health = score(boss,plateWidth-13,43,17,fg);
    words(boss, wing.text('poiseLabel'), 68, 66, 16, hudCopper);
    const poise = meter(boss,126,63,bossBarWidth,5,hudCopper);
    const poiseValue=score(boss,plateWidth-13,66,17,hudCopper);
    // 横屏上沿只占一行；生命和架势的细线放在各自读数下方。
    // In English the name and move take more of the rail, and life and poise sit closer to their readings.
    const rail=sprite(root);
    const phone=compactDuelLayout(english,0,0,540);
    const [moveRight,lifeX,lifeWidth,poiseX,poiseWidth]=english?[455,471,148,635,174]:[380,400,190,614,200];
    plate(rail,phone.meters.width,phone.meters.height);
    words(rail,names(bossFor(initial.bossId)),12,18,22,fg,'left',true,true);
    const railMove=words(rail,'',moveRight,18,17,muted,'right',false,true);
    words(rail,wing.text('duelVital'),lifeX,17,17,muted,'left',false,true);
    const railHealth=score(rail,lifeX+lifeWidth,17,18,fg);
    const railHp=meter(rail,lifeX,32,lifeWidth,4,0xff9472);
    rect(rail,lifeX-1+lifeWidth*split,30,2,8,0xffe1aa);
    words(rail,wing.text('poiseLabel'),poiseX,17,17,hudCopper,'left',false,true);
    const railPosture=score(rail,poiseX+poiseWidth,17,18,hudCopper);
    const railPoise=meter(rail,poiseX,32,poiseWidth,4,hudCopper);
    function vitals(compact:boolean) {
        const hero=sprite(root);
        const width=compact?phone.vitals.width:288, height=compact?phone.vitals.height:108;
        const headX=compact?47:64, rowX=compact?10:64, right=width-(compact?10:14);
        const resourceSize=compact?Math.max(18,phone.vitals.resourceSize-4):15;
        plate(hero,width,height);
        portrait(hero,wing.asset('portrait-hero'),'portrait-hero',compact?24:31,compact?19:35,compact?29:47);
        words(hero,names(catalog.playerStats[0]),headX,18,compact?20:21,fg,'left',true,compact);
        const heroHp=score(hero,right,18,18,fg);
        const hpBar=meter(hero,headX,compact?30:33,right-headX,compact?4:6,0xff7051);
        const staBar=meter(hero,rowX,compact?60:63,right-rowX,5,hudCopper);
        const qiBar=meter(hero,rowX,compact?89:95,right-rowX,5,ice);
        const staLabel=words(hero,wing.text('duelEndure'),rowX,compact?46:50,resourceSize,hudCopper,'left',false,compact);
        const qiLabel=words(hero,wing.text('duelQi'),rowX,compact?76:82,resourceSize,ice,'left',false,compact);
        return {hero,heroHp,hpBar,staBar,qiBar,staLabel,qiLabel};
    }
    const desktopVitals=vitals(false),phoneVitals=vitals(true);
    let staminaNotice=0,qiNotice=0,qiMessage='';
    let formSeconds=0,formMessage='',postureNotice=false;
    // The telegraph stays immediately beneath the guard's meter, clear of both silhouettes.
    const tellWidth=phone.cue.width;
    plate(tell,tellWidth,phone.cue.height);
    const sign = sprite(tell);
    sign.x = 19;
    sign.y = 17;
    const cueLabel=words(tell,'',39,16,16,hudCopper,'left',true);
    // While a new distance or key label is being drawn, never keep telling the player
    // to hold guard once the counter window has opened.
    const response=words(tell,wing.text('parryTitle'),39,16,16,ice,'left',true);
    response.visible=false;
    let cueRevision=0, cueMode='';
    const clock = meter(tell, 38, 32, tellWidth-50, 2, hudCopper);
    let tellKey = '';
    function changeSign(key: string) {
        if (tellKey === key)
            return;
        tellKey = key;
        const g = sign.graphics.clear();
        if(key==='step'){
            for(const x of [-9,-1])g.lineStyle(3,hudCopper).moveTo(x,-7).lineTo(x+6,0).lineTo(x,7);
        }
        else if(key==='ready'){
            g.lineStyle(2.5,ice).moveTo(-10,0).lineTo(0,-7).lineTo(10,0).lineTo(0,7).lineTo(-10,0)
                .moveTo(-3,0).lineTo(3,0);
        }
        else if (key === 'recover' || key === 'broken') {
            g.lineStyle(2, ice).moveTo(-6, 2).lineTo(0, 6).lineTo(7, -5);
        }
        else if (key === 'sweep') {
            g.lineStyle(2, hudCopper).moveTo(-8, 3).curveTo(0, -10, 9, -4).moveTo(-8, 5).lineTo(8, 2);
        }
        else if(key==='leap'||key==='shot'){
            g.lineStyle(2,ice).drawCircle(0,0,key==='leap'?7:4);
            g.moveTo(-9,key==='leap'?6:0).lineTo(9,key==='leap'?6:0);
        }
        else if(key==='grab'){
            g.lineStyle(2,0xfc8e71).moveTo(-5,-6).lineTo(-9,0).lineTo(-4,6).moveTo(5,-6).lineTo(9,0).lineTo(4,6);
        }
        else if(key==='charge'){
            for(const x of [-7,-1,5])g.lineStyle(2,hudCopper).moveTo(x-2,5).lineTo(x+3,-5);
        }
        else {
            g.lineStyle(2, hudCopper).moveTo(-9, 5).lineTo(9, -5).lineTo(4, 0).moveTo(9, -5).lineTo(1, -5);
        }
    }
    const t = wing.text.bind(wing);
    const lessons = [
        { action: t('duelMove'), key: 'WASD', pad: 'leftstick', touch: t('duelStick') },
        { action: t('duelHintGuard'), key: 'l', pad: 'lb', touch: t('duelHold') },
        { action: t('duelHintAttack'), key: 'j', pad: 'x', touch: t('duelTap') },
        { action: t('duelHintDodge'), key: 'space', pad: 'b', touch: t('duelSwipe') }
    ];
    const voice=sprite(root);
    plate(voice,216,36);
    words(voice,t('firstVoice'),108,18,18,fg,'center');
    const contactTip=sprite(root),contactWidth=wing.language==='en'?460:360;
    plate(contactTip,contactWidth,34);
    const contactLabel=words(contactTip,'',contactWidth/2,17,17,ice,'center');
    const hints = game.hints([]);
    const water=sprite(root);
    // "Leave the ripples · Seek still ice" needs a wider plate than its Chinese.
    const waterWidth=english?372:236;
    plate(water,waterWidth,35);
    const waterText=words(water,'',waterWidth/2,17,16,ice,'center',true);
    let lesson = -1, priorDevice: typeof controls.inputDevice | undefined;
    const tipPlate=sprite(root);
    const tipWidth = wing.language==='en' ? 276 : 184;
    plate(tipPlate,tipWidth,36);
    const touchTip=words(tipPlate,'',tipWidth/2,18,19,fg,'center',true,true);
    // Centred under the vitals in Chinese; the longer English ("Qi full · RB for Crossing Note") starts at their left edge.
    const readyText=words(root,'',0,0,17,hudCopper,english?'left':'center',true);
    // Show resolved health deltas, including phase caps. Never display a predicted hit.
    const wounds=[0,1].map(i=>{
        const node=sprite(root);
        const back=sprite(node);
        const face=sprite(node);
        const number=score(face,0,0,24,i?0xffe4a6:0xffbaa2);
        back.graphics.beginFill(hudInk,.9).moveTo(-42,15).lineTo(-29,-16).lineTo(45,-16)
          .lineTo(32,15).endFill().lineStyle(2,i?hudCopper:0xfa7958).moveTo(-42,15).lineTo(29,15);
        node.visible=false;
        return {node,face,number,life:0,value:i?initial.bossHp:initial.playerHp};
    });
    const glint=game.sprite(g=>{
        g.smoothing=.85;
        for (let i=0;i<8;i++){
            const angle=.16+i*Math.PI/4, c=Math.cos(angle), s=Math.sin(angle), reach=i%2?13:i%4?23:32;
            g.beginFill(i%2?0xffc056:0xfffbea,.98)
             .moveTo(-s*3,c*3).lineTo(c*reach,s*reach).lineTo(s*3,-c*3).endFill();
        }
        g.beginFill(0xfff5be).drawCircle(0,0,4.5).endFill();
    },root);
    glint.visible=false;
    let contactSeconds=0;
    function update(s: GameState, dt: number, events:readonly CombatEvent[] = [],counter?:RiposteCue,contact?:readonly [number,number,number]) {
        const safe = game.safe, top = Math.max(0, safe.y), bottom = Math.min(540, safe.y + safe.height);
        boss.x = Math.max(0,safe.x) + 330;
        boss.y = top + 14;
        tell.x = 430 - tellWidth/2;
        tell.y = bottom - 45;
        // 读数贴上沿，招式提示位于下方两组操作之间，中央留给人物和冰纹。
        const compact=controls.compactLayout;
        phoneVitals.hero.visible=compact;desktopVitals.hero.visible=!compact;
        const {hero,heroHp,hpBar,staBar,qiBar,staLabel,qiLabel}=compact?phoneVitals:desktopVitals;
        rail.visible=compact;boss.visible=!compact;
        if(compact){
            const layout=compactDuelLayout(english,Math.max(0,safe.x),top,bottom);
            rail.x=layout.meters.x;rail.y=layout.meters.y;
            tell.x=layout.cue.x;tell.y=layout.cue.y;
            hero.x=layout.vitals.x;hero.y=layout.vitals.y;
            const pauseLeft=Math.min(960,safe.x+safe.width)-wing.ui.tokens.height.secondary-12;
            if(rail.x+layout.meters.width>pauseLeft){
                hero.y=top+4;
                rail.y=hero.y+layout.vitals.height+5;
            }
        }else{
            hero.x=Math.max(0,safe.x)+12;hero.y=top+14;
        }
        const interval = Math.max(0, Math.min(.15, dt));
        const quiet=game.reducedMotion||wing.settings.values.calm;
        glint.visible=false;
        if(contact && !quiet){
            const [x,y,z]=contact,m=game.camera.node.viewProjectionMatrix;
            const w=m[3]*x+m[7]*y+m[11]*z+m[15];
            if(w>.01){
                glint.x=480*(1+(m[0]*x+m[4]*y+m[8]*z+m[12])/w);
                glint.y=270*(1-(m[1]*x+m[5]*y+m[9]*z+m[13])/w);
                glint.visible=true;
            }
        }
        for(const [i,wound] of wounds.entries()){
            const health=i?s.bossHp:s.playerHp;
            const loss=wound.value-health;
            wound.value=health;
            if(loss>0&&events.some(e=>i?(e.kind==='hit'||e.kind==='executeHit'):(e.kind==='hurt'||e.kind==='floodHit'))){
                const text='−'+Math.ceil(loss);
                wound.number(text);
                wound.face.x=text.length*7;
                wound.life=.50;
            }else wound.life=Math.max(0,wound.life-interval);
            const chip=wound.node;
            chip.visible=wound.life>0 && s.campaignStage==='duel';
            if(!chip.visible)continue;
            chip.alpha=Math.min(1,wound.life*7);
            chip.x=i?647:308;
            chip.y=top+146-(quiet?0:23*(1-wound.life*2));
            chip.scaleX=chip.scaleY=quiet?1:1+Math.max(0,wound.life-.39)*1.6;
        }
        staminaNotice=Math.max(0,staminaNotice-dt);
        qiNotice=Math.max(0,qiNotice-dt);
        formSeconds=Math.max(0,formSeconds-dt);
        for(const event of events){
            if(event.formGain){
                const gain=event.formGain;
                const form=catalog.swordForms.find(f=>f.id===gain.id)!;
                formMessage=t(form.effect==='refund'?'formStamina':'formPosture',{name:names(form),n:+gain.amount.toFixed(1)});
                postureNotice=form.effect==='posture';
                formSeconds=1.6;
            }
            if(event.kind==='deny' && event.shortage==='stamina')staminaNotice=1.2;
            if(event.kind==='deny' && event.shortage==='qi' && qiNotice===0){
                qiMessage=t('needQiShort',{n:catalog.playerStats[0].qi});
                qiNotice=1.2;
            }
            if(event.kind==='pithQi' && event.qiGain){
                const form=learnedEffect(s,'hitQi',event.move ?? '');
                if(form){
                    qiMessage=t('formQiGain',{name:names(form),base:event.qiGain.base,bonus:event.qiGain.bonus});
                    qiNotice=2.2;
                }
            }
        }
        write(staLabel,staminaNotice>0?t('lowStamina'):formSeconds>0&&!postureNotice?formMessage:t('duelEndure'));
        staLabel.color=staminaNotice>0?0xffdb99:hudCopper;
        write(qiLabel,qiNotice>0?qiMessage:t('duelQi'));
        qiLabel.color=qiNotice>0?0xc7ffef:ice;
        (compact?railHp:bossHp)(s.bossHp / s.maxBossHp, interval);
        (compact?railPoise:poise)(s.bossPosture / s.maxBossPosture, interval);
        (compact?railPosture:poiseValue)(t('duelVitalValue',{hp:Math.ceil(s.bossPosture),max:s.maxBossPosture}));
        hpBar(s.playerHp / s.maxHp, interval);
        staBar(s.stamina / s.maxStamina, interval);
        qiBar(s.qi / catalog.playerStats[0].qi, interval);
        heroHp(t('duelVitalValue', { hp: Math.max(0, Math.ceil(s.playerHp)), max: s.maxHp }));
        (compact?railHealth:health)(t('duelVitalValue', { hp: Math.max(0, Math.ceil(s.bossHp)), max: s.maxBossHp }));
        const attack = enemyMove(s.bossMoveId), wind = s.bossStage === 'windup', recover = s.bossStage === 'recover';
        const action=primaryAction(s,counter);
        const firstGuard=s.firstSweepLesson && wind;
        contactSeconds=Math.max(0,contactSeconds-dt);
        const diving=s.bossStage==='submerged';
        const transition=phaseFor(s.bossId,1).transitionFrames;
        const shot=enemyMove(s.shotMoveId);
        const flying=Number.isFinite(shotArrival(s));
        write(compact?railMove:moveName,flying?names(shot!):wind && attack ? names(attack) : t(s.bossPhase===2?'phaseTwo':'phaseOne'));
        const flood=s.floodStage==='clear' ? undefined : floodFor(s);
        const inFlood=!!flood && !!floodPush(s,s.heroX,s.heroZ);
        water.visible=!diving && inFlood && s.outcome==='playing';
        if(water.visible){
            water.x=Math.max(10,safe.x+10);water.y=top+(compact?151:134);
            write(waterText,t(flood.rightHintKey && floodBounds(s).side>0 ? flood.rightHintKey : flood.hintKey));
            waterText.color=s.floodStage==='active'?0xffc89e:ice;
        }
        const broken=s.bossStage==='broken', parried=s.bossStage==='parried';
        const shower=enemyMove(s.bossMoveId)?.motion === 'fixedLandings' && (wind||s.bossStage==='active');
        tell.visible = s.campaignStage==='duel' && s.outcome==='playing' && Boolean(diving || broken || counter || parried || flying || shower || attack && (wind || recover));
        if (tell.visible) {
            const key = diving?'submerged':broken?'broken':counter||parried?'parry':flying?'shot':recover?'recover':attack!.family;
            const beat=key==='signature'?attack?.beats?.[s.signatureBeat]:undefined;
            const cueKey=beat && 'cueKey' in beat ? beat.cueKey : undefined;
            const specific=cueKey?t(cueKey):beat?.[wing.language==='en'?'cueEn':'cueZh'];
            changeSign(counter?.kind==='step'||counter?.kind==='ready'?counter.kind:
                specific&&!cueKey?({circle:'leap',fan:'sweep',grab:'grab',line:'thrust'}[beat.shape]??key):key);
            // 铜锋原图朝右，摇杆方位以朝上为零。转镜后提示条与摇杆同向。
            sign.rotation=counter?.kind==='step' && controls.directionGuide?controls.directionGuide.rotation-90:0;
            const rules=catalog.duelRules[0], family=catalog.moveFamilies.find(f=>f.id===key);
            const familyCue=family?.[wing.language==='en'?'cueEn':'cueZh'];
            let cue=familyCue||(attack?names(attack):t('duelCounter'));
            if(key==='signature'){
                cue=specific??names(attack!)+'  '+(s.signatureBeat+1)+' / '+attack!.beats.length;
            }
            const device=controls.inputDevice;
            const approach=device==='keyboard'?t('closeWithKeys'):t('duelMove');
            const value=diving?t(s.phaseFrame<transition*.62?'lakeBreak':'lakeRise'):broken?t('poiseBroken'):counter?ripostePrompt(device,counter,controls.directionGuide,t):parried?t('parryTitle'):flying?cue:recover?t('recovering'):cue;
            const guard=formButtons(controls.inputDevice,t).guard;
            let instruction=value;
            if(key==='recover'&&(action==='light'||action==='heavy'||action==='ultimate'))
                instruction=recoveryPrompt(device,action==='ultimate'?'heavy':action,action==='ultimate',t);
            if(action==='stick' && (recover||broken) && !counter && !flying)instruction=approach;
            if(shower && action==='hold')instruction=t(Math.hypot(s.heroVx,s.heroVz)>.01?'glazeBrake':'glazeStand');
            if(shower && action==='stick' && !flying)instruction=t('glazeLeave');
            if(action==='guard'){
                const cue=guardCue(s);
                instruction=cue==='parrying'?t('meetBlade'):t(cue==='parry'?'freshParry':firstGuard?'firstGuardHold':'holdGuard',{button:guard});
            }
            if(action==='stick'&&(key==='sweep'||key==='charge'))instruction=t('leaveFan');
            if(action==='dodge' && controls.directionGuide)
                instruction=dodgePrompt(device,beat?.shape??family?.shape??'',beat?s.signatureBeat+1:0,controls.directionGuide,t);
            if(action==='stick'&&inFlood)instruction=t('surgeMove');
            if(!action && !specific && attack && (wind||shower||flying))instruction=names(flying?shot!:attack);
            const mode=counter?.kind??key;
            const cueColor=counter?(counter.kind==='ready'?ice:hudCopper):broken||parried||recover?ice:key==='grab'?0xffa38b:hudCopper;
            if(cueMode!==mode || cueLabel.text!==instruction || cueLabel.color!==cueColor){
                const fallback=Boolean(counter && (cueMode!==mode || response.visible));
                cueMode=mode;
                const revision=++cueRevision;
                write(cueLabel,instruction);
                cueLabel.color=cueColor;
                response.visible=fallback;
                cueLabel.visible=!fallback;
                if(fallback)void cueLabel.ready.then(()=>{
                    if(!root.isDisposed && revision===cueRevision){
                        response.visible=false;
                        cueLabel.visible=true;
                    }
                },()=>{ /* A newer cue owns the label. */ });
            }
            const fraction=diving?s.phaseFrame/transition:broken?1-s.bossActionFrame/rules.breakWindow:counter?riposteFraction(s):
              parried?1-s.bossActionFrame/rules.parryStun:flying?s.shotRemaining/(enemyMove(s.shotMoveId)?.range||1):
              recover?1-(s.bossActionFrame-1)/attack!.recovery:s.bossActionFrame/windupFor(attack!.id,s.bossPhase,s.signatureBeat);
            clock(fraction, interval, true);
        }
        voice.x=364;voice.y=bottom-195;
        voice.visible=s.openingSweep && s.frame<catalog.duelRules[0].fps*1.35;
        if(counter || broken)contactSeconds=0;
        contactTip.visible=(contactSeconds>0 || formSeconds>0&&postureNotice) && s.campaignStage==='duel';
        if(contactTip.visible){
            contactTip.x=407-contactWidth/2;contactTip.y=tell.y-40;
            write(contactLabel,contactSeconds>0?t('firstParryContact',{button:formButtons(controls.inputDevice,t).guard}):formMessage);
        }
        // 新手提示只对当前可做的事亮起；弹反与跪地由上方机会条单独提示。
        let next=-1;
        if(s.frame<catalog.duelRules[0].fps*15){
            if(action==='guard')next=1;
            else if(action==='dodge')next=3;
            else if(action==='light'&&(recover||counter))next=2;
            else if(action==='stick'&&!wind&&s.bossStage!=='active'&&!flying&&!water.visible)next=0;
        }
        const device=controls.inputDevice, touch=device==='touch';
        if(tell.visible||firstGuard||contactSeconds>0||s.bossStage==='execution'||s.campaignStage!=='duel')next=-1;
        if(next!==lesson||device!==priorDevice){
            lesson=next;priorDevice=device;hints.set(!touch && lesson>=0?[lessons[lesson]]:[]);
            tipPlate.visible=touch && lesson>=0;
            if(tipPlate.visible)write(touchTip,lessons[lesson].touch);
        }
        tipPlate.x=480-tipWidth/2;tipPlate.y=bottom-43;
        readyText.visible=action==='ultimate' && !(recover && tell.visible);
        if(readyText.visible){readyText.x=hero.x+(english?6:148);readyText.y=hero.y+(compact?113:132)+(water.visible?42:0);write(readyText,t(touch?'artTouch':device==='gamepad'?'artPad':'artKey'));}

    }
    return { update, get showingContact(){return contactSeconds>0;}, sweepContact(parried:boolean){
            contactSeconds=parried?0:1.15;
        }, dispose() {
            hints.dispose();
            if (!root.isDisposed && root.parent)
                game.remove(root);
        } };
}
