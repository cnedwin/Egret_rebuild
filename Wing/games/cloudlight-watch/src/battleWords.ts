import { framePoint, type cameraFrame } from './camera.ts';
import type { Content } from './content.ts';
import type { Game } from './data.ts';
import { corner } from './edges.ts';
import { amber, ivory, outline } from './interface.ts';
import type { Fact } from './rules.ts';
import type { Run } from './state.ts';

type Text = ReturnType<Game['text']>;
type Frame = ReturnType<typeof cameraFrame>;

// The figure takes the colour of the weapon that struck: gunpowder, frost, lightning, or plain ivory for a bolt.
const powder = 0xffb066, rime = 0xaeeeff, storm = 0xd8c6ff, hurt = 0xff9a86;
const life = .82, room = 14;
// A shell that lands in a crowd raises several figures at one place: they open like a fan instead of a pile.
const fan = [[0, 0], [50, 10], [-50, 10], [96, 28], [-96, 28]];

/**
 * Damage and sand that rise from the enemy. Words over the battle carry an outline, drawn into the letters, so they
 * read on cloud, stone and fire alike, and cost no filter. Hits on one enemy close together add up to one figure, and
 * so does the sand of enemies that fall together.
 */
export function battleFigures(g: Game, c: Content, run: Run) {
    const layer = g.sprite(undefined, g.ui);
    layer.touchEnabled = false;
    // A fact names an enemy by its number, and one that fell has already left the run.
    const species = new Map<number, string>();
    const pool = Array.from({ length: room }, () => ({
        // `retainLastText` keeps a figure on screen while the larger sum of the next hit is being drawn.
        text: g.text('', { x: 0, y: 0, size: 26, bold: true, align: 'center', baseline: 'middle', stroke: 5, strokeColor: outline, layer,
            retainLastText: true }) as Text,
        id: -1, amount: 0, coin: false, x: 0, y: 0, z: 0, age: life, dx: 0, dy: 0
    }));
    for (const entry of pool) entry.text.visible = false;
    function tell(fact: Fact, coin: boolean, color: number) {
        const amount = fact.amount ?? 0;
        if (amount <= 0) return;
        const near = (e: (typeof pool)[number]) => e.coin === coin && e.age < .34 && Math.hypot(e.x - (fact.x ?? 0), e.z - (fact.z ?? 0)) < 1.7;
        const beside = pool.filter(near);
        let entry = pool.find(e => e.id === fact.id && e.coin === coin && e.age < .34)
            ?? (coin || beside.length >= fan.length ? beside[0] : undefined);
        if (entry) {
            entry.amount += amount;
            entry.age = Math.min(entry.age, .10);
        } else {
            entry = pool.reduce((oldest, e) => e.age > oldest.age ? e : oldest);
            const [dx, dy] = coin ? [30, 32] : fan[beside.length];
            Object.assign(entry, { id: fact.id ?? -1, amount, coin, x: fact.x, z: fact.z, age: 0, dx, dy });
            const kind = c.enemies[species.get(entry.id) ?? ''];
            entry.y = (coin ? 1.0 : 1.35) + (kind?.height ?? 0) + (kind?.boss ? 1.5 : 0);
            // The figure this text showed last belongs to another enemy.
            entry.text.text = '';
            entry.text.color = color;
            entry.text.size = coin ? 24 : Math.round(Math.min(36, 22 + 2.9 * Math.log2(1 + entry.amount / 9)));
        }
        entry.text.text = (coin ? '+' : '') + Math.round(entry.amount);
    }
    return {
        /** Reads the facts of a step: a hit, and the lightning or frost that the same enemy felt in it. */
        read(facts: readonly Fact[]) {
            for (const fact of facts) {
                if (fact.kind === 'die') tell(fact, true, amber);
                if (fact.kind !== 'hit') continue;
                const felt = (kind: Fact['kind']) => facts.some(other => other.kind === kind && other.id === fact.id);
                tell(fact, false, fact.sourceId !== undefined ? powder : felt('arc') ? storm : felt('frost') ? rime : ivory);
            }
        },
        draw(seconds: number, frame: Frame, shown: boolean, calm: boolean) {
            layer.visible = shown;
            for (const foe of run.foes) species.set(foe.id, foe.type);
            for (const entry of pool) {
                entry.age += seconds;
                const { text, age } = entry;
                text.visible = age < life;
                if (!text.visible || !shown) continue;
                const place = framePoint(frame, entry.x, entry.y, entry.z, c.level.lens);
                const u = age / life, landed = Math.min(1, age / .12);
                text.x = place.x + entry.dx;
                text.y = place.y - (calm ? 14 : 46 * (1 - (1 - u) ** 2)) + entry.dy;
                text.scaleX = text.scaleY = calm ? 1 : 1.42 - .42 * landed * (2 - landed);
                text.alpha = Math.min(1, (1 - u) / .28);
            }
        }
    };
}

/** The large line that opens a wave, pays for one, or tells what the whale does. */
export function battleBanner(g: Game) {
    const layer = corner(g, 'middle', 'top');
    const block = g.sprite(undefined, layer);
    block.x = 480;
    block.y = 172;
    // One flat gradient, darkest under the words and gone before its edge, instead of a plate over the island.
    const band = g.sprite(p => p.beginRadialGradientFill(0, 4, 400, [
        { offset: 0, color: outline, alpha: .74 }, { offset: .42, color: outline, alpha: .56 },
        { offset: .74, color: outline, alpha: .2 }, { offset: 1, color: outline, alpha: 0 }
    ], 96).drawRect(-400, -92, 800, 192).endFill(), block);
    band.touchEnabled = false;
    const words = g.text('', { x: 0, y: -14, size: 54, bold: true, align: 'center', baseline: 'middle', color: ivory, layer: block,
        stroke: 7, strokeColor: outline });
    const under = g.text('', { x: 0, y: 31, size: 24, bold: true, align: 'center', baseline: 'middle', color: amber, layer: block,
        stroke: 5, strokeColor: outline });
    layer.visible = false;
    let age = 0, stay = 0;
    return {
        tell(title: string, detail = '', color = ivory, seconds = 1.7) {
            words.text = title;
            words.color = color;
            under.text = detail;
            words.y = detail ? -14 : 0;
            words.scaleX = Math.min(1, 860 / Math.max(1, words.width));
            words.scaleY = words.scaleX;
            under.scaleX = under.scaleY = Math.min(1, 800 / Math.max(1, under.width));
            age = 0;
            stay = seconds;
        },
        hurt,
        draw(seconds: number, shown: boolean, calm: boolean) {
            age += seconds;
            layer.visible = shown && age < stay;
            if (!layer.visible) return;
            const opened = Math.min(1, age / .2), left = Math.min(1, (stay - age) / .34);
            layer.alpha = Math.min(opened, left);
            const size = calm ? 1 : 1 + .3 * (1 - opened) ** 2;
            block.scaleX = block.scaleY = size;
        }
    };
}
