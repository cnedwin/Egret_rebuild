import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../src/data.ts';
import { fresh, snapshot, restore,report } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { formChoices, chooseForm, enterNextDuel, beginPractice, retryDuel } from '../src/campaign.ts';

test('六胜六份，每份三式只确认为一，关间回满留40气；试末式胜负均不再发谱',()=>{
    const s=fresh();
    for(let i=0;i<6;i++) {
        assert.equal(s.bossIndex,i);
        assert.equal(s.maxBossHp,catalog.bosses[i].hp);
        s.bossPhase=2; s.bossHp=0; s.playerHp=7; s.stamina=11; s.qi=94;
        assert.ok(step(s).some(e=>e.kind==='reward'));
        assert.equal(s.outcome,'playing');
        const copy=fresh();
        assert.ok(restore(snapshot(s),copy));
        const choices=formChoices(copy);
        assert.equal(new Set(choices.map(f=>f.id)).size,3);
        assert.ok(!chooseForm(s,'absent'));
        assert.ok(chooseForm(s,choices[i%3].id));
        assert.ok(!chooseForm(s,choices[i%3].id));
        assert.equal(s.learnedForms.length,i+1);
        assert.equal(s.defeatedBossIds.length,i+1);
        if(i<5) {
            assert.equal(s.campaignStage,'travel');
            assert.ok(enterNextDuel(s)); assert.ok(!enterNextDuel(s));
            assert.deepEqual([s.playerHp,s.stamina,s.qi],[110,100,40]);
            s.qi=3; s.playerHp=0; step(s);
            assert.equal(s.outcome,'lost');
            assert.ok(retryDuel(s));
            assert.deepEqual([s.playerHp,s.stamina,s.qi],[110,100,40]);
        }
    }
    assert.equal(s.outcome,'won');
    const ending = snapshot(s);
    for(const victory of [true,false]){
        const trial=fresh(); assert.ok(restore(ending,trial)); assert.ok(beginPractice(trial));
        assert.equal(trial.bossIndex,5); assert.equal(trial.learnedForms.length,6);
        if(victory){trial.bossPhase=2;trial.bossHp=0;} else trial.playerHp=0;
        assert.ok(step(trial).some(e=>e.kind===(victory?'win':'lose')));
        assert.equal(trial.campaignStage,'ending');
        assert.equal(trial.outcome,victory?'won':'lost'); assert.equal(trial.pendingReward,'');
        assert.equal(report(trial).campaignOutcome,'won');
        assert.equal(report(trial).practiceOutcome,trial.outcome);
        assert.deepEqual(trial.learnedForms,ending.learnedForms);
        assert.deepEqual(trial.defeatedBossIds,ending.defeatedBossIds);
        const {chapterQi,chapterRng}=trial;
        assert.ok(beginPractice(trial));
        assert.deepEqual([trial.qi,trial.rng,trial.outcome],[chapterQi,chapterRng,'playing']);
    }
});

test('夺回首声的快照续到待选谱，选谱和转岸不会改动保存的关口',()=>{
    const s=fresh();
    s.bossHp=0;s.bossPhase=2;step(s);
    const reward=snapshot(s);
    assert.ok(restore(reward,s));
    assert.equal(s.resumePoint,'reward/pole'); assert.equal(s.outcome,'playing');
    const before=snapshot(s);
    assert.ok(chooseForm(s,formChoices(s)[0].id));
    assert.equal(before.learnedForms.length,0);
    assert.ok(enterNextDuel(s));
    assert.equal(s.bossId,'heron');
});
