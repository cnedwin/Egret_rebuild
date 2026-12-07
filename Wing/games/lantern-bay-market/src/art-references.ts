type ArtRow = { id: string; slot?: string; facades?: string[] };

/** Catch a content row referencing an undeclared sprite before publication. */
export function checkArtReferences(tables: Record<string, {rows: ArtRow[]}>, slots: ReadonlySet<string>) {
  const pictured = new Set(['items', 'generators', 'residents', 'decorations']);
  for (const [table, {rows}] of Object.entries(tables)) {
    for (const row of rows) {
      const refs = pictured.has(table) || 'slot' in row ? [row.slot] : [];
      for (const id of [...refs, ...(row.facades ?? [])]) {
        if (!id || !slots.has(id)) throw Error(table + '.' + row.id + ' references missing sprite slot ' + id);
      }
    }
  }
}
