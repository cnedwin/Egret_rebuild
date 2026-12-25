import type { Research } from '../content.ts';
import { buyResearch, campaign, islandContent, researchStatus, type Game, type Wing } from '../data.ts';
import { music } from '../audio.ts';
import { action, availability, art, backdrop, bar, bundled, change, figures, ivory, muted, amber, panel, label } from '../interface.ts';
import { corner, coverWindow } from '../edges.ts';
import { researchPreview } from '../research.ts';
import { workshopTour } from '../workshopTour.ts';

type Origin = 'title' | 'chart' | 'landfall' | 'end' | 'finale';
let returnScene: Origin = 'chart';

export function openWorkshop(w: Wing, origin: Origin) {
    returnScene = origin;
    void w.scenes.goto('workshop');
}

const verdigris = 0x86d7c1;
const levels = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];

function statValue(node: Research, value: number) {
    if (node.effect === 'chainRetention') return Number((value * 100).toFixed(6)) + '%';
    const seconds = ['reloadFactor', 'slowDuration', 'revealDuration'].includes(node.effect);
    return String(Number(value.toFixed(6))) + (seconds ? ' s' : '');
}

export function registerWorkshop(w: Wing) {
    let step = (_dt: number) => {};
    w.scenes.register('workshop', {
        label: w.text('workshop'),
        async setup(g: Game) {
            step = () => {};
            g.timeScale = 1;
            music(g, 'calm');
            const c = islandContent(campaign.selectedIsland);
            const research = c.research;
            const lines = c.disciplines.map(discipline => ({
                discipline,
                nodes: research.filter(n => n.line === discipline.id).sort((a, b) => a.rank - b.rank)
            }));
            let selected = research.find(n => researchStatus(n.id) === 'available') ?? research[0];
            let departed = false, elapsed = 0, saveFailed = false;
            const leave = () => {
                if (!departed) {
                    departed = true;
                    void w.scenes.goto(returnScene);
                }
            };
            const illustrations: Promise<unknown>[] = [];
            illustrations.push(backdrop(g, w.asset('workshop-back') ?? bundled('workshop-back')));
            coverWindow(g, panel(g, 0, 0, 960, 540, 0x071921, .44), false);
            bar(g, 0, 85, 0x102632, .97, 'top');
            const heading = corner(g, 'left', 'top'), store = corner(g, 'right', 'top');
            action(g,w, '‹  ' + w.text('back'), 77, 43, 117, leave, 'text', heading);
            label(g, w.text('workshop'), 154, 7, 31, ivory, true, 'left', { layer: heading });
            label(g, w.text('nextRunEffect'), 155, 53, 16, muted, false, 'left', { layer: heading });
            illustrations.push(art(g, w.asset('hud-wick') ?? bundled('hud-wick'), 746, 33, 37, 37, store));
            const purse = label(g, '', 774, 17, 25, amber, true, 'left', { layer: store });

            const nodeViews = new Map<string, {
                outline: ReturnType<typeof panel>;
                wire?: ReturnType<typeof panel>;
                button: ReturnType<Game['button']>;
                statusMark: ReturnType<typeof label>;
            }>();
            const counts: ReturnType<typeof label>[] = [];
            const xAt = (i: number) => 20 + 199 * i;
            const yAt = (i: number) => 197 + Math.min(85, 286 / Math.max(1, ...lines.map(line => line.nodes.length - 1))) * i;

            for (const [col, {discipline, nodes}] of lines.entries()) {
                const x = xAt(col);
                panel(g, x, 98, 188, 417, 0x0c2631, .86);
                illustrations.push(art(g, w.asset('research-' + discipline.id) ?? bundled('research-' + discipline.id), x + 29, 133, 46));
                label(g, discipline[w.language], x + 56, 106, 20, ivory, true);
                counts.push(label(g, '', x + 57, 131, 15, muted));
                for (const [row, node] of nodes.entries()) {
                    const y = yAt(row);
                    let wire: ReturnType<typeof panel> | undefined;
                    if (row > 0) {
                        const from = yAt(row - 1) + 38;
                        const length = y - 38 - from;
                        panel(g, x + 91, from, 6, length, 0x496064);
                        wire = panel(g, x + 91, from, 6, length, verdigris);
                    }
                    const outline = panel(g, x + 5, y - 40, 178, 80, amber);
                    const button = g.button(node[w.language], {
                        x: x + 94, y, width: 172, height: 76, size: 21, color: 0x24424d, textColor: ivory
                    }, () => { g.sfx.play('button'); select(node.id); });
                    const statusMark = label(g, '', x + 14, y - 38, 12, verdigris, true);
                    statusMark.touchEnabled = false;
                    nodeViews.set(node.id, {outline, button, wire, statusMark});
                }
            }

            panel(g, 627, 98, 314, 417, 0x0b2732, .97);
            panel(g, 627, 98, 314, 3, amber);
            const tier = label(g, '', 649, 118, 16, amber, true);
            const name = label(g, '', 648, 151, 32, ivory, true);
            const effect = label(g, '', 649, 190, 17, muted);
            panel(g, 646, 282, 276, 72, 0x173744);
            const metric = label(g, '', 659, 286, 16, muted);
            const preview = figures(g, 659, 331, { size: 24 });
            const prerequisite = label(g, '', 649, 361, 17, muted);
            const buyButton = action(g,w,w.text('researchBuy'),784,474,284,buy,'primary');
            function reason() {
                const status = researchStatus(selected.id);
                if (status === 'locked') {
                    const parent = research.find(n => n.id === selected.requires);
                    return w.text('requiresNode') + ' · ' + (parent?.[w.language] ?? '');
                }
                if (status === 'unaffordable') return w.text('missingWicks') + ' · ' + w.text('wickBalance',{n:campaign.wicks}) + ' / ' + selected.cost;
                return status === 'owned' ? w.text('researchOwned') : '';
            }

            function refresh() {
                const status = researchStatus(selected.id);
                const zh = w.language === 'zh';
                const data = selected[zh ? 'descriptionZh' : 'descriptionEn'].split('\n');
                const parent = research.find(n => n.id === selected.requires);
                const description = data[0];
                // Long English descriptions wrap at a whole word on the detail card.
                effect.text = !zh ? description.replace(/(.{1,25})(?:\s+|$)/g, '$1\n').trim() : description;
                tier.text = selected[zh ? 'lineZh' : 'lineEn'] + '   /   ' + w.text('levelOf', {n: levels[selected.rank - 1] ?? selected.rank});
                name.text = selected[w.language];
                metric.text = data[1];
                const earlier = status === 'owned' ? campaign.learned.filter(id => id !== selected.id) : campaign.learned;
                const {before, after} = researchPreview(c, earlier, selected);
                preview.set(change('{n}', statValue(selected, before), statValue(selected, after), status === 'owned' ? verdigris : amber));
                prerequisite.text = parent ? (campaign.learned.includes(parent.id) ? '✓  ' : '◇  ')
                    + parent[w.language] : '◇   →   ' + selected[w.language];
                purse.text = w.text('wickBalance', {n: campaign.wicks});
                const why = reason();
                buyButton.text = saveFailed ? w.text('saveFailed') : status === 'owned' ? w.text('researchOwned')
                    : w.text('researchBuy') + ' · ' + w.text('wickBalance', {n:selected.cost});
                availability(buyButton, why);
                lines.forEach(({nodes}, i) => {
                    counts[i].text = nodes.filter(n => campaign.learned.includes(n.id)).length + ' / ' + nodes.length;
                    for (const node of nodes) {
                        const v = nodeViews.get(node.id)!;
                        const state = researchStatus(node.id);
                        v.outline.visible = node === selected;
                        if (v.wire) v.wire.visible = state === 'owned';
                        v.statusMark.text = (levels[node.rank - 1] ?? node.rank) + (state === 'owned' ? '  ✓' : '');
                        v.statusMark.color = state === 'owned' ? verdigris : muted;
                        v.button.label.color = state === 'owned' ? verdigris : node === selected ? amber : ivory;
                        v.button.alpha = state === 'locked' && node !== selected ? .73 : 1;
                    }
                });
            }
            function select(id: string) {
                if (departed || w.pause.paused) return;
                const node = research.find(n => n.id === id);
                if (!node || selected === node) return;
                selected = node;
                saveFailed = false;
                g.sfx.play('focus');
                refresh();
            }
            function buy() {
                if (departed || w.pause.paused) return;
                const result = buyResearch(w, selected.id);
                saveFailed = result === 'saveFailed';
                refresh();
                if (result !== 'purchased') {
                    w.ui.toast(saveFailed ? w.text('saveFailed') : reason());
                    g.sfx.play('deny');
                    return;
                }
                g.sfx.play('research', {pitch: 1 + (selected.rank - 1) * .12});
                if (!g.reducedMotion) {
                    const view = nodeViews.get(selected.id)!;
                    const highlight = view.wire ?? view.outline;
                    highlight.alpha = .18;
                    g.tween(highlight).to({alpha: 1}, .42, 'quadOut');
                }
            }
            refresh();
            step = dt => {
                if (departed || w.pause.paused) return;
                elapsed += dt;
                const col = lines.findIndex(line => line.discipline.id === selected.line);
                const row = lines[col].nodes.indexOf(selected);
                const key = g.keys;
                const dx = key.pressed('left', 'pad:left') ? -1 : key.pressed('right', 'pad:right') ? 1 : 0;
                const dy = key.pressed('up', 'pad:up') ? -1 : key.pressed('down', 'pad:down') ? 1 : 0;
                if (dx || dy) {
                    const next = lines[(col + dx + lines.length) % lines.length].nodes;
                    select(next[(row + dy + next.length) % next.length].id);
                }
                if (key.pressed('backspace', 'pad:b')) { leave(); return; }
                if (key.pressed('space', 'enter', 'pad:a')) buy();
                workshopTour(w, dt, elapsed, selected.id, select, buy, leave);
            };
            await Promise.all(illustrations);
        },
        update(dt) { step(dt); }
    });
}
