# Launch runbook

Written 11 Aug 2026. Supersedes the Play Console and App Store checklists in
`android-launch.md` and `ios-launch.md`, both of which still show completed work
as unticked — read those two for *why* a thing is done, this one for *what is
left*.

**The premise: v1 launches free.** The payments profile, receipt verification,
Ankur's bank details and the two US tax forms all block *charging money*, not
*shipping*. None of them is on the path to being live. Monetisation lands in
1.4.0 once `verify-purchase` is deployed and the client calls it.

---

## Where it actually stands

| | State | Verified? |
|---|---|---|
| Code | 1.3.0 — tsc clean, 428/428 tests, 21 files | yes, 11 Aug |
| iOS 1.2.0 build 4 | `Waiting for Review`, submitted 7 Aug 19:27 IST | yes, 8 Aug |
| iOS 1.3.0 build 6 | TestFlight, run on an iPhone SE 2 | yes, 8 Aug |
| Play closed test | 15/15 testers, day 8 of 16 | as of 8 Aug |
| Play 1.3.0 vc12 | built on EAS, deliberately not submitted | yes, 8 Aug |
| `supabase/schema.sql` | run against production 8 Aug | no — no DB credential here |
| `verify-purchase` | written, never deployed, never called by the app | yes, 11 Aug |

## The two clocks, and why neither moves

**Apple.** Day 4 in `Waiting for Review`. Nothing is wrong; it is a queue.
Do **not** touch the "remove this version from review" banner — it forfeits the
position. An expedited review request from App Store Connect → App Review is the
only lever, and it is worth one attempt at this length of wait.

**Google.** 12+ testers opted in for 14 *continuous* days before you may
**apply** for production access. Day 8 of 16 today, so the application opens
~19 Aug — and Google then reviews the application itself, which takes days, not
minutes. **Realistic Play public date is late August.** New builds do not reset
the tester clock; Play counts testers opted in, not builds unchanged.

---

## Before launch day — do these now

- [ ] **The production SHA-1.** *(highest value, ~2 minutes, possible
      launch-day outage)* `android-launch.md:115` records only the **debug**
      SHA-1 on the Android OAuth client. Play re-signs with its own key, so
      Google Sign-In and the Gmail scan fail for real users unless the Play
      signing key was added. No document records that it was.
      Play Console → Setup → App integrity → copy **App signing key certificate
      SHA-1** → confirm an Android OAuth client in Google Cloud carries that
      exact fingerprint for `com.suborganizer.app`, with **Enable Custom URI
      Scheme** ticked. If your testers only ever used email or Apple sign-in,
      this is untested in production.
- [ ] **Decide the launch build.** Testers are on 1.2.0 vc10; vc12 (1.3.0) sits
      on EAS unsubmitted. Production should ship 1.3.0 — testers are currently
      running the renewal-date bug and the missing reminder error paths.
- [ ] **Gather the production-access answers.** Google asks how testers were
      recruited, what feedback came back, and what changed as a result. The
      testers came through an agency, so *their* feedback has to come from the
      agency — it cannot be written from this repo, and inventing it is not an
      option on a real application form. Request it now so it exists on the 19th.
- [ ] Clean-install check: the app from nothing, no account, no network.

## Launch day — Play, ~19 Aug

- [ ] Confirm the 14 days are complete and 12+ testers are still opted in
- [ ] Apply for production access with the answers above
- [ ] Submit 1.3.0 to production once access is granted
- [ ] Re-check the data safety form still matches what 1.3.0 does

## After the stores are live

- [ ] Retake both App Store screenshots — the live ones carry a `◀ TestFlight`
      status bar and a mid-scroll crop of Home's "Coming up" row
- [ ] `savings-data.ts` BUNDLES has exactly one entry, which is why the savings
      feature reads thin

## Then, and only then, monetisation

1. Play service account with Android Publisher access — a two-console job; the
   Play Console invite is the half people miss, and propagation takes up to 24h
2. An Apple **In-App Purchase** key — a different key type from the App Store
   Connect API key already at `C:\Users\vnshh\AppleKeys\`
3. `supabase secrets set` for both, then deploy `verify-purchase`
4. **Wire the client** — nothing in `frontend/` calls the function today
5. See it return `{"ok":true}` once before believing any of it
