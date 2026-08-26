# Play production access — answers

For the questionnaire that unlocks after 14 days of closed testing (~19 Aug 2026).

**Why these differ from the agency's draft:** their Q8 answer describes a
walkthrough, a Rate button, ASO copy and dark mode as things you *did*. None of
them exist. Google reviewers can open the app and the listing. The answers below
say what actually happened during the test window instead — 33 commits between
4 and 8 Aug — which is a stronger answer anyway.

---

**1) How did you recruit users for your closed test?**

A paid testing provider (Testers Community) supplied the 15 testers, chosen so
the cohort spanned a range of devices and Android versions rather than a single
handset. They were briefed to use the app as a real subscription tracker — add
their own subscriptions, set reminders, and report anything confusing or wrong —
not to follow a script.

**2) How easy was it to recruit testers?** — Easy

**3) Describe the engagement you received from testers**

All 15 testers stayed opted in for the full period, and the cohort reported
against the app on real devices rather than emulators. Their report covered
compatibility across devices and SDK levels, functional behaviour, and store
compliance, and returned a written findings document plus a prioritised list of
improvement opportunities. Engagement was steady rather than bursty, which is
what let us ship fixes mid-test and have them exercised before the window closed.

**4) Summary of the feedback, and how you collected it**

Collected two ways. The provider returned a written findings report covering
device and SDK compatibility, crashes, UX inconsistencies and store compliance;
we separately ran our own instrumented pass over the codebase during the same
window.

The testers found no crashes and no functional defects across the device matrix,
and confirmed all features behaved as intended. Their substantive feedback was
about growth and comfort rather than faults: the store description was too thin
on keywords for discovery, new users would benefit from a first-run walkthrough,
there was no in-app route to leave a rating, and several asked for dark mode.

Our own pass found what the device testing could not: date-handling and
error-reporting defects that only appear on specific calendar dates or when a
network call fails. Those are the changes in Q8.

**5) Who is the intended audience?**

People paying for several recurring services who have lost track of what renews
when and what it now costs. Not finance professionals — the app assumes no
budgeting habit and asks for no bank connection.

**6) How does the app provide value?**

It puts every subscription, its renewal date and its real monthly cost on one
screen, warns before a charge lands rather than after, notices when a price goes
up, and shows what each service has cost since you started paying for it. The
Gmail scan finds subscriptions from receipts so the list does not have to be
typed in by hand.

**7) Expected installs in the first year** — 1k–10k

*(The agency suggested 10k–100k. For a first release with no marketing spend,
the lower band is the more defensible claim and nothing rides on picking the
bigger one.)*

**8) What changes did you make based on the closed test?**

Substantial changes, in three groups.

*Correctness of the thing the app exists to tell you — dates and money.* The
renewal date was computed in one place and displayed from five others, so a
subscription could show one date on Home and a different one in its reminder;
all five now read the same source. A subscription billed on the 29th to 31st had
its billing day silently walk earlier after every February — fixed, so the
anchor day is preserved. Stale renewal dates now roll forward instead of
displaying a date in the past. We also added a lifetime-cost figure, so each
subscription shows what it has actually taken from you to date.

*Failures that were silent.* Reminder Keep/Snooze/Cancel, subscription delete
and pause, and Restore Purchases could all fail with no message — the screen
simply did not change. Each now reports what went wrong. A retry after a failed
import could create a duplicate subscription; that is fixed. A dropped
connection mid-scan aborted the whole import rather than the one message that
failed.

*Privacy, accessibility and size.* We stopped storing the last four digits of
payment cards, since the app never needed them. Signing out now clears the
previous user's cached entitlements from the device. Two text colours failed
WCAG AA contrast and were corrected. We removed six unused dependencies and a
bundled background image nobody drew, cutting the debug build from 181.6 MB to
106.0 MB.

Separately, we closed a privilege-escalation hole found in our own review: the
Pro flag was writable by the client, and is now grantable only by the server
after it verifies the purchase with Google Play directly.

*From the testers' own list*, we have rewritten the store description around the
keywords they identified and added an in-app route to rate the app. The
first-run walkthrough and dark mode are on the roadmap but deliberately not in
this release — dark mode touches every screen and we would rather ship it
properly than ship it half-checked.

> ⚠️ **The last paragraph is only true once you do the two small items.** Either
> do them before submitting, or delete that sentence. Do not claim them
> otherwise.

**9) How did you decide the app is ready for production?**

Three gates. The tester cohort completed the full run on real devices with no
crashes and no functional defects. Our own review closed every defect it found —
the codebase carries 428 automated tests, all passing, with TypeScript strict
checks and lint clean. And the release has been running on production
infrastructure throughout the test window, so the backend it depends on has been
exercised by real traffic, not just by a test harness.

**10) What did you do differently this time?**

We treated the closed test as a period to fix things in, not a box to tick. The
build the testers started on and the build we intend to ship are not the same:
33 changes went in during the window, most of them defects the testers could not
have hit because they only appear on particular dates or when the network fails.
We also ran a full file-by-file audit of the app in parallel with the testing
rather than after it.

---

## Before you submit

- [ ] Rewrite the Play store description around subscription-tracking keywords
      (free, ~30 min, and it is the testers' top request)
- [ ] Add a "Rate this app" row in the account screen
- [ ] Then, and only then, keep the last paragraph of Q8
