# SubOrganizer

A money app for Android and iPhone: what you spend, what repeats, what comes in,
and which friend still owes you. One number on the first screen says what is free to
spend today. Live on
[Google Play](https://play.google.com/store/apps/details?id=com.suborganizer.app)
and the [App Store](https://apps.apple.com/app/id6798237513).

| | |
|---|---|
| App | Expo SDK 54, React Native, Expo Router, TypeScript |
| Animation | Reanimated and Gesture Handler, on the phone's UI thread |
| Backend | Supabase: Postgres with row-level security, Auth, one edge function |
| Sign-in | Email, Google, Apple |
| Payments | Google Play subscriptions through `expo-iap`. Nothing is sold on iPhone yet |
| Builds | EAS |

## Working on it

```bash
cd frontend
yarn
cp .env.example .env                                 # then fill it in
eas build --platform android --profile development   # once, then install it
yarn dev                                             # every time after that
yarn run check                                       # types, lint and tests
```

The development build has its own package name, so it sits beside the real app.
Use `yarn dev` rather than `expo start`: it sets `APP_VARIANT`, without which
Google sign-in comes back to the wrong app. Rebuild it only when a native
package or [app.json](frontend/app.json) changes.

For Google sign-in in that build, add `suborganizer-dev://**` to the redirect
addresses in Supabase, Authentication, URL Configuration.

## Where things are

```
frontend/
  app/                 screens
    (tabs)/            Home, People, Subs, Reports
  src/
    ledger.tsx         everything the person wrote down, and every way to change it
    api.ts             the only file that talks to the database
    snapshot.ts        the copy on the phone, so the app opens without signal
    month.ts           totals, comparisons and groups for a month
    cash-flow.ts       every payment still to come, in order
    ahead.ts           what is left on each day ahead, and so what is free today
    loans.ts           who owes what, and how a part payment is split
    income.ts          when a salary or other income arrives
    wallet.ts          what is in cash and each bank, and owed on each card
    cards.ts           which bill a card payment is on, and what each bill needs
    understand.ts      "Lunch 250 gpay", or a payment screenshot, into an entry
    checks.ts          what does not add up, and the question to ask about it
    history.ts         what changed, in words, for undoing it
    cycles.ts          when a subscription is next paid
    savings.ts         the savings tips
    entitlements.ts    what is free and what is Pro
    theme.tsx, text.tsx, ui.tsx, motion.tsx, charts.tsx    the look
    feel.ts            every vibration, and what each one means
supabase/
  schema.sql           every table and rule, safe to run again
  migrations/          the changes that led there
  functions/           checks a purchase with the store, and tells Apple when an account is deleted
docs/                  suborganizer.com, served by GitHub Pages
store-assets/          store pictures and texts
```

Most files in `src/` with a `.test.ts` beside them have no React in them, which
is what makes them easy to test.

## Before you change something

**Dates are days, not moments.** Go through [dates.ts](frontend/src/dates.ts).
`new Date('2026-12-29')` is midnight in London, which is a different day in half
the world.

**Money is counted in one place.** Balances come from `wallet.ts` and free money
from `ahead.ts`. A transfer, a repayment and a card bill are not spending, and a
new kind of entry has to say which of these it is.

**The first screen never waits for the network.** It draws from the copy on the
phone, then refreshes. Waiting for a request there leaves people on a blank
screen when the signal is bad.

**Do not delete the pages in `docs/`.** Both stores link to the privacy and
account deletion pages, and the app opens the privacy one.

## Releasing

Raise `version` in [app.json](frontend/app.json). Build numbers go up by
themselves. Run new files in `supabase/migrations/` first.

```bash
cd frontend
eas build --platform all --profile production
eas submit --platform android --profile production --latest
eas submit --platform ios --profile production --latest
yarn submit:ios <version> --notes "What changed"
```

The last line sends the iPhone build to review, once Apple has finished
processing it. Store texts are in [store-assets/listing.md](store-assets/listing.md).
