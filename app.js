import { search, suggestions, coreName, normalise } from './search.js';

const PAGE = 25;             // how many cards render at once
const state = { q: '', states: [], statuses: [], shown: PAGE, data: null };

const el = {
  form: document.getElementById('search-form'),
  q: document.getElementById('q'),
  clear: document.getElementById('clear'),
  stateChips: document.getElementById('state-chips'),
  statusChips: document.getElementById('status-chips'),
  count: document.getElementById('count'),
  activeFilters: document.getElementById('active-filters'),
  cards: document.getElementById('cards'),
  empty: document.getElementById('empty'),
};

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const money = (n) => {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} crore`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} lakh`;
  return `₹${inr.format(n)}`;
};
const dateFmt = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- URL state: a search is a link you can send to a colleague -----------------
function readUrl() {
  const p = new URLSearchParams(location.search);
  state.q = p.get('q') || '';
  state.states = p.get('state') ? p.get('state').split(',') : [];
  state.statuses = p.get('status') ? p.get('status').split(',') : [];
}
function writeUrl() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.states.length) p.set('state', state.states.join(','));
  if (state.statuses.length) p.set('status', state.statuses.join(','));
  const qs = p.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

// --- rendering -----------------------------------------------------------------
function chip(label, pressed, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.textContent = label;
  b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', onClick);
  return b;
}

function renderChips() {
  el.stateChips.replaceChildren(...state.data.states.map((s) =>
    chip(s, state.states.includes(s), () => toggle(state.states, s))));
  el.statusChips.replaceChildren(...state.data.statuses.map((s) =>
    chip(s, state.statuses.includes(s), () => toggle(state.statuses, s))));
}

function toggle(list, value) {
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1); else list.push(value);
  state.shown = PAGE;
  render();
}

const twins = (rows, company) =>
  rows.filter((r) => r.company.name === company.name && r.company.n !== company.n).length;

function card(result, rows) {
  const c = result.company;
  const li = document.createElement('li');
  li.className = 'card';
  const pill = c.status === 'Active' ? 'pill pill--active' : 'pill pill--off';
  const twinCount = twins(rows, c);
  li.innerHTML = `
    <div class="card__top">
      <h2 class="card__name">${esc(c.name)}</h2>
      <span class="card__num">${esc(c.n)}</span>
    </div>
    <p class="card__meta">
      <span><b>${esc(c.state)}</b></span>
      <span>Incorporated ${esc(dateFmt(c.inc))}</span>
      <span class="${pill}">${esc(c.status)}</span>
      <span>Paid-up ${esc(money(c.cap))}</span>
    </p>
    ${c.old ? `<p class="card__old">Formerly <b>${esc(c.old)}</b></p>` : ''}
    ${result.matched === 'former name' || result.matched === 'company number' ? `<p class="card__why">Matched on ${esc(result.matched)}</p>` : ''}
    ${twinCount ? `<p class="card__twin">Same name as ${twinCount} other ${twinCount === 1 ? 'company' : 'companies'} · the number, state and date tell them apart</p>` : ''}
  `;
  return li;
}

function renderEmpty(query) {
  const near = suggestions(state.data.companies, query, 3);
  const hasFilters = state.states.length || state.statuses.length;
  el.empty.hidden = false;
  el.empty.innerHTML = `
    <h2>No company matches ${query ? `“${esc(query)}”` : 'that search'}${hasFilters ? ' with these filters' : ''}</h2>
    <p>${hasFilters ? 'Two things are narrowing this at once. Removing a filter often finds it.' : 'Nothing in the register is close to that spelling.'}</p>
    <ul>
      <li>Check the spelling: one wrong letter is fine, a wrong word is not.</li>
      <li>Try the former name if the company was renamed.</li>
      <li>Try the company number, or part of it, for example <span class="card__num">PTC100274</span>.</li>
      ${hasFilters ? '<li>Remove the state or status filter: the company may be registered elsewhere.</li>' : ''}
    </ul>
    ${near.length
      ? `<p style="margin-top:.8rem">Closest names in the register:</p><div class="suggest">${near.map((c) => `<button type="button" data-name="${esc(c.name)}">${esc(c.name)} <span style="color:var(--ink-3)">· ${esc(c.state)}</span></button>`).join('')}</div>`
      : `<div class="suggest"><button type="button" data-clear="1">Clear the search and browse all ${state.data.companies.length}</button></div>`}
  `;
  const clearBtn = el.empty.querySelector('button[data-clear]');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    el.q.value = ''; state.q = ''; state.states = []; state.statuses = [];
    state.shown = PAGE; renderChips(); render(); el.q.focus();
  });
  el.empty.querySelectorAll('button[data-name]').forEach((b) =>
    b.addEventListener('click', () => {
      state.q = b.dataset.name;
      el.q.value = state.q;
      state.shown = PAGE;
      render();
      el.q.focus();
    }));
}

function render() {
  const rows = search(state.data.companies, state.q, { states: state.states, statuses: state.statuses });
  const total = rows.length;
  el.clear.hidden = !state.q;
  el.cards.replaceChildren();
  el.empty.hidden = true;

  if (!state.q && !state.states.length && !state.statuses.length) {
    el.count.textContent = `All ${total} companies in the register. Search by name, former name or company number, or filter by state and status.`;
  } else if (total === 0) {
    el.count.textContent = `0 companies${state.q ? ` for “${state.q}”` : ''}.`;
  } else {
    el.count.textContent = `${total} ${total === 1 ? 'company' : 'companies'}${state.q ? ` for “${state.q}”` : ''}`;
  }

  const active = [
    ...state.states.map((s) => `state: ${s}`),
    ...state.statuses.map((s) => `status: ${s}`),
  ];
  el.activeFilters.textContent = active.length ? active.join(' · ') : '';

  if (total === 0) {
    renderEmpty(state.q);
    writeUrl();
    return;
  }

  const slice = rows.slice(0, state.shown);
  el.cards.replaceChildren(...slice.map((r) => card(r, rows)));

  if (total > slice.length) {
    const more = document.createElement('li');
    more.className = 'card';
    more.style.textAlign = 'center';
    more.innerHTML = `<button type="button" class="chip">Show ${Math.min(PAGE, total - slice.length)} more of ${total}</button>`;
    more.querySelector('button').addEventListener('click', () => {
      state.shown += PAGE;
      render();
    });
    el.cards.append(more);
  }
  writeUrl();
}

// --- events ---------------------------------------------------------------------
let timer;
el.q.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    state.q = el.q.value;
    state.shown = PAGE;
    render();
  }, 120);
});
el.form.addEventListener('submit', (e) => { e.preventDefault(); state.q = el.q.value; state.shown = PAGE; render(); });
el.clear.addEventListener('click', () => { el.q.value = ''; state.q = ''; state.shown = PAGE; render(); el.q.focus(); });

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== el.q) {
    e.preventDefault();
    el.q.focus();
  }
  if (e.key === 'Escape' && document.activeElement === el.q) {
    el.q.value = ''; state.q = ''; render();
  }
});

// --- boot -----------------------------------------------------------------------
async function boot() {
  const res = await fetch('companies.json');
  if (!res.ok) {
    el.count.textContent = 'The company data did not load. Refresh the page, and if it still fails the register file is missing from data/companies.json.';
    return;
  }
  state.data = await res.json();
  readUrl();
  el.q.value = state.q;
  renderChips();
  render();
}
boot();
