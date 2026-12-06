import { compile, tables, tuning } from './project.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { orbit, zoom, screenPoint, pickPlot, openingPlot } from '../src/camera.ts';
import { newCampaign, startSortie } from '../src/campaign.ts';
test('拖动 100 像素转 32 度，俯角与镜距受到约束', () => {
    const cam = fresh().camera;
    orbit(cam, c.rules, 100, 999, c.tuning.orbitSensitivity);
    assert.equal(cam.yaw, 64);
    assert.equal(cam.pitch, 65);
    orbit(cam, c.rules, 1125, -999, c.tuning.orbitSensitivity);
    assert.equal(cam.yaw, 64);
    assert.equal(cam.pitch, 30);
    zoom(cam, c.rules, 3);
    assert.equal(cam.distance, 22);
    zoom(cam, c.rules, 99);
    assert.equal(cam.distance, 42);
    const before = screenPoint(cam, -6, 0, 1,false,c.level.lens);
    orbit(cam, c.rules, 100, 0, c.tuning.orbitSensitivity);
    assert.notDeepEqual(before, screenPoint(cam, -6, 0, 1,false,c.level.lens));
});

test('三岛塔基在前厅和战斗视角旋转、缩放后仍命中同一块真实地面', () => {

    for(const island of tables.levels){
        const islandData = compile(tables,island.id);
        for(const title of [true,false]) for(const yaw of [-146,-32,32,112,173]) for(const distance of [22,32,42]){
            const cam={yaw,pitch:distance===22?30:65,distance};
            for(const p of islandData.plots){
                const point = screenPoint(cam,p.x+.37,.34,p.z-.25,title,island.lens);
                assert.equal(pickPlot(cam,islandData.plots,point.x,point.y,title,island.lens),p.id);
            }
            const sky=screenPoint(cam,-40,.34,24,title,island.lens);
            assert.equal(pickPlot(cam,islandData.plots,sky.x,sky.y,title,island.lens),null);
        }
    }
});

test('首屏亮起的空炮位一点即成为新战斗面板的选中地块，晶砂在确认前保留',()=>{
    const site=openingPlot(c),cam=fresh().camera;
    assert.equal(site.id,'cape-3');
    const tap=screenPoint(cam,site.x,.34,site.z,true,c.level.lens);
    const selected=pickPlot(cam,c.plots,tap.x,tap.y,true,c.level.lens);
    const r=startSortie(newCampaign(c.levels),c,selected);
    assert.equal(r?.selected,site.id);
    assert.equal(r.sand,c.level.sand);
    assert.equal(r.towers.length,0);
});
