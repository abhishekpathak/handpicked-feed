# Handpicked

A feed of posts from people **you** pick, for LinkedIn. It replaces the algorithmic feed with one made only of the people you choose.

- **Free and open source** (MIT)
- **No server, no account, no tracking.** Nothing leaves your browser except the LinkedIn page you open yourself.
- **Up to 25 people.** Most free alternatives stop at 10 (see [Limits](#limits)).
- **Tiny.** Plain JavaScript, no framework, no build step. Permissions: `storage` and `https://www.linkedin.com/*` only.

| Add people from their profile | Open your feed from the toolbar |
| --- | --- |
| ![The "+ Add to feed" button next to Message on a LinkedIn profile](docs/profile-button.png) | ![The popup listing saved people with an "Open my feed" button](docs/popup-3-people.png) |
| ![After adding, the button reads "In feed · Remove"](docs/profile-in-feed.png) | |

_Profile details in the screenshots are blurred, and the names in the popup are placeholders._

## How it works

The whole trick is one URL. LinkedIn's post search accepts a list of member IDs and can sort by newest:

```
https://www.linkedin.com/search/results/content/?origin=FACETED_SEARCH&sortBy=%5B%22date_posted%22%5D&fromMember=%5B%22<ID1>%22%2C%22<ID2>%22%5D
```

- `fromMember` is a URL-encoded JSON array of member IDs (they look like `ACoAAA5gPQwBYcNPOvXhgmD7ZRl_C4vL6hWnvjM`).
- `sortBy=["date_posted"]` puts the newest posts first.
- It returns people's own posts. Reposts are left out.

The extension does three things:

1. **On a profile page** it reads the person's member ID from links already on the page (for example, the Message link carries `profileUrn=urn:li:fsd_profile:<ID>`) and adds an **Add to feed** / **Remove** button.
2. It saves `{id, name, profileUrl}` in `chrome.storage.sync`, so your list follows you to every device signed in to the same Chrome profile.
3. **Open my feed** in the toolbar popup builds the URL above and opens it in a new tab.

It doesn't scrape, fetch or store any posts. LinkedIn shows them to you exactly as it does any search.

## Install

Handpicked isn't in the Chrome Web Store yet, so it's installed by hand:

1. Download `handpicked-<version>.zip` from the [latest release](https://github.com/abhishekpathak/handpicked-feed/releases/latest).
2. Unzip it into a folder you'll keep. Chrome loads the extension from that folder, so if you move or delete it, the extension stops working.
3. Open `chrome://extensions` and turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder.
5. Pin **Handpicked** to the toolbar.

Works in Chrome, Edge, Brave, Arc and other Chromium browsers.

**Updating:** download the new zip, unzip it over the same folder, then click the reload icon on Handpicked in `chrome://extensions`. Your saved people are kept.

**From source:** clone this repo and load the repo folder the same way.

## Use

1. Open someone's LinkedIn profile and click **+ Add to feed**.
2. Click the toolbar icon and then **Open my feed**.
3. Remove people from the popup or from the button on their profile.

## Limits

- **People per feed: 25.** LinkedIn's post search handles at most **28** members in one filter (measured Nov 2026 with real members). At 29 it shows an error. At 50 it's worse: the filter still says "50 From member" but the results are random posts from anyone. The cap (`MAX_IDS` in `lib/feed.js`) is 25 to leave a margin. When the feed is full, **Add to feed** says so; remove someone first. If two devices add people at the same moment and the list goes over the cap, the feed uses the 25 most recently added and the popup marks who is left out.
- **Storage:** each person is stored under their own `chrome.storage.sync` key, which allows roughly 500 people.
- **Reposts** don't appear, because the search only returns original posts.

## Open questions (help wanted)

1. ~~**Do you need to follow or be connected to someone?**~~ **No.** Tested Nov 2026: posts appeared from someone the tester neither followed nor was connected to.
2. ~~**What is the maximum number of IDs?**~~ **28 real members** (Nov 2026). Made-up IDs don't count: LinkedIn drops them silently, so a URL with 500 of them still loads. To re-measure, open `chrome-extension://<ID>/tools/limit-test.html` (ID from `chrome://extensions`), paste a list of real member IDs or an earlier test's feed URL, and vary **People in total**.

Please open an issue with what you find.

## When something breaks

LinkedIn changes its markup often, so the extension checks its own work and fails loudly instead of guessing. Every failure shows a red alert in the bottom-right corner of the page, and the popup shows the most recent one.

| What you see | Meaning | Where to fix |
| --- | --- | --- |
| **Feed: ID not found** | No known source of the member ID was on the page. | `resolveMemberId()` in `lib/member-id.js`: add a source. |
| **Feed: conflicting IDs** | Two sources gave different IDs, so nothing was saved. | `resolveMemberId()`: one of its sources now picks up someone else. |
| **Feed: page not updated** | After moving between profiles, the old one stayed on screen. | Reload the page. If it keeps happening, look at the navigation handling in `content.js`. |
| Alert: *couldn't find this profile's header* | No name with Message/Follow/Connect/More buttons next to it. | `getTopCard()` in `content.js`. |
| **Not saved · reload page** | The page changed between showing the button and clicking it. | Usually nothing to fix. Reload. |
| Alert on the feed: *dropped / changed the people filter* | LinkedIn rewrote the feed URL, so the results aren't only your people. | The URL format in `lib/feed.js`. |

`resolveMemberId()` reads the ID from up to four sources: the page's own URL, links to sub-pages of the same profile (`/in/<slug>/…?profileId=`), the Message link, and the connections link. It only accepts the ID when every source that finds one agrees. It is a pure function with unit tests in `test/member-id.test.cjs`.

To see why something failed, open DevTools, set the console level to include **Verbose**, and look for `[Handpicked]` lines.

**What the checks can't catch:**

- LinkedIn ignoring some IDs without changing the URL. It already does this for IDs it can't match to a member, so if a saved person deletes or changes their account, they quietly disappear from the feed.
- The feed check only runs on the tab opened from the popup, within 20 seconds.

## Development

```sh
deno test --allow-read test/   # or: node --test test/
```

To build a release zip (only the files the extension needs):

```sh
./scripts/package.sh   # writes dist/handpicked-<version>.zip
```

The tests cover URL building and ID validation. Everything else is tested by loading the extension unpacked.

## Similar tools

- **LinkedIn Feed Customizer:** free for up to 10 people.
- **Sift:** needs an account and fetches posts on its own server.
- **LinkLion:** reported to break.
- **EngageFeed:** builds custom feeds from profiles you add.

Handpicked is free, needs no server, and holds up to 25 people.

## Disclaimer

Not affiliated with or endorsed by LinkedIn. LinkedIn is a trademark of LinkedIn Corporation.

## License

[MIT](LICENSE)
