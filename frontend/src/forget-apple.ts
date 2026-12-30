import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';
import { wasCancelled } from './apple';
import { supabase } from './supabase';

/**
 * Ends the link between their Apple ID and this app, before the account goes.
 *
 * Apple asks for it, and needs the person to confirm once more. Only turning
 * Apple down stops the deletion: they may have changed their mind. Anything else
 * that goes wrong is let through, because deleting an account must always work.
 */
export async function forgetApple(): Promise<void> {
  if (Platform.OS !== 'ios') return;

  const { data } = await supabase.auth.getSession();
  const apple = data.session?.user.identities?.find((one) => one.provider === 'apple');
  if (!apple) return;

  try {
    // Another Apple ID on this phone, or none: there is nobody here to confirm.
    const state = await AppleAuthentication.getCredentialStateAsync(apple.id);
    if (state !== AppleAuthentication.AppleAuthenticationCredentialState.AUTHORIZED) return;

    const { authorizationCode: code } = await AppleAuthentication.signInAsync();
    if (code) await supabase.functions.invoke('forget-apple', { body: { code } });
  } catch (e) {
    if (wasCancelled(e)) throw new Error('Nothing was deleted. To delete your account, confirm with Apple when it asks.');
  }
}
