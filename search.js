// Pure search engine. No DOM, no globals: everything here is testable in node.
// The page passes records in and gets ranked matches back.

const LEGAL = [
  'private limited', 'pvt ltd', 'pvt. ltd.', 'limited', 'ltd', 'llp',
  'and sons', 'and co', 'and company', 'india', 'indian',
];

export function normalise(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// The name people type is rarely the full registered name: drop the legal tail
// so "chandika textiles" and "Chandika Textiles Private Limited" meet in the middle.
export function coreName(name) {
  let s = ' ' + normalise(name) + ' ';
  for (const suffix of LEGAL) s = s.replace(new RegExp(' ' + suffix.replace(/[.]/g, '\\.') + ' ', 'g'), ' ');
  return s.trim().replace(/\s+/g, ' ');
}

function tokens(value) {
  return normalise(value).split(' ').filter(Boolean);
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a, b) {
  if (!a && !b) return 1;
  const max = Math.max(a.length, b.length);
  if (!max) return 1;
  return 1 - levenshtein(a, b) / max;
}

function trigrams(value) {
  const s = '  ' + normalise(value).replace(/ /g, '  ') + ' ';
  const set = new Set();
  for (let i = 0; i < s.length - 2; i++) set.add(s.slice(i, i + 3));
  return set;
}

export function jaccard(a, b) {
  const A = trigrams(a), B = trigrams(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit++;
  return hit / (A.size + B.size - hit);
}

// A small sound-alike key. Enough to catch Patel/Patell, Singhal/Singal,
// Sharma/Sharmaa without pulling in a full metaphone implementation.
export function phonetic(word) {
  return normalise(word)
    .replace(/ph/g, 'f')
    .replace(/gh/g, 'g')
    .replace(/ck|q/g, 'k')
    .replace(/[aeiou]+/g, 'a')
    .replace(/(.)\1+/g, '$1')
    .replace(/[^a-z]/g, '');
}

const NUMBERISH = /^[a-z]{0,5}\d[\w\d/-]*$/i;

export function looksLikeCompanyNumber(query) {
  const q = String(query || '').trim().replace(/\s+/g, '');
  return NUMBERISH.test(q) && /\d{3,}/.test(q);
}

function scoreAgainst(query, target) {
  const q = normalise(query);
  const qCore = coreName(query);
  const t = normalise(target);
  const tCore = coreName(target);
  if (!q || !t) return 0;
  if (q === t) return 100;
  if (qCore && qCore === tCore) return 97;

  const tTokens = tokens(tCore);
  const qTokens = tokens(qCore);

  // every query token is a prefix of some target token, in any order
  if (qTokens.length && qTokens.every((qt) => tTokens.some((tt) => tt.startsWith(qt) || qt.startsWith(tt)))) {
    return 92 - Math.min(6, Math.abs(tTokens.length - qTokens.length));
  }

  // token-by-token fuzzy: mean of the best match for each query token
  let sum = 0, hits = 0;
  for (const qt of qTokens) {
    let best = 0;
    for (const tt of tTokens) {
      const sim = Math.max(similarity(qt, tt), phonetic(qt) === phonetic(tt) && qt.length > 3 ? 0.85 : 0);
      if (sim > best) best = sim;
    }
    if (best >= 0.62) { sum += best; hits++; }
  }
  const tokenScore = qTokens.length ? (sum / qTokens.length) * 85 * (hits / qTokens.length) : 0;

  const tri = jaccard(qCore, tCore) * 80;
  const whole = similarity(qCore, tCore) * 78;

  return Math.max(tokenScore, tri, whole);
}

function coverageOk(query, company) {
  const q = coreName(query);
  if (q.length < 3) {
    const first = normalise(company.name).split(' ')[0] || '';
    return first.startsWith(q);
  }
  const qTokens = tokens(q);
  if (qTokens.length < 2) return true;
  const target = tokens(coreName(company.name) + ' ' + coreName(company.old || ''));
  const strong = qTokens.filter((qt) => target.some((tt) => tt.startsWith(qt) || similarity(qt, tt) >= 0.8)).length;
  return strong >= Math.max(1, Math.ceil(qTokens.length / 2));
}

export function search(companies, query, filters = {}) {
  const q = String(query || '').trim().slice(0, 120);
  const states = filters.states || [];
  const statuses = filters.statuses || [];

  let pool = companies;
  if (states.length) pool = pool.filter((c) => states.includes(c.state));
  if (statuses.length) pool = pool.filter((c) => statuses.includes(c.status));

  if (!q) {
    const rows = pool.slice().sort((a, b) => a.name.localeCompare(b.name));
    return rows.map((c) => ({ company: c, score: 0, matched: null }));
  }

  const numberQuery = looksLikeCompanyNumber(q);
  const qTokenCount = tokens(coreName(q)).length;
  const threshold = q.length < 3 ? 60 : qTokenCount >= 2 ? 60 : 45;
  const qUpper = q.toUpperCase().replace(/\s+/g, '');
  const out = [];

  for (const c of pool) {
    let best = 0;
    let matched = null;

    if (numberQuery) {
      const num = c.n.toUpperCase();
      if (num === qUpper) { best = 100; matched = 'company number'; }
      else if (qUpper.length >= 4 && num.includes(qUpper)) { best = 88; matched = 'company number'; }
      else if (qUpper.length >= 6 && similarity(num, qUpper) > 0.85) { best = 70; matched = 'company number'; }
    }

    const byName = scoreAgainst(q, c.name);
    if (byName > best) { best = byName; matched = byName >= 97 ? 'name' : 'close name'; }

    if (c.old) {
      const byOld = scoreAgainst(q, c.old) - 2; // a former name still matches, just behind the current one
      if (byOld > best) { best = byOld; matched = 'former name'; }
    }

    if (best >= threshold && coverageOk(q, c)) out.push({ company: c, score: Math.round(best * 10) / 10, matched });
  }

  out.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.company.status !== b.company.status) return a.company.status === 'Active' ? -1 : 1;
    return a.company.name.localeCompare(b.company.name);
  });
  return out;
}

export function suggestions(companies, query, limit = 3) {
  const q = String(query || '').trim();
  if (!q) return [];
  return companies
    .map((c) => ({ c, s: Math.max(scoreAgainst(q, c.name), c.old ? scoreAgainst(q, c.old) - 2 : 0) }))
    .filter((x) => x.s > 15)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.c);
}
