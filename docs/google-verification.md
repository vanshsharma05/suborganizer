# Google OAuth verification — restricted scope

What the Google Auth Platform submission needs for `gmail.readonly`, written
27 Aug 2026. Companion to `docs/apple-recording-script.md`, which does the same
job for Apple's review video.

**Where this goes:** Google Cloud Console → Google Auth Platform → **Data
Access** → *Your restricted scopes* → Gmail scopes.

**State as of writing:** branding verified; the two fields below are filled; the
YouTube link is not, and it is required, so nothing has been submitted yet. The
video is the only outstanding item.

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

969 characters, against a 1000 limit. Do not pad it.

```
SubOrganizer is a subscription tracker. It finds recurring subscriptions a user
has forgotten by recognising them in their own email receipts.

It must read the body of subscription emails - receipts, renewal notices,
cancellations - because the data it needs exists only there: merchant, amount,
currency, billing cycle and renewal date.

No narrower scope works. gmail.metadata returns headers only, with no body, so
amounts and billing cycles cannot be obtained. There is no read scope narrower
than gmail.readonly that exposes message content. The app never sends, modifies
or deletes mail, so no write scope is requested.

Messages are parsed on the device and never uploaded to our servers. Only the
subscription records the user reviews and approves are saved: name, amount,
currency, cycle, renewal date. Email content is never stored, sold, used for
advertising or used to train models. Connecting Gmail is optional and the app is
fully functional without it.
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

Do not reuse the Apple demo account from `docs/apple-recording-script.md` —
that one is for App Review and has no mail in it.

---

## 4. Additional info field

```
App: SubOrganizer (com.suborganizer.app), live on Google Play at
https://play.google.com/store/apps/details?id=com.suborganizer.app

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

Expect the restricted-scope review to be slow. `gmail.readonly` normally
requires a third-party CASA security assessment, which costs money and runs to
months rather than weeks. Start it early; do not plan around it finishing soon.
