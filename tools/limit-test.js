// Finds the largest number of member IDs LinkedIn honours in one feed URL.
// Search: controls at N=2 and N=20, then doubling up to CAP, then halving
// the gap between the last working and first failing N.

(function () {
  'use strict';

  const CF = globalThis.Handpicked;
  const $ = (id) => document.getElementById(id);
  const STATE_KEY = 'limitTest';
  const CONTROLS = [2, 20];
  const CAP = 500;
  const TEST_MAX = 50; // real-people test may go past the product cap // chrome.storage.sync tops out near here anyway
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const LABELS = {
    ok: 'Only their posts',
    'no-results': 'No results',
    error: 'Error page',
    others: "Other people's posts",
  };

  // Seeded PRNG (mulberry32), so a rerun uses exactly the same fake IDs.
  function rng(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fakeIds(count, length) {
    const rand = rng(20261128);
    const out = [];
    for (let i = 0; i < count; i++) {
      let id = 'ACoAA';
      while (id.length < length) id += ALPHABET[Math.floor(rand() * ALPHABET.length)];
      out.push(id);
    }
    return out;
  }

  function testUrl(n, probeId) {
    return CF.buildFeedUrl(fakeIds(n - 1, probeId.length).concat(probeId));
  }

  // --- state ----------------------------------------------------------------

  function load() {
    try {
      return JSON.parse(localStorage.getItem(STATE_KEY)) || { log: [] };
    } catch (_) {
      return { log: [] };
    }
  }

  function save(state) {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  }

  let state = load();

  // Next N to test, or a {done} verdict.
  function next() {
    const log = state.log;
    for (const n of CONTROLS) {
      const entry = log.find((e) => e.n === n);
      if (!entry) return { n, control: true };
      if (entry.answer !== 'ok') return { done: 'control-failed', entry };
    }
    const tested = log.filter((e) => !CONTROLS.includes(e.n) || e.answer === 'ok');
    const oks = tested.filter((e) => e.answer === 'ok').map((e) => e.n);
    const fails = tested.filter((e) => e.answer !== 'ok').map((e) => e.n);
    const lastOk = Math.max(...oks);
    const firstFail = fails.length ? Math.min(...fails) : null;

    if (firstFail === null) {
      if (lastOk >= CAP) return { done: 'no-limit', lastOk };
      return { n: Math.min(CAP, lastOk < 50 ? 50 : lastOk * 2) };
    }
    if (firstFail - lastOk <= Math.max(5, Math.ceil(lastOk * 0.1))) {
      return { done: 'found', lastOk, firstFail };
    }
    return { n: Math.round((lastOk + firstFail) / 2) };
  }

  // --- rendering ------------------------------------------------------------

  function entryFor(n) {
    return state.log.find((e) => e.n === n);
  }

  function render() {
    const step = next();
    const probe = $('probe').value;

    $('log').replaceChildren(
      ...state.log
        .slice()
        .sort((a, b) => a.n - b.n)
        .map((e) => {
          const tr = document.createElement('tr');
          [e.n, e.length, LABELS[e.answer]].forEach((v) => {
            const td = document.createElement('td');
            td.textContent = v;
            tr.append(td);
          });
          if (e.answer !== 'ok') tr.className = 'fail';
          return tr;
        })
    );

    $('current').hidden = Boolean(step.done);
    $('done').hidden = !step.done;

    if (!step.done) {
      const url = probe ? testUrl(step.n, probe) : '';
      $('step-title').textContent = (step.control ? 'Control: ' : 'Test: ') + 'N = ' + step.n;
      $('step-detail').textContent = step.control
        ? 'Checks that made-up IDs don\'t break the search. URL length: ' + url.length + ' characters.'
        : 'URL length: ' + url.length + ' characters.';
      $('open').disabled = !probe;
      return;
    }

    const line = (n) => {
      const e = entryFor(n);
      return e ? 'N=' + n + ' (' + e.length + ' chars, ' + e.answer + ')' : 'N=' + n;
    };
    let verdict;
    let summary;
    if (step.done === 'control-failed') {
      verdict = 'The control failed (' + LABELS[step.entry.answer] + ' at N=' + step.entry.n +
        '), so made-up IDs break the search. This test can\'t measure the limit; it needs real IDs.';
      summary = 'limit-test: control failed: ' + line(step.entry.n);
    } else if (step.done === 'no-limit') {
      verdict = 'Every test up to N=' + CAP + ' worked.';
      summary = 'limit-test: no limit found up to ' + line(step.lastOk);
    } else {
      const fail = entryFor(step.firstFail);
      verdict = 'Works at N=' + step.lastOk + ', fails at N=' + step.firstFail +
        ' with "' + LABELS[fail.answer] + '".';
      summary = 'limit-test: last ok ' + line(step.lastOk) + '; first fail ' + line(step.firstFail);
    }
    $('verdict').textContent = verdict;
    $('summary').textContent = summary + '; probe id length ' + probe.length + '; ' +
      new Date().toISOString().slice(0, 10);
  }

  // --- wiring -----------------------------------------------------------------

  $('open').addEventListener('click', () => {
    const step = next();
    if (step.done) return;
    window.open(testUrl(step.n, $('probe').value), '_blank', 'noopener');
  });

  document.querySelectorAll('[data-answer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = next();
      if (step.done) return;
      const url = testUrl(step.n, $('probe').value);
      state.log = state.log.filter((e) => e.n !== step.n);
      state.log.push({ n: step.n, length: url.length, answer: btn.dataset.answer });
      save(state);
      render();
    });
  });

  // --- real-people test -------------------------------------------------------

  function realIds() {
    const probe = $('probe').value;
    let ids;
    const text = $('real-ids').value.trim();
    try {
      // Also accepts a whole feed URL, e.g. copied from an earlier test tab.
      ids = /^https?:/.test(text)
        ? JSON.parse(new URL(text).searchParams.get('fromMember') || '[]')
        : JSON.parse(text || '[]');
    } catch (_) {
      return { error: 'Not a JSON list or a feed URL.' };
    }
    if (!Array.isArray(ids)) return { error: 'Expected a JSON list.' };
    const bad = ids.filter((id) => !CF.isValidId(id)).length;
    if (bad) return { error: bad + ' entries are not member IDs.' };
    const unique = Array.from(new Set(ids)).filter((id) => id !== probe);
    const n = Math.max(2, Math.min(TEST_MAX, Number($('real-n').value) || TEST_MAX));
    const list = unique.slice(0, n - 1).concat(probe);
    return { list, dropped: unique.length - (list.length - 1) };
  }

  function renderReal() {
    const r = realIds();
    $('open-real').disabled = Boolean(r.error) || r.list.length < 2 || !$('probe').value;
    $('real-status').textContent = r.error ||
      r.list.length + ' people in total (' + (r.list.length - 1) + ' pasted + the person above, last)' +
      (r.dropped ? '; ' + r.dropped + ' extra pasted IDs left out' : '') +
      '. URL length: ' + CF.buildFeedUrl(r.list).length + ' characters.';
  }

  $('real-ids').addEventListener('input', renderReal);
  $('real-n').addEventListener('input', renderReal);
  $('open-real').addEventListener('click', () => {
    const r = realIds();
    if (!r.error) window.open(CF.buildFeedUrl(r.list), '_blank', 'noopener');
  });

  $('reset').addEventListener('click', () => {
    state = { log: [] };
    save(state);
    render();
  });

  $('probe').addEventListener('change', () => {
    state.probe = $('probe').value;
    save(state);
    render();
    renderReal();
  });

  CF.listPeople().then((people) => {
    const select = $('probe');
    if (!people.length) {
      const opt = document.createElement('option');
      opt.textContent = 'Add someone to your feed first';
      opt.value = '';
      select.append(opt);
    }
    people.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      select.append(opt);
    });
    if (state.probe && people.some((p) => p.id === state.probe)) select.value = state.probe;
    render();
    renderReal();
  }).catch((err) => {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Could not read your saved people: ' + (err && err.message ? err.message : err);
    $('probe').append(opt);
  });
})();
