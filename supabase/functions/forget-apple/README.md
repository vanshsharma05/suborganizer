# forget-apple

Tells Apple to drop its link with SubOrganizer when somebody who signed in with
Apple deletes their account. The app calls it just before the account goes. If it
fails, the account is still deleted.

## Secrets

It uses the **Sign in with Apple** key, which is neither the App Store Connect
key nor the In-App Purchase key.

```bash
supabase secrets set APPLE_TEAM_ID=XXXXXXXXXX
supabase secrets set APPLE_SIGNIN_KEY_ID=XXXXXXXXXX
supabase secrets set APPLE_SIGNIN_PRIVATE_KEY="$(cat AuthKey_XXXXXXXXXX.p8)"
```

## Deploy

```bash
supabase functions deploy forget-apple
```

## Checking it

- **Not signed in → 401. No code → 400. A made-up code → 502.**
- A made-up code cannot show that the key is right, because Apple looks at the
  code first and gives the same answer to a wrong key.
- The real check needs an iPhone: sign in with Apple, delete the account, then
  look under Settings → your name → Sign in with Apple. SubOrganizer should be
  gone.
