import { serial } from './cases.mjs';
const near = (a, b, exact) => a === b || (!exact && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)));
const now = new Date(); export const todaySerial = serial(now.getFullYear(), now.getMonth() + 1, now.getDate());
export function same(got, want, c = {}) {
  if (want === 'TODAY') return got === todaySerial;
  if (Array.isArray(want)) return Array.isArray(got) && got.length === want.length && want.every((r, i) => Array.isArray(got[i]) && got[i].length === r.length && r.every((v, j) => same(got[i][j], v, c)));
  if (want && typeof want === 'object') return !!got && got.error === want.error;
  if (typeof want === 'number') return typeof got === 'number' && near(got, want, c.exact);
  return got === want;
}
export const show = v => v === undefined ? 'undefined' : v && v.error ? v.error : JSON.stringify(v);
