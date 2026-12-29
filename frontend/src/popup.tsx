/**
 * Questions and short confirmations, in the app's own look.
 *
 * `ask` stops someone before something they cannot take back. `done` says that
 * it worked and gets out of the way. Both are drawn above every screen.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, FadeOutUp, SlideInUp, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feel, type Feel } from './feel';
import { Burst, Light } from './glow';
import { Press, Shade } from './motion';
import { Text } from './text';
import { GRADIENTS, radius, themed } from './theme';
import { Button, type Icon } from './ui';

export type Question = {
  title: string;
  body: string;
  icon: Icon;
  /** Turns it red, for something that is lost for good. */
  danger?: boolean;
  /** The answer that changes nothing. Tapping outside means the same. */
  stay: string;
  /** Up to two others. The last is the one most people come for. */
  answers?: { label: string; onPress: () => void }[];
};

type Popup = {
  ask: (question: Question) => void;
  /** `undo` adds a button that takes it back, for as long as the note shows. */
  done: (text: string, what?: Outcome, undo?: () => Promise<void>) => void;
};

const OUTCOMES = {
  saved: { icon: 'checkmark', feel: 'saved' },
  moved: { icon: 'swap-horizontal', feel: 'saved' },
  undone: { icon: 'arrow-undo', feel: 'saved' },
  paid: { icon: 'checkmark', feel: 'paid' },
  pro: { icon: 'star', feel: 'paid' },
  deleted: { icon: 'trash', feel: 'deleted' },
} as const satisfies Record<string, { icon: Icon; feel: Feel }>;

/** What happened. It picks the picture and the vibration. */
export type Outcome = keyof typeof OUTCOMES;

const Ctx = createContext<Popup | null>(null);

const DONE_FOR = 1900;
/** Long enough to read it, notice the mistake and reach the button. */
const UNDO_FOR = 5200;

type Note = { id: number; text: string; icon: Icon; undo?: () => Promise<void> };

export function PopupProvider({ children }: { children: React.ReactNode }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const count = useRef(0);

  const ask = useCallback((next: Question) => {
    Keyboard.dismiss();
    if (next.danger) feel('careful');
    setQuestion(next);
  }, []);
  const done = useCallback((text: string, what: Outcome = 'saved', undo?: () => Promise<void>) => {
    feel(OUTCOMES[what].feel);
    count.current += 1;
    setNote({ id: count.current, text, icon: OUTCOMES[what].icon, undo });
  }, []);
  const takeBack = (undo: () => Promise<void>): void => {
    setNote(null);
    undo().then(() => done('Put back', 'undone'), (e: unknown) => ask({
      title: 'Could not undo that',
      body: e instanceof Error ? e.message : 'Check your connection, then try again from Undo a change in your profile.',
      icon: 'alert',
      stay: 'OK',
    }));
  };

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), note.undo ? UNDO_FOR : DONE_FOR);
    return () => clearTimeout(timer);
  }, [note]);

  useEffect(() => {
    if (!question) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setQuestion(null);
      return true;
    });
    return () => back.remove();
  }, [question]);

  const value = useMemo(() => ({ ask, done }), [ask, done]);
  return (
    <Ctx.Provider value={value}>
      <View
        style={styles.fill}
        accessibilityElementsHidden={question !== null}
        importantForAccessibility={question ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {question && <Dialog key={question.title} question={question} onClose={() => setQuestion(null)} />}
      {note && <NoteView key={note.id} note={note} onUndo={takeBack} />}
    </Ctx.Provider>
  );
}

export function usePopup(): Popup {
  const value = useContext(Ctx);
  if (!value) throw new Error('usePopup must be used within PopupProvider');
  return value;
}

function Dialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const s = useStyles();
  const { title, body, icon, danger = false, stay, answers = [] } = question;
  const main = answers[answers.length - 1];
  const choose = (run?: () => void) => () => {
    // Closed first, so an answer can ask another question.
    onClose();
    run?.();
  };
  // Two short answers sit side by side. Three, or long ones, go under each other.
  const stacked = answers.length !== 1 || stay.length + main.label.length > 20;
  const others = [
    <Button key="stay" label={stay} look="soft" onPress={choose()} style={!stacked && s.half} testID="ask-stay" />,
    ...answers.slice(0, -1).map((a) => (
      <Button key={a.label} label={a.label} look={danger ? 'danger' : 'soft'} onPress={choose(a.onPress)} testID={`ask-${a.label}`} />
    )),
  ];
  const last = main && (
    <Button key="main" label={main.label} look={danger ? 'bad' : 'filled'} onPress={choose(main.onPress)} style={!stacked && s.half} testID="ask-yes" />
  );

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(160)} style={[StyleSheet.absoluteFill, s.shade]}>
        <Shade onPress={onClose} label={stay} />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, s.middle]} pointerEvents="box-none">
        <Animated.View
          entering={ZoomIn.springify().damping(19).stiffness(260).mass(0.7)}
          exiting={ZoomOut.duration(140)}
          style={s.card}
          accessibilityRole="alert"
        >
          <View style={s.top}>
            <Light color={danger ? '#E5483D' : '#FF7A3D'} strength={0.5} style={s.light} />
            <Burst reach={92} delay={140} />
            <Animated.View entering={ZoomIn.delay(90).springify().damping(11).stiffness(230)} style={s.icon}>
              <LinearGradient colors={danger ? GRADIENTS.bad : GRADIENTS.orange} style={s.iconFill} />
              <Ionicons name={icon} size={30} color={danger ? '#FFFFFF' : '#0F0E14'} />
            </Animated.View>
          </View>
          <Text kind="heading" center>{title}</Text>
          <Text tone="soft" center>{body}</Text>
          <View style={stacked ? s.column : s.row}>
            {stacked ? [last, ...others.slice(1), others[0]] : [...others, last]}
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

function NoteView({ note: { text, icon, undo }, onUndo }: { note: Note; onUndo: (undo: () => Promise<void>) => void }) {
  const s = useStyles();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[s.noteWrap, { top: top + 10 }]} pointerEvents="box-none">
      <Animated.View entering={SlideInUp.springify().damping(17).stiffness(210)} exiting={FadeOutUp.duration(200)}>
        <Burst reach={110} delay={170} />
        <View style={s.note} accessibilityLiveRegion="polite">
          <View style={s.noteIcon}>
            <LinearGradient colors={GRADIENTS.orange} style={s.iconFill} />
            <Ionicons name={icon} size={18} color="#0F0E14" />
          </View>
          <Text kind="strong" tone="onNight" numberOfLines={1} style={s.noteText}>{text}</Text>
          {undo && (
            <Press onPress={() => onUndo(undo)} style={s.undo} testID="note-undo">
              <Text kind="label" tone="onNight">Undo</Text>
            </Press>
          )}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

const useStyles = themed((t) => ({
  shade: { backgroundColor: t.color.scrim },
  middle: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%', maxWidth: 400, gap: 8, padding: 20, paddingTop: 26, borderRadius: radius.xl,
    backgroundColor: t.color.card,
  },
  top: { height: 84, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  light: { position: 'absolute', width: 220, height: 170 },
  icon: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  iconFill: { ...StyleSheet.absoluteFillObject, borderRadius: 34 },
  row: { flexDirection: 'row', gap: 10, marginTop: 14 },
  column: { gap: 10, marginTop: 14 },
  half: { flex: 1, paddingHorizontal: 12 },

  noteWrap: { position: 'absolute', left: 24, right: 24, alignItems: 'center' },
  note: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, padding: 8, paddingRight: 20,
    borderRadius: radius.pill, backgroundColor: t.dark ? t.color.nightRaised : t.color.night,
  },
  noteIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  noteText: { flexShrink: 1 },
  undo: {
    minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, marginRight: -12, marginLeft: 4, borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
}));
