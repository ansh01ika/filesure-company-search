// Build step: CSV -> data/companies.json
// Keeps the shipped page small and makes the search data auditable.
import { readFileSync, writeFileSync } from 'node:fs';

const csv = readFileSync(new URL('./companies.csv', import.meta.url), 'utf8').trim();
const [head, ...lines] = csv.split('\n');
const cols = head.split(',');
if (cols.join(',') !== 'company_number,name,old_name,state,incorporated,status,paid_up_capital_inr') {
  throw new Error('Unexpected CSV header: ' + cols.join(','));
}

const rows = lines.map((line) => {
  const cells = [];
  let cur = '', inQ = false;
  for (const ch of line) {
    if (ch === '"') { inQ = !inQ; continue; }
    if (ch === ',' && !inQ) { cells.push(cur); cur = ''; continue; }
    cur += ch;
  }
  cells.push(cur);
  if (cells.length !== cols.length) throw new Error('Bad row: ' + line);
  const [company_number, name, old_name, state, incorporated, status, paid_up_capital_inr] = cells.map((c) => c.trim());
  return { n: company_number, name, old: old_name || '', state, inc: incorporated, status, cap: Number(paid_up_capital_inr) };
});

if (rows.length !== 600) throw new Error('Expected 600 companies, got ' + rows.length);

const states = [...new Set(rows.map((r) => r.state))].sort();
const statuses = ['Active', 'Amalgamated', 'Strike Off', 'Under Liquidation'].filter((s) => rows.some((r) => r.status === s));

writeFileSync(new URL('./companies.json', import.meta.url),
  JSON.stringify({ generated: new Date().toISOString().slice(0, 10), states, statuses, companies: rows }));
console.log(`built data/companies.json: ${rows.length} companies, ${states.length} states, ${statuses.length} statuses`);
