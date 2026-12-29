import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({
  store: {
    getAllKeys: vi.fn(async () => ['sb-project-auth-token', 'theme.choice.v1']),
    multiRemove: vi.fn(async () => {}),
    multiGet: vi.fn(async (): Promise<[string, string | null][]> => []),
    removeItem: vi.fn(async () => {}),
  },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: store }));

/* eslint-disable import/first -- the mock has to be in place before this loads. */
import { KEPT_ON_SIGN_OUT, PURGED_ON_SIGN_OUT, purgeSessionData, returnGmailAccess } from './session-data';

/** Every key the app stores something under, wherever it is written. */
const stored = readdirSync(__dirname)
  .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
  .flatMap((f) => readFileSync(`${__dirname}/${f}`, 'utf8').match(/'[a-z]+(?:\.[a-zA-Z]+)+\.v\d+'/g) ?? [])
  .map((k) => k.slice(1, -1));

beforeEach(() => vi.clearAllMocks());

describe('signing out', () => {
  it('has decided about every key exactly once', () => {
    const decided: string[] = [...PURGED_ON_SIGN_OUT, ...KEPT_ON_SIGN_OUT];
    const live = stored.filter((k) => !k.startsWith('gmail.'));
    expect(decided.sort()).toEqual([...new Set(live)].sort());
  });
  it('removes what belongs to the person, the sign-in included', async () => {
    await purgeSessionData();
    expect(store.multiRemove).toHaveBeenCalledWith([...PURGED_ON_SIGN_OUT, 'sb-project-auth-token']);
  });
  it('finishes even when storage fails', async () => {
    store.multiRemove.mockRejectedValueOnce(new Error('full'));
    await expect(purgeSessionData()).resolves.toBeUndefined();
  });
});

describe('returning Gmail access', () => {
  const saved: [string, string | null][] = [
    ['gmail.mailboxes.v1', JSON.stringify([{ refreshToken: 'a+b' }, { accessToken: 'c' }])],
    ['gmail.connection.v1', null],
  ];

  it('revokes every grant, then forgets it', async () => {
    const fetch = vi.fn(async (_url: string, _init: { body: string }) => ({ status: 200 }));
    vi.stubGlobal('fetch', fetch);
    store.multiGet.mockResolvedValueOnce(saved);
    await returnGmailAccess();
    expect(fetch.mock.calls.map((c) => c[1].body)).toEqual(['token=a%2Bb', 'token=c']);
    expect(store.removeItem).toHaveBeenCalledWith('gmail.mailboxes.v1');
  });
  it('keeps the grant to try again when Google is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 503 })));
    store.multiGet.mockResolvedValueOnce(saved);
    await returnGmailAccess();
    expect(store.removeItem).not.toHaveBeenCalled();
  });
  it('keeps the grant to try again when there is no signal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    store.multiGet.mockResolvedValueOnce(saved);
    await returnGmailAccess();
    expect(store.removeItem).not.toHaveBeenCalled();
  });
});
