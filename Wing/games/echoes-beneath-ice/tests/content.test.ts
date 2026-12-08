import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { authored } from '../src/authored.ts';
import { catalog, loadData, offeredForms, phaseFor, sword } from '../src/data.ts';
import { formButtons } from '../src/actionBindings.ts';
import { fresh, restore, snapshot } from '../src/state.ts';
import { chooseForm, formChoices } from '../src/campaign.ts';
import { step } from '../src/rules.ts';
import { tune, tuneDefault } from '../src/tuning.ts';

test('模板规模与正式内容一致，每个调节项使用本作公布的后备值', () => {
    const plan = JSON.parse(readFileSync(new URL('../plan.json', import.meta.url), 'utf8'));
    assert.deepEqual(plan.scale.counts, Object.fromEntries(
        Object.entries(authored.tables).map(([id, table]) => [id, table.rows.length])));
    for (const [id, value] of Object.entries(authored.tuning)) {
        assert.equal(tuneDefault(id), value);
        assert.equal(tune({ tune: (key, fallback) => key === id ? fallback : NaN }, id), value);
    }
});

test('新增一行即可接续剑路、开放换相招式或加入三折选谱，关间续读保留同一手剑谱', () => {
    const rows = structuredClone(authored.tables);
    const boss = rows.bosses.rows[0];
    const finisher = rows.playerMoves.rows.find(move => move.id === 'L3')!;
    const follow = { ...finisher, id: 'test-follow', after: finisher.id };
    rows.playerMoves.rows.push(follow);
    const move = { ...rows.bossMoves.rows[0], id: 'test-strike', fromPhase: 2 };
    rows.bossMoves.rows.push(move);
    const form = { ...rows.swordForms.rows[0], id: 'test-form', node: follow.id, value: 11 };
    rows.swordForms.rows.push(form);
    loadData({ table: (id, defaults) => rows[id]?.rows ?? defaults });
    try {
        assert.equal(sword(finisher.id)!.nextLight, follow.id);
        assert.deepEqual(formButtons('keyboard', key => key).sequence(follow.id).split(' → '), ['J','J','J','J']);
        assert.ok(!phaseFor(boss.id, 1).moves.includes(move.id));
        assert.ok(phaseFor(boss.id, 2).moves.includes(move.id));
        const s = fresh(1);
        s.bossPhase = 2;
        s.bossHp = 0;
        step(s);
        const choices = formChoices(s);
        assert.equal(choices.length, catalog.choicePositions.length);
        assert.deepEqual(choices.map(row => row.id), offeredForms(s.bossId, s.seed));
        const resumed = fresh();
        assert.ok(restore(snapshot(s), resumed));
        assert.deepEqual(formChoices(resumed), choices);
        const extra = choices.find(row => row.id === form.id)!;
        assert.ok(extra.descZh.includes(String(form.value)));
        assert.ok(chooseForm(s, extra.id));
    } finally {
        loadData({ table: (_id, defaults) => defaults });
    }
});
