#!/usr/bin/env node
/**
 * Submit a version to App Store review, without opening App Store Connect.
 *
 * `eas submit` uploads a binary and stops there. Everything after that — making
 * the version record, attaching the build, writing the release notes, actually
 * submitting — is normally hand work in a browser, which is the one part of
 * shipping iOS that Android does not make you do.
 *
 * It does not have to be. The App Store Connect API covers all of it, and the
 * key in AppleKeys already has the Admin access it needs. This is the same
 * arrangement Play has had since 1.4.0: one command, no console.
 *
 * Usage:
 *   node scripts/appstore-submit.js <version> [--notes "..."] [--dry-run]
 *
 * Example:
 *   node scripts/appstore-submit.js 1.4.2 --notes "Faster Google sign-in."
 *
 * Reads the key from the same place eas.json points at. No secrets live here.
 */

const crypto = require('crypto');
const fs = require('fs');

const KEY_PATH = 'C:/Users/vnshh/AppleKeys/AuthKey_CQ82WNPH8A.p8';
const KEY_ID = 'CQ82WNPH8A';
const ISSUER_ID = '1fcb1b37-3d10-4c4b-b9d1-338575344786';
const APP_ID = '6798237513';
const API = 'https://api.appstoreconnect.apple.com';

const args = process.argv.slice(2);
const versionString = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const notesIdx = args.indexOf('--notes');
const notes = notesIdx !== -1 ? args[notesIdx + 1] : null;

if (!versionString) {
  console.error('usage: node scripts/appstore-submit.js <version> [--notes "..."] [--dry-run]');
  process.exit(1);
}

// ------------------------------------------------------------------- auth --

function token() {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const header = { alg: 'ES256', kid: KEY_ID, typ: 'JWT' };
  const payload = { iss: ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' };
  const input = `${b64(header)}.${b64(payload)}`;

  /*
   * `dsaEncoding: 'ieee-p1363'` is not optional.
   *
   * Node signs ECDSA as DER by default. A DER signature is perfectly
   * well-formed and Apple rejects every one of them, because ES256 wants the
   * raw r||s pair. The same trap is documented in verify-asc-key.js and in the
   * Deno edge function, and it is worth writing down a third time because the
   * failure looks like a bad key rather than a bad encoding.
   */
  const sig = crypto.sign('sha256', Buffer.from(input), {
    key: fs.readFileSync(KEY_PATH, 'utf8'),
    dsaEncoding: 'ieee-p1363',
  });

  return `${input}.${sig.toString('base64url')}`;
}

const JWT = token();

async function call(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${JWT}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const text = await res.text();
  const json = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const detail = json?.errors?.map((e) => `${e.title}: ${e.detail}`).join('\n    ') ?? text;
    throw new Error(`${method} ${path} -> ${res.status}\n    ${detail}`);
  }
  return json;
}

const step = (n, msg) => console.log(`\n${n}. ${msg}`);
const ok = (msg) => console.log(`   ok  ${msg}`);
const info = (msg) => console.log(`       ${msg}`);

// ------------------------------------------------------------------- flow --

(async () => {
  console.log(`App Store submission — SubOrganizer ${versionString}${dryRun ? '  (dry run)' : ''}`);

  // 1. the build ------------------------------------------------------------
  step(1, `Finding a processed build for ${versionString}`);
  const builds = await call(
    'GET',
    `/v1/builds?filter[app]=${APP_ID}&filter[preReleaseVersion.version]=${versionString}` +
      `&sort=-uploadedDate&limit=10`,
  );

  if (!builds.data.length) {
    throw new Error(
      `No build uploaded for ${versionString} yet.\n` +
        `    Run: eas submit --platform ios --profile production --latest`,
    );
  }

  const processed = builds.data.find((b) => b.attributes.processingState === 'VALID');
  if (!processed) {
    const states = builds.data.map((b) => `${b.attributes.version}=${b.attributes.processingState}`);
    throw new Error(
      `Build(s) found but none are ready: ${states.join(', ')}\n` +
        `    Apple usually takes 5-15 minutes. Try again shortly.`,
    );
  }
  ok(`build ${processed.attributes.version} (${processed.id})`);

  // 2. the version record ---------------------------------------------------
  step(2, `Finding or creating the ${versionString} version record`);
  const existing = await call(
    'GET',
    `/v1/apps/${APP_ID}/appStoreVersions?filter[versionString]=${versionString}&limit=1`,
  );

  let version = existing.data[0];
  if (version) {
    ok(`exists, state ${version.attributes.appStoreState}`);
  } else if (dryRun) {
    info('would create it');
  } else {
    const created = await call('POST', '/v1/appStoreVersions', {
      data: {
        type: 'appStoreVersions',
        attributes: { platform: 'IOS', versionString },
        relationships: { app: { data: { type: 'apps', id: APP_ID } } },
      },
    });
    version = created.data;
    ok('created');
  }

  if (dryRun) {
    console.log('\nDry run: stopping before any change is made.');
    return;
  }

  const editable = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED'];
  if (!editable.includes(version.attributes.appStoreState)) {
    throw new Error(
      `Version ${versionString} is in state ${version.attributes.appStoreState}, which cannot be edited.\n` +
        `    Nothing has been changed.`,
    );
  }

  // 3. attach the build -----------------------------------------------------
  step(3, 'Attaching the build to the version');
  await call('PATCH', `/v1/appStoreVersions/${version.id}/relationships/build`, {
    data: { type: 'builds', id: processed.id },
  });
  ok('attached');

  // 4. release notes --------------------------------------------------------
  if (notes) {
    step(4, 'Writing the release notes');
    const locs = await call(
      'GET',
      `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`,
    );
    for (const loc of locs.data) {
      await call('PATCH', `/v1/appStoreVersionLocalizations/${loc.id}`, {
        data: {
          type: 'appStoreVersionLocalizations',
          id: loc.id,
          attributes: { whatsNew: notes },
        },
      });
      ok(loc.attributes.locale);
    }
  } else {
    step(4, 'Release notes: none given, leaving whatever is there');
  }

  // 5. submit ---------------------------------------------------------------
  step(5, 'Submitting for review');
  const submission = await call('POST', '/v1/reviewSubmissions', {
    data: {
      type: 'reviewSubmissions',
      attributes: { platform: 'IOS' },
      relationships: { app: { data: { type: 'apps', id: APP_ID } } },
    },
  });

  await call('POST', '/v1/reviewSubmissionItems', {
    data: {
      type: 'reviewSubmissionItems',
      relationships: {
        reviewSubmission: { data: { type: 'reviewSubmissions', id: submission.data.id } },
        appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } },
      },
    },
  });

  await call('PATCH', `/v1/reviewSubmissions/${submission.data.id}`, {
    data: {
      type: 'reviewSubmissions',
      id: submission.data.id,
      attributes: { submitted: true },
    },
  });

  ok('submitted to App Review');
  console.log(`\nhttps://appstoreconnect.apple.com/apps/${APP_ID}/appstore`);
})().catch((e) => {
  console.error(`\nFAILED\n    ${e.message}\n`);
  process.exit(1);
});
