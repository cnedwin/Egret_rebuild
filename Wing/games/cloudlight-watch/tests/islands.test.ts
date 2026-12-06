import { compile, tables } from './project.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { type Point} from '../src/content.ts';
import {deckTriangles} from '../src/islandTerrain.ts';
import {initialCamera,newRun} from '../src/state.ts';
import {forecastPulse,gatePlates} from '../src/gateSignals.ts';
import {screenPoint} from '../src/camera.ts';

test('九座入口门牌随岛旋转一周，保持字母可读且对准各自门楣',()=>{
    for(const level of tables.levels){
        const c=compile(tables,level.id),r=newRun(c);
        for(const selected of [null,c.plots[0].id])for(const pitch of [30,65])for(const distance of [22,42]){
            r.selected=selected;
            for(let yaw=-180;yaw<180;yaw+=5){
                r.camera={pitch,distance,yaw};
                const labels=gatePlates(c,r);
                Object.values(c.routes).forEach((route,i)=>{
                    const {cx,cy,anchor}=labels[i];
                    assert.deepEqual(anchor,screenPoint(r.camera,route.points[0][0],2.35,route.points[0][1],false,level.lens));
                    assert(cx>=22 && cx<=938 && cy>=90 && cy<=(selected?249:417));
                    assert(labels.slice(0,i).every(other=>Math.abs(other.cx-cx)>=38 || Math.abs(other.cy-cy)>=29.99));
                });
            }
        }
    }
});
test('门牌与预告同拍，错峰出场的组在自己到达前两秒才提示',()=>{
    assert.equal(forecastPulse(true,1,2,2.4,0),0);
    assert.equal(forecastPulse(true,1,2,0,0),1);
    assert.equal(forecastPulse(false,0,2,0,.32),1);
    assert.equal(forecastPulse(false,0,2,0,0),0);
});
const cross=(a:Point,b:Point,p:Point)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
function contains(triangle:Point[],point:Point){
    return triangle.every((a,i)=>cross(a,triangle[(i+1)%3],point)<1e-7);
}
for(const id of ['ring','crown']){
    test(id+' 的道路、灯脚与塔座立于实体地表，首视角保留每块地的触控中心',()=>{
        const c=compile(tables,id), deck=deckTriangles(c.level.terrain!), cam=initialCamera(c);
        const supported=(point:Point)=>assert(deck.some(t=>contains(t,point)),id+' missing footing '+point);
        for(const lamp of c.level.lamps)supported(lamp);
        for(const p of c.plots){
            for(const [dx,dz] of [[0,0],[.65,0],[-.65,0],[0,.65],[0,-.65]])supported([p.x+dx,p.z+dz]);
            const hit=screenPoint(cam,p.x,.34,p.z,false,c.level.lens);
            assert(hit.x>=22 && hit.x<=938 && hit.y>=90 && hit.y<=416, 'hidden build site '+p.id+' '+JSON.stringify(hit));
        }
        for(const route of Object.values(c.routes)){
            for(let i=0;i<route.lengths.length;i++){
                const [x,z]=route.points[i],[ex,ez]=route.points[i+1];
                for(let j=0;j<=12;j++)supported([x+(ex-x)*j/12,z+(ez-z)*j/12]);
            }
        }
        for(const hole of c.level.terrain!.windows){
            const center:Point=[0,0];
            for(const p of hole){center[0]+=p[0]/hole.length;center[1]+=p[1]/hole.length;}
            assert(!deck.some(t=>contains(t,center)),'sea window was filled');
        }
        for(const yaw of [cam.yaw,cam.yaw+180]){
            const projected=c.plots.map(p=>screenPoint({...cam,yaw},p.x,.34,p.z,false,c.level.lens));
            for(const [i,p] of projected.entries()){
                assert(projected.every((other,j)=>j===i||Math.hypot(other.x-p.x,other.y-p.y)>12),'overlapping target centers');
            }
        }
    });
}
