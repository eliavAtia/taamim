import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { useAuth } from '../context/AuthContext';
import { PRESS_SPRING } from '../constants/motion';
import { PathIcon } from '../components/PathIcon';
import { AnimatedCounter } from '../components/ui/AnimatedCounter';
import {
  DISC_PRESS_SHIFT,
  FourPointStarIcon,
  LessonDiscBevelSvg,
  LessonDiscFaceSvg,
  LessonDiscVariant,
  LockedMiniBadge,
  NODE_FRAME_HEIGHT,
  NODE_FRAME_WIDTH,
  ShortcutLockIcon,
} from '../components/ui/LessonDiscIcons';
import { SegmentedProgressRing } from '../components/ui/SegmentedProgressRing';
import { TactileButton } from '../components/ui/TactileButton';
import { PracticeScreen } from './PracticeScreen';
import { FreeWordLessonScreen } from './FreeWordLessonScreen';
import { FreeWordChallengeGame } from '../components/exercise/FreeWordChallengeGame';
import {
  CURRICULUM_UNITS,
  CurriculumLesson,
  getLessonCompletedPartsCount,
  getPartTitle,
  isFreeWordChallengeUnlocked,
  isLessonUnlockedOnPath,
  LESSON_KINDS,
} from '../utils/lessonBuilder';
import { API_ENDPOINTS } from '../config/api';
import { prefetchTaamimCatalog } from '../utils/audioPrefetcher';
import { hapticPressLight, hapticWarning } from '../utils/haptics';

const PATH_SWAY = 46;
const ROW_HEIGHT = 96;
const DIVIDER_HEIGHT = 64;
const TRACK_WIDTH = 220;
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

interface LessonPathNodeProps {
  lesson: CurriculumLesson;
  count: number;
  done: boolean;
  locked: boolean;
  current: boolean;
  selected: boolean;
  offsetX: number;
  accessibilityLabel: string;
  headingStyle: any;
  bodyStyle: any;
  onPress: () => void;
}

const LessonPathNode: React.FC<LessonPathNodeProps> = React.memo(({
  lesson,
  count,
  done,
  locked,
  current,
  selected,
  offsetX,
  accessibilityLabel,
  headingStyle,
  bodyStyle,
  onPress,
}) => {
  const reducedMotion = useReducedMotion();
  const pressTranslateY = useSharedValue(0);

  const animatedFaceStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: pressTranslateY.value }],
  }));

  const isFreeWord = lesson.kind === 'free_word';
  const discVariant: LessonDiscVariant = done ? 'completed' : locked ? 'locked' : 'active';
  const showSideLabelRight = offsetX <= 0;

  return (
    <View style={styles.station} pointerEvents="box-none">
      {isFreeWord && (
        <View
          testID="free-word-lesson-side-label"
          pointerEvents="none"
          style={[
            styles.nodeSideLabel,
            showSideLabelRight ? styles.nodeSideLabelRight : styles.nodeSideLabelLeft,
          ]}
        >
          <Text
            style={[styles.nodeSideTitle, headingStyle]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {lesson.title}
          </Text>
          <Text style={[styles.nodeSideSubtitle, bodyStyle]} numberOfLines={1}>
            6 תרגילי קריאה
          </Text>
        </View>
      )}
      <Pressable
        testID={`lesson-node-${lesson.unitId}-${lesson.id}`}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint="הצגת פרטי השיעור"
        accessibilityState={{ expanded: selected }}
        onPressIn={() => {
          hapticPressLight();
          pressTranslateY.value = reducedMotion
            ? DISC_PRESS_SHIFT
            : withSpring(DISC_PRESS_SHIFT, PRESS_SPRING);
        }}
        onPressOut={() => {
          pressTranslateY.value = reducedMotion
            ? 0
            : withSpring(0, PRESS_SPRING);
        }}
        onPress={onPress}
        style={[
          styles.stationButton,
          selected && styles.stationSelected,
          { transform: [{ translateX: offsetX }] },
        ]}
      >
        <View style={styles.stationInner}>
          {!locked && (
            <SegmentedProgressRing
              width={NODE_FRAME_WIDTH}
              height={NODE_FRAME_HEIGHT}
              strokeWidth={4.5}
              segments={lesson.parts}
              completedSegments={count}
              state={done ? 'completed' : current ? 'active' : 'default'}
              activeColor="#00689F"
              trackColor="#C8E7F8"
              completedColor="#46A302"
              style={styles.ring}
            />
          )}
          <View style={styles.discBevel} pointerEvents="none">
            <LessonDiscBevelSvg variant={discVariant} />
          </View>
          <Animated.View style={[styles.discFaceAssembly, animatedFaceStyle]} pointerEvents="none">
            <LessonDiscFaceSvg variant={discVariant} isFreeWord={isFreeWord} />
          </Animated.View>
          {locked && isFreeWord && (
            <View style={styles.lockedMiniBadge} pointerEvents="none">
              <LockedMiniBadge testID="free-word-locked-badge" />
            </View>
          )}
        </View>
      </Pressable>
    </View>
  );
});

export const HomeScreen: React.FC<HomeScreenProps> = ({ onStats, scrollPosition, onLessonVisibilityChange }) => {
  const { user, completedLessonKeys, completedParts, completePart } = useAuth();
  const { heading: headingFont, body: bodyFont } = useLessonTypography();
  const [preview, setPreview] = useState<LessonPreview | null>(null);
  const [active, setActive] = useState<LessonSelection | null>(null);
  const [freeWordOpen, setFreeWordOpen] = useState(false);
  const [lockedShortcutTipVisible, setLockedShortcutTipVisible] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [cardHeight, setCardHeight] = useState(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const counts = (lesson: CurriculumLesson) =>
    getLessonCompletedPartsCount(lesson, completedLessonKeys, completedParts);
  const isFreeWordUnlocked = isFreeWordChallengeUnlocked(completedLessonKeys, completedParts);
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
    if (lesson.kind === 'free_word') {
      return (
        <FreeWordLessonScreen
          key={`${lesson.unitId}-${lesson.id}`}
          unitId={lesson.unitId}
          lessonId={lesson.id}
          title={lesson.title}
          onBack={() => { needsRestore.current = true; setActive(null); onLessonVisibilityChange?.(false); }}
          onFinished={() => completePart(lesson.unitId, lesson.id, 1, lesson.parts)}
        />
      );
    }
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
  const nodeHalfHeight = NODE_FRAME_HEIGHT / 2;
  const nodeBottom = (preview?.centerY ?? 0) + nodeHalfHeight + CARD_GAP;
  const nodeTop = (preview?.centerY ?? 0) - nodeHalfHeight - CARD_GAP;
  const below = nodeBottom + measuredCardHeight <= viewportHeight - CARD_EDGE;
  const above = !below && nodeTop - measuredCardHeight >= CARD_EDGE;
  const cardTop = below ? nodeBottom : above ? nodeTop - measuredCardHeight
    : Math.max(CARD_EDGE, viewportHeight - measuredCardHeight - CARD_EDGE);

  const visibleUnitSection = sections.find(({ unit }) => unit === visibleUnit) ?? sections[0];
  const visibleUnitPartsDone = visibleUnitSection.unit.lessons.reduce((sum, l) => sum + counts(l), 0);
  const visibleUnitPartsTotal = Math.max(
    1,
    visibleUnitSection.unit.lessons.reduce((sum, l) => sum + l.parts, 0),
  );
  const visibleUnitPct = Math.round((visibleUnitPartsDone / visibleUnitPartsTotal) * 100);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.topChrome}>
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
              {icon === 'heart' ? (
                <Text style={[styles.statValue, headingFont]}>{value}</Text>
              ) : (
                <AnimatedCounter
                  value={value}
                  style={[styles.statValue, headingFont]}
                />
              )}
              <PathIcon name={icon} color={color} />
            </Pressable>
          ))}
        </View>

        <View style={styles.banner} testID="visible-unit">
          {nextUnit && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`מעבר ליחידה ${nextUnit.unit.id}`}
              onPress={() => { setPreview(null); scrollRef.current?.scrollTo({ y: nextUnit.top, animated: true }); }}
              style={styles.bannerButton}
            >
              <PathIcon name="chevron" color="#00689F" size={18} />
            </Pressable>
          )}
          <View style={styles.bannerInfo}>
            <Text style={[styles.bannerUnitNumber, headingFont]}>
              {`יחידה ${visibleUnit.id}`}
            </Text>
            <Text accessibilityRole="header" style={[styles.bannerTitle, headingFont]}>
              {visibleUnit.title}
            </Text>
            <View style={styles.unitProgressTrack} accessible={false}>
              <View style={[styles.unitProgressFill, { width: `${Math.max(8, visibleUnitPct)}%` }]} />
            </View>
          </View>
        </View>

        <View style={styles.challengeRow}>
          <TactileButton
            testID="open-free-word-challenge"
            variant="secondary"
            accessibilityLabel={
              isFreeWordUnlocked
                ? 'אתגר המילה החופשית · תרגול חופשי בטעמים שכבר למדתם'
                : 'אתגר המילה החופשית · ייפתח כשתגיעו לאתגר במסלול · נעול'
            }
            onPress={() => {
              setPreview(null);
              if (!isFreeWordUnlocked) {
                hapticWarning();
                setLockedShortcutTipVisible((prev) => !prev);
                return;
              }
              setLockedShortcutTipVisible(false);
              setFreeWordOpen(true);
              onLessonVisibilityChange?.(true);
            }}
            contentStyle={[
              styles.challengeButton,
              !isFreeWordUnlocked && styles.challengeButtonLocked,
            ]}
          >
            <View
              style={[
                styles.challengeIconBadge,
                !isFreeWordUnlocked && styles.challengeIconBadgeLocked,
              ]}
            >
              {isFreeWordUnlocked ? (
                <FourPointStarIcon color="#00689F" size={20} />
              ) : (
                <ShortcutLockIcon testID="free-word-shortcut-locked-icon" />
              )}
            </View>
            <View style={styles.challengeTextColumn}>
              <Text style={[styles.challengeButtonText, headingFont]}>
                אתגר המילה החופשית
              </Text>
              <Text style={[styles.challengeSubtitle, bodyFont]}>
                {isFreeWordUnlocked
                  ? 'תרגול חופשי בטעמים שכבר למדתם'
                  : 'ייפתח כשתגיעו לאתגר במסלול'}
              </Text>
            </View>
          </TactileButton>
          {!isFreeWordUnlocked && lockedShortcutTipVisible && (
            <View
              testID="free-word-locked-explanation"
              accessibilityLiveRegion="polite"
              style={styles.lockedShortcutTip}
            >
              <Text style={[styles.lockedShortcutTipText, bodyFont]}>
                השלימו את 4 השיעורים הראשונים במסלול כדי לפתוח את התרגול החופשי.
              </Text>
            </View>
          )}
        </View>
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
                    <Path d={path} stroke="#DBEAFE" strokeWidth={4} strokeLinecap="round" fill="none" />
                  </Svg>
                </View>
                {unit.lessons.map((lesson, index) => {
                  const count = counts(lesson);
                  const done = count === lesson.parts;
                  const current = unlocked && index === next;
                  const locked = !isLessonUnlockedOnPath(unit, index, completedLessonKeys, completedParts);
                  const part = done ? 1 : count + 1;
                  const { label } = LESSON_KINDS[lesson.kind];
                  const selected = preview?.lesson === lesson;
                  const offsetX = offsets[index];
                  return (
                    <LessonPathNode
                      key={lesson.id}
                      lesson={lesson}
                      count={count}
                      done={done}
                      locked={locked}
                      current={current}
                      selected={selected}
                      offsetX={offsetX}
                      headingStyle={headingFont}
                      bodyStyle={bodyFont}
                      accessibilityLabel={`${lesson.title}, ${label}, ${count} מתוך ${lesson.parts} חלקים הושלמו${done ? ', השיעור הושלם' : locked ? ', נעול' : ''}`}
                      onPress={() => setPreview(selected ? null : {
                        lesson, part, locked, done, offsetX,
                        centerY: top + DIVIDER_HEIGHT + (index + 0.5) * ROW_HEIGHT - (position.current.offset ?? initialOffset),
                      })}
                    />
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
                {preview.lesson.kind === 'free_word'
                  ? `6 תרגילי קריאה · ${preview.lesson.focus.join(' · ')}`
                  : `${LESSON_KINDS[preview.lesson.kind].label} · ${preview.lesson.focus.join(' · ')}`}
              </Text>
              <View style={styles.progress} accessible accessibilityLabel={`${previewCount} מתוך ${preview.lesson.parts} חלקים הושלמו`}>
                <Text style={[styles.progressLabel, headingFont]}>חלקים הושלמו</Text>
                <Text style={[styles.fraction, headingFont]}>{`${previewCount}/${preview.lesson.parts}`}</Text>
              </View>
              {preview.locked ? (
                <Text style={[styles.secondary, bodyFont]}>השלימו את השיעורים הקודמים כדי לפתוח את השיעור הזה.</Text>
              ) : (
                <TactileButton
                  variant={preview.done ? 'outline' : 'primary'}
                  accessibilityLabel={preview.done ? 'חזרה על השיעור' : preview.part === 1 ? 'התחלת שיעור' : 'המשך לשיעור'}
                  onPress={() => {
                    position.current.offset ??= initialOffset;
                    setActive(preview);
                    setPreview(null);
                    onLessonVisibilityChange?.(true);
                  }}
                >
                  <Text style={[styles.actionLabel, headingFont]}>
                    {preview.done ? 'חזרה על השיעור' : preview.part === 1 ? 'התחלת שיעור' : 'המשך לשיעור'}
                  </Text>
                </TactileButton>
              )}
            </ScrollView>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F9FC' },
  topChrome: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 10,
    backgroundColor: '#F7F9FC',
  },
  stats: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row-reverse',
    width: '100%',
    gap: 8,
  },
  stat: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
  },
  statValue: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: '#1F2937', textAlign: 'center' },
  secondary: { ...theme.presets.text.caption, ...theme.layoutDirection.rtl, color: colors.textPrimary },
  viewport: { flex: 1, overflow: 'hidden' },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingBottom: spacing.lg },
  banner: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    minHeight: 82,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  bannerButton: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: '#E5F6FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerInfo: {
    flex: 1,
    gap: 4,
  },
  bannerUnitNumber: {
    ...theme.layoutDirection.rtl,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '600',
    color: '#00689F',
  },
  bannerTitle: {
    ...theme.layoutDirection.rtl,
    textAlign: 'right',
    fontSize: 21,
    fontWeight: '700',
    color: '#1F2937',
  },
  unitProgressTrack: {
    ...theme.layoutDirection.rtl,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#E5F6FE',
    overflow: 'hidden',
    marginTop: 4,
  },
  unitProgressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#148ECC',
  },
  divider: {
    height: DIVIDER_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  dividerLine: { flex: 1, minWidth: spacing.sm, height: 1, backgroundColor: colors.primarySoft },
  dividerLabel: {
    maxWidth: '78%', paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2,
    backgroundColor: colors.surface, borderRadius: borderRadius.pill, borderWidth: 1, borderColor: colors.primarySoft,
    ...theme.shadows.sm,
  },
  dividerText: { color: colors.primaryDark, fontSize: typography.sizes.sm, textAlign: 'center' },
  track: { position: 'absolute', top: 0, alignSelf: 'center' },
  station: { height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center', ...theme.layoutDirection.ltr },
  stationButton: {
    alignItems: 'center',
    justifyContent: 'center',
    width: NODE_FRAME_WIDTH,
    height: NODE_FRAME_HEIGHT,
    borderRadius: 47,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  stationInner: {
    width: NODE_FRAME_WIDTH,
    height: NODE_FRAME_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stationSelected: {
    borderColor: '#00689F',
    backgroundColor: 'rgba(229, 246, 254, 0.55)',
  },
  ring: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  discBevel: {
    position: 'absolute',
    left: 13,
    top: 17,
  },
  discFaceAssembly: {
    position: 'absolute',
    left: 13,
    top: 9,
  },
  lockedMiniBadge: {
    position: 'absolute',
    right: 11,
    bottom: 16,
  },
  nodeSideLabel: {
    position: 'absolute',
    width: 118,
    justifyContent: 'center',
    gap: 2,
  },
  nodeSideLabelRight: {
    right: 12,
    alignItems: 'flex-end',
  },
  nodeSideLabelLeft: {
    left: 12,
    alignItems: 'flex-start',
  },
  nodeSideTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  nodeSideSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  preview: {
    position: 'absolute', width: '90%', maxWidth: 520, alignSelf: 'center',
    gap: spacing.sm, padding: spacing.md + 2, borderRadius: borderRadius.card,
    backgroundColor: colors.lessonDetails, borderWidth: 1.5, borderColor: colors.primarySoft,
    ...theme.shadows.md,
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
  },
  challengeButton: {
    minHeight: 61,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderBottomWidth: 3,
    borderColor: '#E5E7EB',
    borderBottomColor: '#CBD5E1',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
  },
  challengeButtonLocked: {
    borderBottomWidth: 2,
    borderBottomColor: '#E2E8F0',
  },
  challengeIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#E5F6FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  challengeIconBadgeLocked: {
    backgroundColor: '#E2E8F0',
  },
  lockedShortcutTip: {
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  lockedShortcutTipText: {
    fontSize: 12,
    color: '#475569',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  challengeTextColumn: {
    flex: 1,
    gap: 2,
  },
  challengeButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  challengeSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
});
