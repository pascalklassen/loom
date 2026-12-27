// Throwaway: a small typed formula language that looks like Excel. Not Loom code.
const T = (k, x = {}) => ({ k, list: false, ...x });
const fail = (msg, at) => { throw Object.assign(new Error(msg), { at }); };
const kindName = { number: 'a number', text: 'text', date: 'a date', bool: 'yes or no', choice: 'a choice', pages: 'Pages', empty: 'empty' };
const say = t => (t.list && t.k !== 'pages' ? `a list (${t.k})` : kindName[t.k]);
const ERR = c => ({ err: c }), isErr = v => v && typeof v === 'object' && v.err;

function lex(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    const c = s[i]; let m;
    if (/\s/.test(c)) { i++; continue; }
    if (c === '[') { let j = i + 1, n = ''; while (j < s.length && s[j] !== ']') { if (s[j] === "'") j++; n += s[j++]; } if (j >= s.length) fail('A "]" is missing', i); out.push({ t: 'ref', v: n.replace(/^@/, ''), i }); i = j + 1; continue; }
    if (c === '"') { let j = i + 1, n = ''; for (;;) { if (j >= s.length) fail('A closing " is missing', i); if (s[j] === '"') { if (s[j + 1] === '"') { n += '"'; j += 2; continue; } break; } n += s[j++]; } out.push({ t: 'str', v: n, i }); i = j + 1; continue; }
    if ((m = /^\d+(\.\d+)?|^\.\d+/.exec(s.slice(i)))) { out.push({ t: 'num', v: +m[0], i }); i += m[0].length; continue; }
    if ((m = /^[A-Za-z][A-Za-z0-9]*/.exec(s.slice(i)))) { out.push({ t: 'name', v: m[0].toUpperCase(), i }); i += m[0].length; continue; }
    if ((m = /^(<=|>=|<>|[-+*\/^%&=<>(),.])/.exec(s.slice(i)))) { out.push({ t: m[0], i }); i += m[0].length; continue; }
    fail(`"${c}" has no meaning here`, i);
  }
  return [...out, { t: 'end', i: s.length }];
}

// binding strength, as Excel orders them
const BIN = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };
function parse(src) {
  const k = lex(src.replace(/^\s*=/, '')); let p = 0; const take = t => (k[p].t === t ? k[p++] : fail(k[p].t === 'end' ? 'The formula stops too early' : `Expected "${t}"`, k[p].i));
  const atom = () => {
    const x = k[p++]; let n;
    if (x.t === 'num' || x.t === 'str') n = { n: 'lit', v: x.v, i: x.i };
    else if (x.t === 'ref') n = { n: 'ref', path: [x.v], i: x.i };
    else if (x.t === '-' || x.t === '+') n = { n: 'neg', a: unary(), sign: x.t, i: x.i };
    else if (x.t === '(') { n = expr(0); take(')'); }
    else if (x.t === 'name') { if (x.v === 'TRUE' || x.v === 'FALSE') n = { n: 'lit', v: x.v === 'TRUE', i: x.i }; else { take('('); const a = []; if (k[p].t !== ')') do a.push(expr(0)); while (k[p].t === ',' && ++p); take(')'); n = { n: 'call', f: x.v, a, i: x.i }; } }
    else fail(x.t === 'end' ? 'The formula stops too early' : `"${x.t}" can't start a value`, x.i);
    while (n.n === 'ref' && k[p].t === '.') { p++; n.path.push(take('ref').v); }
    while (k[p].t === '%') { p++; n = { n: 'pct', a: n, i: n.i }; }
    return n;
  };
  const unary = () => atom();
  const expr = min => { let l = atom(); while (BIN[k[p].t] > min) { const o = k[p++]; l = { n: 'bin', o: o.t, l, r: expr(BIN[o.t]), i: o.i }; } return l; };
  const e = expr(0); if (k[p].t !== 'end') fail('Something is left over at the end', k[p].i); return e;
}

const num = t => t.k === 'number' || t.k === 'empty';
const flat = a => a.flat(9).filter(v => v !== null && v !== undefined);
const day = (y, m, d) => Date.UTC(y, m - 1, d) / 864e5, ymd = n => { const d = new Date(n * 864e5); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
const addM = (n, m) => { const [y, mo, d] = ymd(n); const last = ymd(day(y, mo + m + 1, 0))[2]; return day(y, mo + m, Math.min(d, last)); };
const round = (x, d) => { const s = Math.sign(x), f = 10 ** d; return s * Math.round(+(Math.abs(x) * f).toPrecision(15)) / f; };
const N = T('number'), X = T('text'), DT = T('date'), BO = T('bool');
const agg = (name, f) => ({ min: 1, type: (a, at) => { a.forEach(t => num(t) || (name !== 'SUM' && t.k === 'date') || fail(`${name} needs numbers, but this is ${say(t)}`, at)); return a[0].k === 'date' ? DT : N; }, run: a => f(flat(a)) });
const fixed = (ks, ret, run) => ({ min: ks.filter(k => k[0] !== '?').length, max: ks.length, type: (a, at, name) => { a.forEach((t, i) => t.k === 'empty' || ks[i].replace('?', '') === 'any' || t.k === ks[i].replace('?', '') || fail(`${name} needs ${kindName[ks[i].replace('?', '')]} here, but this is ${say(t)}`, at)); return ret; }, run: a => (a.some((v, i) => v === null && ks[i][0] !== '?') ? null : run(...a)), each: true });
const same = (a, b, at) => (a.k === 'empty' ? b : b.k === 'empty' || a.k === b.k ? a : fail(`This formula gives ${say(a)} in one case and ${say(b)} in another`, at));
export const FN = {
  SUM: agg('SUM', v => (v.length ? v.reduce((a, b) => a + b) : null)), AVERAGE: agg('AVERAGE', v => (v.length ? v.reduce((a, b) => a + b) / v.length : null)),
  MIN: agg('MIN', v => (v.length ? Math.min(...v) : null)), MAX: agg('MAX', v => (v.length ? Math.max(...v) : null)),
  COUNTA: { min: 1, type: () => N, run: a => flat(a).length }, COUNT: { min: 1, type: () => N, run: a => flat(a).filter(v => typeof v === 'number').length },
  COUNTIF: { min: 2, max: 2, type: ([a, b], at) => (a.list ? (b.k === a.k ? N : fail(`COUNTIF compares ${say(a)} with ${say(b)}`, at)) : fail('COUNTIF needs a list first', at)), run: ([l, x]) => l.filter(v => eq(v, x)).length },
  FILTER: { min: 2, max: 2, type: ([a, b], at) => (a.list && b.list && b.k === 'bool' ? a : fail('FILTER needs a list and a test on that list', at)), run: ([l, t]) => l.filter((_, i) => t[i] === true) },
  IF: { min: 2, max: 3, type: ([c, a, b], at) => (c.k === 'bool' && !c.list ? same(a, b ?? T('empty'), at) : fail(`IF needs a yes or no first, but this is ${say(c)}`, at)), run: ([c, a, b]) => (c === true ? a : b ?? null) },
  IFERROR: { min: 2, max: 2, type: ([a, b], at) => same(a, b, at), run: ([a, b]) => (isErr(a) ? b : a), errs: true },
  AND: { min: 1, type: a => (a.forEach(t => t.k === 'bool' || fail(`AND needs yes or no, but this is ${say(t)}`)), BO), run: a => flat(a).every(v => v === true) }, OR: { min: 1, type: () => BO, run: a => flat(a).some(v => v === true) }, NOT: fixed(['bool'], BO, v => !v),
  ISBLANK: { min: 1, max: 1, type: () => BO, run: ([v]) => v === null || (Array.isArray(v) && !v.length) },
  ROUND: fixed(['number', 'number'], N, round), ABS: fixed(['number'], N, Math.abs), INT: fixed(['number'], N, Math.floor), MOD: fixed(['number', 'number'], N, (a, b) => (b ? a - b * Math.floor(a / b) : ERR('#DIV/0!'))), SQRT: fixed(['number'], N, a => (a < 0 ? ERR('#NUM!') : Math.sqrt(a))),
  TODAY: { min: 0, max: 0, type: () => DT, run: (a, c) => c.today }, DATE: fixed(['number', 'number', 'number'], DT, day), YEAR: fixed(['date'], N, d => ymd(d)[0]), MONTH: fixed(['date'], N, d => ymd(d)[1]), DAY: fixed(['date'], N, d => ymd(d)[2]),
  EDATE: fixed(['date', 'number'], DT, addM), EOMONTH: fixed(['date', 'number'], DT, (d, m) => { const [y, mo] = ymd(d); return day(y, mo + m + 1, 0); }), DAYS: fixed(['date', 'date'], N, (a, b) => a - b),
  WEEKDAY: fixed(['date', '?number'], N, (d, m) => { const s = (((d + 4) % 7) + 7) % 7; return m === 2 ? (s + 6) % 7 + 1 : s + 1; }), ISOWEEKNUM: fixed(['date'], N, d => { const w = (((d + 3) % 7) + 7) % 7, th = d - w + 3; return Math.floor((th - day(ymd(th)[0], 1, 1)) / 7) + 1; }),
  LEN: fixed(['text'], N, s => s.length), LOWER: fixed(['text'], X, s => s.toLowerCase()), UPPER: fixed(['text'], X, s => s.toUpperCase()), TRIM: fixed(['text'], X, s => s.trim().replace(/ +/g, ' ')), LEFT: fixed(['text', '?number'], X, (s, n) => s.slice(0, n ?? 1)), RIGHT: fixed(['text', '?number'], X, (s, n) => s.slice(-(n ?? 1))), MID: fixed(['text', 'number', 'number'], X, (s, a, n) => s.substr(a - 1, n)),
  SUBSTITUTE: fixed(['text', 'text', 'text'], X, (s, a, b) => s.split(a).join(b)), TEXTJOIN: { min: 3, type: () => X, run: ([d, , ...r]) => flat(r).join(d) },
};
const eq = (a, b) => (a === null || b === null ? false : typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : typeof a === 'number' && typeof b === 'number' ? +a.toPrecision(15) === +b.toPrecision(15) : a === b);
const CMP = { '=': eq, '<>': (a, b) => !eq(a, b), '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b };

/** schema: { dbs: { id: { name, props: { id: { name, type, to?, options? } } } } }. Returns the bound tree, its type and what it reads. */
export function compile(src, schema, dbId) {
  const reads = new Set();
  const lookup = (db, name, at) => {
    const D = schema.dbs[db], own = Object.entries(D.props).find(([, p]) => p.name.toLowerCase() === name.toLowerCase()); if (own) return { step: { prop: own[0] }, p: own[1] };
    const inc = Object.entries(schema.dbs).flatMap(([id, d]) => (d.name.toLowerCase() === name.toLowerCase() ? Object.entries(d.props).filter(([, p]) => p.to === db).map(([pid]) => ({ id, pid })) : []));
    if (inc.length > 1) fail(`"${name}" links here in more than one way`, at);
    if (inc.length) return { step: { incoming: inc[0].pid }, p: { type: 'pages', to: inc[0].id } };
    fail(`${D.name} has no Property called "${name}"`, at);
  };
  const lit = (node, other) => { if (other?.k === 'choice' && node.n === 'lit') { const o = Object.entries(other.options).find(([, n]) => n.toLowerCase() === String(node.v).toLowerCase()); if (!o) fail(`"${node.v}" isn't one of its values: ${Object.values(other.options).join(', ')}`, node.i); node.v = o[0]; node.option = other.options; node.type = T('choice', { options: other.options }); } };
  const go = n => {
    switch (n.n) {
      case 'lit': return (n.type = T(typeof n.v === 'number' ? 'number' : typeof n.v === 'boolean' ? 'bool' : 'text'));
      case 'ref': { let db = dbId, list = false, t; n.steps = n.path.map((name, i) => { if (i && !db) fail('Only a link has Properties behind it', n.i); const { step, p } = lookup(db, name, n.i); reads.add(step.prop ?? step.incoming); t = p; if (p.type === 'pages') list = true; db = p.type === 'pages' ? p.to : null; return step; }); return (n.type = T(t.type, { list, options: t.options, to: t.to })); }
      case 'neg': case 'pct': { const t = go(n.a); if (!num(t)) fail(`Expected a number, but this is ${say(t)}`, n.i); return (n.type = t); }
      case 'call': { const f = FN[n.f]; if (!f) fail(`There is no function called ${n.f}`, n.i); const ts = n.a.map(go); if (n.a.length < f.min || n.a.length > (f.max ?? 99)) fail(`${n.f} needs ${f.min === f.max ? f.min : `${f.min} or more`} values`, n.i); if (n.f === 'COUNTIF') { lit(n.a[1], ts[0]); ts[1] = n.a[1].type; } const r = f.type(ts, n.i, n.f); const list = f.each && ts.some(t => t.list); return (n.type = list ? { ...r, list } : r); }
      case 'bin': { const cmp = BIN[n.o] === 1; go(n.l); go(n.r); if (cmp) { lit(n.r, n.l.type); lit(n.l, n.r.type); } const a = n.l.type, b = n.r.type, list = a.list || b.list;
        if (cmp) { if (a.k !== b.k && a.k !== 'empty' && b.k !== 'empty') fail(`This compares ${say(a)} with ${say(b)}`, n.i); return (n.type = T('bool', { list })); }
        if (n.o === '&') return (n.type = T('text', { list }));
        if (a.k === 'date' || b.k === 'date') { if (n.o === '-' && a.k === b.k) return (n.type = T('number', { list })); if ((n.o === '+' || n.o === '-') && (num(a) || num(b)) && !(n.o === '-' && b.k === 'date')) return (n.type = T('date', { list })); fail(`"${n.o}" doesn't work on dates`, n.i); }
        for (const t of [a, b]) if (!num(t)) fail(`"${n.o}" needs numbers, but this is ${say(t)}`, n.i); return (n.type = T('number', { list })); }
    }
  };
  const tree = parse(src), type = go(tree);
  return { tree, type, reads: [...reads], uses: /TODAY/.test(src.toUpperCase()) ? ['today'] : [] };
}

/** Write the formula again from ids, so a rename shows up by itself. */
export function print(n, schema, min = 0) {
  const nameOf = s => { for (const d of Object.values(schema.dbs)) for (const [id, p] of Object.entries(d.props)) { if (id === s.prop) return p.name; if (id === s.incoming) return d.name; } return '?'; };
  const q = s => '[' + s.replace(/['\[\]]/g, "'$&") + ']';
  if (n.n === 'lit') return typeof n.v === 'number' ? String(n.v) : typeof n.v === 'boolean' ? String(n.v).toUpperCase() : JSON.stringify(n.option ? n.option[n.v] : n.v);
  if (n.n === 'ref') return n.steps.map(s => q(nameOf(s))).join('.');
  if (n.n === 'neg') return n.sign + print(n.a, schema, 6); if (n.n === 'pct') return print(n.a, schema, 6) + '%';
  if (n.n === 'call') return `${n.f}(${n.a.map(a => print(a, schema)).join(', ')})`;
  const s = `${print(n.l, schema, BIN[n.o] - 1)} ${n.o} ${print(n.r, schema, BIN[n.o])}`; return BIN[n.o] <= min ? `(${s})` : s;
}

const show = v => (v === true ? 'TRUE' : v === false ? 'FALSE' : String(v));
/** ctx: { get(rowId, propId), incoming(rowId, propId), today } */
export function run(n, row, ctx) {
  const each = (vs, f) => { const len = Math.max(...vs.map(v => (Array.isArray(v) ? v.length : -1))); return len < 0 ? f(vs) : Array.from({ length: len }, (_, i) => f(vs.map(v => (Array.isArray(v) ? v[i] ?? null : v)))); };
  switch (n.n) {
    case 'lit': return n.v;
    case 'ref': { let cur = [row], many = false; for (const s of n.steps) { const next = cur.map(r => (s.incoming ? ctx.incoming(r, s.incoming) : ctx.get(r, s.prop))); if (next.some(Array.isArray)) { many = true; cur = next.flat(); } else cur = next; } return many ? cur : cur[0] ?? null; }
    case 'neg': return each([run(n.a, row, ctx)], ([v]) => (v === null || isErr(v) ? v : n.sign === '-' ? -v : v));
    case 'pct': return each([run(n.a, row, ctx)], ([v]) => (v === null || isErr(v) ? v : v / 100));
    case 'call': { const f = FN[n.f], a = n.a.map(x => run(x, row, ctx)); if (!f.errs && n.f !== 'IF') { const e = a.flat(9).find(isErr); if (e) return e; } if (n.f === 'IF' && isErr(a[0])) return a[0]; return f.each ? each(a, v => f.run(v, ctx)) : f.run(a, ctx); }
    case 'bin': return each([run(n.l, row, ctx), run(n.r, row, ctx)], ([a, b]) => {
      if (isErr(a)) return a; if (isErr(b)) return b;
      if (CMP[n.o]) return n.o === '<>' ? CMP['<>'](a, b) : a === null || b === null ? false : typeof a === 'string' ? CMP[n.o](a.toLowerCase(), b.toLowerCase()) : CMP[n.o](a, b);
      if (n.o === '&') return (a === null ? '' : show(a)) + (b === null ? '' : show(b));
      if (n.o === '+') return a === null ? b : b === null ? a : a + b; if (n.o === '-') return b === null ? a : a === null ? -b : Math.abs(a - b) < 1e-15 * Math.max(Math.abs(a), Math.abs(b)) ? 0 : a - b;
      if (a === null || b === null) return null; if (n.o === '*') return a * b; if (n.o === '^') return a ** b; return b === 0 ? ERR('#DIV/0!') : a / b; });
  }
}
