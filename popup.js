(function () {
  'use strict';

  const CF = globalThis.Handpicked;
  const $ = (id) => document.getElementById(id);

  function errorText(err) {
    return String(err && err.message ? err.message : err);
  }

  function ago(ts) {
    const min = Math.round((Date.now() - ts) / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    const h = Math.round(min / 60);
    return h < 48 ? h + ' h ago' : Math.round(h / 24) + ' days ago';
  }

  // Shows every known problem: failed self-checks and unusable records.
  function renderProblems(health, invalid, extra) {
    const lines = [];
    if (health.profile && !health.profile.ok) {
      lines.push('Profile check failed ' + ago(health.profile.at) + ': ' + health.profile.detail);
    }
    if (health.feed && !health.feed.ok) {
      lines.push('Feed check failed ' + ago(health.feed.at) + ': ' + health.feed.detail);
    }
    if (invalid) {
      lines.push(invalid + ' saved ' + (invalid === 1 ? 'entry is' : 'entries are') +
        ' unreadable and left out of the feed.');
    }
    if (extra) lines.push(extra);

    const box = $('problems');
    box.replaceChildren();
    box.hidden = lines.length === 0;
    lines.forEach((line) => {
      const p = document.createElement('p');
      p.textContent = line;
      box.append(p);
    });
    if (health.profile && !health.profile.ok || health.feed && !health.feed.ok) {
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.textContent = 'Dismiss';
      clear.addEventListener('click', async () => {
        await chrome.storage.local.remove('health');
        render();
      });
      box.append(clear);
    }
  }

  async function render(extraProblem) {
    let people, invalid, health;
    try {
      ({ people, invalid } = await CF.loadPeople());
      health = await CF.getHealth();
    } catch (err) {
      renderProblems({}, 0, 'Could not read storage: ' + errorText(err));
      return;
    }
    renderProblems(health, invalid, extraProblem);

    $('count').textContent = people.length + ' / ' + CF.MAX_IDS + ' people';
    $('open-feed').disabled = people.length === 0;
    $('empty').hidden = people.length > 0;

    const over = people.length - CF.MAX_IDS;
    $('warning').hidden = over <= 0;
    if (over > 0) {
      $('warning').textContent =
        'Your list is over the ' + CF.MAX_IDS + '-person limit (this can happen ' +
        'when two devices add people at once). The feed shows the ' + CF.MAX_IDS +
        ' most recently added; ' +
        'the oldest ' + over + ' are left out (marked below).';
    }

    const list = $('people');
    list.replaceChildren();
    // Newest first.
    people.slice().reverse().forEach((person, i) => {
      const li = document.createElement('li');
      if (i >= CF.MAX_IDS) li.classList.add('excluded');

      const link = document.createElement('a');
      link.href = person.profileUrl || '#';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = person.name;
      link.title = person.profileUrl;

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + person.name);
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        try {
          await CF.removePerson(person.id);
          // storage.onChanged re-renders.
        } catch (err) {
          remove.disabled = false;
          render('Could not remove ' + person.name + ': ' + errorText(err));
        }
      });

      li.append(link, remove);
      list.append(li);
    });
  }

  $('open-feed').addEventListener('click', async () => {
    try {
      const people = await CF.listPeople();
      if (!people.length) return;
      const ids = CF.idsForFeed(people);
      // Lets the feed tab check that LinkedIn kept exactly these IDs.
      await CF.rememberFeedOpen(ids);
      await chrome.tabs.create({ url: CF.buildFeedUrl(ids) });
      window.close();
    } catch (err) {
      render('Could not open the feed: ' + errorText(err));
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && Object.keys(changes).some(CF.isPersonKey)) render();
    if (area === 'local' && changes.health) render();
  });

  render();
})();
