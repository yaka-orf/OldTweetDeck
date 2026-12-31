# Fork notes

This fork is maintained for personal use. Changes are not sent upstream.

## Bundled solver (issue #537)

`challenge.js` used to load the challenge solver from
`https://tweetdeck.dimden.dev/solver.html?4`, a file that is not part of this
repository. A change on that page, or on X's bundle, breaks the extension with
no way to fix it here.

The fork now ships its own copy:

- `solver.html` — sandboxed page (`manifest.json` → `sandbox.pages`), based on
  the hosted copy as of 2026-10-23. The challenge module is looked up in the
  chunk that actually holds it instead of a hardcoded chunk index.
- `src/challenge.js` — the iframe points at `SOLVER_URL`, which `injection.js`
  replaces with the extension's own URL. Firefox keeps the hosted solver because
  Firefox has no sandbox page support. If the bundled solver never answers within
  8 seconds, the session switches to the hosted solver instead of leaving the
  extension without one.
- `src/injection.js` — no longer replaces `challenge.js` with the upstream copy,
  which would point the iframe back at the hosted solver.

### Checking the solver without an X session

```bash
node tests/make-solver-harness.js prop     # also: array, assign, broken
python -m http.server 8124 -d build
# open http://localhost:8124/solver-test-prop.html
```

The page posts a synthetic challenge to itself and records the message flow in
`window.__log`. A working extraction ends with `solved:<path>|<method>`; the
`broken` case ends with `initError` and is the signal that makes the extension
fall back to the hosted solver.

### Checking the extension in Chrome

1. `chrome://extensions` → developer mode → Load unpacked → the repository root.
2. Open <https://x.com/i/tweetdeck> with a test account.
3. Reload the tab. All startup assets are now always loaded from the extension's
   bundled local files (`OTDalwaysUseLocalFiles` is no longer needed).
4. Console should show `[OTD solver] local solver loaded` and
   `Solver initialized successfully`. If it shows
   `local solver did not initialize, falling back to the hosted solver`, the
   sandbox iframe did not come up (check for a CSP error on the frame).

## Cold-start stall (#547)

On a cold start TweetDeck asks for its initial state (`/1.1/tweetdeck/clients/blackbird/all`)
while account verification is still running. The state handler built the default
settings from `verifiedUser.id_str`, so before verification finished it threw
`TypeError: Cannot read properties of undefined (reading 'id_str')`, the state was
never answered, and the deck stayed on the loading spinner. Reloading the tab fixed it.

Changes in `src/interception.js`:

- `feeds` and `columns` start as `{}`. They were `undefined`, and `JSON.stringify`
  of that wrote the literal string `"undefined"` into localStorage, which then failed
  to parse on the next start and left `settings` empty.
- The state handler waits up to 8 seconds for `verifiedUser.id_str`, then answers
  anyway with a guarded fallback (`account_whitelist: []`, `default_account: null`),
  so the login screen can appear instead of a spinner that never resolves.
- `emulateResponse` keeps a status a handler already set (`xhr._status ?? 200`).

`src/injection.js` no longer replaces `interception.js` with the upstream copy for the
same reason as `challenge.js`: the upstream copy would undo the fix above.

Note: a missing lazy chunk (`ChunkLoadError`) can still block verification and leave
the deck at the login screen. That is a separate problem from the crash above.

### Solver init on a cold start

The solver iframe is created before it has loaded, so the first `init` message was
posted into a frame that was still loading and was dropped. There was one retry at
2.5 s, which is not enough on a cold start, so the solver never answered, the
challenge for `verify_credentials` timed out, and the deck fell back to the login
screen. `src/challenge.js` now re-sends `init` every second until the solver answers
(capped at 20 tries) and only falls back to the hosted solver after 20 s instead of 8.

Measured on the same profile: 0 of 6 cold starts loaded before the change, then 5 of 5
after it (the first measurement right after the change gave 3 of 5; the difference was
the launch harness failing to bring the debug port up, not the page).

### ChunkLoadError is noise

`ChunkLoadError: Loading chunk N failed. (missing: ...)` appears on most loads, including
loads that work. It comes from X's own app, not from this extension:
`src/destroyer.js` deletes `window.webpackChunk_twitter_responsive_web` every 50 ms for
the first 5 s, so when X's still-running client lazy-loads a chunk, the chunk file
re-creates that array and pushes into it, while X's runtime keeps a reference to the
deleted one and never sees the chunk. The chunk files themselves are fine (HTTP 200, and
`icons.5.4d856421ee8431c5a.js` pushes chunk 11408 as expected). Nothing to fix here.

## Videos do not play (#563)

TweetDeck embeds its player as an iframe pointing at `x.com/i/videos/tweet/<id>` (and
`x.com/i/videos/static?video_url=...` for cards). Both URLs now answer `200` with an
empty body, so the frame stays blank.

- `video.html` / `video.js`: a small player that takes the original URL as `?orig=` and
  plays the tweet's best `video/mp4` variant. For `/i/videos/tweet/<id>` it looks the
  tweet up through `TweetDetail` with the account's cookies; for `/i/videos/static` it
  uses the `video_url` parameter directly.
- `src/interception.js`: a MutationObserver rewrites any `i/videos/` iframe to the
  bundled player (`VIDEO_PAGE_URL`, substituted by `injection.js`).
- `manifest.json`: `video.html` added to `web_accessible_resources`.

The page must load `video.js` from a file: MV3 blocks inline scripts in extension pages.

## Bookmarks column with several accounts (#545)

`/1.1/statuses/bookmarks.json` was answered with cursor and receive-time state keyed only
by tweet id, and the handler never set `xhr.storage.user_id`. With more than one account
feeding the same Bookmarks column the accounts therefore shared one cursor and one set of
times, and the `profile-conversation` branch compared `tweet.user.id_str` against
`undefined`, so those entries were dropped.

- the handler now resolves the account (`x-act-as-user-id`, else the current account) and
  stores it in `xhr.storage.user_id`
- cursor and `bookmarkTimes` keys include that account id
- `parseTweet` is wrapped per entry, so one malformed bookmark no longer empties the
  column (the `Cannot read properties of undefined (reading 'legacy')` report)

## Tweet ids lose their last digits (#531)

`parseTweet` built the numeric fields with `+id_str`, and the v1.1 compat path with
`parseInt`. Tweet ids have been above 2^53 since 2016, so two neighbouring tweets can
round onto the same number; anything that uses the number as an identity then treats them
as one tweet. The fork's own `files/bundle.js` already prefers the string
(`this.id = e.id_str || e.id`), so keeping the exact digits as a string is compatible.

- new `exactId(value)`: returns a Number only when the value is a safe integer, otherwise
  the original digits as a string
- applied to every `+..._id_str` coercion (12) and every `parseInt(...id_str)` / `parseInt(id)`
  in the v1.1 path (4)

Not verified against live data. To confirm: follow an account with a busy timeline and
compare the deck's tweet count against `x.com/home`; the truncation shows up as tweets
that never appear.

## A background tab keeps showing old tweets (#530)

While the tab is hidden Chrome throttles its timers, and the deck's own catch-up on focus
is not dependable, so the columns sit on whatever they held when the tab was last looked
at (an hour old is the usual report).

`src/interception.js` now listens for `visibilitychange`: when the tab becomes visible it

- clears every `timings` entry, so the cancel heuristic in `openHandler` cannot swallow
  the first poll
- calls `refresh({reset: true})` on every poller in `TD.controller.feedManager`, which is
  the deck's own full refresh

Not verified live. To confirm: hide the deck for ten minutes, come back, and the Home
column should fill immediately without an F5.

## A For you column starts empty (#547-adjacent)

Measured in the debug profile (`chrome-profile`, CDP 9444, @yorfx): the For you column
shows no items while its feed is `twitter:<user>:list:82e96338c1`, `requestsInFlight` is
0 and `refreshLock` is unset, so this is not the stuck-guard case from 8c4e759. Clicking
the refresh button sends `HomeTimeline` and X answers 200 with 28 tweet entries, yet the
column stays empty; a reload sometimes fills it with 20 items. A topic column in the same
reload behaves the same way, and `OTDalwaysUseLocalFiles = '0'` does not change it.

What changed: the For you request now carries `tag: "otd-foryou"`. For you and the Home
column used to send the same `HomeTimeline` variables, so the two shared one URL shape.
X ignores a tag it does not know and still returns the full ranked page (checked: 200 with
28 entries); a reserved list id as the tag returns 0 entries, so only the sentinel is used.

Measured after the change, three reloads with the tag in place: For you held 20 items
twice and stayed at 0 once. The tag separates the request but does not remove the empty
state on its own, so the auto-recovery below is still needed.

Still open. To confirm a fix: reload the deck ten times and check that the For you column
never stays at 0 while the poller is idle.

## Watchdog for a column that never gets its first page

`src/interception.js` now runs `algoWatchTick` every three seconds. For every column that
resolves to a reserved list id it counts consecutive samples where the column holds no
items; after three of them it clears `requestsInFlight` and `refreshLock` and calls the
same `refreshAlgoColumn` the header button uses. After five it reloads the page, capped at
two reloads per ten minutes through `sessionStorage.OTDalgoWatchReloads`.

A second pass, `algoWatchEmptyColumns`, works from the DOM alone: a For you column whose
title matches and which has held zero items for twelve seconds is reloaded with the same
budget. It exists because the entry lookup needs the column's list metadata, which is
exactly what is missing while the column is empty.

Measured: the tick counter advances and no error is recorded, and the column fills in the
runs sampled so far. Not verified: an actual rescue. In four front-tab reload cycles the
column came up populated every time, so the rescue path had nothing to do; the empty cases
seen earlier happened with the window in the background, where Chrome throttles the
timer. To confirm: leave the deck in front, reload until a For you column starts empty,
and check that it fills within about fifteen seconds.

## Replies do not show up when a tweet is opened

TweetDeck asks `https://api.x.com/2/timeline/conversation/<id>.json` for a thread, and X
answers that path with 403, so a detail column opened with the tweet alone and nothing
under it. There was no rewrite rule for it in `src/interception.js`.

The rule added there sends the call to `TweetDetail` (`KwGBbJZc6DBx8EKmyQSP7g`) and rebuilds
the v1.1 payload `processTimeline` expects: `globalObjects.tweets` / `globalObjects.users`
from `parseTweet`, plus `timeline.instructions[0].addEntries.entries` with the root as
`tweet-<id>` and each thread as `conversationThread-<id>`. GraphQL spells the module id
`conversationthread-` in lower case, and the deck matches `conversationThread-`, so the id is
rewritten. Header set matters: without `X-Twitter-Auth-Type: OAuth2Session` and the `ct0`
csrf header, GraphQL answers 403 even when the URL and bearer are right.

Measured on the debug profile (CDP 9444): the XHR to the conversation path went from 403 to
200, `client.processTimeline` returned 5 tweets and 3 entries
(`tweet-2115444631517487387`, `conversationThread-2115444839869460809`,
`conversationThread-2115447384482435579`), and the opened detail column showed the tweet
with its 2 replies and the rest of the thread under it.

## Upstream commits taken in

`6f7dfee` (clipboard image paste in the composer) came in as a cherry-pick of
`files/bundle.js` alone. It binds a `paste` handler on the docked composer that hands
`clipboardData` images to `addFilesToUpload`.

`cb2fd3c` was not cherry-picked: it touches the same `parseTweet` lines as this fork's
`exactId` rewrite. Only its defensive intent was ported by hand, keeping `exactId`:
`core?.user_results?.result` instead of `core.user_results.result` in the quoted and
retweeted paths, and `user_result.legacy || {}` so a tweet without a hydrated user no
longer throws. The fork's "drop quoted_status when the user is missing" branch is unchanged.

Deliberately left out: `97157b4` and `03267f0` (a second reply fix that would duplicate the
conversation rewrite from `ff54892`, with a different operation id), `1187c88` (the upstream
Japanese README, which this fork rewrote), and the `manifest.json` bump (both are 4.4.1).

Verified: `node --check` on both files, `npm run build`, and the two strings are present in
the built zip. Not verified end to end: an actual image paste from the system clipboard.

## Bundled local startup assets (no upstream remote overwrite)

`src/injection.js` previously kept `challenge.js` and `interception.js` on the local
copies while still fetching `vendor.js`, `bundle.js`, `bundle.css`, and
`twitter-text.js` from upstream `dimdenGD/OldTweetDeck/main` whenever
`localStorage.OTDalwaysUseLocalFiles` was unset. When upstream `fc9d96f` changed
`files/bundle.js` to call `getMinimumRefreshPeriod()` defined in upstream
`src/interception.js`, the mixed local/remote load threw
`ReferenceError: getMinimumRefreshPeriod is not defined` during initialization and
blocked login (and also silently overwrote fork changes in `files/bundle.js`).

`src/injection.js` (`cc00316`) now always loads all six startup assets exclusively from
`chrome.runtime.getURL(...)` via `fetchStartupText` + `Promise.all`, keeping the
`SOLVER_URL` and `VIDEO_PAGE_URL` replacements intact.

## Upstream X API updates and fixes (up to dce05f3)

Integrated upstream changes through `dce05f3` (`d866199`):

- `files/bundle.js` & `files/bundle.css`: `ae94f8b` (profile modal spinner fix),
  `282476e` (Trending duplicate rows fix), `86cb0f4` (4 -> 20 images), `25c1846`
  (mixed photo/video/GIF attachments), `bb2e147` (quote cards with media and Smart
  Cashtags), `fc9d96f` (`CreateBookmark` host, `clearTweetDeckVersionCookie`,
  `getMinimumRefreshPeriod` call), and `dce05f3` (GIF playback in media grids),
  while retaining clipboard image paste (`8d266a2`).
- `src/interception.js`: migrated endpoints to `https://api.<host>/graphql` (`API_BASE`),
  updated Relay GraphQL `QUERY_IDS` / flags, added `applyWebHeaders`,
  `getMinimumRefreshPeriod`, `isTooEarly`, `refreshInterval` (20 s default),
  refactored `parseUser()` / `parseTweetResult()` with `video_info.aspect_ratio`
  fallback, and consolidated the duplicate `/2/timeline/conversation/` route onto
  `tweetDetailUrl` with `showMoreCursor` / `cursor-top-` support.
- Preserved fork features: `exactId` (#531) across `parseUser` / `parseTweetResult`,
  cold-start state handling (#547), bundled video player (#563), multi-account Bookmarks
  (#545), `visibilitychange` refresh (#530), notifications payload fallback (#549),
  Mentions merged into Home (#552), For you / Topic columns & watchdog (#558), and
  List members GraphQL (#548).

## Vite client challenge module support (8c7ec09)

Integrated upstream `8c7ec09` into `src/challenge.js` and `solver.html` (`b0ef23d`):

- `src/challenge.js`: detects both webpack (`vendor.<hash>.js`) and Vite
  (`entry-client-<hash>.js`) client bundles, locates the challenge module URL via BFS
  (`findChallengeModuleInHtml` / `findChallengeModule`), caches both webpack and Vite
  entries in `OTDchallengeCache`, and updates `OTD_REMOTE_SOLVER` to `solver.html?5`.
- `solver.html`: accepts `challengeUrl` via dynamic `import()` alongside the existing
  webpack path and posts `initError` on failure so `src/challenge.js` falls back
  immediately to `solver.html?5` if MV3 sandbox CORS/CSP blocks the dynamic import.
- `tests/make-solver-harness.js`: normalizes CRLF line endings when checking the
  `originCheck` block.

Verified in a live X session and released as `v4.4.2`.
