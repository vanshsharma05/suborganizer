import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, ScrollView, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Loan } from '@/src/api';
import { fmtMoney } from '@/src/currency';
import { advanceRenewal } from '@/src/cycles';
import { shiftISODate } from '@/src/dates';
import { DateSheet } from '@/src/date-sheet';
import { Dawn } from '@/src/glow';
import { amountText, Keypad, toTyped } from '@/src/keypad';
import { longDay, onDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { peopleIn, personKey } from '@/src/loans';
import { Press } from '@/src/motion';
import { getNotifPermission, requestNotifPermission } from '@/src/notifications';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { usePopup } from '@/src/popup';
import { FONT, MAX_FONT_SCALE, Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Button, Empty, Header, IconButton, Notice, Screen, useClose } from '@/src/ui';
import { useCheck } from '@/src/use-check';
import { keptApart } from '@/src/wallet';

/** Opens the right record before the form exists, so it never starts blank. */
export default function Lend() {
  const { id, direction, person } = useLocalSearchParams<{
    id?: string;
    direction?: Loan['direction'];
    person?: string;
  }>();
  const { loans, ready } = useLedger();
  const close = useClose();
  const from = loans.find((l) => l.id === id);

  if (id && !from) {
    return (
      <Screen header={<Header close="close" />}>
        {ready && (
          <Empty icon="help-circle" title="This one is gone" body="It may have been deleted on another phone." action="Go back" onAction={close} />
        )}
      </Screen>
    );
  }
  return <Form key={from?.id ?? 'new'} from={from} direction={from?.direction ?? direction ?? 'lent'} person={person} />;
}

/** The blanks in the sentence, in the order they are asked. */
const STEPS = ['who', 'amount', 'how', 'when'] as const;
type Step = (typeof STEPS)[number];

/**
 * One sentence with blanks in it. Tapping a blank brings up its answers below,
 * and answering moves on to the next one.
 */
function Form({ from, direction, person }: { from?: Loan; direction: Loan['direction']; person?: string }) {
  const s = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  // On a short phone the whole sentence still has to fit above the keys.
  const short = useWindowDimensions().height < 740;
  const close = useClose();
  const { loans, methods, currency, today, saveLoan, removeLoan, putBack } = useLedger();
  const { ask, done } = usePopup();
  const check = useCheck();
  const lent = direction === 'lent';

  const [name, setName] = useState(from?.person ?? person ?? '');
  const [typed, setTyped] = useState(() => toTyped(from?.amount ?? 0));
  const [method, setMethod] = useState<string | null>(() => {
    const used = methodLabel(from?.payment_method);
    return used !== NO_METHOD ? used : from ? null : methods[0]?.label ?? null;
  });
  const [given, setGiven] = useState(from?.given_on ?? today);
  const [due, setDue] = useState<string | null>(from ? from.due_on : advanceRenewal(today, 'monthly'));
  const [step, setStep] = useState<Step>(from ? 'when' : person ? 'amount' : 'who');
  const [choosing, setChoosing] = useState<'due' | 'given' | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const unit = from?.currency ?? currency;
  const amount = Number(typed);

  /** Friends written down before, most recent first. */
  const friends = useMemo(
    () => [...peopleIn(loans).values()].slice(0, 6),
    [loans],
  );

  const save = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      // A return date is a promise to remind, so this is the moment to ask.
      if (due && (await getNotifPermission()) === 'askable') await requestNotifPermission();
      await saveLoan(from?.id ?? null, {
        person: name.trim(), direction, amount, currency: unit, given_on: given, due_on: due, payment_method: method,
        note: from?.note ?? null, closed_on: from?.closed_on ?? null,
      });
      done('Saved');
      close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
      setBusy(false);
    }
  };

  const next = (): void => {
    Keyboard.dismiss();
    if (name.trim() === '') return setStep('who');
    if (!(amount > 0)) return setStep('amount');
    if (step === 'when') {
      if (from) return void save();
      return check({ kind: direction, amount, name: name.trim(), on: given, due, method, to: null, category: 'Other' }, () => void save());
    }
    setStep(STEPS[STEPS.indexOf(step) + 1]);
  };

  const remove = (): void => {
    if (!from) return;
    ask({
      title: `Delete ${fmtMoney(from.amount, unit)}?`,
      body: 'It disappears along with anything already paid back.',
      icon: 'trash',
      danger: true,
      stay: 'Keep it',
      answers: [{
        label: 'Delete',
        onPress: () => {
          setBusy(true);
          removeLoan(from.id).then(() => {
            done('Deleted', 'deleted', () => putBack('loans', from.id));
            close();
          }, (e: unknown) => {
            setProblem(e instanceof Error ? e.message : 'Could not delete that.');
            setBusy(false);
          });
        },
      }],
    });
  };

  const word = (text: string) => text.split(' ').map((w, i) => (
    <Animated.View key={`${w}${i}`} layout={LinearTransition.duration(200)}>
      <Text tone="onPanel" style={[s.word, short && s.smaller]} maxFontSizeMultiplier={1.1}>{w}</Text>
    </Animated.View>
  ));
  const blank = (to: Step, value: string, hint: string) => (
    <Animated.View layout={LinearTransition.duration(200)} style={s.shrink}>
      <Press
        onPress={() => setStep(to)}
        scale={0.95}
        selected={step === to}
        label={value ? `${value}. Change` : hint}
        style={[s.blank, step === to && s.blankOn]}
        testID={`lend-${to}`}
      >
        <Text tone="onPanel" style={[s.word, short && s.smaller, s.answer, !value && s.hint]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
          {value || hint}
        </Text>
      </Press>
    </Animated.View>
  );

  const cash = methods.find((m) => m.label === method)?.kind === 'cash';
  const who = blank('who', name.trim(), 'Who');
  const much = blank('amount', amount > 0 ? amountText(typed, unit) : '', 'how much');
  const how = <>{word(cash ? 'in' : 'by')}{blank('how', method ?? '', 'cash')}</>;
  const by = due ? ' by' : '';
  const when = blank('when', due ? longDay(due, today) : 'any day', 'when');

  return (
    <View style={s.page}>
      <Dawn style={s.dawn} />
      <Header
        title={from ? 'Change it' : lent ? 'I lent money' : 'I borrowed money'}
        close="close"
        right={from && <IconButton icon="trash-outline" label="Delete" tone="bad" onPress={remove} testID="lend-delete" />}
      />
      <KeyboardAvoidingView behavior="padding" style={s.fill}>
        <ScrollView style={s.fill} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {problem && <Notice text={problem} />}
          <View style={s.sentence}>
            {lent
              ? <>{who}{word('took')}{much}{how}{word(`and gives it back${by}`)}{when}</>
              : <>{word('I took')}{much}{word('from')}{who}{how}{word(`and give it back${by}`)}{when}</>}
          </View>
        </ScrollView>

        <View style={[s.panel, { paddingBottom: insets.bottom + 16 }]}>
          <Animated.View key={step} entering={FadeIn.duration(200)} style={s.answers}>
            {step === 'who' && (
              <>
                <Text kind="heading" tone="onNight">{lent ? 'Who took it?' : 'Who gave it to you?'}</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  onSubmitEditing={next}
                  placeholder="Type a name"
                  accessibilityLabel="Name"
                  placeholderTextColor={color.nightMuted}
                  selectionColor={color.violet}
                  keyboardAppearance="dark"
                  autoCapitalize="words"
                  autoCorrect={false}
                  returnKeyType="next"
                  submitBehavior="submit"
                  maxLength={60}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={s.input}
                  testID="lend-name"
                />
                <Options
                  options={friends.map((f) => ({ label: f, on: personKey(f) === personKey(name) }))}
                  onPick={(f) => {
                    Keyboard.dismiss();
                    setName(f);
                    setStep('amount');
                  }}
                />
              </>
            )}
            {step === 'amount' && <Keypad onType={setTyped} night />}
            {step === 'how' && (
              <>
                <Text kind="heading" tone="onNight">How was it paid?</Text>
                <Options
                  options={methods.filter((m) => !keptApart(m)).map((m) => ({ label: m.label, on: m.label === method }))}
                  onPick={(label) => {
                    setMethod(label);
                    setStep('when');
                  }}
                />
              </>
            )}
            {step === 'when' && (
              <>
                <Text kind="heading" tone="onNight">{lent ? 'When is it coming back?' : 'When do you give it back?'}</Text>
                <DueOptions given={given} due={due} onPick={setDue} onChoose={() => setChoosing('due')} />
                <View style={s.note}>
                  <Ionicons name={due ? 'notifications-outline' : 'notifications-off-outline'} size={20} color={color.nightMuted} />
                  <Text tone="nightMuted" style={s.fill}>{due ? 'You get a reminder 2 days before' : 'No reminder without a date'}</Text>
                </View>
                <Press onPress={() => setChoosing('given')} style={s.note} testID="lend-given">
                  <Ionicons name="calendar-outline" size={20} color={color.nightMuted} />
                  <Text tone="nightMuted" style={s.fill}>Given {onDay(given, today)}</Text>
                  <Text kind="label" tone="onNight" style={s.link}>Change</Text>
                </Press>
              </>
            )}
          </Animated.View>
          <Button
            label={step === 'when' ? 'Save' : 'Next'}
            onPress={next}
            busy={busy}
            disabled={(step === 'who' && name.trim() === '') || (step === 'amount' && !(amount > 0))}
            testID="lend-next"
          />
        </View>
      </KeyboardAvoidingView>

      <DateSheet
        open={choosing === 'due'}
        value={due ?? given}
        title={lent ? 'When is it coming back?' : 'When do you give it back?'}
        earliest={given}
        onClose={() => setChoosing(null)}
        onPick={setDue}
      />
      <DateSheet
        open={choosing === 'given'}
        value={given}
        title="When was it given?"
        latest={today}
        onClose={() => setChoosing(null)}
        onPick={(day) => {
          setGiven(day);
          if (due && due < day) setDue(null);
        }}
      />
    </View>
  );
}

function DueOptions({ given, due, onPick, onChoose }: {
  given: string;
  due: string | null;
  onPick: (due: string | null) => void;
  onChoose: () => void;
}) {
  const quick: [string, string | null][] = [
    ['1 week', shiftISODate(given, 7)],
    ['2 weeks', shiftISODate(given, 14)],
    ['1 month', advanceRenewal(given, 'monthly')],
    ['No date', null],
  ];
  const known = quick.some(([, day]) => day === due);
  return (
    <Options
      options={[...quick.map(([label, day]) => ({ label, on: day === due })), { label: 'Pick a date', on: !known }]}
      onPick={(label) => {
        const found = quick.find(([l]) => l === label);
        if (found) onPick(found[1]);
        else onChoose();
      }}
    />
  );
}

/** Pills for the dark panel, which scroll when there are many. */
function Options({ options, onPick }: { options: readonly { label: string; on: boolean }[]; onPick: (label: string) => void }) {
  const s = useStyles();
  return (
    <ScrollView
      style={s.offered}
      contentContainerStyle={s.options}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      accessibilityRole="radiogroup"
    >
      {options.map(({ label, on }) => (
        <Press
          key={label}
          onPress={() => onPick(label)}
          role="radio"
          selected={on}
          label={label}
          style={[s.option, on && s.optionOn]}
          testID={`option-${label}`}
        >
          <Text kind="strong" tone="onNight" style={on && s.optionText} numberOfLines={1}>{label}</Text>
        </Press>
      ))}
    </ScrollView>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  shrink: { maxWidth: '100%' },
  page: { flex: 1, backgroundColor: t.color.panel },
  // Its light rises from behind the dark panel rather than being lost under it.
  dawn: { bottom: '34%' },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: GUTTER, paddingVertical: 12, gap: 14 },
  sentence: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 9, rowGap: 10 },
  word: { fontSize: 35, lineHeight: 44, fontWeight: '500', letterSpacing: -1.2 },
  smaller: { fontSize: 27, lineHeight: 34, letterSpacing: -0.9 },
  answer: { fontWeight: '800' },
  hint: { opacity: 0.45 },
  blank: {
    paddingHorizontal: 12, paddingVertical: 1, borderRadius: 14, borderWidth: 2.5,
    borderColor: 'transparent', backgroundColor: t.color.panelChip,
  },
  blankOn: { borderColor: t.color.violet },

  panel: {
    paddingHorizontal: GUTTER, paddingTop: 22, gap: 14, backgroundColor: t.color.night,
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
  },
  // One height for every question, so nothing jumps between them.
  answers: { height: 232, gap: 14 },
  input: {
    height: 58, paddingHorizontal: 18, borderRadius: radius.md, backgroundColor: t.color.nightRaised,
    color: t.color.onNight, fontFamily: FONT, fontSize: 19, fontWeight: '600',
  },
  offered: { flexGrow: 0, flexShrink: 1 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: 18, borderRadius: radius.pill,
    backgroundColor: t.color.nightRaised,
  },
  optionOn: { backgroundColor: '#CFC8F6' },
  optionText: { color: '#0F0E14' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 26 },
  link: { textDecorationLine: 'underline' },
}));
