import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/src/auth-context';
import { supabase } from '@/src/supabase';
import { Text } from '@/src/text';
import { themed, useTheme } from '@/src/theme';
import { Button, Empty, Field, Notice, Screen } from '@/src/ui';
import { MIN_PASSWORD } from '@/src/validate';

/**
 * Where a password email leads. The code in it only works on the phone that
 * asked for it, so a forwarded email is no use to anyone else.
 */
export default function ResetPassword() {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { updatePassword } = useAuth();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [link, setLink] = useState<'checking' | 'good' | 'expired'>(code ? 'checking' : 'expired');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    let here = true;
    void supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
      if (here) setLink(error ? 'expired' : 'good');
    });
    return () => {
      here = false;
    };
  }, [code]);

  const save = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await updatePassword(password);
      router.replace('/');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that password.');
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={s.body}>
        {link === 'checking' && <ActivityIndicator size="large" color={color.accent} />}
        {link === 'expired' && (
          <Empty
            icon="time"
            title="This link did not work"
            body="Links work once, for an hour, on the phone that asked. Ask for a new one from the sign-in page."
            action="Go to sign in"
            onAction={() => router.replace('/')}
          />
        )}
        {link === 'good' && (
          <>
            <Text kind="title" accessibilityRole="header">Choose a new password</Text>
            <Text tone="soft">Use at least {MIN_PASSWORD} characters. You will be signed in straight after.</Text>
            {problem && <Notice text={problem} />}
            <Field
              label="New password"
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              autoFocus
              testID="reset-password"
            />
            <Button label="Save password" onPress={() => void save()} busy={busy} disabled={password.length < MIN_PASSWORD} testID="reset-save" />
          </>
        )}
      </View>
    </Screen>
  );
}

const useStyles = themed(() => ({
  body: { gap: 16, paddingTop: 64 },
}));
