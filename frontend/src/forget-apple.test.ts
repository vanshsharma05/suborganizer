import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  os: 'ios',
  identities: [] as { provider: string; id: string }[] | undefined,
  state: vi.fn(),
  confirm: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return phone.os; } } }));
vi.mock('expo-apple-authentication', () => ({
  AppleAuthenticationCredentialState: { REVOKED: 0, AUTHORIZED: 1, NOT_FOUND: 2 },
  getCredentialStateAsync: phone.state,
  signInAsync: phone.confirm,
}));
vi.mock('./supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { identities: phone.identities } } } }) },
    functions: { invoke: phone.invoke },
  },
}));

/* eslint-disable import/first -- the mocks have to be in place before this loads. */
import { forgetApple } from './forget-apple';

beforeEach(() => {
  vi.resetAllMocks();
  phone.os = 'ios';
  phone.identities = [{ provider: 'google', id: 'g' }, { provider: 'apple', id: 'a' }];
  phone.state.mockResolvedValue(1);
  phone.confirm.mockResolvedValue({ authorizationCode: 'once' });
  phone.invoke.mockResolvedValue({ data: { ok: true }, error: null });
});

describe('forgetting an Apple ID', () => {
  it('sends the code Apple gives once they confirm', async () => {
    await forgetApple();
    expect(phone.state).toHaveBeenCalledWith('a');
    expect(phone.invoke).toHaveBeenCalledWith('forget-apple', { body: { code: 'once' } });
  });

  it('asks nothing of anyone who did not use Apple', async () => {
    phone.identities = [{ provider: 'email', id: 'e' }];
    await forgetApple();
    phone.identities = undefined;
    await forgetApple();
    expect(phone.confirm).not.toHaveBeenCalled();
  });

  it('asks nothing on Android', async () => {
    phone.os = 'android';
    await forgetApple();
    expect(phone.state).not.toHaveBeenCalled();
  });

  it.each([0, 2])('asks nothing when this phone is not signed in to that Apple ID (%i)', async (state) => {
    phone.state.mockResolvedValue(state);
    await forgetApple();
    expect(phone.confirm).not.toHaveBeenCalled();
  });

  it('stops the deletion when they turn Apple down', async () => {
    phone.confirm.mockRejectedValue({ code: 'ERR_REQUEST_CANCELED' });
    await expect(forgetApple()).rejects.toThrow('Nothing was deleted');
    expect(phone.invoke).not.toHaveBeenCalled();
  });

  it('lets the deletion go on when Apple or the server fails', async () => {
    phone.state.mockRejectedValueOnce(new Error('no answer'));
    await expect(forgetApple()).resolves.toBeUndefined();
    phone.confirm.mockRejectedValueOnce({ code: 'ERR_REQUEST_FAILED' });
    await expect(forgetApple()).resolves.toBeUndefined();
    phone.invoke.mockResolvedValueOnce({ data: null, error: new Error('502') });
    await expect(forgetApple()).resolves.toBeUndefined();
    phone.confirm.mockResolvedValueOnce({ authorizationCode: null });
    await expect(forgetApple()).resolves.toBeUndefined();
  });
});
