import Ionicons from '@expo/vector-icons/Ionicons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/src/auth-context';
import type { CategoryId } from '@/src/categories';
import { Dawn } from '@/src/glow';
import { Logo } from '@/src/logo';
import { CountUp, Press } from '@/src/motion';
import { Text } from '@/src/text';
import { radius, themed, useTheme } from '@/src/theme';
import { Button, CategoryIcon, Field, Notice, Segmented, Sheet } from '@/src/ui';
import { looksLikeEmail, MIN_PASSWORD } from '@/src/validate';

const PRIVACY_URL = 'https://suborganizer.com/privacy.html';

type Message = { tone: 'bad' | 'good'; text: string };

const say = (e: unknown): Message => ({
  tone: 'bad',
  text: e instanceof Error ? e.message : 'Something went wrong. Please try again.',
});

export default function SignIn() {
  const s = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { signInWithGoogle, signInWithApple } = useAuth();
  const [busy, setBusy] = useState<'google' | 'apple' | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [withEmail, setWithEmail] = useState(false);
  const [apple, setApple] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'ios') AppleAuthentication.isAvailableAsync().then(setApple).catch(() => {});
  }, []);

  // The buttons must be on screen without scrolling, so the picture gives way.
  const spare = height - insets.top - insets.bottom - (apple ? 750 : 680);

  // Success needs nothing here: the signed-in screens open by themselves.
  const go = async (who: 'google' | 'apple', signIn: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(who);
    setMessage(null);
    try {
      await signIn();
    } catch (e) {
      setMessage(say(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={s.page}>
      <StatusBar style="auto" />
      <Dawn sparks={16} />
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.body, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20 }]}
      >
        <View style={s.brand}>
          <Logo size={36} />
          <Text kind="heading" tone="onPanel">SubOrganizer</Text>
        </View>

        <View style={s.show}>{spare >= 0 && <Receipt tight={spare < 90} />}</View>

        <View style={s.pitch}>
          <Text tone="onPanel" style={[s.headline, spare < 90 && s.smaller]} accessibilityRole="header">Know where your money goes</Text>
          <Text tone="onPanel">
            What you spend, what repeats, and which friend still owes you. One simple place.
          </Text>
        </View>

        {message && <Notice text={message.text} tone={message.tone} />}

        <View style={s.buttons}>
          {/* Apple's own button, first and as large as the rest: both are
              conditions of offering any other sign-in on an iPhone. */}
          {apple && (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={29}
              style={s.apple}
              onPress={() => void go('apple', signInWithApple)}
            />
          )}
          <Press
            onPress={() => void go('google', signInWithGoogle)}
            disabled={busy !== null}
            haptic="press"
            label="Continue with Google"
            style={s.white}
            testID="auth-google"
          >
            {busy ? <ActivityIndicator color={color.violet} /> : (
              <>
                <Ionicons name="logo-google" size={20} color="#0F0E14" />
                <Text kind="strong" style={s.dark}>Continue with Google</Text>
              </>
            )}
          </Press>
          <Press onPress={() => setWithEmail(true)} disabled={busy !== null} style={s.clear} testID="auth-email">
            <Text kind="strong" tone="onPanel">Use email</Text>
          </Press>
          <Press onPress={() => void Linking.openURL(PRIVACY_URL).catch(() => {})} role="link" hitSlop={10} style={s.privacy}>
            <Text kind="small" tone="onPanel" center>
              We never read your messages or bank. <Text kind="small" tone="onPanel" style={s.link}>Privacy</Text>
            </Text>
          </Press>
        </View>
      </ScrollView>

      <Sheet open={withEmail} onClose={() => setWithEmail(false)}>
        {withEmail && <EmailForm />}
      </Sheet>
    </View>
  );
}

// ---------------------------------------------------------------- receipt --

const LINES: { name: string; how: string; amount: string; category: CategoryId }[] = [
  { name: 'Rent', how: 'Bank', amount: '₹15,000', category: 'Bills' },
  { name: 'Netflix', how: 'Card', amount: '₹649', category: 'Entertainment' },
  { name: 'Chai', how: 'Cash', amount: '₹20', category: 'Food' },
];

/** What the app does, shown once instead of described. */
function Receipt({ tight }: { tight: boolean }) {
  const s = useStyles();
  const [total, setTotal] = useState(0);

  useEffect(() => {
    const timers = [15000, 15649, 15669].map((to, i) => setTimeout(() => setTotal(to), 1300 + i * 380));
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <View style={[s.receipt, tight && s.tight]} accessible accessibilityLabel="An example: rent, Netflix and chai add up to ₹15,669 this month.">
      {LINES.map((x, i) => (
        <Animated.View key={x.name} entering={FadeInDown.delay(1100 + i * 380).duration(420)} style={[s.line, tight && s.tightLine]}>
          <CategoryIcon category={x.category} />
          <View style={s.fill}>
            <Text kind="strong">{x.name}</Text>
            <Text kind="small" tone="muted">{x.how}</Text>
          </View>
          <Text kind="strong" tabular>{x.amount}</Text>
        </Animated.View>
      ))}
      <View style={s.total}>
        <Text kind="label" tone="soft" style={s.fill}>This month</Text>
        <CountUp value={total} symbol="₹" indian style={s.totalAmount} />
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ email --

function EmailForm() {
  const s = useStyles();
  const { color } = useTheme();
  const { signInWithEmail, signUpWithEmail, resetPassword } = useAuth();
  const [mode, setMode] = useState<'in' | 'new'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const emailField = useRef<TextInput>(null);
  const passwordField = useRef<TextInput>(null);
  const address = email.trim();

  const run = async (work: () => Promise<Message | null>): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await work());
    } catch (e) {
      setMessage(say(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (): void => {
    if (!looksLikeEmail(address)) return setMessage({ tone: 'bad', text: 'Check your email address. It looks unfinished.' });
    if (mode === 'new' && name.trim() === '') return setMessage({ tone: 'bad', text: 'Add your name, so we know what to call you.' });
    if (password.length < MIN_PASSWORD) return setMessage({ tone: 'bad', text: `Passwords have at least ${MIN_PASSWORD} characters.` });

    void run(async () => {
      if (mode === 'in') {
        await signInWithEmail(address, password);
        return null;
      }
      const { needsConfirmation } = await signUpWithEmail(name, address, password);
      if (!needsConfirmation) return null;
      setMode('in');
      return { tone: 'good', text: `We sent a link to ${address}. Open it, then sign in here.` };
    });
  };

  const forgot = (): void => {
    if (!looksLikeEmail(address)) {
      emailField.current?.focus();
      return setMessage({ tone: 'bad', text: 'Type your email above first, then tap this again.' });
    }
    void run(async () => {
      await resetPassword(address);
      return { tone: 'good', text: `If ${address} has an account, a link is on its way. Open it on this phone within an hour.` };
    });
  };

  return (
    <>
      <Segmented
        options={[{ value: 'in', label: 'Sign in' }, { value: 'new', label: 'New account' }] as const}
        value={mode}
        onChange={(next) => {
          setMode(next);
          setMessage(null);
        }}
      />
      {message && <Animated.View entering={FadeIn}><Notice text={message.text} tone={message.tone} /></Animated.View>}
      {mode === 'new' && (
        <Field
          label="Your name"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoComplete="name"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => emailField.current?.focus()}
          testID="auth-name"
        />
      )}
      <Field
        ref={emailField}
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordField.current?.focus()}
        testID="auth-address"
      />
      <View>
        <Field
          ref={passwordField}
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!reveal}
          autoCapitalize="none"
          autoComplete={mode === 'new' ? 'new-password' : 'current-password'}
          returnKeyType="go"
          onSubmitEditing={submit}
          testID="auth-password"
        />
        <Press onPress={() => setReveal(!reveal)} label={reveal ? 'Hide password' : 'Show password'} style={s.eye}>
          <Ionicons name={reveal ? 'eye-off-outline' : 'eye-outline'} size={22} color={color.soft} />
        </Press>
      </View>
      <Button label={mode === 'in' ? 'Sign in' : 'Create account'} onPress={submit} busy={busy} testID="auth-submit" />
      {mode === 'in' && <Button label="I forgot my password" look="plain" onPress={forgot} disabled={busy} />}
    </>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: t.color.panel },
  body: { flexGrow: 1, paddingHorizontal: 24, gap: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  show: { flex: 1, justifyContent: 'center' },
  receipt: { backgroundColor: t.color.card, borderRadius: radius.xl, padding: 20, minHeight: 268 },
  tight: { paddingVertical: 14, minHeight: 220 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60 },
  tightLine: { minHeight: 48 },
  total: {
    flexDirection: 'row', alignItems: 'center', marginTop: 'auto', paddingTop: 12,
    borderTopWidth: 1.5, borderTopColor: t.color.line, borderStyle: 'dashed',
  },
  totalAmount: {
    color: t.color.accent, fontSize: 28, height: 36, fontWeight: '800', letterSpacing: -0.6,
    width: 140, textAlign: 'right',
  },
  pitch: { gap: 8 },
  headline: { fontSize: 42, lineHeight: 45, fontWeight: '800', letterSpacing: -1.9 },
  smaller: { fontSize: 36, lineHeight: 40, letterSpacing: -1.6 },
  buttons: { gap: 12 },
  apple: { height: 58 },
  white: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 58,
    borderRadius: 29, backgroundColor: '#FFFFFF',
  },
  dark: { color: '#0F0E14' },
  clear: {
    alignItems: 'center', justifyContent: 'center', minHeight: 58, borderRadius: 29,
    borderWidth: 1.5, borderColor: t.color.onPanel,
  },
  privacy: { paddingVertical: 6 },
  link: { textDecorationLine: 'underline' },
  eye: { position: 'absolute', right: 6, top: 8, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
}));
