# Google OAuth verification — restricted scope

What the Google Auth Platform submission needs for `gmail.readonly`, written
27 Aug 2026.

**Where this goes:** Google Cloud Console → Google Auth Platform → **Data
Access** → *Your restricted scopes* → Gmail scopes.

**State as of 30 Aug 2026:** branding verified; the two fields below are filled;
the video link is not, and it is required, so nothing has been submitted yet.

**Two gates, not one.** The video gets the submission accepted. The *security
assessment* is what decides whether the answer takes weeks or months - see
section 5. The justification text below is written the way it is specifically to
argue this app out of the assessment, so do not reword it casually.

---

## 1. What features will you use?

Tick **Email reporting and monitoring**. Nothing else.

The other options are wrong and each one costs something:

| Option | Why not |
|---|---|
| Email backup/takeout | The app never backs up or exports mail |
| Email client | It never displays, composes, sends or replies |
| Email productivity | It does not help manage the inbox; it extracts facts from it |
| Select all | Claims capabilities that do not exist, and widens the security assessment |

Minimum accurate selection is the fastest route through. Every extra category is
more evidence to produce and more surface to be rejected on.

## 2. How will the scopes be used?

979 characters, against a 1000 limit. Do not pad it - there is no room.

```
SubOrganizer finds subscriptions users have forgotten by recognising them in
their own email receipts.

It must read the body of receipts and renewal notices because the data it needs
exists only there: merchant, amount, currency, billing cycle and renewal date.
No narrower scope works: gmail.metadata returns headers only, so amounts and
cycles cannot be obtained, and no narrower read scope exposes message content.
The app never sends, modifies or deletes mail, so no write scope is requested.

All Gmail access happens on the device. The app calls the Gmail API directly and
parses messages there. Neither message content nor the OAuth tokens ever reach a
server we operate - tokens are held only in the device's app storage - so no
backend of ours can read Gmail data. Only the subscriptions the user approves
are saved: name, amount, currency, cycle, renewal date. Email content is never
stored, sold, used for ads or to train models. Connecting Gmail is optional.
```

Every claim in that paragraph was checked against the code before it was
written, because it is a declaration to Google and being wrong is worse than
being vague:

- Gmail is called directly from the device — `src/gmail/client.ts`, a plain
  `fetch` to googleapis.com with the user's bearer token.
- The only other Google call is the token revoke in `src/gmail/auth.ts`.
- `src/gmail/apply.ts` writes `name`, `amount`, `currency`, `billing_cycle`,
  `next_renewal`, `category` and an optional payment-method label. No subject,
  no body, no sender, no message id.

If any of that changes, this text stops being true and has to change with it.

---

## 3. The demo video

Required. Google will not review a restricted scope without one.

### Rules that are easy to get wrong

- **Unlisted or Public on YouTube.** Private is invisible to the reviewer and is
  the most common reason a submission stalls.
- **Do not record against production traffic.** The console says so directly:
  the app is already public, and pushing an unverified scope at real users burns
  the unverified-user quota. Use your own test account.
- **The "Google hasn't verified this app" screen must appear in the video.**
  This is counter-intuitive — it looks like the thing you are trying to fix. The
  console states it is expected and must be shown. Click through it on camera;
  do not edit it out.
- English narration, or English subtitles.

### Shot list

One continuous take. No cuts — a cut looks like something was hidden.

1. The app open on the device, name visible, so the reviewer can see this is the
   same SubOrganizer that is on Play.
2. Navigate to **Scan**, tap to connect Gmail.
3. **The OAuth consent screen**, held long enough to read: the app name
   *SubOrganizer* and the requested permission *View your email messages and
   settings*.
4. The unverified-app warning, and you clicking through it.
5. Granting the permission.
6. **The scan running**, then the results — subscriptions recognised from
   receipts.
7. **The approval step.** This is the important one: show that the user chooses
   what gets added. It is the difference between "reads your mail" and "reads
   your mail and asks first".
8. The approved subscriptions appearing in the list.
9. **Account → Disconnect Gmail**, showing access can be withdrawn.

Recording on Android: quick settings → Screen record. Narrate as you go.

### Test account

The reviewer signs in and runs this themselves, so the credentials in
*Additional info* must actually work:

- a real Google account
- **2FA off**, or the reviewer cannot get in
- a few subscription receipts in the inbox, or the scan finds nothing and
  demonstrates nothing

A plus alias will not work. Gmail usernames allow letters, numbers and periods
only, so `you+reviews@gmail.com` is a delivery alias for your own inbox and
cannot be signed into. Nor can you fill a fresh account by forwarding receipts
to it: `gmail.com` is the first entry in `IGNORED_DOMAINS` and the scan excludes
it at the query level, so forwarded mail is never even fetched. The receipts
have to arrive from the real merchant domains.

---

## 4. Additional info field

```
App: SubOrganizer (com.suborganizer.app), live on Google Play at
https://play.google.com/store/apps/details?id=com.suborganizer.app

All Gmail reading happens on the device. No server we operate holds Gmail
message content or the OAuth tokens, so no backend of ours can reach a user's
mailbox.

Gmail access is optional and is not required to sign in or to use the app. It is
requested only when the user opens the Scan screen and chooses to connect a
mailbox, and can be disconnected at any time from the Account screen, which also
revokes the token with Google.

Test account credentials: <ADD A REAL GOOGLE ACCOUNT + PASSWORD>
This account has sample subscription receipts in its inbox so the scan can be
demonstrated end to end.

Only this Cloud project uses OAuth for this app.
```

---

## What this unblocks, and what it does not

Verification lifts the 100-user cap on the Gmail scan. That is all it does.

It does **not** gate sign-in, and it does not gate the paid product: the savings
audit is what SubOrganizer sells, and it works on manually added subscriptions
with no Gmail involvement at all. So the cap is survivable — but it is a hard
wall at user 101, and it should be cleared before the scan is marketed rather
than after.

## OUTCOME, 31 Aug 2026: the assessment is required

Four of five checks passed - app functionality, branding, **appropriate data
access**, and requesting minimum scopes. The scope justification below was
accepted; Google agrees `gmail.readonly` is warranted and minimal.

The fifth failed:

> You are required to complete an ADA-CASA AL1 (formerly Tier 2) security
> assessment for your application by the following date: **Nov 29, 2026**.

**The argument in the next section did not persuade them.** It is kept below
because the reasoning is sound and worth having on record, but the conclusion
was wrong in practice. The likeliest reading: having a backend at all - Supabase
- satisfies "ability to access data from or through a third-party server",
whether or not Gmail data ever reaches it. Do not spend another round arguing
this; Google has ruled.

**The facts that matter:**

  - AL1 is what is required. AL2 is optional and only buys a Workspace
    Marketplace badge, which this app has no use for. Do not be upsold.
  - 2 to 6 weeks to complete, so start by mid-October to clear 29 Nov.
  - Annual, forever. This is a recurring cost, not a one-off.
  - TAC Security is Google's preferred partner at a negotiated rate; any
    ADA-authorized lab is allowed.
  - Due-date extensions are requested **through the lab**, not from Google.
  - **You must reply to the verification email** once resolved. Nothing moves
    until you do - the clock is stopped on the developer, not on Google.

Verification stays blocked meanwhile: the unverified warning shows on every
scan, and the app is capped at 100 users who have granted the scope.

---

## The security assessment, and the case against needing one

`gmail.readonly` is a restricted scope, and Google's rule
(<https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification>)
reads:

> Every app that requests access to Google users' restricted data **and has the
> ability to access data from or through a third-party server** must go through
> a security assessment.

The second half is a condition, not decoration, and SubOrganizer does not meet
it. Verified in the code on 30 Aug 2026:

| Claim | Evidence |
|---|---|
| Gmail is called from the device, not a server | `src/gmail/client.ts` - plain `fetch` to googleapis.com |
| Tokens live on the device only | `src/gmail/mailboxes.ts` - AsyncStorage, `STORE_KEY` |
| No mailbox table exists server-side | `supabase/schema.sql` has no token or message column |
| Only approved records are saved | `src/gmail/apply.ts` writes 7 named fields, no subject, body, sender or message id |

So the honest answer on the form is that no third-party server can reach Gmail
data, and the assessment condition is not met. **Google's Trust and Safety team
makes that call, not us** - the help centre states flatly that restricted scopes
undergo an annual assessment and does not print the exemption. Submit the true
description and let them decide.

Assessments are graded AL1/AL2 by risk, are paid, and run to months. If Google
does route this app into one, that is the moment to weigh it against what the
scan is worth, not before.

If the architecture ever changes - a server-side scan, tokens in the database,
a background job touching mail - the exemption argument dies and the assessment
becomes unavoidable. That is a product decision with a price tag, not a
refactor.

---

## What this unblocks, and what it does not

Verification lifts the 100-user cap on the Gmail scan. That is all it does.

It does not gate sign-in, and it does not gate the paid product: the savings
audit is what SubOrganizer sells, and it works on manually added subscriptions
with no Gmail involvement at all. So the cap is survivable - but it is a hard
wall at user 101, and it should be cleared before the scan is marketed rather
than after.
