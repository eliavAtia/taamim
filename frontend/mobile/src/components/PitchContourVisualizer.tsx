/**
 * רכיב הדמיית קו הגובה המוזיקלי של הטעם (Pitch Contour Visualizer).
 * מציג תרשים גרפי מדויק המשווה בין קו הסלסול של החזן (זהב מרוקאי) לבין ביצוע המשתמש (טורקיז/ציאן).
 * מנורמל לפי חצאי-טונים (Semitones) ביחס לצליל הבסיס (Tonic F0) כך שמתאים לגברים, נשים וילדים.
 */
import React from 'react';
import { StyleSheet, View, Text, Dimensions } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

// נקודת דגימה בודדת בגרף: זמן במילישניות וחצי-טון יחסי לטוניקה
export interface ReferencePoint {
  timestampMs: number;  // זמן התרחשות מתחילת הניגון (במילישניות)
  semitoneRel: number;  // הפרש בחצאי טונים מצליל הבסיס (0 = טוניקה)
}

export interface PitchContourVisualizerProps {
  // קו הייחוס של החזן (נקודות מחושבות מראש)
  referencePoints: ReferencePoint[];
  durationMs: number;

  // ערכי אנימציה בזמן אמת ב-60FPS בריצה על ה-UI Thread
  progressMs?: SharedValue<number> | { value: number };
  currentUserSemitone?: SharedValue<number> | { value: number };

  // נקודות הפיץ' שהוקלטו על ידי המשתמש (לאחר בדיקת ה-DTW)
  userPoints?: ReferencePoint[];

  width?: number;
  height?: number;
  rtl?: boolean;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * רכיב הוויזואליזציה:
 * ממיר את חצאי הטונים והזמנים לקואורדינטות X ו-Y ומצייר מקטעים מחברים.
 */
export const PitchContourVisualizer: React.FC<PitchContourVisualizerProps> = ({
  referencePoints,
  durationMs,
  userPoints,
  width = SCREEN_WIDTH - 40,
  height = 180,
  rtl = true,
}) => {
  const HALF_SEMITONE_RANGE = 4; // טווח תצוגה מוקצן: מינוס 4 עד פלוס 4 חצאי טונים ממלאים את מלוא גובה הגרף
  const safeDuration = durationMs > 0 ? durationMs : 1000;

  /**
   * פונקציית המרת נקודה מוזיקלית לקואורדינטות מסך (X, Y):
   * X = מיקום יחסי לפי משך הזמן (ציר הזמן, מימין לשמאל ב-RTL)
   * Y = גובה יחסי מוקצן לפי חצי הטון (ציר גובה הצליל F0)
   */
  const toCoords = (pt: ReferencePoint) => {
    const ratio = Math.min(1, Math.max(0, pt.timestampMs / safeDuration));
    const usableWidth = Math.max(0, width - 16);
    const x = rtl ? width - 8 - ratio * usableWidth : 8 + ratio * usableWidth;
    const clampedSt = Math.max(-HALF_SEMITONE_RANGE, Math.min(HALF_SEMITONE_RANGE, pt.semitoneRel));
    const y = height / 2 - (clampedSt / HALF_SEMITONE_RANGE) * (height / 2 - 16);
    return { x, y };
  };

  const refCoords = React.useMemo(
    () => (referencePoints || []).map(toCoords),
    [referencePoints, safeDuration, width, height, rtl],
  );

  const userCoords = React.useMemo(
    () => (userPoints || []).map(toCoords),
    [userPoints, safeDuration, width, height, rtl],
  );

  const hasUserContour = userCoords.length > 0;

  return (
    <View style={[styles.container, { width }]}>
      <View style={[styles.canvasArea, { width, height }]}>
        {/* Baseline Center Tonic Guide (0 semitones) */}
        <View style={[styles.tonicLine, { top: height / 2, width }]} />

        {/* Cantor Reference Contour Segments & Points (Glowing Moroccan Gold) */}
        {refCoords.map((pt, idx) => {
          const next = refCoords[idx + 1];
          if (!next) {
            return (
              <View
                key={`ref-dot-${idx}`}
                style={[
                  styles.refDot,
                  { left: pt.x - 4, top: pt.y - 4 },
                ]}
              />
            );
          }
          const dx = next.x - pt.x;
          const dy = next.y - pt.y;
          const length = Math.max(2, Math.sqrt(dx * dx + dy * dy));
          const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
          const midX = (pt.x + next.x) / 2;
          const midY = (pt.y + next.y) / 2;

          return (
            <View
              key={`ref-seg-${idx}`}
              style={[
                styles.refSegment,
                {
                  width: length,
                  left: midX - length / 2,
                  top: midY - 2,
                  transform: [{ rotate: `${angleDeg}deg` }],
                },
              ]}
            />
          );
        })}

        {/* User Evaluated Contour Segments (Vibrant Cyan) */}
        {userCoords.map((pt, idx) => {
          const next = userCoords[idx + 1];
          if (!next) {
            return (
              <View
                key={`usr-dot-${idx}`}
                style={[
                  styles.userDot,
                  { left: pt.x - 4, top: pt.y - 4 },
                ]}
              />
            );
          }
          const dx = next.x - pt.x;
          const dy = next.y - pt.y;
          const length = Math.max(2, Math.sqrt(dx * dx + dy * dy));
          const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
          const midX = (pt.x + next.x) / 2;
          const midY = (pt.y + next.y) / 2;

          return (
            <View
              key={`usr-seg-${idx}`}
              style={[
                styles.userSegment,
                {
                  width: length,
                  left: midX - length / 2,
                  top: midY - 1.75,
                  transform: [{ rotate: `${angleDeg}deg` }],
                },
              ]}
            />
          );
        })}
      </View>

      {/* Visual Legend */}
      <View style={styles.legendContainer}>
        <View style={styles.legendItem}>
          <View style={[styles.legendIndicator, { backgroundColor: '#F59E0B' }]} />
          <Text style={styles.legendText}>חזן (ייחוס)</Text>
        </View>

        {hasUserContour && (
          <View style={styles.legendItem}>
            <View style={[styles.legendIndicator, { backgroundColor: '#06B6D4' }]} />
            <Text style={styles.legendText}>הביצוע שלך</Text>
          </View>
        )}

        <View style={styles.legendItem}>
          <View style={[styles.legendIndicator, { backgroundColor: 'rgba(255, 255, 255, 0.35)' }]} />
          <Text style={styles.legendText}>טוניקה (0)</Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#0F172A',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#334155',
    marginVertical: 12,
  },
  canvasArea: {
    position: 'relative',
    backgroundColor: '#0F172A',
  },
  tonicLine: {
    position: 'absolute',
    left: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  refSegment: {
    position: 'absolute',
    height: 4,
    borderRadius: 2,
    backgroundColor: '#F59E0B',
  },
  refDot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FBBF24',
  },
  userSegment: {
    position: 'absolute',
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#06B6D4',
  },
  userDot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#06B6D4',
  },
  legendContainer: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    backgroundColor: '#0B1120',
  },
  legendItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  legendIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '500',
  },
});
