# QA report: LeadScore India

Tested 30 December 2026, commit `e9a8639`. All 29 issues were then fixed and retested the same day: see section 0. Sections 1 to 8 describe the app before the fixes.

> The problems below stay live until the fixes are merged and deployed.

## 0. After the fixes

**Verdict: no blockers found in what was tested.** The fixes are not live until they are merged and deployed.

| Check after the fixes | Result |
|---|---|
| Tests | 423 of 423 passed, with real MongoDB (394 before) |
| New tests run against the old code | They fail there, as they should. Two pass on both: correcting a sale marked by mistake (already worked), and M6, whose fault was in the page, so it was retested in the browser |
| Type check, lint, build, clean install | Passed; lint has the same 6 warnings as before |
| `npm audit` | 0 known vulnerabilities (20 before) |
| Browser, 360 px | H1, H2, M1, M2, M6, M7, L5, L6, L9, L10, L11 and L13 (paste message) retested; Excel files read as before |
| Automated accessibility scan | 0 problems and no sideways scroll on landing, sign in, sign up, terms, privacy, a guide and the form error page, at 320 and 1280 px (L11, L12) |

What could not be fully checked, or remains:

- **H3:** repeat sales lost before this fix cannot be recovered.
- **M10:** form enquiries still count in the plan. Marking one fake gives its place back, and one internet connection can send at most 60 a day.
- **L14:** the 404 page depends on Vercel. The list of addresses is tested; the live answer is not, until it is deployed.
- **L16:** tested with stand-ins for Razorpay and Meta.
- **One existing test was changed:** it expected line breaks in notes to be removed, which was part of L8.
- Section 7 (Not tested) still applies.

## 1. Verdict: Not ready

Nothing Critical was found. Login, permissions and data separation held up in every check that was run. But three High issues quietly save or show wrong information: wrong phone numbers from pasted lists, enquiry dates turned into 2001, and lost sales in Results. The main script built from this code has the same file name as the one on leadscore.nuential.com, so the browser-side issues are very likely live now. After H1 to H3 are fixed, this would be "Ready with known issues".

| Critical | High | Medium | Low | Total |
|---|---|---|---|---|
| 0 | 3 | 10 | 16 | 29 |

28 are Confirmed (reproduced). One (L16) is Likely (read from the code only).

## 2. Summary table

| ID | Title | Severity | Status | Area |
|---|---|---|---|---|
| H1 | Pasted list saves the wrong phone number when a digit follows it | High | Fixed | Add people |
| H2 | Dates without a year become 2001 | High | Fixed | Import, ranking |
| H3 | Results loses sales from repeat customers | High | Fixed | Results |
| M1 | Today gets stuck after one failed save | Medium | Fixed | Today |
| M2 | A file cannot be added if its first 3 rows have no phone | Medium | Fixed | Import |
| M3 | Sheet sync replaces the owner's column choice | Medium | Fixed | Google Sheet |
| M4 | A renamed Result column in a Sheet is silently ignored | Medium | Fixed | Google Sheet |
| M5 | An ended plan blocks updates to people already on the list | Medium | Fixed | Import, billing |
| M6 | "Show more" can do nothing on the first click | Medium | Fixed | Today |
| M7 | Results headline hides sales when nobody was contacted | Medium | Fixed | Results |
| M8 | Opening WhatsApp or Call three times closes the person | Medium | Fixed | People |
| M9 | Call link has no "+" for numbers starting with 91 | Medium | Fixed | Calling |
| M10 | The public form can use up a business's whole plan | Medium | Fixed | Enquiry form |
| L1 | A source such as "constructor!" fails the whole import | Low | Fixed | Import |
| L2 | A paused account's form still accepts enquiries | Low | Fixed | Enquiry form |
| L3 | Two identical imports at once over-count usage | Low | Fixed | Billing |
| L4 | Searching part of a number with +91 or 0 finds nobody | Low | Fixed | People |
| L5 | A sync that only updates people does not refresh Today | Low | Fixed | Today |
| L6 | Closed filter drops a person who still belongs there | Low | Fixed | People |
| L7 | Password reset accepts a password that change-password refuses | Low | Fixed | Account |
| L8 | Export then import loses some details | Low | Fixed | Export |
| L9 | Sale amount does not accept paise | Low | Fixed | People |
| L10 | An expired session gives no explanation | Low | Fixed | Login |
| L11 | Accessibility problems | Low | Fixed | Several pages |
| L12 | Landing page header is cramped at 320px | Low | Fixed | Landing |
| L13 | Wording does not match what the app does | Low | Fixed | Legal pages, import |
| L14 | Release and search engine details | Low | Fixed | Release |
| L15 | Known vulnerabilities in dependencies, low exposure | Low | Fixed | Dependencies |
| L16 | Missing payment timeout; possible doubled Meta note | Low | Fixed | Billing, Meta |

## 3. Issues

**Environment for every issue unless stated:** local copy on Linux, Node, real MongoDB 8.0.40, headless Chromium, invented data, signed-in customer. "API" means reproduced against the server code without a browser.

### High

#### H1. Pasted list saves the wrong phone number when a digit follows it
- **Severity:** High, Confirmed (browser and code, twice)
- **Where:** Add people > Paste; `src/lib/contacts.ts:19`. The phone box that accepts a pasted chat has the same fault.
- **Steps:** Paste `Anjali 98470 00000 2 seater sofa`.
- **Expected:** Number 98470 00000, note "2 seater sofa".
- **Actual:** Number `98470 00000 2`. WhatsApp opens `98470000002`, which is not Anjali's number. `9847000000 5pm` and `9895000000 10 chairs` fail the same way. `98470 00000 - 2BHK Kochi` is read correctly.
- **Evidence:** Preview showed "Anjali seater sofa 98470 00000 2".
- **Cause and fix:** The pattern takes up to 14 digits across spaces. Match Indian shapes first (optional +91 or 0, then 10 digits starting 6 to 9), and use the long form only for numbers starting with "+".
- **Impact:** The owner messages a wrong number, loses the customer, and may share details with a stranger.

#### H2. Dates without a year become 2001
- **Severity:** High, Confirmed (browser and code, twice)
- **Where:** Pasted text and CSV; `src/lib/csvParser.ts:230`. Connected Google Sheets go through the same parser as CSV; a live Sheet was not tested. Real date cells in uploaded Excel files are read correctly.
- **Steps:** Import a CSV where the enquiry date is `5-Aug` or `12 Dec`, a common spreadsheet display format.
- **Expected:** The most recent 5 August, or a request to add the year.
- **Actual:** 5 August 2001. `Aug-26` becomes 25 August 2001, and even `Shop 12` becomes 1 December 2001.
- **Evidence:** Preview showed "5 Aug 2001" and "20 Dec 2001".
- **Cause and fix:** `new Date(text)` fills in 2001, and the check only refuses years before 2000. Accept known formats only. For day and month alone, use the latest such date that is not in the future.
- **Impact:** New enquiries count as 25 years old, so the ranking, which is the main feature, puts them in the wrong place. The only sign is the date in the preview.

#### H3. Results loses sales from repeat customers
- **Severity:** High, Confirmed (API, twice)
- **Where:** `/results`; `server/leads.ts:548-575` (saving) and `:696-708` (counting)
- **Steps:** Mark a person bought for ₹50,000. They enquire again; mark bought for ₹2,000.

| After | Expected | Actual |
|---|---|---|
| Second sale of ₹2,000 | 2 sales, ₹52,000 | 1 sale, ₹2,000 |
| Second enquiry marked not interested instead | 1 sale, ₹50,000 | 0 sales, ₹0 |
| Buyer set to "Follow up later" | 1 sale, ₹50,000 | 0 sales, ₹0 |
| Person enquires again | Still counted as contacted | Contacted this month falls to 0 |

- **Cause and fix:** Each person has only one sale amount and one closing date, which the next result overwrites. Store each sale as its own entry and total those. Keep Undo removing the matching entry.
- **Impact:** The owner sees less income than they made, and the lost amount cannot be recovered in the app.

### Medium

#### M1. Today gets stuck after one failed save
- **Confirmed** (browser, twice). `src/pages/TodayPage.tsx:101-136`
- **Steps:** Go offline, tap WhatsApp, see the error, go back online, choose a follow-up day.
- **Expected:** The choice is saved. **Actual:** The old "You seem to be offline" error returns every time. 0 save requests were sent in two tries.
- **Cause and fix:** `savingContact.current` keeps the failed request, and `finish` waits on it again. Clear it in the `catch`.
- **Impact:** Results cannot be saved until the page is reloaded or another contact succeeds. Weak mobile signal makes this likely.

#### M2. A file cannot be added if its first 3 rows have no phone
- **Confirmed** (browser, twice). `src/pages/ImportPage.tsx:359-360, 422`
- **Steps:** Upload a list whose first three rows lack a phone but later rows have one.
- **Expected:** "Yes, add them" works and skips rows without a phone. **Actual:** The button stays disabled. Choosing the correct column does not help.
- **Fix:** Check all rows, or the first few rows that have a value.
- **Impact:** The owner must reorder the file to use it.

#### M3. Sheet sync replaces the owner's column choice
- **Confirmed** (API, twice). `server/sheets.ts:82-84`
- **Steps:** Connect a Sheet with no name column and choose the WhatsApp column as the phone. Sync.
- **Expected:** The choice is kept. **Actual:** The sync guessed a different phone column and added 2 wrong people, named after their WhatsApp numbers.
- **Cause and fix:** An empty name choice counts as a "missing column". Only check columns that were chosen.
- **Impact:** Duplicate people with the wrong number, which also use up the plan.

#### M4. A renamed Result column in a Sheet is silently ignored
- **Confirmed** (API, twice). `server/sheets.ts:82-84`
- **Steps:** Connect a Sheet, rename its Status column, mark someone converted, sync.
- **Expected:** The sale is read, or the owner is warned. **Actual:** "3 updated", but the person is still open. By the same code, a renamed date or source column is also missed.
- **Fix:** Check every chosen column. Guess the missing one again, or show a warning.
- **Impact:** Sales are missed and the ranking learns from incomplete results.

#### M5. An ended plan blocks updates to people already on the list
- **Confirmed** (API, twice). `server/leads.ts:297` runs before the updates at `:299`
- **Steps:** With an ended trial, import a file with one sale for an existing person and one new person.
- **Expected:** The sale is saved and the new person refused. **Actual:** Error 402, nothing saved. Sheet sync fails the same way. A failed import also deletes the sample people first (`:257`).
- **Fix:** Save updates first, then reserve places. Delete samples only after success.
- **Impact:** Results stop being recorded once a plan ends.

#### M6. "Show more" can do nothing on the first click
- **Confirmed** (browser and API, twice). `src/pages/TodayPage.tsx:232`, `server/leads.ts:471, 486`
- **Steps:** Daily goal 5, 20 people already contacted today, click "Show more".
- **Expected:** More people appear. **Actual:** The first click shows nobody; the second does.
- **Cause and fix:** Extra is added to the goal, not to the number done. Calculate from whichever is larger.
- **Impact:** The most active users think the list is finished.

#### M7. Results headline hides sales when nobody was contacted
- **Confirmed** (browser, twice). `src/pages/ResultsPage.tsx:33-36`
- **Steps:** Record a ₹5,000 walk-in sale without contacting anyone this month.
- **Expected:** "1 bought, worth ₹5,000". **Actual:** Only "You have not contacted anyone this month yet."
- **Fix:** Show sales whenever there are any.
- **Impact:** Walk-in sales look as if they were not saved. H3 can also trigger this.

#### M8. Opening WhatsApp or Call three times closes the person
- **Confirmed** (API, twice). Please confirm the intent. `server/leads.ts:530-543`
- **Steps:** From People, open WhatsApp or Call for the same person three times in one day.
- **Expected:** One day counts as one try. **Actual:** The third tap marks them "no answer" and closes them, with no Undo on People.
- **Fix:** Count one try per day, or offer Undo.
- **Impact:** An active conversation can disappear from follow-ups.

#### M9. Call link has no "+" for numbers starting with 91
- **Confirmed** for the link (twice); a real call was **not** tested. `src/lib/display.ts:61-65`
- **Steps:** Add a person with the number `919847012345` and look at the Call link.
- **Expected:** `tel:+919847012345`. **Actual:** `tel:919847012345`. The WhatsApp link handles this number correctly.
- **Fix:** Build both links from the same cleaned number.
- **Impact:** Calls may fail. Spreadsheets often store numbers in this form.

#### M10. The public form can use up a business's whole plan
- **Confirmed** (API, twice). Limits in `server/enquiry.ts:35-36`
- **Steps:** Send 101 made-up enquiries to one trial account's form from 5 addresses.
- **Expected:** Junk cannot stop the owner working. **Actual:** The trial's 100 places are full and the owner cannot add anyone.
- **Fix:** Add a bot check, give form enquiries a separate allowance, or return the place when an entry is marked fake.
- **Impact:** Anyone with the link can block the account until it gets more allowance.

### Low

| ID | Where | Steps and actual result | Expected | Suggested fix | Impact |
|---|---|---|---|---|---|
| L1 | `src/lib/csvParser.ts:168-169` | Import a row with source "constructor!". The server returns 500 and nothing is imported (API). | Saved as typed | Look up own keys only (`Object.hasOwn`) | Very rare; one cell stops a file |
| L2 | `server/enquiry.ts:17-21` | Pause an account, open and submit its form. Both return 200 (API). | Probably closed; please confirm | Check for paused accounts | Enquiries reach someone who cannot see them |
| L3 | `server/leads.ts:297-312` | Send the same import twice at once. Usage shows 5 for 3 people, and both say "2 added" (API). | Usage 3 | Count the records actually inserted | Paid allowance lost |
| L4 | `server/leads.ts:612-616` | Search "+91 98470" or "098470": 0 results (API). | Matching people | Remove a leading 91 or 0 before searching | The person seems missing |
| L5 | `src/pages/TodayPage.tsx:85` | A sync that updates 3 and adds 0 does not reload the list. | Today refreshes | Reload when `updated > 0` too | Old list until reload |
| L6 | `src/pages/PeoplePage.tsx:158-165` | Under Closed, change Not interested to Fake: 30, then 29, then 30 after reload. | Stays at 30 | Test against the current filter | Person seems deleted |
| L7 | `server/app.ts:214` | Reset the password to one containing the email name: accepted. Change password refuses the same one. | Same rule in both | Pass the email to the reset check | Slightly weaker passwords |
| L8 | Export and import | Export then re-import: sale amount is lost, names starting with "-" gain a `'`, and line breaks in notes are flattened. | Same data back | Map the amount and undo the protection on import | Export is not a full backup |
| L9 | `src/components/PersonCard.tsx:158` | Enter 499.50: the browser refuses it. The cost field accepts paise. | Accepted | `step="0.01"` | Small inconvenience |
| L10 | `src/App.tsx:96`, `AuthContext.tsx` | Let the session expire, then act: you land on the marketing page with no message. Links opened while signed out also lose their page. | Login page, a message, then back | Send to login with the original address | Confusing |

#### L11. Accessibility problems (axe-core and keyboard)
- Focus is lost to the page body after closing the person dialog.
- The Terms link is marked only by colour, at 1.54:1 against the text around it (3:1 needed without an underline).
- Guide text contrast is 4.35:1 (4.5:1 needed).
- Content sits outside page landmarks on the landing, login, signup, reset, confirm and stop-emails pages.
- The "form no longer in use" page has no main heading.
- **Fix:** Return focus to the opening button, underline the link, darken the text, and add `<main>` and an `h1`.
- **Impact:** Harder to use with a keyboard, a screen reader or low vision.

#### L12. Landing page header is cramped at 320px
The logo is cut to "LeadSco…" and "Sign in" wraps onto two lines. Expected: both fit. Reduce padding or font size at this width. Affects only very small phones.

#### L13. Wording does not match what the app does
- Terms say uploads over the limit are refused. In fact the newest people that fit are added.
- Terms say months are counted in UTC. The app uses India time.
- The Refunds page says to email to close an account, but Settings can delete it.
- Pasting one line without a number says "There are column names but no people underneath".
- **Fix:** Correct the text. **Impact:** Confusion, and terms that are wrong if there is a dispute.

#### L14. Release and search engine details
- The sharing image in `index.html` points to the develop site. A comment says this is intentional; it breaks if that site goes away.
- Unknown addresses return 200 instead of 404.
- No automated checks (CI) run in the repository.
- The Excel library downloads from a host other than npm, so installs fail where that host is blocked.

#### L15. Known vulnerabilities in dependencies, low exposure
`npm audit` reports 20 (3 critical, 1 high, 14 moderate, 2 low). Only 1 moderate is in the production set: `@hono/node-server`, used by the local server and not through the affected feature. The rest are development tools. Update them when convenient.

#### L16. Missing payment timeout; possible doubled Meta note (Likely, not reproduced)
- `server/billing.ts:15`: calls to Razorpay have no time limit, so a slow Razorpay would leave checkout hanging. Add `AbortSignal.timeout`.
- `server/meta.ts:274-303`: two deliveries of the same lead at once could add its note twice. Make the update conditional on the lead id.

## 4. Coverage

### Features

| Feature | Result |
|---|---|
| Sign up, sign in, sign out, password change, account deletion | Passed |
| Password reset | Failed (L7) |
| Email confirmation and reset emails | Partly tested: messages and rules, no real email |
| Google sign-in | Not tested with Google |
| Today | Failed (M1, M6, L5) |
| People: view, edit, search, filter | Failed (M8, L4, L6, L9) |
| Add one person | Passed; 8 identical requests made one record |
| Paste a list | Failed (H1, H2) |
| CSV upload | Failed (H2, M2) |
| Excel upload | Passed for the 7 files listed in section 5 |
| Google Sheet sync | Failed (M3, M4), using a stand-in Sheet |
| Export | Partly: download works, round trip fails (L8) |
| Results | Failed (H3, M7) |
| Public enquiry form | Failed (M10, L2) |
| Plans and limits | Failed (M5, L3) |
| Razorpay payments | Partly tested: automated tests with stand-ins |
| Meta leads, reminders and push | Partly tested: automated tests with stand-ins |
| Admin | Passed |
| Landing, guides and legal pages | Failed (L11 to L13) |

### Roles

| Role | Result | Notes |
|---|---|---|
| 1. QA lead | Done | Coverage listed here and in section 7 |
| 2. Functional | Failed | H3, M1 to M9 |
| 3. Edge cases | Failed | H1, H2, L1 |
| 4. API and backend | Failed | M5, L1; hostile values on 12 endpoints otherwise gave no server errors |
| 5. Database | Partly tested | L3; no migrations exist; backups not tested |
| 6. Security | Partly tested | Access checks passed; M10, L7, L15 |
| 7. Interface and devices | Partly tested | Chromium only; no sideways scroll on 29 pages at 6 sizes; no dark mode in the app |
| 8. Accessibility | Failed | L11; no screen reader |
| 9. Performance | Passed locally | 14,000 people: Today 16 ms, search 211 ms, import 3.3 s |
| 10. Code review | Partly tested | Server and most of `src` read; `ml.ts` and `Shop.tsx` not read closely |
| 11. AI features | Not applicable | Ranking is a local statistical model, with no chat or prompts |
| 12. Release | Partly tested | Clean install and build passed; L14 |

**Security checks that passed:** signed-out users refused on every signed-in endpoint; one customer cannot read or change another's people; customers refused on admin routes; extra fields ignored; requests from other sites refused; login and signup rate limits work. No secrets were found in the code search. Live sites send security headers.

## 5. Test results

| Command or check | Result |
|---|---|
| `npm ci` | Passed |
| `npm run typecheck` | Passed |
| `npm run lint` | 0 errors, 6 warnings |
| `npm run build` | Passed; main script 263 kB (86 kB compressed) |
| Existing tests | 394 of 394 passed (315 in `src`, 79 in `server` with real MongoDB) |
| `npm audit` | 20 in total, 1 in production packages |
| Excel in a browser | `.xlsx`, `.xls`, cover sheet with title row, and 20,000 rows were read correctly; empty, damaged and disguised files gave clear messages |
| 20,000-row Excel file | Read in 1.0 s, added in 3.9 s on the Growth plan, with a clear message about people who did not fit |
| Second run of H1 to H3 and most Medium and Low issues | Same results on fresh data |

Temporary test scripts and data were kept outside the project. Only this file was added.

## 6. Assumptions and questions

1. Should three taps in one day close a person (M8)?
2. Should a paused account's form stop accepting enquiries (L2)?
3. Assumed: a repeat purchase counts as another sale in the same month (H3).
4. Assumed: a date without a year means the most recent one (H2).

## 7. Not tested

| Item | Reason |
|---|---|
| Real Razorpay payments, emails, Google sign-in, Meta leads, push | No test keys, and nothing real should be sent |
| A live Google Sheet | A stand-in was used |
| Safari, Firefox, Edge | Only Chromium was available |
| Real phones, dialling, screen readers | No devices |
| Signed-in use of the live site | Read-only checks only on production |
| Load tests, backup, restore, rollback, monitoring | No staging environment or hosting access |

## 8. Fix order and tests to add

1. **H1, H2:** they save wrong data with every affected import.
2. **H3:** each further repeat sale loses history. People already affected cannot be corrected automatically.
3. **M1, M2:** small changes that remove dead ends.
4. **M3, M4, M5:** import and sync. Fix together.
5. **M7, M9, M6, M8, M10.**
6. **Low issues,** starting with L1, L3 and L13.

Tests most worth adding:
- Pasted numbers followed by quantities, times and sizes
- Dates without a year, and text that is not a date
- Two sales by one person in a month, then a declined enquiry
- A failed contact followed by a saved result
- Sheet sync with a missing name column and with a renamed Result column
- An ended plan importing one update and one new person
- A CI job running type check, lint, tests and build on every push

Testing shows that these issues exist. It does not show that no others remain.
