import test from 'node:test';
import assert from 'node:assert/strict';
import { arenaFor,catalog,enemyMove,windupFor } from '../src/data.ts';
import { compactDuelLayout } from '../src/arenaLayout.ts';
import { direction } from '../src/footwork.ts';
import { autoForm,previewInput } from '../src/autoplay.ts';
import { chooseForm,enterNextDuel } from '../src/campaign.ts';
import { step } from '../src/rules.ts';
import { leapHeight,lockCamera } from '../src/lockCamera.ts';
import { floodGeometry,floodPush } from '../src/phase.ts';
import { landingRadius,postObscuresDuel,postOpacity } from '../src/sightlines.ts';
import { fresh } from '../src/state.ts';

const posts=arenaFor('heron').landmarks.filter(p=>p.slot==='gauge-post')
    .map(p=>({...p,r:Math.hypot(.936,.912)*.5,bottom:-.08,top:2.76}));
const landing=landingRadius(catalog.playerStats[0]);

test('横屏贴身绕钟，横摆与直叩临刃十帧从肩胸旁露出整段前臂',()=>{
    const hall=arenaFor('bell'),landmark=hall.landmarks.find(p=>p.slot==='bell-frame')!;
    // 1.44 倍负钟君骨架在第二相最后十帧的手腕、肘部水平位置，按实际起手动画取样。
    const arms=[
        [[-1.122,-.195,-.876,-.301],[-1.119,-.217,-.869,-.316],[-1.117,-.239,-.862,-.331],
         [-1.113,-.26,-.854,-.346],[-1.109,-.282,-.846,-.36],[-1.105,-.303,-.838,-.374],
         [-1.1,-.324,-.829,-.389],[-1.094,-.346,-.821,-.402],[-1.088,-.367,-.811,-.416],[-1.081,-.388,-.802,-.429]],
        [[-1.06,-.125,-.876,-.332],[-1.056,-.149,-.866,-.354],[-1.052,-.173,-.855,-.376],
         [-1.047,-.197,-.843,-.398],[-1.042,-.222,-.831,-.419],[-1.036,-.246,-.818,-.44],
         [-1.029,-.27,-.804,-.46],[-1.021,-.294,-.79,-.48],[-1.013,-.318,-.776,-.499],[-1.004,-.342,-.76,-.518]]
    ];
    for(const motion of arms)for(let heading=0;heading<6.28;heading+=Math.PI/12){
        const camera=lockCamera(),turn=(x:number,z:number)=>({x:x*Math.cos(heading)+z*Math.sin(heading),z:z*Math.cos(heading)-x*Math.sin(heading)});
        const hero=turn(0,1.15);
        for(const [gx,gz,ex,ez] of motion){
            const grip=turn(gx,gz),elbow=turn(ex,ez);
            const c=camera.follow({hx:hero.x,hz:hero.z,bx:0,bz:0,yaw:0,height:0,pitch:0,title:false,gauge:false,reveal:0,
                bellOnPhone:true,bell:{...landmark,keeperYaw:heading,grip,elbow,shell:turn(.30,-.43),
                roof:hall.landmarks.find(p=>p.slot==='bell-hall')}},1/60,.14);
            const a=Math.atan2(c.x-c.focusX,c.z-c.focusZ),vx=Math.cos(a),vz=-Math.sin(a);
            const screenX=(p:{x:number;z:number})=>{
                const x=p.x-c.x,z=p.z-c.z;
                return 195*(vx*x+vz*z)/(Math.tan(Math.PI/8)*(vz*x-vx*z));
            };
            const wrist=screenX(grip),joint=screenX(elbow),torso=screenX(hero);
            const gap=Math.max(Math.min(wrist,joint)-torso,torso-Math.max(wrist,joint));
            assert.ok(gap>=28,'肩胸与前臂应隔开至少 28 个手机像素，实际 '+gap+'，朝向 '+heading);
        }
    }
});

test('钟殿桌面与横屏近战，横摆和直叩最后十帧看见槌手、双脚和身后殿脊',()=>{
    const hall=arenaFor('bell'),frame=hall.landmarks.find(p=>p.slot==='bell-frame')!;
    const roof=hall.landmarks.find(p=>p.slot==='bell-hall')!;
    for(const compact of [false,true])for(const separation of [4,1.05])for(const id of ['bell-sweep','bell-thrust','bell-recall']){
        const s=fresh(17,'bell'),cam=lockCamera();
        const beat=id==='bell-recall'?1:0;
        const duration=windupFor(id,2,beat);
        Object.assign(s,{bossPhase:2,bossStage:'windup',bossMoveId:id,bossActionFrame:duration-10,signatureBeat:beat,
            bossX:0,bossZ:-2,heroX:0,heroZ:-2+separation,bossYaw:0,bossAimX:0,bossAimZ:1,nextFloodFrame:9999});
        for(let i=0;i<10;i++){
            step(s);
            const c=cam.follow({hx:s.heroX,hz:s.heroZ,bx:s.bossX,bz:s.bossZ,height:0,yaw:0,pitch:0,
                title:false,gauge:false,reveal:0,bellOnPhone:compact,bell:{...frame,roof,keeperYaw:s.bossYaw}},1/60,.14);
            const dx=c.focusX-c.x,dy=c.focusY-c.y,dz=c.focusZ-c.z,h=Math.hypot(dx,dz),d=Math.hypot(h,dy);
            assert.ok(Math.abs(Math.sin(cam.bearing)+dx/h)<1e-9 && Math.abs(Math.cos(cam.bearing)+dz/h)<1e-9,
                '镜头侧移露出殿脊后，移动和闪步箭头仍按实际视线投影');
            const pixel=(x:number,y:number,z:number)=>{
                const a=x-c.x,b=y-c.y,e=z-c.z,lens=270*d/(Math.tan(Math.PI/8)*(a*dx+b*dy+e*dz));
                return {x:480+lens*(dx*e-dz*a)/h,y:270-lens*(b*h-(a*dx+e*dz)*dy/h)/d,depth:(a*dx+b*dy+e*dz)/d};
            };
            const hero=pixel(s.heroX,0,s.heroZ),keeper=pixel(s.bossX,0,s.bossZ);
            const hand=pixel(s.bossX-.99,1.45,s.bossZ+.39),shell=pixel(s.bossX,1.96,s.bossZ-.58);
            const crown=pixel(s.bossX,3.05,s.bossZ);
            const ridge=pixel(roof.x,4.22*1.09-.08,roof.z);
            assert.ok(ridge.x>24 && ridge.x<936 && ridge.y>0 && ridge.y<crown.y-6,'殿脊在首领轮廓上方 '+JSON.stringify({compact,separation,ridge,crown}));
            for(const p of [hero,keeper,hand])assert.ok(p.y>100 && p.y<475 && p.x>180 && p.x<725);
            assert.ok(Math.abs(hero.x-keeper.x)>45,'两双脚分开');
            assert.ok(Math.abs(hero.x-shell.x)>60,'背钟避开剑客');
            assert.ok(Math.abs(hero.x-hand.x)>37,'槌手不与剑客重叠');
            assert.ok(hand.depth<shell.depth-.6 || Math.abs(shell.x-hand.x)>50,'执槌手露在钟壳前方或侧缘');
        }
    }
});

test('844×390 横屏体力和气以至少 16 个 CSS 像素显示，两行均留在状态栏内',()=>{
    const scale=Math.min(844/960,390/540);
    for(const english of [false,true]){
        const panel=compactDuelLayout(english,0,0,540).vitals;
        assert.ok(panel.resourceSize*scale>=16);
        assert.ok(panel.height>=2*panel.resourceSize+34);
    }
});

test('844×390 中英文横屏从落钮起跳到触冰，顶栏和招牌都让开举槌、剑客与落圈',()=>{
    const leap=enemyMove('bell-leap')!;
    const layouts=[false,true].map(en=>compactDuelLayout(en,0,0,540));
    const scale=Math.min(844/960,390/540);
    for(const gap of [leap.minDistance,3,leap.maxDistance])for(const phase of [1,2]){
        const s=fresh(17,'bell'),camera=lockCamera();
        Object.assign(s,{bossStage:'windup',bossMoveId:leap.id,bossActionFrame:1,bossPhase:phase,
            bossHp:phase===1?s.maxBossHp:s.maxBossHp/2,bossX:0,bossZ:0,heroX:0,heroZ:gap,nextFloodFrame:9999});
        const duration=windupFor(leap.id,phase);
        for(let f=1;f<=duration+1;f++){
            const lift=s.bossStage==='windup'?leapHeight(s.bossActionFrame/duration,false):0;
            const c=camera.follow({hx:s.heroX,hz:s.heroZ,bx:s.bossX,bz:s.bossZ,height:lift,
                title:false,gauge:false,reveal:0,pitch:0,yaw:0,bellOnPhone:true,
                bell:{...arenaFor('bell').landmarks.find(p=>p.slot==='bell-frame')!,keeperYaw:s.bossYaw,leaping:true}},1/60,.14);
            const dx=c.focusX-c.x,dy=c.focusY-c.y,dz=c.focusZ-c.z,d=Math.hypot(dx,dy,dz),h=Math.hypot(dx,dz);
            // 45° 纵向视场。按举槌和头冠外沿、人物全高与落圈外沿取样。
            const visible=(x:number,y:number,z:number)=>{
                const a=x-c.x,b=y-c.y,e=z-c.z,depth=(a*dx+b*dy+e*dz)/d;
                const lens=270/(Math.tan(Math.PI/8)*depth);
                const px=480+lens*(-dz*a+dx*e)/h;
                const py=270-lens*(b*h-(a*dx+e*dz)*dy/h)/d;
                assert.ok(px*scale>=0 && px*scale<=960*scale && py*scale>=0 && py*scale<=390);
                for(const layout of layouts)for(const r of [layout.meters,layout.vitals,layout.cue])
                    assert.ok(px<r.x||px>r.x+r.width||py<r.y||py>r.y+r.height,
                        '第'+f+'帧视线被遮住 '+[px,py]);
            };
            for(let j=0;j<16;j++){
                const x=Math.cos(j*Math.PI/8),z=Math.sin(j*Math.PI/8);
                visible(s.bossX+x*.8,lift+3.5,s.bossZ+z*.8);
                visible(s.heroX+x*.38,0,s.heroZ+z*.38);
                visible(s.heroX+x*.38,2.1,s.heroZ+z*.38);
                if(f>1)visible(s.bossTargetX+x*leap.range,.03,s.bossTargetZ+z*leap.range);
            }
            step(s);
        }
    }
});

test('验水坪剩十六血时，尺桩虽未挡住脚心，却遮住近侧闪步落点',()=>{
    const camera={x:-9.83,y:3.76,z:-1.66};
    const foot={x:-2.03,z:-1.33};
    const obscured=(p:typeof posts[number],radius:number)=>postObscuresDuel(camera,p,foot.x,foot.z,camera.x,camera.z,radius);
    const blocked=(radius:number)=>posts.filter(p=>obscured(p,radius)).map(p=>p.z);
    assert.deepEqual(blocked(catalog.playerStats[0].radius),[]);
    assert.deepEqual(blocked(landing),[-4,0]);
    const foreground={...posts[1],x:-7.5};
    assert.ok(obscured(foreground,landing));
    assert.equal(obscured({...foreground,top:.14},landing),false);
});

test('西尺实浪到来前，以相反的锁敌步向退出两侧，遮住落脚的桩随镜位淡出、恢复',()=>{
    const atWarning=fresh(17);
    for(let f=0;f<6000 && atWarning.campaignStage==='duel';f++)step(atWarning,previewInput(atWarning));
    assert.ok(chooseForm(atWarning,autoForm(atWarning)) && enterNextDuel(atWarning));
    for(let f=0;f<6000 && atWarning.activeFloodZone!=='gauge-west';f++)step(atWarning,previewInput(atWarning));
    assert.equal(atWarning.floodStage,'warning');
    assert.ok(floodPush(atWarning,atWarning.heroX,atWarning.heroZ));
    const dt=1/catalog.duelRules[0].fps;
    for(const orbit of [-1,1]){
        const s=structuredClone(atWarning),follow=lockCamera();
        let alpha=posts.map(()=>1);
        const sync=(yaw:number)=>{
            const c=follow.follow({hx:s.heroX,hz:s.heroZ,bx:s.bossX,bz:s.bossZ,height:0,
                yaw,pitch:0,title:false,gauge:true,reveal:0,tideX:s.floodStage==='clear'?undefined:floodGeometry(s).x},dt,.14);
            alpha=alpha.map((a,i)=>postOpacity(a,postObscuresDuel(c,posts[i],s.heroX,s.heroZ,s.bossX,s.bossZ,landing),dt));
        };
        const yaw=0;
        sync(yaw);
        const angleAtWarning=follow.bearing;
        let surge=false;
        for(let i=0;i<48;i++){
            const to=direction(s);
            const beat=step(s,{x:-orbit*to.z,z:orbit*to.x});
            if(beat.some(e=>e.kind==='floodSurge'))surge=true;
            sync(yaw);
        }
        assert.ok(surge && s.floodStage==='active');
        assert.ok(Math.abs(follow.bearing-angleAtWarning)>.3);
        assert.equal(floodPush(s,s.heroX,s.heroZ),null);
        assert.equal(Math.sign(s.heroX-floodGeometry(s).x),orbit);
        if(orbit<0)assert.ok(alpha.includes(0) && alpha.includes(1));
        else assert.deepEqual(alpha,[1,1,1]);
        for(let i=0;i<24;i++){
            const beat=step(s,{x:orbit});
            assert.ok(!beat.some(e=>e.kind==='floodHit'));
            sync(yaw);
        }
        assert.equal(s.floodStage,'clear');
        // 收浪后继续贴着首领绕行，保持零手动偏转，直到真实视线绕过尺桩。
        for(let i=0;i<240 && alpha.some(a=>a<1);i++){
            const to=direction(s);
            step(s,{x:-to.z,z:to.x});
            sync(yaw);
        }
        assert.deepEqual(alpha,[1,1,1]);
    }
});

test('横屏钟殿在补帧后先跟回交锋位置，为两人留出左右操作空间',()=>{
    const frame=arenaFor('bell').landmarks.find(p=>p.slot==='bell-frame')!;
    for(const sign of [-1,1])for(const gap of [2,4])for(const leaping of [false,true]){
        const camera=lockCamera();
        const aim={hx:0,hz:gap*.5,bx:0,bz:-gap*.5,height:leaping?1:0,yaw:0,pitch:0,title:false,gauge:false,reveal:0,
            bellOnPhone:true,bell:{...frame,keeperYaw:0,leaping}};
        camera.follow(aim,1/60,.14);
        const x=5*sign;
        const c=camera.follow({...aim,hx:x,bx:x},1/60,.14);
        const dx=c.focusX-c.x,dz=c.focusZ-c.z,h=Math.hypot(dx,dz);
        for(const z of [aim.hz,aim.bz]){
            const depth=(dx*(x-c.x)+dz*(z-c.z))/h;
            const side=(dx*(z-c.z)-dz*(x-c.x))/h;
            assert.ok(depth>0 && Math.abs(side/depth)<.43);
        }
    }
});
