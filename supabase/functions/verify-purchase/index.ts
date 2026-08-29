/**
 * verify-purchase — the only thing allowed to grant an entitlement.
 *
 * The app cannot be trusted to say what it owns, because the app runs on the
 * buyer's phone. Before this existed, `profiles.is_pro` was writable by the
 * client: one PATCH with the anon key and the paywall opened. Column privileges
 * in schema.sql closed that, and this is the other half — the part that decides
 * who *should* get in.
 *
 * The flow is deliberately narrow:
 *
 *   1. Who is calling? Taken from the Authorization header, verified by
 *      Supabase, never from the request body. A caller cannot grant to somebody
 *      else's account because they cannot forge somebody else's JWT.
 *   2. Is the receipt real? Asked of Google or Apple directly. The token in the
 *      body is only ever a lookup key — nothing in it is believed.
 *   3. Write it as service_role, into a table no client may write.
 *
 * ------------------------------------------------------- subscriptions, not --
 * ------------------------------------------------------- one-time unlocks ----
 *
 * This used to verify two one-time products against
 * `purchases/products/{id}/tokens/{token}`. It now verifies one subscription
 * against `purchases/subscriptionsv2/tokens/{token}`, which is a different
 * endpoint returning a different shape — the old one 404s on a subscription
 * token, so there is no version of this that quietly half-works.
 *
 * The substantive change is that a grant now carries a deadline. `expires_at` is
 * Play's own `expiryTime`, never computed here from a period and a start date:
 * Play already accounts for grace periods, account holds, refunds, plan changes
 * and the user's timezone, and every one of those is a way for arithmetic done
 * at this end to hand somebody free access.
 *
 * What counts as "still entitled" is also Play's answer rather than ours, with
 * one subtlety worth stating: a *cancelled* subscription is still entitled. The
 * user turned off auto-renew; they paid through to `expiryTime` and taking their
 * access on the day they cancel is both wrong and the fastest way to a refund
 * request. See GRANTING_STATES.
 *
 * Deploy:  supabase functions deploy verify-purchase
 * Secrets: see README.md in this folder — it will not run without them.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2';

// ------------------------------------------------------------------ config --

/** Both must match what the stores were configured with. */
const ANDROID_PACKAGE = 'com.suborganizer.app';
const APPLE_BUNDLE_ID = 'com.suborganizer.app';

/**
 * The only thing that can be bought.
 *
 * One subscription carries both base plans, so `monthly` and `yearly` arrive
 * here under the same product ID. Which plan was taken is recorded for support's
 * sake and grants nothing extra.
 */
const SUBSCRIPTION_ID = 'suborganizer_pro';
const PLANS = ['monthly', 'yearly'] as const;
type PlanId = (typeof PLANS)[number];

/**
 * Play subscription states that still entitle the user.
 *
 * CANCELED belongs here. It means auto-renew is off, not that access ended —
 * the subscription runs to `expiryTime` exactly as a live one does, and the
 * deadline written below is what actually ends it.
 *
 * Deliberately absent: ON_HOLD and PAUSED (Play has suspended access itself),
 * PENDING (never successfully charged — the UPI mandate case, which sits here
 * for minutes before it settles), and EXPIRED.
 */
const GRANTING_STATES = new Set([
  'SUBSCRIPTION_STATE_ACTIVE',
  'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
  'SUBSCRIPTION_STATE_CANCELED',
]);

type Platform = 'play' | 'apple';

type Body = {
  platform?: unknown;
  productId?: unknown;
  planId?: unknown;
  /** Play: purchaseToken. Apple: the transaction id from StoreKit. */
  token?: unknown;
};

/** What a successful verification establishes. */
type Verified = {
  /** The store's stable id for this purchase. Makes a replay conflict. */
  transactionId: string;
  /** Epoch millis. Never null for a subscription — only a human grant lacks one. */
  expiresAt: number;
  planId: PlanId | null;
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/**
 * Every rejection says the same thing to the caller.
 *
 * "No such transaction", "already redeemed by another account" and "that is not
 * your receipt" are all useful to somebody probing the endpoint with tokens they
 * found, and useless to a genuine buyer, whose app will simply retry. The detail
 * goes to the log instead.
 */
function refuse(reason: string): Response {
  console.error(`[verify-purchase] refused: ${reason}`);
  return json(400, { ok: false, error: 'That subscription could not be verified.' });
}

// -------------------------------------------------------------- Google Play --

/**
 * A Google access token from the service-account key, minted per request.
 *
 * Not cached deliberately. Edge function instances are short-lived and
 * concurrent, so a cache buys one saved round trip in exchange for a class of
 * bug — a stale token shared across invocations — that surfaces as intermittent
 * 401s under load and is miserable to reproduce.
 */
async function googleAccessToken(): Promise<string> {
  const raw = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set');

  const sa = JSON.parse(raw) as { client_email: string; private_key: string };

  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };

  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const signingInput = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claim)}`;

  // The PEM arrives with literal \n from the environment, which has to be turned
  // back into real newlines or the base64 body will not decode.
  const pem = sa.private_key
    .replace(/\\n/g, '\n')
    .replace(/-----[A-Z ]+-----/g, '')
    .replace(/\s/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));

  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  const jwt = `${signingInput}.${btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed: ${res.status}`);

  const { access_token } = (await res.json()) as { access_token: string };
  return access_token;
}

/**
 * Asks Play what this subscription token actually is.
 *
 * The token, not the order id, becomes `transaction_id`. Play issues a fresh
 * order id on every renewal, so keying on that would let the same subscription
 * be redeemed onto a second account next month; the purchase token is stable for
 * the life of the subscription and is what makes sharing one conflict.
 */
async function verifyPlay(token: string, hintedPlan: PlanId | null): Promise<Verified> {
  const access = await googleAccessToken();

  const url =
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/` +
    `${ANDROID_PACKAGE}/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}`;

  const res = await fetch(url, { headers: { Authorization: `Bearer ${access}` } });
  if (!res.ok) throw new Error(`Play lookup returned ${res.status}`);

  const p = (await res.json()) as {
    subscriptionState?: string;
    lineItems?: {
      productId?: string;
      expiryTime?: string;
      offerDetails?: { basePlanId?: string };
    }[];
  };

  if (!p.subscriptionState || !GRANTING_STATES.has(p.subscriptionState)) {
    throw new Error(`subscriptionState=${p.subscriptionState}`);
  }

  // One subscription means one line item in practice, but the field is a list
  // and the only one that concerns us is ours.
  const line = (p.lineItems ?? []).find((l) => l.productId === SUBSCRIPTION_ID);
  if (!line) throw new Error(`no line item for ${SUBSCRIPTION_ID}`);
  if (!line.expiryTime) throw new Error('Play returned no expiryTime');

  const expiresAt = Date.parse(line.expiryTime);
  if (Number.isNaN(expiresAt)) throw new Error(`unparseable expiryTime ${line.expiryTime}`);

  // Belt and braces against a state we have misread: whatever Play calls it, an
  // expiry in the past is not an entitlement.
  if (expiresAt <= Date.now()) throw new Error(`already expired at ${line.expiryTime}`);

  /*
   * Which base plan, for support's sake only.
   *
   * Play's answer wins. `hintedPlan` is what the client said, and it is used
   * solely when Play omits offerDetails — which it does often enough that
   * throwing the hint away leaves a column that is mostly null.
   *
   * Safe to fall back to because plan_id grants nothing. Monthly and yearly
   * unlock identical access; the entitlement is `expires_at`, which comes only
   * from Play. A client that lied here would change a label in a support query
   * and nothing else. If that ever stops being true, this fallback has to go.
   */
  const basePlanId = line.offerDetails?.basePlanId;
  const planId = PLANS.includes(basePlanId as PlanId) ? (basePlanId as PlanId) : hintedPlan;

  return { transactionId: token, expiresAt, planId };
}

// --------------------------------------------------------------- App Store --

/** An ES256 JWT for the App Store Server API. */
async function appleToken(): Promise<string> {
  const keyId = Deno.env.get('APPLE_IAP_KEY_ID');
  const issuerId = Deno.env.get('APPLE_IAP_ISSUER_ID');
  const pemRaw = Deno.env.get('APPLE_IAP_PRIVATE_KEY');
  if (!keyId || !issuerId || !pemRaw) throw new Error('Apple IAP secrets are not set');

  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const signingInput =
    `${b64({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.` +
    `${b64({
      iss: issuerId,
      iat: now,
      exp: now + 900,
      aud: 'appstoreconnect-v1',
      bid: APPLE_BUNDLE_ID,
    })}`;

  const pem = pemRaw
    .replace(/\\n/g, '\n')
    .replace(/-----[A-Z ]+-----/g, '')
    .replace(/\s/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));

  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  // WebCrypto emits the raw r||s pair ES256 wants. Node's default is DER, which
  // is well-formed and verifies nowhere — the same trap scripts/verify-asc-key.js
  // documents. Deno gets this right without asking.
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(signingInput),
  );

  return `${signingInput}.${btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')}`;
}

/** Decodes a JWS payload without verifying it — Apple already did that. */
function jwsPayload<T>(jws: string): T {
  const part = jws.split('.')[1];
  const pad = part.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(pad + '='.repeat((4 - (pad.length % 4)) % 4))) as T;
}

/**
 * Asks Apple about a transaction id and returns the subscription behind it.
 *
 * The *original* transaction id identifies the subscription rather than this
 * particular renewal of it, which is what makes restores idempotent: restoring
 * on a third device yields the same original id and conflicts, instead of
 * granting again. It is also stable across renewals, matching what the Play side
 * does with the purchase token.
 *
 * Untested against a live App Store: there is no iOS build shipping, and the
 * 1.2.0 submission is still rejected. This is written to the documented shape
 * and should be run against sandbox before any iOS release trusts it.
 */
async function verifyApple(transactionId: string): Promise<Verified> {
  const jwt = await appleToken();

  // Production first, then sandbox. TestFlight builds transact against sandbox
  // and return 404 here, and a reviewer's purchase is a sandbox purchase — an
  // app rejected because "restore does not work" is usually this.
  const hosts = [
    'https://api.storekit.itunes.apple.com',
    'https://api.storekit-sandbox.itunes.apple.com',
  ];

  for (const host of hosts) {
    const res = await fetch(`${host}/inApps/v1/transactions/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Bearer ${jwt}` },
    });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`Apple lookup returned ${res.status}`);

    const { signedTransactionInfo } = (await res.json()) as { signedTransactionInfo: string };
    const t = jwsPayload<{
      productId?: string;
      bundleId?: string;
      originalTransactionId?: string;
      revocationDate?: number;
      expiresDate?: number;
    }>(signedTransactionInfo);

    if (t.bundleId !== APPLE_BUNDLE_ID) throw new Error(`bundleId=${t.bundleId}`);
    if (t.productId !== SUBSCRIPTION_ID) throw new Error(`productId=${t.productId}`);
    // Refunded. Apple keeps the transaction and stamps it, so this is the only
    // thing standing between a refund and permanent free access.
    if (t.revocationDate) throw new Error('transaction was revoked');
    if (!t.originalTransactionId) throw new Error('no originalTransactionId');
    // An auto-renewable subscription always carries one. Its absence means this
    // is not the product we think it is.
    if (!t.expiresDate) throw new Error('no expiresDate — not a subscription?');
    if (t.expiresDate <= Date.now()) throw new Error(`already expired at ${t.expiresDate}`);

    return {
      transactionId: t.originalTransactionId,
      expiresAt: t.expiresDate,
      planId: null,
    };
  }

  throw new Error('transaction not found in production or sandbox');
}

// ------------------------------------------------------------------ handler --

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'POST only' });

  // Who is asking. Verified by Supabase from the bearer token, never read from
  // the body — that is the whole reason this cannot grant to another account.
  const authorization = req.headers.get('Authorization') ?? '';
  if (!authorization) return json(401, { ok: false, error: 'Not signed in.' });

  const caller = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authorization } } },
  );

  const { data: auth, error: authError } = await caller.auth.getUser();
  if (authError || !auth.user) return json(401, { ok: false, error: 'Not signed in.' });
  const userId = auth.user.id;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return json(400, { ok: false, error: 'Expected a JSON body.' });
  }

  const { platform, productId, token, planId: hinted } = body;
  const hintedPlan = PLANS.includes(hinted as PlanId) ? (hinted as PlanId) : null;
  if (platform !== 'play' && platform !== 'apple') return refuse('bad platform');
  if (productId !== SUBSCRIPTION_ID) return refuse(`unknown product ${String(productId)}`);
  if (typeof token !== 'string' || token.length === 0) return refuse('missing token');

  let verified: Verified;
  try {
    verified = platform === 'play' ? await verifyPlay(token, hintedPlan) : await verifyApple(token);
  } catch (e) {
    return refuse(`${platform} verification failed: ${e instanceof Error ? e.message : e}`);
  }

  // Only now, and only as service_role, which no client ever holds.
  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { error: writeError } = await admin.from('entitlements').upsert(
    {
      user_id: userId,
      product_id: SUBSCRIPTION_ID,
      platform: platform as Platform,
      transaction_id: verified.transactionId,
      plan_id: verified.planId,
      expires_at: new Date(verified.expiresAt).toISOString(),
    },
    { onConflict: 'user_id,product_id' },
  );

  if (writeError) {
    // 23505 on entitlements_transaction_idx means this receipt already belongs
    // to a different account. That is not an error the buyer caused and not one
    // they can fix, but it is exactly what receipt-sharing looks like, so it is
    // refused and logged rather than granted.
    if (writeError.code === '23505') return refuse(`receipt already redeemed: ${verified.transactionId}`);
    console.error('[verify-purchase] write failed', writeError);
    return json(500, { ok: false, error: 'Could not record that subscription.' });
  }

  /*
   * Deliberately NOT mirrored onto `profiles.is_pro`.
   *
   * The old one-time version did, so the client could keep reading a boolean.
   * Doing it now would be a permanent free-access bug: the client treats is_pro
   * as a comped account that outranks the store and never expires, so every
   * subscriber who cancelled would keep the audit forever. is_pro is for humans
   * granting access by hand, and nothing automatic may set it.
   */

  return json(200, { ok: true, expiresAt: verified.expiresAt, planId: verified.planId });
});
