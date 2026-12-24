// SPDX-License-Identifier: Apache-2.0
import { ROUNDING } from './compare-judge.mjs';

/** The page that shows the pictures of both sides of a comparison next to each other. */

const escape = text => String(text).replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);
const rank = { different: 0, covered: 1, unsteady: 2, close: 3, same: 4 };

const style = `body { font: 15px/1.5 system-ui, sans-serif; margin: 24px; color: #1c2430; background: #f4f6f8 }
section { background: #fff; border-left: 5px solid #2e9e6b; border-radius: 6px; padding: 12px 16px; margin: 16px 0 }
section.close { border-color: #c9a227 } section.different { border-color: #d0402b }
section.unsteady, section.covered { border-color: #7b8794 }
section div { display: flex; gap: 12px; flex-wrap: wrap } figure { margin: 0; flex: 1 1 240px; max-width: 480px }
h1, h2 { line-height: 1.25 } h2 { font-size: 16px } small { font-weight: 400; color: #5b6776 } img { width: 100%; background: #dfe4ea }
table { border-collapse: collapse; background: #fff } td, th { border: 1px solid #dfe4ea; padding: 4px 10px; text-align: left; vertical-align: top; overflow-wrap: anywhere }`;

export function reportPage(result) {
  const { status, against, pictures, classicEngine, engine, view, states, sounds, errors, failures } = result;
  const titles = {
    old: `Egret ${classicEngine}${against === 'port' ? ', this port on its own renderer' : ''}`,
    new: `Egret ${engine}`
  };
  const row = one => {
    const picture = (side, title) =>
      `<figure><img loading="lazy" src="${side}-${encodeURIComponent(one.file)}.png" alt=""><figcaption>${escape(title)}</figcaption></figure>`;
    const taken = ['old', 'new'].filter(side => side !== one.missing);
    const shown = taken.map(side =>
      picture(
        side,
        side === 'new' && one.status === 'covered' ? "The project's own renderer, in place of Egret 7" : titles[side]
      )
    );
    if (!one.missing && !one.sizes && one.largest > ROUNDING) shown.push(picture('diff', 'Difference'));
    const what = one.missing
      ? `only the ${taken[0]} side took this picture`
      : `${one.status}, largest difference ${one.largest} of 255`;
    return `<section class="${one.status}"><h2>${escape(one.name)} <small>${what}</small></h2><div>${shown.join('')}</div></section>`;
  };
  const notes = [
    ...result.notes,
    ...failures.old.map(line => `The old side stopped: ${line}`),
    ...failures.new.map(line => `The new side stopped: ${line}`),
    ...errors.new.map(line => `Only with Egret 7: ${line}`),
    ...(sounds.difference ? [`Sounds differ from number ${sounds.difference.at + 1} on.`] : [])
  ];
  const differing = new Set(states.different.map(one => one.name)),
    values = [
      ...states.different.map(one => [one.name, JSON.stringify(one.old), JSON.stringify(one.new)]),
      ...Object.entries(states.values ?? {})
        .filter(([name]) => !differing.has(name))
        .map(([name, value]) => [name, JSON.stringify(value), 'the same'])
    ];
  const table = values.length
    ? `<h2>Values</h2>\n<table><tr><th></th><th>${escape(titles.old)}</th><th>${escape(titles.new)}</th></tr>${values
        .map(
          ([name, ...sides]) =>
            `<tr><th>${escape(name)}</th>${sides.map(one => `<td>${escape(one)}</td>`).join('')}</tr>`
        )
        .join('')}</table>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Egret ${escape(classicEngine)} and Egret ${escape(engine)}: ${status}</title>
<style>
${style}
</style>
<h1>${status === 'same' ? 'Every picture is the same' : `Result: ${status}`}</h1>
<p>${pictures.same} same, ${pictures.close} close, ${pictures.different} different, ${pictures.unsteady} that also differ between two runs of the old side, ${pictures.covered} not drawn by Egret 7. View ${escape(view)}.</p>
${notes.length ? `<ul>${notes.map(line => `<li>${escape(line)}</li>`).join('')}</ul>` : ''}
${[...pictures.list]
  .sort((one, other) => rank[one.status] - rank[other.status])
  .map(row)
  .join('\n')}
${table}
</html>
`;
}
