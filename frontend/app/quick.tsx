import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { extractTextFromImage, isSupported } from 'expo-text-extractor';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, TextInput, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { categoryOf } from '@/src/categories';
import { questionFor, wordsFor, type Question } from '@/src/checks';
import { DateSheet } from '@/src/date-sheet';
import { isRepeat, saveDraft } from '@/src/drafts';
import { guessCategory } from '@/src/guess-category';
import { AmountEntry } from '@/src/keypad';
import { dayLabel, onDay, shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { openDebts } from '@/src/loans';
import { Press } from '@/src/motion';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { MethodPicker } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { FONT, MAX_FONT_SCALE, Text } from '@/src/text';
import { radius, themed, useTheme } from '@/src/theme';
import { Button, Card, Chip, Field, Header, IconButton, Notice, Screen, Sheet, useClose } from '@/src/ui';
import { asRepayment, readScreenshot, readText, type Draft, type DraftKind } from '@/src/understand';
import { holdsMoney, isCredit, keptApart, setOn } from '@/src/wallet';

const KINDS: { id: DraftKind; label: string }[] = [
  { id: 'spent', label: 'Spent' },
  { id: 'got', label: 'Got' },
  { id: 'lent', label: 'Lent' },
  { id: 'borrowed', label: 'Borrowed' },
  { id: 'gotBack', label: 'Got back' },
  { id: 'gaveBack', label: 'Gave back' },
  { id: 'moved', label: 'Moved' },
];

const EXAMPLES = ['Lunch 250 gpay', 'Lent Rahul 500', 'Got salary 50000', 'Withdrew 2000 from SBI'] as const;

/** The most pictures read in one go. Each takes about a second. */
const PICTURES = 10;

/** What can be changed on a line without typing it again. */
type Part = 'kind' | 'amount' | 'name' | 'method' | 'to' | 'on';

type Item = { key: string; draft: Draft; question: Question | null };

const isRepaid = (kind: DraftKind): boolean => kind === 'gotBack' || kind === 'gaveBack';

/** Writing things down in plain words, or from pictures of payments. */
export default function Quick() {
  const s = useStyles();
  const { color, dark } = useTheme();
  const close = useClose();
  const { scan } = useLocalSearchParams<{ scan?: string }>();
  const ledger = useLedger();
  const { methods, expenses, loans, pockets, today, money, convert } = ledger;
  const { done } = usePopup();

  const [text, setText] = useState('');
  const [scans, setScans] = useState<{ key: string; draft: Draft }[]>([]);
  /** Corrections, and lines someone said are right, by line. */
  const [fixes, setFixes] = useState<Record<string, Partial<Draft>>>({});
  const [agreed, setAgreed] = useState<readonly string[]>([]);
  const [editing, setEditing] = useState<{ key: string; part: Part } | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pictures = useRef(0);

  const items = useMemo((): Item[] => {
    const lent = openDebts(loans, 'lent', today, convert);
    const borrowed = openDebts(loans, 'borrowed', today, convert);
    const last = methodLabel(expenses[0]?.payment_method);
    const usual = last === NO_METHOD ? methods[0]?.label ?? null : last;
    const bank = methods.find((m) => m.kind === 'bank')?.label ?? usual;

    const read = [
      ...scans,
      ...readText(text, today, methods),
    ].map(({ key, draft }) => {
      const fixed = { ...draft, ...fixes[key] };
      // Someone who said it is new money is not told again that it is a debt.
      const own = fixes[key]?.kind === 'got' ? fixed : asRepayment(fixed, lent, borrowed);
      const method = own.method ?? (own.kind === 'moved' ? null : own.kind === 'got' ? bank : usual);
      return { key, draft: { ...own, method } };
    });
    return read.map(({ key, draft }, i) => {
      const before = read.slice(0, i).map((x) => x.draft);
      const twice = before.some((b) => isRepeat(b, draft));
      // Two repayments from one friend together must not be more than they owe.
      const earlier = before
        .filter((b) => isRepaid(draft.kind) && b.kind === draft.kind && b.name === draft.name)
        .reduce((n, b) => n + (b.amount ?? 0), 0);
      const question = questionFor({ ...draft, amount: draft.amount && draft.amount + earlier }, ledger) ?? (twice ? { stops: false, ask: 'again' } as const : null);
      return { key, draft, question: question && !question.stops && agreed.includes(key) ? null : question };
    });
  }, [text, scans, fixes, agreed, ledger, loans, expenses, methods, today, convert]);

  const ready = items.filter((i) => i.question === null);
  const current = items.find((i) => i.key === editing?.key)?.draft;

  const fix = (patch: Partial<Draft>): void => {
    if (!editing) return;
    setFixes({ ...fixes, [editing.key]: { ...fixes[editing.key], ...patch } });
    setEditing(null);
  };
  /** The category follows what is known, until the line is saved. */
  const reguess = (name: string): Partial<Draft> => {
    const category = guessCategory(name);
    return category ? { category } : {};
  };
  const drop = (keys: readonly string[]): void => {
    const kept = readText(text, today, methods).filter((l) => !keys.includes(l.key));
    const next = kept.map((l) => l.line).join('\n');
    // The second of two lines that read the same is now the first.
    const moved = new Map(readText(next, today, methods).map((l, i) => [kept[i].key, l.key]));
    const carry = (key: string): string[] => (keys.includes(key) ? [] : [moved.get(key) ?? key]);
    setScans((had) => had.filter((x) => !keys.includes(x.key)));
    setText(next);
    setFixes((had) => Object.fromEntries(Object.entries(had).flatMap(([key, patch]) => carry(key).map((to) => [to, patch]))));
    setAgreed((had) => had.flatMap(carry));
  };

  const pick = async (): Promise<void> => {
    setProblem(null);
    Keyboard.dismiss();
    try {
      const chosen = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: PICTURES });
      if (chosen.canceled) return;
      setReading(true);
      let unread = 0;
      for (const { uri } of chosen.assets) {
        const draft = readScreenshot(await extractTextFromImage(uri).catch(() => []), today, methods);
        if (!draft) unread += 1;
        else {
          pictures.current += 1;
          const key = `picture:${pictures.current}`;
          // The same picture picked twice is one payment.
          setScans((had) => (draft.ref && had.some((x) => x.draft.ref === draft.ref) ? had : [...had, { key, draft }]));
        }
      }
      if (unread > 0) setProblem(unread === 1 ? 'One picture had no payment in it that could be read. Type that one instead.' : `${unread} pictures had no payment in them that could be read. Type those instead.`);
    } catch {
      setProblem('Could not read that picture. Type it instead.');
    } finally {
      setReading(false);
    }
  };

  // Opened from "Read a screenshot", so the pictures come straight up.
  const opened = useRef(false);
  useEffect(() => {
    if (!scan || opened.current) return;
    opened.current = true;
    void pick();
  });

  /** One at a time, each leaving the list once saved, so none is saved twice. */
  const save = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const saved: string[] = [];
    try {
      const debts = [...openDebts(loans, 'lent', today, convert), ...openDebts(loans, 'borrowed', today, convert)];
      for (const { key, draft } of ready) {
        await saveDraft(draft, debts, ledger);
        saved.push(key);
      }
      done(saved.length === 1 ? 'Saved' : `${saved.length} saved`);
      if (saved.length === items.length) return close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
    }
    drop(saved);
    setBusy(false);
  };

  /** An old picture never changes a balance that was set after it. */
  const olderThanWallet = ({ method, on, amount, kind }: Draft): string | null => {
    const pocket = pockets.find((p) => p.method.label === method);
    const place = pocket?.bank ?? pocket?.method;
    const since = place && setOn(place);
    if (!since || on >= since || amount === null) return null;
    const stays = `From before you set ${place.label} on ${shortDay(since)}, so that amount stays as it is.`;
    return kind === 'spent' || kind === 'got' ? `${stays} ${money(amount)} only joins your reports.` : stays;
  };

  return (
    <Screen
      header={<Header title="Type it" close="close" />}
      footer={items.length > 0 && (
        <Button
          label={ready.length === items.length ? (items.length === 1 ? 'Save' : `Save all ${items.length}`) : ready.length === 0 ? 'Answer the question first' : `Save ${ready.length} of ${items.length}`}
          onPress={() => void save()}
          busy={busy}
          disabled={ready.length === 0 || reading}
          testID="quick-save"
        />
      )}
    >
      <View style={s.box}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={'Lunch 250 gpay\nLent Rahul 500'}
          accessibilityLabel="What happened? One on each line"
          placeholderTextColor={color.muted}
          keyboardAppearance={dark ? 'dark' : 'light'}
          selectionColor={color.accent}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          multiline
          editable={!busy}
          autoFocus={!scan}
          autoCapitalize="sentences"
          maxLength={2000}
          textAlignVertical="top"
          style={s.input}
          testID="quick-text"
        />
        {isSupported && <Button label={reading ? 'Reading' : 'Read a screenshot'} icon="image" look="soft" onPress={() => void pick()} busy={reading} disabled={busy} testID="quick-scan" />}
      </View>
      {problem && <View style={s.gap}><Notice text={problem} tone="warn" /></View>}

      {items.length === 0 ? (
        <View style={s.gap}>
          <Text kind="small" tone="muted">One on each line. For example</Text>
          <View style={s.chips}>
            {EXAMPLES.map((e) => <Chip key={e} label={e} role="button" onPress={() => setText(e)} testID={`example-${e}`} />)}
          </View>
        </View>
      ) : (
        <View style={s.list}>
          {items.map((item) => (
            <Line
              key={item.key}
              item={item}
              note={olderThanWallet(item.draft)}
              onEdit={(part) => setEditing({ key: item.key, part })}
              onFix={(patch) => setFixes({ ...fixes, [item.key]: { ...fixes[item.key], ...patch } })}
              onAgree={() => setAgreed([...agreed, item.key])}
              onDrop={() => drop([item.key])}
            />
          ))}
        </View>
      )}

      <Sheet open={editing !== null && editing.part !== 'on' && current !== undefined} onClose={() => setEditing(null)} title={editing ? titleFor(editing.part, current?.kind) : undefined}>
        {current && editing?.part === 'kind' && (
          <View style={s.chips}>
            {KINDS.map((k) => <Chip key={k.id} label={k.label} selected={k.id === current.kind} onPress={() => fix({ kind: k.id, unsure: false, ...reguess(current.name) })} testID={`make-${k.id}`} />)}
          </View>
        )}
        {current && editing?.part === 'amount' && (
          <AmountEntry value={current.amount ?? 0} currency={ledger.currency} saveLabel="Done" onSave={(amount) => fix({ amount, scanned: false })} />
        )}
        {current && editing?.part === 'name' && <NameEntry value={current.name} onSave={(name) => fix({ name, ...reguess(name) })} />}
        {current && editing?.part === 'method' && (
          current.kind === 'moved'
            ? <Places value={current.method} onPick={(method) => fix({ method, unsure: false })} />
            : <MethodPicker value={current.method} onChange={(method) => fix({ method })} onLeave={() => setEditing(null)} any={current.kind === 'got'} />
        )}
        {current && editing?.part === 'to' && <Places value={current.to} cards onPick={(to) => fix({ to, unsure: false })} />}
      </Sheet>
      <DateSheet
        open={editing?.part === 'on' && current !== undefined}
        value={current?.on ?? today}
        title="Which day?"
        onClose={() => setEditing(null)}
        onPick={(on) => fix({ on })}
      />
    </Screen>
  );
}

function titleFor(part: Part, kind?: DraftKind): string {
  return {
    kind: 'What happened?',
    amount: 'How much was it?',
    name: kind === 'spent' || kind === 'got' ? 'What was it for?' : 'Who with?',
    method: kind === 'moved' ? 'Out of which place?' : kind === 'got' || kind === 'gotBack' || kind === 'borrowed' ? 'Where did it go?' : 'Paid with',
    to: 'Into which place?',
    on: 'Which day?',
  }[part];
}

/** One thing that was understood. Every part of it can be tapped to change it. */
function Line({ item: { draft, question }, note, onEdit, onFix, onAgree, onDrop }: {
  item: Item;
  note: string | null;
  onEdit: (part: Part) => void;
  onFix: (patch: Partial<Draft>) => void;
  onAgree: () => void;
  onDrop: () => void;
}) {
  const s = useStyles();
  const { money, today } = useLedger();
  const { kind, amount, name, method, to, on } = draft;
  const moved = kind === 'moved';
  const part = (which: Part, label: string, missing = false) => (
    <Press key={which} onPress={() => onEdit(which)} style={[s.part, missing && s.missing]} label={`${titleFor(which, kind)} ${label}`} testID={`part-${which}`}>
      <Text kind="label" tone={missing ? 'warn' : 'ink'} numberOfLines={1}>{label}</Text>
    </Press>
  );

  return (
    <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(140)} layout={LinearTransition.duration(200)}>
      <Card style={s.line}>
        <View style={s.head}>
          <Press onPress={() => onEdit('amount')} style={s.fill} label={`How much was it? ${amount === null ? 'Not known' : money(amount)}`} testID="part-amount">
            <Text kind="title" tone={amount === null ? 'warn' : 'ink'} numberOfLines={1} adjustsFontSizeToFit>{amount === null ? 'How much?' : money(amount)}</Text>
          </Press>
          <IconButton icon="close" label="Leave this one out" onPress={onDrop} testID="line-drop" />
        </View>
        <View style={s.parts}>
          {part('kind', KINDS.find((k) => k.id === kind)!.label)}
          {!moved && part('name', name || (kind === 'spent' ? categoryOf(draft.category).label : kind === 'got' ? 'Money in' : 'Who?'), !name && kind !== 'spent' && kind !== 'got')}
          {part('method', method ?? 'From where?', method === null)}
          {moved && part('to', to ? `to ${to}` : 'To where?', to === null)}
          {part('on', dayLabel(on, today))}
        </View>
        {draft.due && <Text kind="small" tone="muted">Due back {onDay(draft.due, today)}</Text>}
        {note && <Text kind="small" tone="muted">{note}</Text>}
        {question && <Ask question={question} draft={draft} onEdit={onEdit} onFix={onFix} onAgree={onAgree} onDrop={onDrop} />}
      </Card>
    </Animated.View>
  );
}

/** What has to be answered before the line can be saved, with its answers. */
function Ask({ question, draft, onEdit, onFix, onAgree, onDrop }: {
  question: Question;
  draft: Draft;
  onEdit: (part: Part) => void;
  onFix: (patch: Partial<Draft>) => void;
  onAgree: () => void;
  onDrop: () => void;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const { money } = useLedger();
  const { method, to, name, amount } = draft;

  const { title, answers } = ((): { title: string; answers: [string, () => void][] } => {
    if (!question.stops) {
      const { title: said, yes } = wordsFor(question.ask, draft, money);
      return { title: said, answers: [[yes, onAgree], ['Change it', () => onEdit(question.ask === 'future' ? 'on' : 'amount')]] };
    }
    switch (question.ask) {
      case 'amount':
        return { title: 'How much was it?', answers: [['Type the amount', () => onEdit('amount')]] };
      case 'name':
        return { title: 'Who was it with?', answers: [['Type the name', () => onEdit('name')]] };
      case 'places':
        return method && !to
          ? { title: 'Where did it go?', answers: [['Pick the place', () => onEdit('to')]] }
          : { title: 'Where did it come from?', answers: [['Pick the place', () => onEdit('method')]] };
      case 'way':
        return {
          title: 'Which way did it go?',
          answers: [
            [`${method} to ${to}`, () => onFix({ method, to, unsure: false })],
            [`${to} to ${method}`, () => onFix({ method: to, to: method, unsure: false })],
          ],
        };
      case 'debt':
        return draft.kind === 'gotBack'
          ? { title: `${name} does not owe you ${money(amount ?? 0)}`, answers: [['It is new money', () => onFix({ kind: 'got' })], ['Change the name', () => onEdit('name')]] }
          : { title: `You do not owe ${name} ${money(amount ?? 0)}`, answers: [['I lent it', () => onFix({ kind: 'lent' })], ['Change the name', () => onEdit('name')]] };
      case 'same':
        return { title: 'This payment is already saved', answers: [['Leave it out', onDrop]] };
    }
  })();

  return (
    <View style={s.ask}>
      <View style={s.askTitle}>
        <Ionicons name="help-circle" size={20} color={color.warn} />
        <Text kind="label" tone="warn" style={s.fill}>{title}</Text>
      </View>
      <View style={s.parts}>
        {answers.map(([label, onPress]) => <Chip key={label} label={label} role="button" onPress={onPress} testID={`answer-${label}`} />)}
      </View>
    </View>
  );
}

function NameEntry({ value, onSave }: { value: string; onSave: (name: string) => void }) {
  const [name, setName] = useState(value);
  const save = (): void => {
    if (name.trim()) onSave(name.trim());
  };
  return (
    <>
      <Field label="Name" value={name} onChangeText={setName} onSubmitEditing={save} autoFocus autoCapitalize="words" returnKeyType="done" maxLength={60} testID="line-name" />
      <Button label="Done" onPress={save} disabled={name.trim() === ''} testID="line-name-done" />
    </>
  );
}

/** The ends of a move: only places that hold money, and cards when paying one. */
function Places({ value, cards = false, onPick }: { value: string | null; cards?: boolean; onPick: (label: string) => void }) {
  const s = useStyles();
  const { methods } = useLedger();
  return (
    <View style={s.chips}>
      {methods.filter((m) => holdsMoney(m) || keptApart(m) || (cards && isCredit(m))).map((m) => (
        <Chip key={m.id} label={m.label} selected={m.label === value} onPress={() => onPick(m.label)} testID={`place-${m.label}`} />
      ))}
    </View>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  gap: { marginTop: 14, gap: 10 },
  box: { gap: 10, padding: 14, borderRadius: radius.lg, backgroundColor: t.color.card },
  input: { minHeight: 104, padding: 6, fontFamily: FONT, fontSize: 21, lineHeight: 29, fontWeight: '600', color: t.color.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  list: { gap: 10, marginTop: 14 },
  line: { gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: -10, marginVertical: -4 },
  parts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  part: { minHeight: 44, maxWidth: 220, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: t.color.sunken },
  missing: { backgroundColor: t.color.warnTint },
  ask: { gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: t.color.warnTint },
  askTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
}));
