// resolveMemberId(): the one place that knows how LinkedIn exposes a profile's
// member ID. Pure (no DOM), so it is unit-tested in test/member-id.test.cjs.
// If LinkedIn changes its markup, this is the function to fix.
//
// It collects the ID from every source it knows and fails, instead of
// guessing, when the sources disagree.

(function (root) {
  'use strict';

  const ID = '(ACoA[A-Za-z0-9_-]+)';

  // Patterns looked for in links inside the profile's top card.
  const CARD_PATTERNS = [
    // Message link: ...profileUrn=urn:li:fsd_profile:<ID>
    ['message', new RegExp('profileUrn=urn:li:fsd_profile:' + ID)],
    // "Followed by ..." link: followerOf=["<ID>"]
    ['followerOf', new RegExp('followerOf=\\["' + ID)],
    // Connections count link: connectionOf=["<ID>"]
    ['connectionOf', new RegExp('connectionOf=\\["' + ID)],
  ];

  // ID forms accepted inside links to this same profile.
  const PROFILE_LINK_ID = new RegExp(
    '(?:profileId=|urn:li:fs_miniProfile:|urn:li:fsd_profile:)' + ID, 'g'
  );
  const URL_ID = new RegExp('urn:li:fs(?:d_profile|_miniProfile):' + ID);

  function safeDecode(s) {
    try {
      return decodeURIComponent(s);
    } catch (_) {
      return s;
    }
  }

  // "/in/<slug>/..." path of an href, or null. Accepts relative and absolute.
  function profilePathSlug(href) {
    const m = href.match(/^(?:https?:\/\/(?:www\.)?linkedin\.com)?\/in\/([^/?#]+)/i);
    return m ? safeDecode(m[1]).toLowerCase() : null;
  }

  /**
   * @param {object} input
   * @param {string} input.slug       profile slug from the page's own path
   * @param {string} input.search     the page's location.search
   * @param {string[]} input.cardHrefs hrefs inside the profile's top card
   * @param {string[]} input.pageHrefs all hrefs on the page
   * @returns {{ok: true, id: string, sources: object} |
   *           {ok: false, error: 'not-found'|'conflict', sources: object}}
   */
  function resolveMemberId({ slug, search = '', cardHrefs = [], pageHrefs = [] }) {
    const sources = {}; // source name -> Set of IDs
    const add = (source, id) => {
      (sources[source] = sources[source] || new Set()).add(id);
    };

    // 1. The page's own URL (arriving from search results carries
    //    ?miniProfileUrn=urn:li:fs_miniProfile:<ID>).
    const fromUrl = safeDecode(search).match(URL_ID);
    if (fromUrl) add('pageUrl', fromUrl[1]);

    // 2. Any link to a sub-page of this same profile, e.g.
    //    /in/<slug>/overlay/Position/123/?profileId=<ID>. The slug in the path
    //    ties the ID to this person, so these are safe to take from anywhere.
    const want = String(slug || '').toLowerCase();
    for (const raw of pageHrefs) {
      const href = safeDecode(raw);
      if (want && profilePathSlug(href) === want) {
        for (const m of href.matchAll(PROFILE_LINK_ID)) add('profileLink', m[1]);
      }
    }

    // 3. Known link patterns inside the top card.
    for (const raw of cardHrefs) {
      const href = safeDecode(raw);
      for (const [name, re] of CARD_PATTERNS) {
        const m = href.match(re);
        if (m) add(name, m[1]);
      }
    }

    const plain = {};
    const all = new Set();
    for (const [k, set] of Object.entries(sources)) {
      plain[k] = Array.from(set);
      set.forEach((id) => all.add(id));
    }

    if (all.size === 0) return { ok: false, error: 'not-found', sources: plain };
    if (all.size > 1) return { ok: false, error: 'conflict', sources: plain };
    return { ok: true, id: all.values().next().value, sources: plain };
  }

  // Parse the fromMember list out of a feed URL's search string.
  function parseFromMember(search) {
    const raw = new URLSearchParams(search).get('fromMember');
    if (raw === null) return null;
    try {
      const ids = JSON.parse(raw);
      return Array.isArray(ids) ? ids.map(String) : null;
    } catch (_) {
      return null;
    }
  }

  const api = { resolveMemberId, parseFromMember };
  root.HandpickedIds = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
