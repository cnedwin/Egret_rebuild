import type { Catalog } from './data.ts';

// Exports embed the project boot data. Studio serves the same JSON for the selected revision.
export async function projectCatalog():Promise<Catalog> {
  const empty={tables:{},tuning:{}};
  const embedded=(globalThis as typeof globalThis & {__WING_INLINE_BOOT__?:Catalog}).__WING_INLINE_BOOT__;
  if (embedded) return embedded;
  const query=new URLSearchParams(location.search);
  const project=query.get('project');
  if (!project) return empty;
  const url=new URL('/games-live/'+encodeURIComponent(project)+'/boot.json',location.href);
  if (query.has('rev')) url.searchParams.set('rev',query.get('rev')!);
  try {
    const response=await fetch(url);
    return response.ok ? await response.json() : empty;
  } catch {
    return empty;
  }
}
