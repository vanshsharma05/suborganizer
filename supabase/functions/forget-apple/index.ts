/**
 * forget-apple — drops the link between somebody's Apple ID and this app.
 *
 * Apple asks for this when an account made with Sign in with Apple is deleted.
 * Without it the app stays listed under their Apple ID as if they still used it.
 *
 * The app sends the one-time code Apple gives it when the person confirms. The
 * code is traded for a refresh token and that token is revoked, so nothing of
 * Apple's is ever stored here. A code only ever stands for the person who
 * confirmed, so nobody can cut off anybody else.
 *
 * Deploy and secrets: see README.md in this folder.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@6.1.0';

/** What Apple knows the iPhone app as. */
const CLIENT_ID = 'com.suborganizer.app';
const APPLE = 'https://appleid.apple.com';

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function secret(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Proves to Apple that the request comes from the owner of the app. */
async function clientSecret(): Promise<string> {
  const key = await importPKCS8(secret('APPLE_SIGNIN_PRIVATE_KEY'), 'ES256');
  return new SignJWT()
    .setProtectedHeader({ alg: 'ES256', kid: secret('APPLE_SIGNIN_KEY_ID') })
    .setIssuer(secret('APPLE_TEAM_ID'))
    .setSubject(CLIENT_ID)
    .setAudience(APPLE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
}

async function askApple(path: string, fields: Record<string, string>): Promise<Response> {
  const res = await fetch(`${APPLE}/auth/${path}`, { method: 'POST', body: new URLSearchParams(fields) });
  if (!res.ok) throw new Error(`Apple answered ${path} with ${res.status}: ${await res.text()}`);
  return res;
}

async function revoke(code: string): Promise<void> {
  const app = { client_id: CLIENT_ID, client_secret: await clientSecret() };

  const traded = await askApple('token', { ...app, grant_type: 'authorization_code', code });
  const { refresh_token: token } = (await traded.json()) as { refresh_token?: string };
  if (!token) throw new Error('Apple sent no refresh token');

  // Apple says 200 to a token it does not know, so this is only as good as the
  // token above, which came from Apple a moment ago.
  await askApple('revoke', { ...app, token, token_type_hint: 'refresh_token' });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'POST only' });

  const caller = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
  );
  const { data, error } = await caller.auth.getUser();
  if (error || !data.user) return json(401, { ok: false, error: 'Not signed in.' });

  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const code = body?.code;
  if (typeof code !== 'string' || !code) return json(400, { ok: false, error: 'Expected a code.' });

  try {
    await revoke(code);
  } catch (e) {
    console.error('[forget-apple]', e instanceof Error ? e.message : e);
    return json(502, { ok: false, error: 'Apple could not be told.' });
  }
  return json(200, { ok: true });
});
