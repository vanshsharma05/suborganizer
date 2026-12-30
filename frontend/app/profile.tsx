import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';
import { deleteAccount, listExpenses, listTransfers } from '@/src/api';
import { useAuth } from '@/src/auth-context';
import { WHOLE_MONTH } from '@/src/budget';
import { CURRENCIES } from '@/src/currency';
import { toCSV } from '@/src/export-data';
import { forgetApple } from '@/src/forget-apple';
import { Dawn } from '@/src/glow';
import { useLedger } from '@/src/ledger';
import { canLock, useLock } from '@/src/lock';
import { Press } from '@/src/motion';
import {
  getNotifPermission, hasDailyNote, requestNotifPermission, rescheduleReminders, setDailyNote,
  type NotifPermission,
} from '@/src/notifications';
import { Paywall } from '@/src/paywall';
import { PickRow } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { usePurchases } from '@/src/purchases';
import { shareCsv } from '@/src/share-files';
import { Text } from '@/src/text';
import { radius, themed, useTheme, type ThemeChoice } from '@/src/theme';
import { Button, Card, Header, Notice, Screen, SectionTitle, Segmented, Toggle } from '@/src/ui';

const SUPPORT_EMAIL = 'taskteamprosupport@gmail.com';
const PRIVACY_URL = 'https://suborganizer.com/privacy.html';

const IOS = Platform.OS === 'ios';
const STORE_NAME = IOS ? 'the App Store' : 'Google Play';
const REVIEW_URL = IOS
  ? 'https://apps.apple.com/app/id6798237513?action=write-review'
  : 'https://play.google.com/store/apps/details?id=com.suborganizer.app';
const MANAGE_URL = IOS
  ? 'https://apps.apple.com/account/subscriptions'
  : 'https://play.google.com/store/account/subscriptions?package=com.suborganizer.app';

/** Before the first day anyone could have written down. */
const EVERYTHING = '2000-01-01';

/** Nothing on the phone may be able to open it, and there is nothing to add. */
const open = (url: string): void => void Linking.openURL(url).catch(() => {});

export default function Profile() {
  const s = useStyles();
  const { color, choice, choose } = useTheme();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { subs, methods, pockets, budgets, incomes, loans, currency, money, convert, switchCurrency } = useLedger();
  const { ask, done } = usePopup();
  const { on: lockOn, change: changeLock } = useLock();
  const { pro, canSell, refresh } = usePurchases();
  const [paying, setPaying] = useState(false);
  const [working, setWorking] = useState<'currency' | 'export' | 'restore' | 'delete' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const version = Constants.expoConfig?.version;
  const whole = budgets.find((b) => b.category === WHOLE_MONTH);

  /** One thing at a time, with anything that goes wrong said on this screen. */
  const run = async (what: NonNullable<typeof working>, work: () => Promise<void>): Promise<void> => {
    if (working) return;
    setWorking(what);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setWorking(null);
    }
  };

  const changeCurrency = (next: string): Promise<void> => run('currency', async () => {
    if (next !== currency) await switchCurrency(next);
  });

  const download = (): Promise<void> => run('export', async () => {
    const [expenses, transfers] = await Promise.all([listExpenses(EVERYTHING), listTransfers(EVERYTHING)]);
    await shareCsv(toCSV({ subs, incomes, loans, expenses, transfers, pockets, currency }), 'SubOrganizer data');
  });

  const restore = (): Promise<void> => run('restore', async () => {
    const { asked, active } = await refresh();
    if (!asked) throw new Error(`Could not reach ${STORE_NAME}. Check your connection and try again.`);
    ask({
      title: active ? 'Pro is back' : 'Nothing to restore',
      body: active ? 'Everything in Pro is open again.' : `There is no Pro subscription on this ${IOS ? 'Apple' : 'Google'} account. If that is wrong, email ${SUPPORT_EMAIL}.`,
      icon: active ? 'checkmark' : 'search',
      stay: 'OK',
    });
  });

  const toggleLock = async (on: boolean): Promise<void> => {
    if (on && !(await canLock())) {
      return ask({
        title: 'Your phone has no screen lock',
        body: 'Set a PIN, fingerprint or face in your phone settings first. The app uses the same one.',
        icon: 'lock-open',
        stay: 'OK',
      });
    }
    if (await changeLock(on)) done(on ? 'Lock is on' : 'Lock is off');
  };

  const signOut = (): void => {
    ask({
      title: 'Sign out?',
      body: 'Everything stays in your account for when you come back.',
      icon: 'log-out',
      stay: 'Stay',
      answers: [{ label: 'Sign out', onPress: () => void logout() }],
    });
  };

  /** Two questions, so the tap that deletes is never one made out of habit. */
  const askDelete = (): void => {
    ask({
      title: 'Delete your account?',
      body: `Everything saved for ${user?.email ?? 'this account'} is deleted straight away.`,
      icon: 'person-remove',
      danger: true,
      stay: 'Keep my account',
      answers: [{
        label: 'Continue',
        onPress: () => ask({
          title: 'This cannot be undone',
          body: pro
            ? `Nobody can bring it back afterwards. It does not stop Pro, so cancel that in ${STORE_NAME} as well.`
            : 'Nobody can bring it back afterwards.',
          icon: 'trash',
          danger: true,
          stay: 'Keep my account',
          answers: [{
            label: 'Delete everything',
            onPress: () => void run('delete', async () => {
              await forgetApple();
              await deleteAccount();
              await logout();
            }),
          }],
        }),
      }],
    });
  };

  return (
    <Screen header={<Header title="Profile" />}>
      <View style={s.person}>
        <View style={s.avatar}>
          <Text kind="title" tone="accent" maxFontSizeMultiplier={1}>{(user?.name ?? '').charAt(0).toUpperCase()}</Text>
        </View>
        <View style={s.fill}>
          <Text kind="heading" numberOfLines={1}>{user?.name}</Text>
          <Text kind="small" tone="muted" numberOfLines={1}>{user?.email}</Text>
        </View>
        {pro && <View style={s.pro}><Text kind="label" tone="accent">Pro</Text></View>}
      </View>

      {!pro && canSell && (
        <Press onPress={() => setPaying(true)} scale={0.98} style={s.offer} testID="profile-pro">
          <Dawn style={s.dawn} />
          <View style={s.fill}>
            <Text kind="heading" tone="onPanel">Get Pro</Text>
            <Text kind="label" tone="onPanel">Every way to save, PDF reports and a full year of history.</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={color.onPanel} />
        </Press>
      )}

      {problem && <Notice text={problem} />}

      <SectionTitle title="Your money" />
      <Card style={s.list}>
        <PickRow icon="wallet-outline" label="Wallet" value={`${methods.length} saved`} onPress={() => router.push('/wallet')} testID="profile-wallet" />
        <PickRow icon="arrow-down-outline" label="Money coming in" onPress={() => router.push('/money-in')} testID="profile-income" />
        <PickRow icon="flag-outline" label="Budgets" value={whole ? money(convert(whole.amount, whole.currency)) : 'Not set'} onPress={() => router.push('/budgets')} testID="profile-budgets" />
        <PickRow icon="trending-down-outline" label="Days ahead" onPress={() => router.push('/ahead')} testID="profile-ahead" />
        <PickRow icon="leaf-outline" label="Save money" onPress={() => router.push('/savings')} last />
      </Card>
      <View style={s.setting}>
        <Text kind="label" tone="soft">Currency</Text>
        <Segmented
          options={CURRENCIES.map((c) => ({ value: c, label: c === 'INR' ? 'Rupees ₹' : 'Dollars $' }))}
          value={currency as (typeof CURRENCIES)[number]}
          onChange={(next) => void changeCurrency(next)}
        />
      </View>

      <SectionTitle title="Reminders" />
      <Reminders />

      <SectionTitle title="Look" />
      <Segmented<ThemeChoice>
        options={[
          { value: 'system', label: 'Auto' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
        value={choice}
        onChange={choose}
      />

      <SectionTitle title="Safety" />
      <Card style={s.list}>
        <PickRow
          icon="lock-closed-outline"
          label="Ask for my fingerprint or face"
          right={<Toggle on={lockOn} onChange={(on) => void toggleLock(on)} label="App lock" />}
        />
        <PickRow icon="time-outline" label="Undo a change" onPress={() => router.push('/history')} last testID="profile-history" />
      </Card>

      <SectionTitle title="Help and data" />
      <Card style={s.list}>
        <PickRow icon="mail-outline" label="Ask for help" onPress={() => open(`mailto:${SUPPORT_EMAIL}?subject=SubOrganizer%20${version}`)} />
        <PickRow icon="star-outline" label="Rate the app" onPress={() => open(REVIEW_URL)} />
        <PickRow icon="download-outline" label="Download my data" value={working === 'export' ? 'Working' : 'Excel, CSV'} onPress={() => void download()} testID="profile-export" />
        {pro && <PickRow icon="card-outline" label="Manage Pro" onPress={() => open(MANAGE_URL)} />}
        {!pro && canSell && <PickRow icon="refresh-outline" label="Restore purchase" value={working === 'restore' ? 'Checking' : undefined} onPress={() => void restore()} />}
        <PickRow icon="shield-checkmark-outline" label="Privacy" onPress={() => open(PRIVACY_URL)} last />
      </Card>

      <View style={s.leave}>
        <Button label="Sign out" look="soft" onPress={signOut} testID="profile-sign-out" />
        <Button label="Delete my account" look="plain" onPress={askDelete} busy={working === 'delete'} testID="profile-delete" />
        <Text kind="small" tone="muted" center>Version {version}</Text>
      </View>

      <Paywall want={paying ? 'pro' : null} onClose={() => setPaying(false)} />
    </Screen>
  );
}

function Reminders() {
  const s = useStyles();
  const { subs, loans, pockets, currency } = useLedger();
  const [permission, setPermission] = useState<NotifPermission>('askable');
  const [daily, setDaily] = useState(false);

  const read = useCallback(() => {
    void getNotifPermission().then(setPermission);
    void hasDailyNote().then(setDaily);
  }, []);

  // Read again on return, in case it was changed in the phone's settings.
  useEffect(() => {
    read();
    const listener = AppState.addEventListener('change', (state) => state === 'active' && read());
    return () => listener.remove();
  }, [read]);

  /** Asks if it can, or opens settings when the phone will not ask again. */
  const allow = async (): Promise<boolean> => {
    if (permission === 'granted') return true;
    if (permission === 'blocked') {
      await Linking.openSettings();
      return false;
    }
    const answer = await requestNotifPermission();
    setPermission(answer);
    if (answer === 'granted') void rescheduleReminders({ subs, loans, pockets, currency });
    return answer === 'granted';
  };

  const toggleDaily = async (on: boolean): Promise<void> => {
    if (on && !(await allow())) return;
    setDaily(on);
    await setDailyNote(on).catch(() => setDaily(!on));
  };

  return (
    <Card style={s.list}>
      <PickRow
        icon="notifications-outline"
        label="Before a bill, and when money is due back"
        value={permission === 'granted' ? 'On' : 'Turn on'}
        onPress={() => void (permission === 'granted' ? Linking.openSettings() : allow())}
        testID="profile-reminders"
      />
      <PickRow
        icon="moon-outline"
        label="Every evening at 9, to note the day's spending"
        right={<Toggle on={daily && permission === 'granted'} onChange={(on) => void toggleDaily(on)} label="Evening reminder" />}
        last
      />
    </Card>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 8, marginBottom: 20 },
  avatar: {
    width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
  pro: { borderRadius: radius.pill, backgroundColor: t.color.tint, paddingHorizontal: 14, paddingVertical: 7 },
  offer: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20, borderRadius: radius.lg,
  },
  dawn: { borderRadius: radius.lg },
  list: { paddingVertical: 4 },
  setting: { gap: 10, marginTop: 18 },
  leave: { gap: 10, marginTop: 28 },
}));
