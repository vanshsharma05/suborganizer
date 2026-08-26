# verify-purchase

Server-side receipt validation. The only thing permitted to grant an entitlement.

**Status: written, never run.** There is no way to test it without the store
credentials below and a deployed project, so treat every step here as unverified
until you have seen it return `{"ok":true}` once.

**What it verifies: one subscription, `suborganizer_pro`, with two base plans,
`monthly` and `yearly`.** It previously verified two one-time products
(`scan_unlock`, `pro_lifetime`) against a different Play endpoint. That endpoint
404s on a subscription token, so there is no half-working intermediate state —
either this file and `schema.sql` are both current, or nothing verifies.

---

## Why it exists

`profiles.is_pro` used to be writable by the client. One request with the anon
key — which ships inside the app by design — granted Pro:

```
PATCH /rest/v1/profiles?id=eq.<own uid>   {"is_pro": true}
```

`schema.sql` now revokes that column from `authenticated`, which stops the
forgery. This function is the other half: the part that decides who *should* get
in, by asking Google and Apple rather than the phone.

---

## Credentials — fill these in

### 1. Google Play

Needs a service account with **Android Publisher** access. It is a two-console
job and the second half is the one people miss.

1. **Google Cloud Console** → IAM & Admin → Service Accounts → **Create**
   - Name it something like `play-receipt-verifier`
   - Keys → Add Key → **JSON** → download it. Downloads once.
2. **Google Play Console** → Users and permissions → **Invite new user**
   - The service account's `client_email` from that JSON
   - App permissions: SubOrganizer → **View financial data** and
     **Manage orders and subscriptions**
   - *Without this step the API returns 401 forever and the JSON key looks
     broken. It is not — Play simply does not know the account.*
3. Wait. Play takes up to 24 hours to propagate a new service account. A 401 in
   the first hour means nothing.

```bash
supabase secrets set GOOGLE_SERVICE_ACCOUNT_JSON="$(cat play-verifier.json)"
```

### 2. Apple

Needs an **In-App Purchase** key, which is *not* the App Store Connect API key
already at `C:\Users\vnshh\AppleKeys\AuthKey_CQ82WNPH8A.p8`. Different key type,
different issuer id.

1. **App Store Connect** → Users and Access → Integrations → **In-App Purchase**
   → generate. Downloads once.
2. Take the **Key ID** from that row and the **Issuer ID** from the same page.

```bash
supabase secrets set APPLE_IAP_KEY_ID=XXXXXXXXXX
supabase secrets set APPLE_IAP_ISSUER_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
supabase secrets set APPLE_IAP_PRIVATE_KEY="$(cat AuthKey_XXXXXXXXXX.p8)"
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected
by the platform. Do not set them, and do not put the service_role key anywhere
else — it bypasses RLS entirely.

---

## Deploy

```bash
supabase functions deploy verify-purchase
```

Run `schema.sql` first. It is written to migrate a database that already has the
one-time shape — it drops the old `product_id` check and adds `plan_id` and
`expires_at` — so it is safe to re-run against production.

---

## Wiring the app to it

**Done.** `src/api.ts` exposes `verifySubscription(token, planId)` and
`src/purchases.tsx` calls it on every launch where Play reports a live
subscription, keyed on the purchase token so a renewal re-verifies.

What the client does with the answer, and why:

- **The store gates the app, not this function.** Play saying "there is a live
  subscription" unlocks immediately; this function supplies the *deadline*, which
  the phone has no way to know. A network failure here costs the expiry date
  until the next launch, not access.
- **Only a successful, empty store read revokes.** `readActive()` throws when
  Play cannot be reached and returns null when Play says "not subscribed". The
  two are kept distinct all the way through `purchases.tsx`, because collapsing
  them cancels a paying user during an outage.
- **`profiles.is_pro` is no longer touched by this function.** It now means "a
  human granted this account access", which outranks the store and never
  expires. Setting it on every purchase — as the one-time version did — would
  mean every subscriber who cancelled kept the audit forever.

---

## Testing it

```bash
supabase functions serve verify-purchase
curl -i localhost:54321/functions/v1/verify-purchase \
  -H "Authorization: Bearer <a real user JWT>" \
  -H "Content-Type: application/json" \
  -d '{"platform":"play","productId":"suborganizer_pro","token":"<purchaseToken>"}'
```

A success now returns the deadline, not just `ok`:

```json
{"ok":true,"expiresAt":1790000000000,"planId":"yearly"}
```

What to check, in order:

1. **No Authorization header → 401.** If this grants anything, stop.
2. **A token from a different app or a made-up string → 400.** The refusal text
   is deliberately identical for every failure; the reason is in the logs.
3. **The same valid token twice → `{"ok":true}` both times**, one row in
   `entitlements`. That is idempotency, and it is what makes a retry after a
   dropped connection safe.
4. **The same token from a second account → 400.** The unique index on
   `(platform, transaction_id)` is what stops one receipt unlocking many
   accounts.
5. **`expires_at` in the row matches Play's expiry**, not a date computed here.
   If it is exactly 30 days from now to the second, something is deriving it.
6. **A cancelled-but-unexpired subscription still returns `ok`.** Auto-renew off
   is not access off — the user paid through to `expiryTime`. This is the case
   most likely to be got wrong, and getting it wrong is a refund request.
7. **A refunded Apple transaction → 400.** `revocationDate` is the only thing
   between a refund and permanent free access.

Licence testers get compressed renewal periods (Play Console → Setup → Licence
testing), which is the only practical way to watch a renewal and an expiry
actually happen instead of waiting a month.

Sandbox note: TestFlight and reviewer purchases are sandbox purchases. The Apple
path tries production, then sandbox on a 404 — an app rejected for "restore does
not work" is usually a verifier that only ever asked production.

---

## Known gaps

- **No Real-time Developer Notifications, and this now matters more than it
  did.** Play's RTDN and Apple's App Store Server Notifications V2 report a
  refund, a cancellation or a failed renewal the moment it happens. Without them
  the `entitlements` row goes stale between launches: it will still say a
  subscription runs to next month after the user has been refunded.

  What saves this today is that nothing server-side reads the table — the client
  gates on what Play tells it directly, and Play stops returning lapsed
  subscriptions. The moment anything on the server grants access from
  `entitlements` (an API, an export, a web view), RTDN stops being optional.

  Setting it up: Play Console → Monetise with Play → Monetisation setup → add a
  Pub/Sub topic, then a subscriber endpoint that re-verifies the token.
- **The Apple path has never been run.** There is no iOS build shipping — 1.2.0
  is still rejected — and `verifyApple` was adapted to subscriptions from the
  documented shape without a sandbox to try it against. Run it before any iOS
  release depends on it.
- **Nothing reconciles.** There is no job that re-checks expired rows, so a user
  who subscribes, lapses and never opens the app again leaves a row that reads as
  entitled forever. Harmless while only the client gates; see the RTDN note.
