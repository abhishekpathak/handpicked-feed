// Content script. Runs on all of www.linkedin.com because LinkedIn is a
// single-page app: going from the feed to a profile does not load a new page.
//
// On profile pages: adds an "Add to feed" / "Remove" button.
// On the feed page we opened: checks LinkedIn kept our filter.
//
// Failure policy: never guess. When something can't be verified, show it on
// the page and record it for the popup, instead of failing quietly.

(function () {
  'use strict';

  const CF = globalThis.Handpicked;
  const IDS = globalThis.HandpickedIds;
  const BUTTON_ATTR = 'data-handpicked-button';
  const ALERT_ID = 'handpicked-alert';
  // How long a profile may take to render before we call it a failure.
  const RENDER_TIMEOUT_MS = 10000;
  // A feed tab must load within this long after "Open my feed" to be checked.
  const FEED_CHECK_WINDOW_MS = 20000;
  const FEED_CHECK_DELAY_MS = 4000;

  // ---------------------------------------------------------------------------
  // Page detection
  // ---------------------------------------------------------------------------

  // Matches the main profile page /in/<slug>/ only, not sub-pages such as
  // /in/<slug>/recent-activity/.
  function profileSlug() {
    const m = location.pathname.match(/^\/in\/([^/]+)\/?$/);
    return m ? safeDecode(m[1]) : null;
  }

  function isFeedPage() {
    return location.pathname.startsWith('/search/results/content');
  }

  function canonicalProfileUrl(slug) {
    return 'https://www.linkedin.com/in/' + encodeURIComponent(slug) + '/';
  }

  function safeDecode(s) {
    try {
      return decodeURIComponent(s);
    } catch (_) {
      return s;
    }
  }

  function isVisible(el) {
    return el.getClientRects().length > 0;
  }

  function normText(s) {
    return s.replace(/\s+/g, ' ').trim();
  }

  // "(3) Jane Doe | LinkedIn" -> "Jane Doe"
  function nameFromTitle() {
    return document.title.replace(/^\(\d+\+?\)\s*/, '').split('|')[0].trim();
  }

  // ---------------------------------------------------------------------------
  // The profile's top card: the block holding the name and the action
  // buttons. Reading IDs only inside it keeps the nav bar's "Me" link (your
  // own ID) and the "People also viewed" sidebar (other people's IDs) out.
  // ---------------------------------------------------------------------------

  const ACTION_TEXT = /^\+?\s*(message|follow|following|connect|pending|more|open to)\b/i;
  const ACTION_ARIA = /^(message|follow|unfollow|following|invite|more actions|pending)\b/i;

  function isActionEl(el) {
    if (el.hasAttribute(BUTTON_ATTR)) return false;
    const text = normText(el.textContent);
    if (text.length < 40 && ACTION_TEXT.test(text)) return true;
    return ACTION_ARIA.test(el.getAttribute('aria-label') || '');
  }

  // Buttons only shown on your own profile.
  const OWN_PROFILE_ACTION = /^(add (profile )?section|enhance profile|edit profile)$/i;

  function isOwnProfile(card) {
    return Array.from(card.root.querySelectorAll('button, a')).some(
      (el) => isVisible(el) && OWN_PROFILE_ACTION.test(normText(el.textContent))
    );
  }

  function hasVisibleAction(el) {
    return Array.from(el.querySelectorAll('button, a')).some(
      (b) => isActionEl(b) && isVisible(b)
    );
  }

  // Climb from the name to the nearest ancestor that also holds the visible
  // action buttons (Message / Follow / Connect / More): that's the top card.
  function findCardRoot(nameEl) {
    let el = nameEl.parentElement;
    for (let i = 0; el && el !== document.body && i < 15; i++, el = el.parentElement) {
      if (hasVisibleAction(el)) return el;
    }
    return null;
  }

  // Elements that show the person's name, in page order. LinkedIn currently
  // uses an h2 for it (no h1 at all), so headings are tried first, then any
  // element whose own text is the name (as given by the tab title).
  function nameCandidates(name) {
    const out = [];
    const ok = (el) =>
      el && isVisible(el) && !el.closest('header, nav, aside, [' + BUTTON_ATTR + '], #' + ALERT_ID);
    document.querySelectorAll('h1, h2, h3').forEach((el) => {
      const t = normText(el.textContent);
      if ((!name || t === name || t.startsWith(name + ' ')) && ok(el)) out.push(el);
    });
    if (name) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (normText(n.nodeValue) === name && ok(n.parentElement) && !out.includes(n.parentElement)) {
          out.push(n.parentElement);
        }
      }
    }
    return out;
  }

  function getTopCard() {
    const name = nameFromTitle();
    for (const nameEl of nameCandidates(name)) {
      const root = findCardRoot(nameEl);
      if (root) return { nameEl, name: name || normText(nameEl.textContent), root };
    }
    return null;
  }

  function hrefsIn(el) {
    return Array.from(el.querySelectorAll('a[href]'), (a) => a.getAttribute('href'));
  }

  // Member ID for the current profile, via the pure resolver in lib/member-id.js.
  function getMemberId(card) {
    return IDS.resolveMemberId({
      slug: profileSlug(),
      search: location.search,
      cardHrefs: card ? hrefsIn(card.root) : [],
      pageHrefs: hrefsIn(document),
    });
  }

  // ---------------------------------------------------------------------------
  // findButtonSlot(): where to put our button. Isolated, with a fallback.
  // ---------------------------------------------------------------------------

  function findButtonSlot(card) {
    const actions = Array.from(card.root.querySelectorAll('button, a')).filter(
      // isVisible skips items hidden inside the "More" dropdown.
      (el) => isActionEl(el) && isVisible(el)
    );
    if (actions.length) {
      // Climb out of single-child wrappers so we sit next to the action's
      // container, not inside it.
      let el = actions[0];
      while (el.parentElement && el.parentElement !== card.root &&
             el.parentElement.children.length === 1) {
        el = el.parentElement;
      }
      return { parent: el.parentElement, after: el };
    }
    // Fallback: directly after the name.
    return { parent: card.nameEl.parentElement, after: card.nameEl };
  }

  // ---------------------------------------------------------------------------
  // Loud failures: an alert pinned to the page, independent of LinkedIn's
  // markup, plus a record in storage.local for the popup.
  // ---------------------------------------------------------------------------

  function showAlert(message) {
    let box = document.getElementById(ALERT_ID);
    if (!box) {
      box = document.createElement('div');
      box.id = ALERT_ID;
      box.setAttribute('role', 'alert');
      const text = document.createElement('span');
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '×';
      close.setAttribute('aria-label', 'Dismiss');
      close.addEventListener('click', () => box.remove());
      box.append(text, close);
      document.body.append(box);
    }
    box.firstChild.textContent = 'Handpicked: ' + message;
  }

  function hideAlert() {
    const box = document.getElementById(ALERT_ID);
    if (box) box.remove();
  }

  function contextAlive() {
    return Boolean(globalThis.chrome && chrome.runtime && chrome.runtime.id);
  }

  function record(kind, ok, detail) {
    if (!contextAlive()) return;
    CF.recordHealth(kind, ok, detail).catch((err) => console.warn('[Handpicked]', err));
  }

  // ---------------------------------------------------------------------------
  // Buttons
  // ---------------------------------------------------------------------------

  function removeButtons() {
    document.querySelectorAll('[' + BUTTON_ATTR + ']').forEach((el) => el.remove());
  }

  function setLabel(btn, inFeed) {
    btn.dataset.inFeed = inFeed ? '1' : '0';
    btn.textContent = inFeed ? '✓ In feed · Remove' : '+ Add to feed';
    btn.title = inFeed
      ? 'Remove this person from your Handpicked feed'
      : 'Add this person to your Handpicked feed';
    btn.classList.toggle('cf-in-feed', inFeed);
  }

  function showButtonError(btn, text, title) {
    btn.textContent = text;
    btn.title = title;
    btn.classList.add('cf-error');
  }

  function makeButton(person) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cf-button';
    btn.setAttribute(BUTTON_ATTR, person.id);
    setLabel(btn, false);
    CF.hasPerson(person.id)
      .then((inFeed) => setLabel(btn, inFeed))
      .catch((err) => showButtonError(btn, 'Feed: storage error', String(err)));

    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (!contextAlive()) {
        showButtonError(btn, 'Extension updated · reload page',
          'Handpicked was updated or reloaded. Reload this tab to use it again.');
        return;
      }

      btn.disabled = true;
      try {
        if (btn.dataset.inFeed === '1') {
          await CF.removePerson(person.id);
          setLabel(btn, false);
          return;
        }
        // Re-verify right before saving: same page, same name, same ID.
        const problem = recheck(person);
        if (problem) {
          showButtonError(btn, 'Not saved · reload page', problem);
          showAlert('Not saved. ' + problem + ' Reload the page and try again.');
          record('profile', false, problem);
          return;
        }
        await CF.addPerson(person);
        setLabel(btn, true);
      } catch (err) {
        const msg = String(err && err.message ? err.message : err);
        if (err instanceof CF.FeedFullError) {
          // Not a fault: say so on the button, no red alert.
          btn.textContent = 'Feed full (' + CF.MAX_IDS + ')';
          btn.title = msg;
          return;
        }
        showButtonError(btn, 'Could not save', msg);
        showAlert('Could not save: ' + msg);
      } finally {
        btn.disabled = false;
      }
    });
    return btn;
  }

  function recheck(person) {
    if (canonicalProfileUrl(profileSlug() || '') !== person.profileUrl) {
      return 'The page changed to a different profile.';
    }
    if (nameFromTitle() !== person.name) {
      return 'The name on the page changed (' + nameFromTitle() + ').';
    }
    const result = getMemberId(getTopCard());
    if (!result.ok) return 'The member ID could no longer be verified (' + result.error + ').';
    if (result.id !== person.id) return 'The member ID on the page changed.';
    return null;
  }

  const ERRORS = {
    'not-found': {
      text: 'Feed: ID not found',
      detail: "couldn't find this person's member ID on the page.",
    },
    conflict: {
      text: 'Feed: conflicting IDs',
      detail: 'found more than one member ID for this profile, so it refuses to guess.',
    },
    stale: {
      text: 'Feed: page not updated',
      detail: "the previous profile is still showing, so this one can't be read safely.",
    },
  };

  function makeErrorButton(kind) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cf-button cf-error';
    btn.setAttribute(BUTTON_ATTR, '');
    btn.dataset.error = kind;
    btn.disabled = true;
    btn.textContent = ERRORS[kind].text;
    btn.title = 'Handpicked ' + ERRORS[kind].detail +
      ' LinkedIn may have changed its page; please report it on GitHub.';
    return btn;
  }

  // ---------------------------------------------------------------------------
  // Profile pages
  // ---------------------------------------------------------------------------

  // Logs each state change once.
  let lastReason = null;
  function debug(reason, extra) {
    if (reason === lastReason) return;
    lastReason = reason;
    console.debug('[Handpicked]', reason, extra || '');
  }

  let current = null; // { url, staleName, startedAt, outcome }
  let lastSeen = { url: null, name: null }; // name seen on the previous check

  // Records one outcome per profile visit, and alerts on failures.
  function settle(outcome, detail) {
    if (current.outcome === outcome) return;
    current.outcome = outcome;
    if (outcome === 'ok') {
      hideAlert();
      record('profile', true, location.pathname);
    } else {
      showAlert(detail);
      record('profile', false, detail + ' (' + location.pathname + ')');
    }
  }

  function ensureButton() {
    const slug = profileSlug();
    if (!slug) {
      // Not a profile: skip the page scan entirely (it's costly on the feed).
      lastSeen = { url: location.pathname, name: null };
      if (current) hideAlert();
      current = null;
      removeButtons();
      return;
    }

    // Fast path: this profile is already handled and nothing changed. Skips
    // the page scan, which forces a layout and is too costly to run every second.
    if (current && current.url === location.pathname && current.doneFor &&
        current.doneFor === nameFromTitle()) {
      if (current.ownProfile) return;
      const shown = document.querySelector('[' + BUTTON_ATTR + ']');
      if (shown && !shown.dataset.error) return;
    }

    const card = getTopCard();
    const name = card ? card.name : null;
    const previous = lastSeen;
    lastSeen = { url: location.pathname, name };

    // New URL: remember the name that was on screen just before, so we don't
    // read the previous page's links while React is still swapping it over.
    if (!current || current.url !== location.pathname) {
      removeButtons();
      hideAlert();
      const firstLoad = previous.url === null;
      current = {
        url: location.pathname,
        staleName: firstLoad || previous.url === location.pathname ? null : previous.name,
        startedAt: Date.now(),
        outcome: null,
      };
    }

    const timedOut = Date.now() - current.startedAt > RENDER_TIMEOUT_MS;

    if (!card) {
      debug('no profile header found yet', { title: document.title });
      // Only alarm once the page has a real title: a profile still loading has none.
      if (timedOut && nameFromTitle() && nameFromTitle() !== 'LinkedIn') {
        settle('no-card', "couldn't find this profile's header, so there's no Add button. " +
          'LinkedIn may have changed its page; please report it on GitHub.');
      }
      return;
    }

    // Your own profile: adding yourself makes no sense, and it has no
    // Message/Connect links to read an ID from. Show nothing.
    if (isOwnProfile(card)) {
      removeButtons();
      debug('own profile; no button', name);
      current.ownProfile = true;
      current.doneFor = name;
      settle('ok');
      return;
    }

    const stale = current.staleName && name === current.staleName;
    const existing = card.root.querySelector('[' + BUTTON_ATTR + ']');

    if (stale) {
      debug('waiting for the previous profile to be replaced', name);
      if (timedOut && !existing) {
        insert(card, makeErrorButton('stale'));
        settle('stale', 'the previous profile is still showing. Reload the page to add this person.');
      }
      return;
    }

    // Already showing a working button on this card?
    if (existing && !existing.dataset.error) return;

    const result = getMemberId(card);
    if (!result.ok && !timedOut && result.error === 'not-found') {
      debug('no member ID yet; retrying', name);
      return; // links may not have rendered yet
    }
    // Same error already showing: leave it.
    if (existing && !result.ok && existing.dataset.error === result.error) return;

    removeButtons();
    if (result.ok) {
      insert(card, makeButton({ id: result.id, name, profileUrl: canonicalProfileUrl(slug) }));
      debug('button added', { id: result.id, name, sources: result.sources });
      current.doneFor = name;
      settle('ok');
    } else {
      insert(card, makeErrorButton(result.error));
      debug('member ID ' + result.error, { name, sources: result.sources });
      settle(result.error, ERRORS[result.error].detail.replace(/^./, (c) => c.toUpperCase()));
    }
  }

  function insert(card, btn) {
    const slot = findButtonSlot(card);
    slot.parent.insertBefore(btn, slot.after.nextSibling);
  }

  // ---------------------------------------------------------------------------
  // Feed page: check that LinkedIn kept the people filter we asked for.
  // Runs on the first LinkedIn page load within 20 s of "Open my feed", which
  // is the tab it opened, so a redirect away from search is caught too.
  // ---------------------------------------------------------------------------

  async function checkFeed() {
    const opened = await CF.takeLastFeedOpen();
    if (!opened || Date.now() - opened.at > FEED_CHECK_WINDOW_MS) return;

    // Let LinkedIn finish any redirects or URL rewriting first.
    await new Promise((r) => setTimeout(r, FEED_CHECK_DELAY_MS));
    if (/^\/(login|authwall|checkpoint|uas)\b/.test(location.pathname)) return; // signed out
    if (!isFeedPage()) {
      const problem = 'LinkedIn sent the feed to ' + location.pathname +
        ' instead of the post search. These are NOT your chosen people.';
      showAlert(problem);
      record('feed', false, problem);
      return;
    }

    const params = new URLSearchParams(location.search);
    const got = IDS.parseFromMember(location.search);
    let problem = null;
    if (got === null) {
      problem = 'LinkedIn dropped the people filter. These are NOT only your chosen people.';
    } else {
      const want = new Set(opened.ids);
      const have = new Set(got);
      const missing = opened.ids.filter((id) => !have.has(id)).length;
      const extra = got.filter((id) => !want.has(id)).length;
      if (missing || extra) {
        problem = 'LinkedIn changed the people filter (' + missing + ' missing, ' +
          extra + ' unexpected). The feed may not match your list.';
      }
    }
    if (!problem && !/date_posted/.test(params.get('sortBy') || '')) {
      problem = 'LinkedIn dropped "newest first" sorting.';
    }

    if (problem) {
      showAlert(problem);
      record('feed', false, problem);
    } else {
      record('feed', true, opened.ids.length + ' people');
    }
  }

  // ---------------------------------------------------------------------------
  // Wiring: SPA navigation, re-renders, and changes made from the popup.
  // ---------------------------------------------------------------------------

  let scheduled = null;
  function schedule() {
    if (scheduled) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      if (!contextAlive()) {
        // Extension was reloaded or removed. Buttons already on the page say
        // so when clicked; stop watching.
        observer.disconnect();
        clearInterval(poll);
        return;
      }
      try {
        ensureButton();
      } catch (err) {
        console.error('[Handpicked]', err);
        showAlert('internal error: ' + (err && err.message ? err.message : err));
      }
    }, 250);
  }

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  // Catches the timeout paths when the page is quiet.
  const poll = setInterval(schedule, 1000);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    document.querySelectorAll('[' + BUTTON_ATTR + ']').forEach((btn) => {
      const id = btn.getAttribute(BUTTON_ATTR);
      const change = changes['p:' + id];
      if (id && change) setLabel(btn, Boolean(change.newValue));
    });
  });

  {
    checkFeed().catch((err) => {
      console.error('[Handpicked]', err);
      showAlert('feed check failed: ' + (err && err.message ? err.message : err));
    });
  }

  console.debug('[Handpicked] loaded, version', chrome.runtime.getManifest().version);
  schedule();
})();
