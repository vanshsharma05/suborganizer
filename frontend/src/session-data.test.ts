import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({
  store: {
    multiRemove: vi.fn(async () => {}),
    multiGet: vi.fn(async (): Promise<[string, string | null][]> => []),
    removeItem: vi.fn(async () => {}),
  },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: store }));

/* eslint-disable import/first -- the mock has to be in place before this loads. */
import { KEPT_ON_SIGN_OUT, PURGED_ON_SIGN_OUT, purgeSessionData, returnGmailAccess } from './session-data';

/** Written by hand, so a new key makes someone decide what sign-out does to it. */
const EVERY_KEY = [
  'app.lock.v1', 'billing.devSub.v1', 'billing.sub.v1', 'fx.usdinr.v1', 'ledger.snapshot.v2', 'pdf.free.v1',
  'savings.dismissed.v1', 'theme.choice.v1', 'usage.answers.v1',
  'welcome.done.v1',
];

beforeEach(() => vi.clearAllMocks());

describe('signing out', () => {
  it('has decided about every key exactly once', () => {
    expect([...PURGED_ON_SIGN_OUT, ...KEPT_ON_SIGN_OUT].sort()).toEqual(EVERY_KEY);
  });
  it('removes what belongs to the person', async () => {
    await purgeSessionData();
    expect(store.multiRemove).toHaveBeenCalledWith([...PURGED_ON_SIGN_OUT]);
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
    const fetch = vi.fn(async (_url: string, _init: { body: string }) => ({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    store.multiGet.mockResolvedValueOnce(saved);
    await returnGmailAccess();
    expect(fetch.mock.calls.map((c) => c[1].body)).toEqual(['token=a%2Bb', 'token=c']);
    expect(store.removeItem).toHaveBeenCalledWith('gmail.mailboxes.v1');
  });
  it('keeps the grant to try again when there is no signal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    store.multiGet.mockResolvedValueOnce(saved);
    await returnGmailAccess();
    expect(store.removeItem).not.toHaveBeenCalled();
  });
});
