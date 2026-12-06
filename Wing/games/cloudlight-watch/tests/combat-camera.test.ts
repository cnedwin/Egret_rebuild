import test from 'node:test';
import assert from 'node:assert/strict';
import { completeCape as c } from './fixture.ts';
import { chooseOrder, firstVolleys } from '../src/autoplay.ts';
import { advance, build, type Fact } from '../src/rules.ts';
import { newRun } from '../src/state.ts';
import {whaleFallPosition} from '../src/boss.ts';
import {location} from '../src/content.ts';
import { cameraFrame, finaleCamera, volleyCamera, whaleBearing, whaleCamera, type CameraPoint } from '../src/camera.ts';

function project(frame:ReturnType<typeof cameraFrame>,p:CameraPoint,id:string) {
    const dx=frame.x-frame.tx,dy=frame.y-frame.ty,dz=frame.z-frame.tz;
    const yaw=Math.atan2(dx,dz),pitch=Math.atan2(dy,Math.hypot(dx,dz));
    const x=p.x-frame.x,y=p.y-frame.y,z=p.z-frame.z;
    const forward=x*Math.sin(yaw)+z*Math.cos(yaw);
    const scale=270/(Math.tan(c.levels.find(level=>level.id===id)!.lens.fov*Math.PI/360)*(-forward*Math.cos(pitch)-y*Math.sin(pitch)));
    return {x:480+(x*Math.cos(yaw)-z*Math.sin(yaw))*scale,y:270-(y*Math.cos(pitch)-forward*Math.sin(pitch))*scale};
}

test('首发炮弹和多目标放电按真实接触留镜，炮口、顶点、落点和全部跳点均落在战场安全区', t=>{
    for(const fps of [15,30,60]){
        const r=newRun(c),director=firstVolleys(c.tuning.shellArc);
        const seconds={shell:0,chain:0};
        const contacts:Fact[]=[],heights:number[]=[];
        let locked:number[]=[];
        for(let frame=0;frame<fps*20&&!director.finished;frame++){
            const facts:Fact[]=[],order=chooseOrder(r,c);
            if(order)build(r,c,order.plot,order.type);
            let budget=(director.shot?director.rate():24)/fps;
            while(budget>1e-8){
                const delta=Math.min(budget,c.rules.step);
                advance(r,c,delta,facts);
                budget-=delta;
                if(director.begin(r,c,facts))break;
            }
            const shot=director.shot;
            if(!shot)continue;
            seconds[shot.kind]+=1/fps;
            const cam=volleyCamera(cameraFrame(r.camera,false,c.level.lens),shot.points,shot.kind==='chain',c.level.lens);
            for(const p of shot.points){
                const at=project(cam,p,'cape');
                assert.ok(at.x>100 && at.x<860 && at.y>102 && at.y<432,JSON.stringify(at));
            }
            if(shot.kind==='shell'){
                const shell=r.shells.find(s=>s.id===shot.id);
                if(shell)heights.push(shell.age/shell.flight);
            }else{
                if(!locked.length)locked=r.chains.find(chain=>chain.id===shot.id)!.targets.map(mark=>mark.id);
                for(const f of facts)if(f.kind==='arc' && f.sourceId===shot.id)contacts.push(f);
            }
            director.advance(r,1/fps);
        }
        assert.ok(director.finished);
        assert.ok(heights[0]===0 && heights.at(-1)!>.9 && heights.some(p=>p>.35 && p<.55));
        assert.ok(seconds.shell>=2 && seconds.chain>=1.2);
        assert.ok(locked.length>=2);
        assert.ok(contacts.length>=2 && contacts.every(f=>locked.includes(f.id!)));
        for(const [index,f] of contacts.slice(1).entries())assert.deepEqual([f.fromX,f.fromZ],[contacts[index].x,contacts[index].z]);
        t.diagnostic(JSON.stringify({fps,seconds,contacts:contacts.length}));
    }
});

test('鲸落镜头跟完侧翻才拉远，点灯远景在结算前留足四成秒',()=>{
    const pose={x:-3.5,z:1.5,yaw:30};
    const bearing=whaleBearing(pose,[{x:-1,z:0},{x:-2,z:.5},{x:-4,z:3}]);
    assert.ok(Math.abs(Math.sin(bearing-pose.yaw*Math.PI/180))>.85);
    const close=whaleCamera(pose,bearing,.9);
    assert.ok(close.y<2.65);
    assert.deepEqual(finaleCamera(close,1.02,false,c.levels.find(l=>l.id==='crown')!.lens,c.rules.fallSeconds),close);
    assert.deepEqual(finaleCamera(close,c.rules.fallSeconds,false,c.levels.find(l=>l.id==='crown')!.lens,c.rules.fallSeconds),close);
    const wide=finaleCamera(close,1.51,false,c.levels.find(l=>l.id==='crown')!.lens,c.rules.fallSeconds);
    assert.ok(Math.hypot(wide.x-wide.tx,wide.y-wide.ty,wide.z-wide.tz)>30);
    const finalAzimuth=Math.atan2(wide.x-wide.tx,wide.z-wide.tz);
    assert.ok(Math.cos(finalAzimuth-bearing)>.999);
    assert.deepEqual(finaleCamera(close,1.89,false,c.levels.find(l=>l.id==='crown')!.lens,c.rules.fallSeconds),wide);
});

test('水晶前的致命一击让鲸身退回实际来路，沿路后退 4.8 个单位并停在落点',()=>{
    for(const route of Object.values(c.routes)){
        const pose=location(route,route.length-.9);
        const landing=location(route,route.length-.9-4.8);
        const start=whaleFallPosition(route,pose,0);
        const middle=whaleFallPosition(route,pose,.5);
        const end=whaleFallPosition(route,pose,1);
        assert.deepEqual(start,{x:pose.x,z:pose.z});
        assert.ok(Math.hypot(end.x-landing.x,end.z-landing.z)<1e-6);
        assert.ok(Math.hypot(middle.x-(end.x+pose.x)/2,middle.z-(end.z+pose.z)/2)<1e-6);
        assert.deepEqual(whaleFallPosition(route,pose,1.5),end);
    }
});
