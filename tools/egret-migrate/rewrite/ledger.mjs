// SPDX-License-Identifier: Apache-2.0
/** What a study leaves for those who go on with it: the settings of the page, and the ledger that a rewrite fills in. */

/** The ledger that a rewrite fills in: for every unit and everything it does, where it went and what became of it. */
export function blankLedger(units) {
  const blank = { at: '', status: '', note: '' };
  return {
    schemaVersion: 1,
    about:
      'at: where it is now: a file of the rewrite, file:line, or file#words that stand in it, such as the name of a function, which stay right as lines move; several with commas between them. status: done, changed (note: what is different and why) or dropped (note: why). A dropped unit settles everything in it. differences: what `review` calls different and is so on purpose, by the name of the screen, the sound or the value in its report, each with the reason.',
    differences: {},
    units: Object.fromEntries(
      units
        .filter(unit => unit.kind !== 'adapter')
        .map(({ id, does }) => [
          id,
          {
            ...blank,
            does: Object.fromEntries(
              does.map(one => [
                one.id,
                { what: one.what, ...blank, ...(one.unused && { note: 'Nothing calls it in the original.' }) }
              ])
            )
          }
        ])
    )
  };
}

/**
 * The settings of a page as it tells them. Where a script puts them together, its source holds pieces of code in their
 * place: then it is what the page said when it `ran`, or nothing.
 */
export function settingsOf(written, ran = {}) {
  const isCode = value => /["'`+<>(){}$]/.test(value);
  return Object.fromEntries(
    Object.entries({ ...ran, ...written }).flatMap(([name, value]) => {
      const told = isCode(value) ? ran[name] : value;
      return told === undefined ? [] : [[name, told]];
    })
  );
}
