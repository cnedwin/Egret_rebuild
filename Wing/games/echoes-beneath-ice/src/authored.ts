import type tableFile from '../tables.json';
import type tuningFile from '../tuning.json';

type PublishedData = {
    tables: typeof tableFile;
    tuning: Record<string, number>;
};

async function publishedData(): Promise<PublishedData> {
    // Standalone Wing exports embed their boot document. The live stage serves it beside game.mjs.
    type BootHost = { __WING_INLINE_BOOT__?: PublishedData };
    const embedded = (globalThis as BootHost).__WING_INLINE_BOOT__
        ?? (typeof window !== 'undefined' && (window as BootHost).__WING_INLINE_BOOT__);
    if (embedded) return embedded;
    if (typeof window !== 'undefined') {
        const url = new URL('../boot.json', import.meta.url);
        const revision = new URLSearchParams(window.location.search).get('rev');
        if (revision) url.searchParams.set('rev', revision);
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error('无法读取冰湖行程 / Could not load the lake journey');
        return response.json();
    }

    // The rule runner opens the original project files and needs neither a server nor the renderer.
    const tablesPath = '../tables.json';
    const tuningPath = '../tuning.json';
    const [{ default: tables }, { default: sliders }] = await Promise.all([
        import(tablesPath, { with: { type: 'json' } }),
        import(tuningPath, { with: { type: 'json' } })
    ]) as [{ default: typeof tableFile }, { default: typeof tuningFile }];
    return { tables, tuning: Object.fromEntries(sliders.parameters.map(row => [row.key, row.value])) };
}

export const authored = await publishedData();
