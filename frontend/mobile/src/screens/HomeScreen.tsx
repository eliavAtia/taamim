import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { useAuth } from '../context/AuthContext';
import { PathIcon, PathIconName } from '../components/PathIcon';
import { PracticeScreen } from './PracticeScreen';
import { FreeWordChallengeGame } from '../components/exercise/FreeWordChallengeGame';
import { CURRICULUM_UNITS, CurriculumLesson, getPartTitle, LESSON_KINDS } from '../utils/lessonBuilder';
import { API_ENDPOINTS } from '../config/api';
import { prefetchTaamimCatalog } from '../utils/audioPrefetcher';

const PATH_SWAY = 56;
const ROW_HEIGHT = 94;
const DIVIDER_HEIGHT = 64;
const TRACK_WIDTH = 176;
const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const CARD_EDGE = 12;
const CARD_GAP = 12;
const { colors, spacing, borderRadius, typography } = theme;

const lessonOffset = (index: number, count: number) =>
  count < 2 ? 0 : Math.round(PATH_SWAY * Math.sin(2 * Math.PI * index / (count - 1)));

let sectionTop = 0;
const sections = CURRICULUM_UNITS.map((unit) => {
  const top = sectionTop;
  const height = DIVIDER_HEIGHT + unit.lessons.length * ROW_HEIGHT;
  sectionTop += height;
  const firstY = DIVIDER_HEIGHT + ROW_HEIGHT / 2;
  const offsets = unit.lessons.map((_, index) => lessonOffset(index, unit.lessons.length));
  const x = (index: number) => TRACK_WIDTH / 2 + offsets[index];
  const path = [
    `M ${x(0)} ${firstY}`,
    ...unit.lessons.slice(1).map((_, index) => {
      const middle = firstY + (index + 0.5) * ROW_HEIGHT;
      return `C ${x(index)} ${middle} ${x(index + 1)} ${middle} ${x(index + 1)} ${middle + ROW_HEIGHT / 2}`;
    }),
  ].join(' ');
  return { unit, top, height, path, offsets };
});
const getVisibleUnit = (offset: number) => (sections.findLast(({ top }) => top <= offset + 1) ?? sections[0]).unit;

interface HomeScreenProps {
  onStats?: () => void;
  scrollPosition?: { offset?: number };
  onLessonVisibilityChange?: (active: boolean) => void;
}

type LessonSelection = { lesson: CurriculumLesson; part: number; locked: boolean; done: boolean };
type LessonPreview = LessonSelection & { centerY: number; offsetX: number };

const kindIcons: Record<CurriculumLesson['kind'], PathIconName> = {
  intro: 'book',
  practice: 'sound',
  review: 'review',
};

export const HomeScreen: React.FC<HomeScreenProps> = ({ onStats, scrollPosition, onLessonVisibilityChange }) => {
  const { user, completedLessonKeys, completedParts, completePart } = useAuth();
  const { heading: headingFont, body: bodyFont } = useLessonTypography();
  const [preview, setPreview] = useState<LessonPreview | null>(null);
  const [active, setActive] = useState<LessonSelection | null>(null);
  const [freeWordOpen, setFreeWordOpen] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [cardHeight, setCardHeight] = useState(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const counts = (lesson: CurriculumLesson) => {
    const key = `${lesson.unitId}-${lesson.id}`;
    return completedLessonKeys.includes(key) ? lesson.parts : Math.min(lesson.parts, completedParts[key] ?? 0);
  };
  const latest = sections.findLast(({ unit }) => unit.lessons.some((lesson) => counts(lesson) > 0)) ?? sections[0];
  const inProgress = sections.find(({ unit }) => unit.lessons.some((lesson) => counts(lesson) > 0 && counts(lesson) < lesson.parts));
  const nextSection = sections[sections.indexOf(latest) + 1];
  const resume = inProgress ?? (latest.unit.lessons.every((lesson) => counts(lesson) === lesson.parts) && nextSection
    ? nextSection : latest);
  const nextLessonIndex = Math.max(0, resume.unit.lessons.findIndex((lesson) => counts(lesson) < lesson.parts));
  const resumeOffset = resume.top + nextLessonIndex * ROW_HEIGHT;
  const position = useRef(scrollPosition ?? {});
  const initialOffset = position.current.offset ?? resumeOffset;
  const [visibleUnit, setVisibleUnit] = useState(() => getVisibleUnit(initialOffset));
  const visibleUnitRef = useRef(visibleUnit);
  const needsRestore = useRef(true);
  const nextUnit = sections[sections.findIndex(({ unit }) => unit === visibleUnit) + 1];

  useEffect(() => {
    if (!process.env.JEST_WORKER_ID) {
      prefetchTaamimCatalog(API_ENDPOINTS.taamim.list);
    }
  }, []);

  useEffect(() => {
    if (!preview) return;
    if (Platform.OS === 'web') {
      const dismiss = (event: KeyboardEvent) => {
        if (event.key === 'Escape') setPreview(null);
      };
      document.addEventListener('keydown', dismiss);
      return () => document.removeEventListener('keydown', dismiss);
    }
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setPreview(null);
      return true;
    });
    return () => subscription.remove();
  }, [preview]);

  if (freeWordOpen) {
    return (
      <FreeWordChallengeGame
        onBack={() => {
          needsRestore.current = true;
          setFreeWordOpen(false);
          onLessonVisibilityChange?.(false);
        }}
      />
    );
  }

  if (active) {
    const { lesson, part } = active;
    return (
      <PracticeScreen
        key={`${lesson.unitId}-${lesson.id}-${part}`}
        unitId={lesson.unitId}
        lessonId={lesson.id}
        title={getPartTitle(lesson, part)}
        part={part}
        partCount={lesson.parts}
        lessonKind={lesson.kind}
        onBack={() => { needsRestore.current = true; setActive(null); onLessonVisibilityChange?.(false); }}
        onFinished={() => completePart(lesson.unitId, lesson.id, part, lesson.parts)}
        onNextPart={part < lesson.parts ? () => setActive({ ...active, part: part + 1 }) : undefined}
      />
    );
  }

  const stats = [
    { icon: 'bolt', value: user?.totalXp ?? 0, label: 'נקודות ניסיון', color: colors.primaryDark },
    { icon: 'flame', value: user?.streak ?? 0, label: 'ימי רצף', color: colors.streakOrange },
    { icon: 'heart', value: user?.hearts ?? 0, label: 'לבבות נותרו', color: colors.errorDark },
  ] as const;
  const previewCount = preview ? counts(preview.lesson) : 0;
  const maxCardHeight = Math.max(0, viewportHeight - 2 * CARD_EDGE);
  const measuredCardHeight = Math.min(cardHeight || 190, maxCardHeight);
  const nodeBottom = (preview?.centerY ?? 0) + 33 + CARD_GAP;
  const nodeTop = (preview?.centerY ?? 0) - 33 - CARD_GAP;
  const below = nodeBottom + measuredCardHeight <= viewportHeight - CARD_EDGE;
  const above = !below && nodeTop - measuredCardHeight >= CARD_EDGE;
  const cardTop = below ? nodeBottom : above ? nodeTop - measuredCardHeight
    : Math.max(CARD_EDGE, viewportHeight - measuredCardHeight - CARD_EDGE);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.stats}>
          {stats.map(({ icon, value, label, color }) => (
            <Pressable
              key={icon}
              accessible
              accessibilityRole={onStats && icon !== 'heart' ? 'button' : 'text'}
              accessibilityLabel={`${value} ${label}`}
              onPress={icon === 'heart' ? undefined : onStats}
              style={styles.stat}
            >
              <Text style={[styles.statValue, headingFont]}>{value}</Text>
              <PathIcon name={icon} color={color} />
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.banner} testID="visible-unit">
        {nextUnit && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`מעבר ליחידה ${nextUnit.unit.id}`}
            onPress={() => { setPreview(null); scrollRef.current?.scrollTo({ y: nextUnit.top, animated: true }); }}
            style={styles.bannerButton}
          >
            <PathIcon name="chevron" color={colors.primaryDark} />
          </Pressable>
        )}
        <Text accessibilityRole="header" style={[styles.bannerTitle, headingFont]}>
          {`יחידה ${visibleUnit.id} · `}<Text>{visibleUnit.title}</Text>
        </Text>
      </View>

      <View style={styles.challengeRow}>
        <TouchableOpacity
          testID="open-free-word-challenge"
          accessibilityRole="button"
          accessibilityLabel="אתגר המילה החופשית · קרא את שמך בטעם"
          onPress={() => {
            setPreview(null);
            setFreeWordOpen(true);
            onLessonVisibilityChange?.(true);
          }}
          style={styles.challengeButton}
          activeOpacity={0.82}
        >
          <PathIcon name="sound" color={colors.primaryDark} size={18} />
          <Text style={[styles.challengeButtonText, headingFont]}>אתגר המילה החופשית · קרא את שמך בטעם</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.viewport} onLayout={({ nativeEvent }) => setViewportHeight(nativeEvent.layout.height)}>
        <ScrollView
          ref={scrollRef}
          testID="learning-path"
          contentContainerStyle={styles.content}
          onContentSizeChange={() => {
            if (!needsRestore.current) return;
            needsRestore.current = false;
            scrollRef.current?.scrollTo({ y: initialOffset, animated: false });
          }}
          onScroll={(event) => {
            const y = Math.max(0, event.nativeEvent.contentOffset.y);
            if (preview && Math.abs(y - (position.current.offset ?? initialOffset)) > 2) setPreview(null);
            position.current.offset = y;
            const unit = getVisibleUnit(y);
            if (unit !== visibleUnitRef.current) {
              visibleUnitRef.current = unit;
              setVisibleUnit(unit);
            }
          }}
          onScrollBeginDrag={() => setPreview(null)}
          scrollEventThrottle={32}
        >
          {preview && <Pressable accessible={false} onPress={() => setPreview(null)} style={StyleSheet.absoluteFill} />}
          {sections.map(({ unit, top, height, path, offsets }) => {
            const next = unit.lessons.findIndex((lesson) => counts(lesson) < lesson.parts);
            const unlocked = unit.id <= 2 || completedLessonKeys.some(
              (key) => key.startsWith(`${unit.id - 1}-`) || key.startsWith(`${unit.id}-`),
            );
            return (
              <View key={unit.id} pointerEvents="box-none">
                <View style={styles.divider} pointerEvents="none">
                  <View style={styles.dividerLine} />
                  <View style={styles.dividerLabel}>
                    <Text
                      accessibilityRole="header"
                      accessibilityLabel={`תחילת יחידה ${unit.id}, ${unit.title}`}
                      numberOfLines={2}
                      style={[styles.dividerText, headingFont]}
                    >
                      {unit.title}
                    </Text>
                  </View>
                  <View style={styles.dividerLine} />
                </View>
                <View style={styles.track} pointerEvents="none">
                  <Svg width={TRACK_WIDTH} height={height} accessible={false}>
                    <Path d={path} stroke={colors.primarySoft} strokeWidth={4} fill="none" />
                  </Svg>
                </View>
                {unit.lessons.map((lesson, index) => {
                  const count = counts(lesson);
                  const done = count === lesson.parts;
                  const current = unlocked && index === next;
                  const locked = !done && !current && count === 0;
                  const part = done ? 1 : count + 1;
                  const { label } = LESSON_KINDS[lesson.kind];
                  const selected = preview?.lesson === lesson;
                  const offsetX = offsets[index];
                  const segment = RING_CIRCUMFERENCE / lesson.parts;
                  const progressColor = done ? colors.successDark : colors.primaryDark;
                  const icon: PathIconName = done ? 'check' : locked ? 'lock' : count === 0 ? 'play' : kindIcons[lesson.kind];
                  return (
                    <View key={lesson.id} style={styles.station} pointerEvents="box-none">
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`${lesson.title}, ${label}, ${count} מתוך ${lesson.parts} חלקים הושלמו${done ? ', השיעור הושלם' : locked ? ', נעול' : ''}`}
                        accessibilityHint="הצגת פרטי השיעור"
                        accessibilityState={{ expanded: selected }}
                        onPress={() => setPreview(selected ? null : {
                          lesson, part, locked, done, offsetX,
                          centerY: top + DIVIDER_HEIGHT + (index + 0.5) * ROW_HEIGHT - (position.current.offset ?? initialOffset),
                        })}
                        style={[styles.stationButton, selected && styles.stationSelected, { transform: [{ translateX: offsetX }] }]}
                      >
                        <Svg width={66} height={66} style={styles.ring} accessible={false}>
                          {Array.from({ length: lesson.parts }, (_, index) => (
                            <Circle
                              key={index}
                              cx={33} cy={33} r={RING_RADIUS}
                              rotation={-90 + index * 360 / lesson.parts}
                              originX={33} originY={33}
                              fill="none"
                              stroke={index < count ? progressColor : locked ? colors.locked : colors.primarySoft}
                              strokeWidth={4}
                              strokeLinecap="round"
                              strokeDasharray={[segment - 7, RING_CIRCUMFERENCE - segment + 7]}
                              strokeDashoffset={-3.5}
                            />
                          ))}
                        </Svg>
                        <View style={[styles.node, done && styles.doneNode, locked && styles.lockedNode, current && count === 0 && styles.currentNode]}>
                          <PathIcon name={icon} color={done ? colors.successDark : locked ? colors.textSecondary : colors.textOnPrimary} />
                        </View>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            );
          })}
        </ScrollView>

        {preview && (
          <View
            style={[styles.preview, { top: cardTop, maxHeight: viewportHeight ? maxCardHeight : undefined }]}
            onLayout={({ nativeEvent }) => setCardHeight(nativeEvent.layout.height)}
            accessibilityLiveRegion="polite"
          >
            {(below || above) && (
              <View pointerEvents="none" style={[styles.pointerAnchor, below ? styles.pointerAbove : styles.pointerBelow]}>
                <View style={[styles.pointer, { transform: [{ translateX: preview.offsetX }, { rotate: '45deg' }] }]} />
              </View>
            )}
            <View style={styles.previewHeader}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="סגירת פרטי השיעור" onPress={() => setPreview(null)} style={styles.close}>
                <PathIcon name="close" color={colors.primaryDark} />
              </TouchableOpacity>
              <Text style={[styles.previewTitle, headingFont]}>{preview.lesson.title}</Text>
            </View>
            <ScrollView style={styles.details} contentContainerStyle={styles.cardContent} nestedScrollEnabled>
              <Text style={[styles.secondary, bodyFont]}>
                {LESSON_KINDS[preview.lesson.kind].label} · {preview.lesson.focus.join(' · ')}
              </Text>
              <View style={styles.progress} accessible accessibilityLabel={`${previewCount} מתוך ${preview.lesson.parts} חלקים הושלמו`}>
                <Text style={[styles.progressLabel, headingFont]}>חלקים הושלמו</Text>
                <Text style={[styles.fraction, headingFont]}>{`${previewCount}/${preview.lesson.parts}`}</Text>
              </View>
              {preview.locked ? (
                <Text style={[styles.secondary, bodyFont]}>השלימו את השיעורים הקודמים כדי לפתוח את השיעור הזה.</Text>
              ) : (
                <TouchableOpacity
                  accessibilityRole="button"
                  style={preview.done ? styles.reviewButton : styles.startButton}
                  onPress={() => {
                    position.current.offset ??= initialOffset;
                    setActive(preview);
                    setPreview(null);
                    onLessonVisibilityChange?.(true);
                  }}
                >
                  <Text style={[styles.actionLabel, headingFont]}>{preview.done ? 'חזרה על השיעור' : preview.part === 1 ? 'התחלת שיעור' : 'המשך לשיעור'}</Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { borderBottomWidth: 1, borderBottomColor: colors.border },
  stats: {
    ...theme.layoutDirection.ltr, flexDirection: 'row-reverse', width: '100%', maxWidth: 560,
    alignSelf: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
  },
  stat: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  statValue: { flexShrink: 1, fontSize: typography.sizes.lg, color: colors.textOnPrimary, textAlign: 'center' },
  secondary: { ...theme.presets.text.caption, ...theme.layoutDirection.rtl, color: colors.textPrimary },
  viewport: { flex: 1, overflow: 'hidden' },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingBottom: spacing.lg },
  banner: {
    ...theme.layoutDirection.ltr, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  bannerButton: {
    width: 54, minHeight: 48, borderRadius: borderRadius.md, backgroundColor: colors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },
  bannerTitle: { ...theme.layoutDirection.rtl, flex: 1, textAlign: 'right', fontSize: typography.sizes.lg, color: colors.textOnPrimary },
  divider: {
    height: DIVIDER_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  dividerLine: { flex: 1, minWidth: spacing.sm, height: 1, backgroundColor: colors.primarySoft },
  dividerLabel: {
    maxWidth: '78%', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs,
    backgroundColor: colors.primaryLight, borderRadius: borderRadius.md,
  },
  dividerText: { color: colors.primaryDark, fontSize: typography.sizes.sm, textAlign: 'center' },
  track: { position: 'absolute', top: 0, alignSelf: 'center' },
  station: { height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center', ...theme.layoutDirection.ltr },
  stationButton: {
    alignItems: 'center', justifyContent: 'center', width: 76, height: 76,
    borderRadius: borderRadius.pill, borderWidth: 1.5, borderColor: 'transparent',
  },
  stationSelected: { borderColor: colors.primaryDark },
  ring: { position: 'absolute', backgroundColor: colors.surface, borderRadius: borderRadius.pill },
  node: {
    width: 50, height: 50, borderRadius: borderRadius.pill,
    justifyContent: 'center', alignItems: 'center',
    backgroundColor: colors.primaryLight,
  },
  doneNode: { backgroundColor: colors.successLight },
  lockedNode: { backgroundColor: colors.locked },
  currentNode: { backgroundColor: colors.primary },
  preview: {
    position: 'absolute', width: '90%', maxWidth: 520, alignSelf: 'center',
    gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.card,
    backgroundColor: colors.lessonDetails, borderWidth: 1, borderColor: colors.primarySoft,
  },
  previewHeader: { ...theme.layoutDirection.ltr, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pointerAnchor: { position: 'absolute', alignSelf: 'center' },
  pointerAbove: { top: -6 },
  pointerBelow: { bottom: -6 },
  pointer: { width: 12, height: 12, backgroundColor: colors.lessonDetails, borderColor: colors.primarySoft, borderWidth: 1 },
  close: { width: 48, height: 48, borderRadius: borderRadius.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  previewTitle: { ...theme.layoutDirection.rtl, flex: 1, textAlign: 'right', color: colors.textOnPrimary, fontSize: typography.sizes.lg },
  details: { flexGrow: 0 },
  cardContent: { gap: spacing.sm },
  progress: { ...theme.layoutDirection.ltr, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: spacing.xs },
  progressLabel: { color: colors.textOnPrimary, fontSize: typography.sizes.sm, textAlign: 'right' },
  fraction: { writingDirection: 'ltr', color: colors.textOnPrimary, fontSize: typography.sizes.md },
  startButton: {
    minHeight: 48, padding: spacing.sm, borderRadius: borderRadius.md, justifyContent: 'center',
    backgroundColor: colors.primary, borderBottomWidth: 4, borderBottomColor: colors.primaryDark,
  },
  reviewButton: { minHeight: 48, padding: spacing.sm, justifyContent: 'center' },
  actionLabel: { fontSize: typography.sizes.md, color: colors.textOnPrimary, textAlign: 'center' },
  challengeRow: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  challengeButton: {
    minHeight: 48,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primaryLight,
    borderWidth: 1.5,
    borderColor: colors.primarySoft,
    paddingHorizontal: spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  challengeButtonText: {
    fontSize: typography.sizes.sm,
    color: colors.primaryDark,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
});
