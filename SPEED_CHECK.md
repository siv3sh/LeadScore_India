# Speed and polish check, 30 December 2026

## Before and after

Test conditions: production build served locally with Brotli and the cache rules in `vercel.json`, headless Chromium emulating a 360 × 740 phone, slow 4G (1.6 Mbps, 150 ms) and 4× slower CPU. Median of 5 loads for public pages, 3 for signed-in pages. The database (MongoDB 8.0, 5,000 people on the list) ran on the same machine. These are lab numbers, not real users or a real phone.

| Page | Measure | Before | After |
|---|---|---|---|
| Today, repeat visit | list on screen | 1,156 ms | **631 ms** |
| People, repeat visit | list on screen | 1,150 ms | **847 ms** |
| People, first visit | list on screen | 1,899 ms | 1,740 ms |
| Today, first visit | list on screen | 1,646 ms | 1,674 ms (no change) |
| Home, first visit | LCP | 1,128 ms | 1,104 ms (no change) |
| Home, first visit | download | 174 KB | **141 KB** |
| Sign-up, first visit | layout shift (CLS) | 0.147 | **0.015** |
| Guide, first visit | layout shift (CLS) | 0.096 | **0.029** |
| Home, first visit | layout shift (CLS) | 0.035 | **0.004** |
| All pages, first visit | JavaScript | 73 to 81 KB | 74 to 81 KB |

Total Blocking Time was 0 to 111 ms before and 0 to 100 ms after. INP needs real users, so it is not reported.

API, not changed, 30 calls each, p50 / p95 in ms:

| Call | 5,000 people | 50,000 people |
|---|---|---|
| `/me` | 3.5 / 5.2 | 3.3 / 4.5 |
| `/today` | 5.9 / 8.3 | 19 / 27 |
| `/people`, everyone | 11 / 63 | 75 / 94 |
| `/people`, search | 16 / 84 | 130 / 157 |
| `/results` | 15 / 19 | 88 / 122 |
| `/today`, first of the day (ranks everyone) | 314 (one call) | 1,888 (one call) |

No errors. Checks after the changes: 394 of 394 tests, type check and build pass. Lint has the same 6 warnings as before.

## The three changes that helped most

1. The opening page's data is requested together with the account, not after it (`src/App.tsx`, `src/lib/api.ts`).
2. A fallback font with Anek's measurements, so text does not move when Anek arrives (`src/index.css`).
3. A 1 KB font for ₹ replaces a 36 KB file (`src/fonts/anek-rupee.woff2`).

Tried and dropped: preloading the main font. It removed the last bit of layout shift but delayed first paint by about 160 to 240 ms.

## All 48 items

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Skeleton screens | Fixed | Today and People had a spinner. Error and empty states already existed |
| 2 | Optimistic updates | Already OK | Contact shows at once and rolls back (`TodayPage.tsx`, `contact`). Sales wait for the server, correctly |
| 3 | Stream AI answers | Not needed | No AI text generation |
| 4 | Debounce search | Already OK | 250 ms, late answers ignored (`PeoplePage.tsx`) |
| 5 | Virtualize long lists | Not needed | 50 people per page |
| 6 | Fewer re-renders | Not needed | Blocking time at most 111 ms with a 4× slower CPU. React Profiler not run |
| 7 | WebP or AVIF | Not needed | Pictures are SVG. The only JPG is the share card, which needs JPG |
| 8 | Lazy load images | Not needed | No photos on any page |
| 9 | Split JavaScript | Already OK | Pages are lazy, and the Excel reader loads only for Excel files |
| 10 | Unused dependencies | Already OK | depcheck named only fonts and Tailwind tools, all used from CSS and config |
| 11 | Third-party scripts | Already OK | Only Razorpay, loaded on the first payment |
| 12 | Fonts | Fixed | Already self-hosted and split by script. Added the ₹ file and matching fallback. Hindi and Malayalam unchanged |
| 13 | Duplicate calls | Already OK | One `/me` and one `/today` on reload. Double tap counted once |
| 14 | Requests together | Fixed | See change 1. The server already used `Promise.all` |
| 15 | Pagination | Already OK | People fixed at 50. Admin shops is unpaged, fine at today's size |
| 16 | Timeouts | Fixed | Razorpay had none, now 15 s (`server/billing.ts`). The others had 5 to 20 s |
| 17 | Background queue | Not needed | Work is short, and a daily job exists |
| 18 | Compression | Already OK | Live site sends Brotli |
| 19 | N+1 queries | Already OK | None on page requests. The morning job does a few queries per shop, 20 shops at a time |
| 20 | Indexes | Recommended | See below |
| 21 | Only needed columns | Already OK | Ranking uses a projection, and private fields never reach the browser |
| 22 | Connection pool | Already OK | 5 per instance, reused while warm. Check against the Atlas limit as traffic grows |
| 23 | Redis | Not needed | Common calls take under 20 ms |
| 24 | CDN | Already OK | Vercel, `x-vercel-cache: HIT` |
| 25 | Browser caching | Already OK | Hashed files immutable, HTML revalidates, API `no-store` |
| 26 | Render at build time | Recommended | See below |
| 27 | Server near database | Already OK | API answers from Mumbai (`bom1`). The database region comes from the README, not checked |
| 28 | Load balancing | Not needed | Vercel does it, and sessions are in the database |
| 29 | Tracing | Recommended | See below |
| 30 | Real user monitoring | Recommended | See below |
| 31 | Slow phone and network | Already OK | Tested emulated, cold and warm. Not on a real phone |
| 32 | Shared edges | Fixed | Today and Admin cards sat 4 px outside the titles |
| 33 | Titles and previews | Fixed | Public pages all sent the home page's title and canonical link. Each now has its own HTML (`vite.config.ts`). See the share picture below |
| 34 | Smooth animation | Fixed | Reduced motion now respected for buttons, scrolling and placeholders |
| 35 | One gray family | Fixed | One-off grays became `soft` and `line` in `tailwind.config.js` |
| 36 | Button text on one line | Fixed | "Sign in" and the date buttons wrapped at 320 px. The WhatsApp icon was squashed |
| 37 | Soft gradients | Already OK | No visible bands in the screenshots |
| 38 | Slashed zeros | Fixed | Payment IDs. Anek has no slashed zero, so they use the device's code font |
| 39 | Fade together | Not needed | Nothing overlapping fades |
| 40 | Contrast | Fixed | Home line 3.72, done badge 3.46, guide label 4.35. All now at least 4.5 |
| 41 | Existing colours | Fixed | Stray hex values replaced. The sky keeps its colours, only their positions moved |
| 42 | Tab outline | Already OK | Visible on every stop in a 14-stop keyboard walk |
| 43 | Sideways scroll | Already OK | None at 320, 360, 768 and 1440 px. The People filter row scrolls inside its own box |
| 44 | No thin letters | Fixed | No thin weights. Guide text of 12 to 15 px is now at least 16 px |
| 45 | Errors in words | Fixed | Phone and new-password errors now sit under the field and are linked to it |
| 46 | No page jumping | Fixed | See the table above |
| 47 | Tinted shadows | Fixed | Two plain black shadows now use the ink colour |
| 48 | Hanging quote marks | Fixed | "Call me after two months" on the home page |

## Waiting for approval

| Change | Gain | Cost and risk |
|---|---|---|
| Index `{ userId: 1, state: -1, score: -1, _id: 1 }` on `leads` | The main People query: 10.9 to 1.5 ms at 5,000 people, 79 to 1.6 ms at 50,000 | Free. Uses some storage and slows ranking a little. Built on the live database. Worth it once a shop passes about 20,000 people |
| Build the home page's HTML ahead of time | Text would show before the JavaScript runs (gain not measured) | Free. Medium risk: signed-in people must not see the home page flash |
| Real user monitoring, such as Vercel Speed Insights | Real LCP, INP and CLS | Check the price on your plan. The privacy policy and content security policy may need a line |
| OpenTelemetry tracing | Shows which slow request to fix | Needs a service to send traces to. Low value at today's speed |
| Load the share picture from `leadscore.nuential.com` | Live previews stop depending on the develop site | Free. Commit 8fb0588 chose the develop address on purpose because WhatsApp could not resolve the other one, so test in WhatsApp first |

## Not checked

- A real low-end Android phone, iPhone Safari and real-user numbers.
- The separate HTML pages on Vercel itself. They work on a local server that follows the same files-first rule. Open `/signup` and `/terms` on a preview and check the page source.
- A real Razorpay payment or timeout, Google sign-in, and Meta connections. No keys here.
- The live database's query plans and region.
- The exact Excel library. Its download site is blocked here, so version 0.18.5 stood in for 0.20.3. `package.json` is unchanged.
- Enlarged text with the longest Hindi and Malayalam labels.

## Next

The next bottleneck is the first visit: nothing shows until about 75 KB of JavaScript has loaded. Run this again after building the home page ahead of time, when a shop passes 20,000 people, or before a big launch.
