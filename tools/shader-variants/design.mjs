// SPDX-License-Identifier: Apache-2.0
// A covering design over a flag space with constraints. A space is a list of factors, each with its values, and a
// list of clauses that rows must satisfy. Rows are found by a small satisfiability search (unit propagation and
// backtracking), so a pair of values is counted only when some row that satisfies every clause holds it.
//
// The design a census takes from a space:
//   single  - for every value of every factor, the smallest row that holds it;
//   pair    - greedy rows until every pair of values that some valid row holds is held by a chosen row;
//   maximal - for chosen starting values, a row that turns on every flag it can, in two orders.
// A literal is written 'flag' or '!flag' for a flag, and 'factor=value' or '!factor=value' for a factor of values.

/** A flag: a factor whose values are false and true. */
export const flag = name => ({ name, values: [false, true] });

/** Builds the solver of a space. */
export function createSpace(factors, clauses) {
  const names = new Map(factors.map(factor => [factor.name, factor]));
  if (names.size !== factors.length) throw new TypeError('Factor names must be unique');
  // One variable for each flag, and one for each value of a factor of values.
  const variables = [],
    variableOf = new Map();
  for (const factor of factors) {
    if (isFlag(factor)) variableOf.set(factor.name, variables.push({ factor, value: true }) - 1);
    else
      for (const value of factor.values)
        variableOf.set(factor.name + '=' + value, variables.push({ factor, value }) - 1);
  }
  const literal = text => {
    const negative = text.startsWith('!'),
      key = negative ? text.slice(1) : text;
    const variable = variableOf.get(key);
    if (variable === undefined) throw new TypeError('Unknown literal ' + text);
    return variable * 2 + (negative ? 0 : 1);
  };
  const all = [];
  for (const factor of factors)
    if (!isFlag(factor)) {
      // Exactly one value.
      const values = factor.values.map(value => literal(factor.name + '=' + value));
      all.push(values);
      for (let i = 0; i < values.length; i++)
        for (let j = i + 1; j < values.length; j++) all.push([values[i] ^ 1, values[j] ^ 1]);
    }
  for (const clause of clauses) all.push(clause.map(literal));
  const occurrences = Array.from({ length: variables.length * 2 }, () => []);
  for (const clause of all) for (const lit of clause) occurrences[lit].push(clause);
  // A variable is first tried false, except the first value of a factor of values.
  const preferred = variables.map(({ factor, value }) => (isFlag(factor) ? 0 : factor.values[0] === value ? 1 : 0));

  /** A row that holds every assumption and satisfies every clause, or undefined. */
  function solve(assumptions) {
    const value = new Int8Array(variables.length).fill(-1),
      trail = [],
      queue = [];
    const assign = lit => {
      const variable = lit >> 1,
        truth = lit & 1;
      if (value[variable] !== -1) return value[variable] === truth;
      value[variable] = truth;
      trail.push(variable);
      queue.push(lit);
      return true;
    };
    const propagate = () => {
      while (queue.length) {
        const lit = queue.pop();
        for (const clause of occurrences[lit ^ 1]) {
          let open = -1,
            count = 0,
            satisfied = false;
          for (const other of clause) {
            const truth = value[other >> 1];
            if (truth === -1) {
              count++;
              open = other;
            } else if (truth === (other & 1)) {
              satisfied = true;
              break;
            }
          }
          if (satisfied) continue;
          if (count === 0) {
            queue.length = 0;
            return false;
          }
          if (count === 1) assign(open);
        }
      }
      return true;
    };
    for (const assumption of assumptions) if (!assign(literal(assumption))) return undefined;
    // Clauses with no literal assigned yet are found by the decisions below; check unit clauses first.
    for (const clause of all) if (clause.length === 1 && !assign(clause[0])) return undefined;
    let budget = 200000;
    const decide = () => {
      if (!propagate()) return false;
      if (--budget < 0) throw new Error('The design search ran out of steps');
      const variable = value.indexOf(-1);
      if (variable < 0) return all.every(clause => clause.some(lit => value[lit >> 1] === (lit & 1)));
      for (const truth of [preferred[variable], 1 - preferred[variable]]) {
        const mark = trail.length;
        assign(variable * 2 + truth);
        if (decide()) return true;
        while (trail.length > mark) value[trail.pop()] = -1;
        queue.length = 0;
      }
      return false;
    };
    if (!decide()) return undefined;
    const row = {};
    for (const factor of factors)
      row[factor.name] = isFlag(factor)
        ? value[variableOf.get(factor.name)] === 1
        : factor.values.find(v => value[variableOf.get(factor.name + '=' + v)] === 1);
    return row;
  }
  return { factors, names, solve, literalOf: (name, value) => literalText(names.get(name), value) };
}

function isFlag(factor) {
  return factor.values.length === 2 && factor.values[0] === false && factor.values[1] === true;
}
function literalText(factor, value) {
  if (!factor) throw new TypeError('Unknown factor');
  return isFlag(factor) ? (value ? factor.name : '!' + factor.name) : factor.name + '=' + value;
}

/** Every value of every factor, as [name, value]. */
function valuesOf(space) {
  return space.factors.flatMap(factor => factor.values.map(value => [factor.name, value]));
}
const pairKey = (a, b) => a[0] + '=' + String(a[1]) + '&' + b[0] + '=' + String(b[1]);

/**
 * The single, pair and maximal rows of a space. `maximal` lists starting assignments ({ name: value }); `fixed` names
 * the factors a maximal row keeps at their starting or smallest value. Returns the rows with how each was found, and
 * the pairs the space admits and the design holds.
 */
export function coveringDesign(space, { maximal = [], fixed = [] } = {}) {
  const values = valuesOf(space);
  const assume = assignment => Object.entries(assignment).map(([name, value]) => space.literalOf(name, value));
  const rows = [];
  // Single values.
  const unreachable = [];
  for (const [name, value] of values) {
    const row = space.solve(assume({ [name]: value }));
    if (row) rows.push({ how: 'single', why: name + '=' + String(value), row });
    else unreachable.push(name + '=' + String(value));
  }
  // Pairs the space admits.
  const admitted = [];
  for (let i = 0; i < values.length; i++)
    for (let j = i + 1; j < values.length; j++) {
      const a = values[i],
        b = values[j];
      if (a[0] === b[0]) continue;
      if (space.solve(assume({ [a[0]]: a[1], [b[0]]: b[1] }))) admitted.push([a, b]);
    }
  const holds = (row, [a, b]) => row[a[0]] === a[1] && row[b[0]] === b[1];
  let open = admitted.filter(pair => !rows.some(({ row }) => holds(row, pair)));
  let pairRows = 0;
  while (open.length) {
    const [first, ...rest] = open;
    let assignment = { [first[0][0]]: first[0][1], [first[1][0]]: first[1][1] },
      row = space.solve(assume(assignment));
    for (const pair of rest) {
      if (holds(row, pair)) continue;
      const [a, b] = pair;
      if ((a[0] in assignment && assignment[a[0]] !== a[1]) || (b[0] in assignment && assignment[b[0]] !== b[1]))
        continue;
      const next = { ...assignment, [a[0]]: a[1], [b[0]]: b[1] },
        found = space.solve(assume(next));
      if (found) {
        assignment = next;
        row = found;
      }
    }
    pairRows++;
    rows.push({ how: 'pair', why: 'pairwise row ' + pairRows, row });
    open = open.filter(pair => !holds(row, pair));
  }
  // Maximal rows: every flag turned on that can be, in the declared order and in the reverse order.
  const flags = space.factors.filter(factor => isFlag(factor) && !fixed.includes(factor.name));
  for (const start of maximal)
    for (const order of [flags, [...flags].reverse()]) {
      let assignment = { ...start };
      for (const factor of order) {
        if (factor.name in assignment) continue;
        const next = { ...assignment, [factor.name]: true };
        if (space.solve(assume(next))) assignment = next;
      }
      const row = space.solve(assume(assignment));
      if (row)
        rows.push({
          how: 'maximal',
          why:
            'maximal from ' +
            Object.entries(start)
              .map(([name, value]) => name + '=' + String(value))
              .join(', ') +
            (order === flags ? '' : ', reverse order'),
          row
        });
    }
  const held = new Set();
  for (const { row } of rows)
    for (let i = 0; i < values.length; i++)
      for (let j = i + 1; j < values.length; j++)
        if (holds(row, [values[i], values[j]])) held.add(pairKey(values[i], values[j]));
  return {
    rows,
    unreachableValues: unreachable,
    admittedPairs: admitted.length,
    heldAdmittedPairs: admitted.filter(([a, b]) => held.has(pairKey(a, b))).length
  };
}

/** Rows completed from partial assignments, for profiles: each smallest, or maximal over the flags not fixed. */
export function completeRow(space, assignment, { maximal = false, fixed = [] } = {}) {
  const assume = a => Object.entries(a).map(([name, value]) => space.literalOf(name, value));
  let current = { ...assignment };
  if (maximal)
    for (const factor of space.factors) {
      if (!isFlag(factor) || factor.name in current || fixed.includes(factor.name)) continue;
      const next = { ...current, [factor.name]: true };
      if (space.solve(assume(next))) current = next;
    }
  return space.solve(assume(current));
}
