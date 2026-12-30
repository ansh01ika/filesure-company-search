# Company search

A search page over 600 Indian companies: find one by its name, its former name, or its company number, even when the spelling is wrong. Plain HTML, CSS and JavaScript, no framework, no server.

**Live page:** `https://ansh01ika.github.io/filesure-company-search/`
**Data:** 600 companies, 10 states, 4 statuses, straight from FileSure's `companies.csv`.

## What it does

Type `chandka textiles` and it finds *Chandika Textiles Private Limited*. Type `Yashodeep Infra` and it finds *Devgiri Healthcare India Limited*, which used to be called that. Type `PTC100274` and it finds the company whose number contains it. Filter by state and status to narrow the list, and the search lives in the URL, so a result can be sent to a colleague as a link.

- **Fuzzy by design.** Typos, extra letters, missing words and different word order all still match.
- **Former names** are searched alongside current ones, and the card says when a match came from the old name.
- **Company numbers** match exactly or as a fragment, which is how a CA usually has one to hand.
- **Similar companies are told apart** by number, state, incorporation date and status, and when two companies share a name the card says so.
- **Nothing found is a result too:** the page says what it tried, suggests the closest names it holds, and offers the two things that usually work (a former name, part of a number).
- **Works on a phone**, at 390px wide, and on a laptop.
- **No backend.** Everything runs in the browser; nothing typed is sent anywhere.

## How it is built

```
index.html                     the page
styles.css                     design: one column, generous spacing, 16px body, two-tone palette
search.js                      the search engine: pure functions, no DOM
app.js                         the page: rendering, filters, URL state, empty states
companies.csv                  the file FileSure supplied, untouched
companies.json                 built from the CSV, 600 records, what the page loads
build.mjs                      CSV -> JSON, fails loudly if the shape is not what it expects
search.test.mjs                17 tests over the search engine
```

**Search pipeline.** `normalise` (case, punctuation, accents, `&`) → `coreName` (drops *private limited*, *pvt ltd*, *india*, *llp*, and similar, so a typed name and a registered name meet in the middle) → score against four signals:

1. exact number, then number fragment (weighted 100 / 88),
2. exact name, then exact core name (100 / 97),
3. every query word a prefix of a name word, in any order (≈92),
4. fuzzy: word-by-word edit distance plus a sound-alike key, and character-trigram overlap for word order and bigger slips (45–85).

A result needs a score of 45, or 60 when the query has more than one word, and must cover at least half the words typed, so `chandika textiles` does not drag in every company called *Textiles*. Former names score two points lower than current ones, so a live name outranks a retired one. Ties break towards `Active`.

**Why a build step.** The CSV is the source of truth and stays in the repo; the JSON is generated so the page never parses CSV at runtime and a shape change fails in `build.mjs` rather than in the browser.

## Run it

```bash
git clone https://github.com/ansh01ika/filesure-company-search.git && cd filesure-company-search
node build.mjs                # regenerates companies.json from the CSV
python3 -m http.server 8000   # any static server; the page needs http, not file://
# open http://localhost:8000
node --test search.test.mjs   # 17 tests
```

Deploying: it is a static site, so GitHub Pages serves it from the repository root with no build step (the JSON is committed).

## What went wrong while building it, and what changed

Five real bugs from the build, and the fix for each.

1. **The first search engine was too generous.** `Chandika Textiles` returned 56 companies, because any company sharing one word scored above the threshold. Fix: a coverage rule (at least half the typed words must match strongly) and a higher threshold for multi-word queries. It now returns 5, which is the real set of Chandika Textiles companies.
2. **A number fragment did not match.** `PTC100137` returned nothing: the number detector only accepted two leading letters, and the fallback compared the whole string instead of looking inside it. Fix: up to five leading letters, and a substring test for anything four characters or longer.
3. **A single letter matched 74 companies.** One keystroke should not look like a result. Fix: under three characters, only names that *start* with what was typed are shown.
4. **The empty state had nothing to offer when nothing was close.** Fix: a fallback that clears the search and shows the whole register.
5. **The card repeated "Matched on close name" on every result**, which told the reader nothing. Fix: only the two matches worth flagging (former name, company number) are shown.

## Decisions I made, and what I decided against

- **Client-side, no framework.** 600 records fit in 97 KB of JSON; a React build would have added tooling and a loading state for no gain. Plain modules keep the page readable and auditable.
- **One search box, not separate fields for name and number.** People do not know which one they hold until they type it; the query shape decides.
- **Search-as-you-type, 120 ms debounce.** The register is small enough that instant feedback is free, and the URL only updates on a settled query.
- **No pagination.** 25 results at a time, with a "show more" that states how many are left, because a company search that hides results behind pages hides the one you want.
- **Status is a filter, not a warning colour.** A struck-off company is a fact about the company, not an error; the pill stays quiet so the name stays the loudest thing on the card.
- **Decided against** a map view, saved searches, and per-company pages: none of them help someone who is trying to find one record quickly, and each would have taken time from the states that matter (empty, wrong, very long).

## Data notes

- 90 of the 600 companies have a former name; those are the ones a name-only search would miss.
- Some names are duplicated exactly, with different numbers, states and dates. The page says so on the card rather than merging them.
- Company numbers are `U` + activity code + state code + year + `PTC`/`PLC` + serial, so the state and year inside the number are consistent with the state and incorporation date fields.
