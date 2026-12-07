import type { Tables } from './content.ts';

export interface Tuning {
    orbitSensitivity: number;
    shellArc: number;
    shellTrail: number;
    bossSweep: number;
    bossSlow: number;
}

type Sheets = { [K in keyof Tables]: { rows: Tables[K] } | Tables[K] };
export function tableRows(sheets: Sheets): Tables {
    return Object.fromEntries(Object.entries(sheets).map(([name, sheet]) => [name, Array.isArray(sheet) ? sheet : sheet.rows])) as unknown as Tables;
}

interface ProjectData { tables: Sheets; tuning: Tuning }

// Wing exposes the project's JSON together in boot.json on a live stage and
// embeds that same document in a standalone game. Loose builds use the two files.
export async function projectDefaults() {
    const inline = (globalThis as typeof globalThis & { __WING_INLINE_BOOT__?: ProjectData }).__WING_INLINE_BOOT__;
    if (inline) return { tables: tableRows(inline.tables), tuning: inline.tuning };
    async function json(name: string) {
        const response = await fetch(new URL('../' + name, import.meta.url));
        if (!response.ok) throw new Error(name + ' ' + response.status);
        return response.json();
    }
    if (new URL(import.meta.url).pathname.includes('/games-live/')) {
        try {
            const revision = new URLSearchParams(location.search).get('rev');
            const boot: ProjectData = await json('boot.json' + (revision ? '?rev=' + encodeURIComponent(revision) : ''));
            return { tables: tableRows(boot.tables), tuning: boot.tuning };
        } catch {
            // Hosts serving the editable project directly also expose its source JSON.
        }
    }
    const [sheets, parameters] = await Promise.all([json('tables.json'), json('tuning.json')]);
    const tuning = Object.fromEntries(parameters.parameters.map(p => [p.key, p.value])) as unknown as Tuning;
    return { tables: tableRows(sheets), tuning };
}
