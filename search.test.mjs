// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { search, suggestions, normalise, coreName, levenshtein, phonetic, looksLikeCompanyNumber } from './search.js';

const data = JSON.parse(readFileSync(new URL('./companies.json', import.meta.url), 'utf8'));
const C = data.companies;
const top = (q, f) => search(C, q, f)[0]?.company;

test('data shape: 600 companies, 10 states, 4 statuses', () => {
  assert.equal(C.length, 600);
  assert.equal(data.states.length, 10);
  assert.equal(data.statuses.length, 4);
});

test('normalise folds case, punctuation and accents', () => {
  assert.equal(normalise('  Chandika  Textiles, Pvt. Ltd. '), 'chandika textiles pvt ltd');
  assert.equal(normalise('A & B'), 'a and b');
});

test('coreName drops the legal tail', () => {
  assert.equal(coreName('Chandika Textiles Private Limited'), 'chandika textiles');
  assert.equal(coreName('Orchidale Electricals (India) Private Limited'), 'orchidale electricals');
});

test('levenshtein and phonetic behave', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(phonetic('Patel'), phonetic('Patell'));
});

test('company number is detected and matched exactly', () => {
  assert.ok(looksLikeCompanyNumber('U63241UP2023PTC100000'));
  assert.ok(looksLikeCompanyNumber('PTC100274'));
  assert.ok(!looksLikeCompanyNumber('chandika'));
  assert.equal(top('U63241UP2023PTC100000').n, 'U63241UP2023PTC100000');
});

test('part of a company number finds it', () => {
  const hits = search(C, 'PLC100137').map((r) => r.company.n);
  assert.ok(hits.includes('U26441RJ1988PLC100137'), 'partial number should match');
});

test('a misspelt name still finds the company', () => {
  assert.match(top('chandka textiles').name, /^Chandika Textiles/);
});

test('an extra letter does not lose the match', () => {
  assert.match(top('Chandikaa Texiles').name, /^Chandika Textiles/);
});

test('a former name finds the company that used to hold it', () => {
  const rows = search(C, 'Yashodeep Infra');
  assert.ok(rows.some((r) => r.company.old === 'Yashodeep Infra Limited'), 'former-name row missing');
});

test('exact name beats a looser match', () => {
  assert.equal(search(C, 'Falconry Software Private Limited')[0].company.name, 'Falconry Software Private Limited');
});

test('duplicate names are all returned, so the user can tell them apart', () => {
  const rows = search(C, 'Chandika Textiles Private Limited').filter((r) => r.company.name === 'Chandika Textiles Private Limited');
  assert.ok(rows.length >= 2, 'expected the same-name twins');
  assert.equal(new Set(rows.map((r) => r.company.n)).size, rows.length);
});

test('state and status filters narrow the set', () => {
  const all = search(C, 'Textiles').length;
  assert.ok(search(C, 'Textiles', { states: ['Kerala'] }).length < all);
  assert.deepEqual([...new Set(search(C, 'Textiles', { statuses: ['Active'] }).map((r) => r.company.status))], ['Active']);
});

test('no result is a real answer, not an exception', () => {
  assert.equal(search(C, 'zzzz qqqq').length, 0);
  assert.deepEqual(suggestions(C, 'zzzz qqqq'), []);
});

test('empty query lists the whole register', () => {
  assert.equal(search(C, '').length, 600);
});

test('a single letter only matches names that start with it', () => {
  const rows = search(C, 'a');
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => normalise(r.company.name).startsWith('a') || normalise(r.company.old || '').startsWith('a')));
});

test('a very long query does not break the search', () => {
  assert.doesNotThrow(() => search(C, 'chandika textiles '.repeat(40)));
});

test('suggestions come back for a near miss', () => {
  assert.ok(suggestions(C, 'Chandka Textile', 3).length > 0);
});
