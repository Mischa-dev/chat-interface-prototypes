/** Bounded recursive-descent arithmetic. No JS evaluation, property access or assignments. */
type Node = { n: number } | { name: string } | { op: string; args: Node[] };
const functions: Record<string, { min: number; max: number; run: (...n: number[]) => number }> = {
  min: { min: 1, max: 16, run: Math.min }, max: { min: 1, max: 16, run: Math.max },
  round: { min: 1, max: 1, run: Math.round }, abs: { min: 1, max: 1, run: Math.abs },
  sqrt: { min: 1, max: 1, run: Math.sqrt }, pow: { min: 2, max: 2, run: Math.pow },
  log: { min: 1, max: 1, run: Math.log }
};
export function compileExpression(source: string, names: string[]): (values: Record<string, number>) => number {
  if (source.length > 500) throw new Error('Expression is too long');
  const tokens = source.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_][a-zA-Z_0-9]*|[+\-*/^(),]|\s+|./g)?.filter(t => !/^\s+$/.test(t)) ?? [];
  if (!tokens.length || tokens.length > 200) throw new Error('Invalid expression size');
  let i = 0, depth = 0;
  const take = (t: string) => tokens[i] === t ? (i++, true) : false;
  function primary(): Node {
    if (++depth > 32) throw new Error('Expression nested too deeply');
    let node: Node;
    const t = tokens[i++];
    if (t === '(') { node = sum(); if (!take(')')) throw new Error('Expected )'); }
    else if (/^(?:\d|\.\d)/.test(t ?? '') && Number.isFinite(Number(t))) node = { n: Number(t) };
    else if (Object.hasOwn(functions, t ?? '') && take('(')) {
      const args: Node[] = [];
      if (!take(')')) { do { args.push(sum()); } while (take(',')); if (!take(')')) throw new Error('Expected )'); }
      const fn = functions[t];
      if (args.length < fn.min || args.length > fn.max) throw new Error(`Wrong argument count for ${t}`);
      node = { op: t, args };
    } else if (names.includes(t)) node = { name: t };
    else throw new Error(`Unknown expression token: ${t ?? 'end'}`);
    depth--; return node;
  }
  function power(): Node { const left = primary(); return take('^') ? { op: '^', args: [left, unary()] } : left; }
  function unary(): Node { if (take('+')) return unary(); if (take('-')) return { op: 'neg', args: [unary()] }; return power(); }
  function product(): Node { let n = unary(); while (tokens[i] === '*' || tokens[i] === '/') { const op = tokens[i++]; n = { op, args: [n, unary()] }; } return n; }
  function sum(): Node { let n = product(); while (tokens[i] === '+' || tokens[i] === '-') { const op = tokens[i++]; n = { op, args: [n, product()] }; } return n; }
  const root = sum();
  if (i !== tokens.length) throw new Error(`Unexpected token: ${tokens[i]}`);
  function evaluate(n: Node, values: Record<string, number>): number {
    if ('n' in n) return n.n;
    if ('name' in n) { const v = Object.hasOwn(values, n.name) ? values[n.name] : NaN; if (!Number.isFinite(v)) throw new Error(`Missing input: ${n.name}`); return v; }
    const a = n.args.map(x => evaluate(x, values));
    let v: number;
    switch (n.op) {
      case '+': v = a[0] + a[1]; break; case '-': v = a[0] - a[1]; break;
      case '*': v = a[0] * a[1]; break; case '/': v = a[0] / a[1]; break;
      case '^': v = Math.pow(a[0], a[1]); break; case 'neg': v = -a[0]; break;
      default: v = functions[n.op].run(...a);
    }
    if (!Number.isFinite(v)) throw new Error('Result is outside the finite numeric range');
    return v;
  }
  return values => evaluate(root, values);
}
