import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tables, tuning, compile, sheets } from './project.ts';
import { loadData, content, run, campaign, begin, save, completeBuildTutorial, type Wing } from '../src/data.ts';
import { newRun, type Archive } from '../src/state.ts';
import { effectiveRank } from '../src/content.ts';
import { build, selectCrown, upgrade } from '../src/rules.ts';
import { advanceBossCinematic } from '../src/boss.ts';
import { settleWave } from '../src/settleWave.ts';
import { newCampaign, settleSortie } from '../src/campaign.ts';

test('模板清单逐表计数，商店双语页面与可替换的晶核徽记齐备', () => {
    const json = (name: string) => JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
    const counts = Object.fromEntries(Object.entries(tables).map(([id,rows])=>[id,rows.length]));
    assert.deepEqual(json('plan.json').scale.counts,counts);
    const ids=new Set(tables.strings.map(row=>row.id));
    assert.equal(ids.size,tables.strings.length);
    for(const row of tables.strings) assert.ok(row.id.trim() && row.zh.trim() && row.en.trim(),row.id);
    assert.equal(tables.strings.find(row=>row.id==='subtitle')?.zh,json('wing.game.json').subtitle);
    for (const name of ['wing.game.json','slots.json'])
        assert.equal(json(name).slots.find(slot=>slot.id==='icon' && slot.kind==='sprite2d')?.file,'assets/icon.png');
    const release=json('release.json');
    assert.equal(release.version,'1.0.0');
    for(const language of ['zh','en']){
        assert.ok(release.name[language] && release.summary[language]);
        assert.ok(release.description[language].split(/\n\s*\n/).length>=2);
        assert.ok(release.keywords[language].length>0);
    }
});

test('新塔共用一套等级和塔冠；新增波次在鲸落之后可出兵并结算', () => {
    const rows=structuredClone(tables);
    const original=rows.towers[0];
    rows.towers.push({...original,id:'harbour'});
    const island=rows.levels[0].id;
    const waves=rows.waves.filter(w=>w.level===island);
    rows.waves.push({...waves[0],id:'after-whale',number:Math.max(...waves.map(w=>w.number))+1});
    const c=compile(rows),r=newRun(c);
    assert.equal(c.waves.length,waves.length+1);
    const site=c.plots[0].id,branch=c.branches.find(b=>b.tower==='harbour')!;
    r.sand=1000;
    assert.ok(build(r,c,site,'harbour'));
    assert.ok(upgrade(r,c,site) && upgrade(r,c,site) && selectCrown(r,c,site,branch.id));
    assert.equal(effectiveRank(c,r.towers[0]).range,effectiveRank(c,{type:original.id,level:3,branch:branch.id}).range);
    r.wave=c.waves.length-2;
    r.bossPhase=4;
    advanceBossCinematic(r,c,c.rules.fallSeconds+c.rules.coastHold);
    assert.deepEqual([r.bossPhase,r.outcome,c.waves[r.wave].id],[0,'playing','after-whale']);
    settleWave(r,c,[]);
    const profile=newCampaign(rows.levels);
    profile.latestRunId=r.runId;
    assert.equal(settleSortie(profile,r,c)?.stars,c.rules.starHp.length);
});

test('Wing 优先采用编辑后的行，缺行表用原表；首次建塔教学在续玩后只记录一次', () => {
    const events: {name:string;props:Record<string,unknown>}[]=[];
    let archive:Archive|null=null;
    const levels=tables.levels.map(l=>({...l,sand:l.sand+7}));
    const w={
        table:(key:string,original:unknown[])=>key==='levels'?levels:original,
        progress:{configure(){},load:()=>archive,save:(_key:string,a:Archive)=>{archive=structuredClone(a);return true;}},
        commercial:{track:(name:string,props:Record<string,unknown>)=>events.push({name,props})},
        scenes:{goto(){}}
    } as unknown as Wing;
    loadData(w,tables,tuning);
    assert.ok(begin(w));
    assert.equal(run.sand,levels[0].sand);
    assert.deepEqual(content.waves[0].groups,sheets.waves.rows[0].groups);
    assert.ok(build(run,content,content.plots[0].id));
    run.tutorialBuilt=true;
    completeBuildTutorial(w);
    save(w);
    loadData(w,tables,tuning);
    completeBuildTutorial(w);
    assert.deepEqual(events.map(e=>e.name),['level_start','tutorial_complete']);
    assert.ok(campaign.tutorialCompleted);
    for(const {props} of events) {
        assert.equal(props.level,1);
        assert.equal(props.seconds,0);
        assert.equal(props.waveId,content.waves[0].id);
    }
});
