import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('渡口、六岸守关者、操作键与十八折剑谱均能从内容清单找到对应画作', () => {
    const root = new URL('../', import.meta.url);
    const game = JSON.parse(readFileSync(new URL('wing.game.json', root), 'utf8'));
    const tables = JSON.parse(readFileSync(new URL('tables.json', root), 'utf8'));
    const slots = new Map<string, string>();
    for (const slot of game.slots) {
        if (slot.kind !== 'sprite2d') continue;
        assert.ok(!slots.has(slot.id), slot.id);
        slots.set(slot.id, slot.file);
    }
    const ids = [
        'front-wash', 'lake-chart', 'score-paper', 'fallen-water', 'thawed-hall',
        'portrait-hero', 'key-art', 'key-execute', 'icon',
        ...tables.bosses.rows.map(({id}) => 'portrait-' + id),
        ...tables.swordForms.rows.map(({art}) => art),
        ...tables.touchButtons.rows.map(({id}) => 'key-' + id)
    ];
    for (const id of ids) assert.match(slots.get(id) ?? '', new RegExp('^assets/' + id + '\\.(?:png|jpg)$'), id);
});
