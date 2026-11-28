// The 50-person cap, against an in-memory chrome.storage.sync.
const test = require('node:test');
const assert = require('node:assert');

const store = {};
globalThis.chrome = {
  storage: {
    sync: {
      async get(keys) {
        if (keys === null) return { ...store };
        const out = {};
        [].concat(keys).forEach((k) => { if (k in store) out[k] = store[k]; });
        return out;
      },
      async set(items) { Object.assign(store, items); },
      async remove(k) { delete store[k]; },
    },
  },
};
const CF = require('../lib/feed.js');
const id = (i) => 'ACoAAA' + String(i).padStart(33, '0');

test('the person after the cap is refused; re-saving an existing one still works', async () => {
  for (let i = 0; i < CF.MAX_IDS; i++) await CF.addPerson({ id: id(i), name: 'P' + i });
  assert.strictEqual((await CF.listPeople()).length, CF.MAX_IDS);

  await assert.rejects(CF.addPerson({ id: id(999), name: 'Extra' }), CF.FeedFullError);
  await CF.addPerson({ id: id(3), name: 'P3 renamed' });
  assert.strictEqual((await CF.listPeople()).length, CF.MAX_IDS);

  await CF.removePerson(id(0));
  await CF.addPerson({ id: id(999), name: 'Extra' });
  assert.strictEqual((await CF.listPeople()).length, CF.MAX_IDS);
});
