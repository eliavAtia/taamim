import React from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';

export const DISC_WIDTH = 82;
export const DISC_HEIGHT = 68;
export const DISC_BEVEL_OFFSET = 8;
export const DISC_PRESS_SHIFT = 5;
export const NODE_FRAME_WIDTH = 108;
export const NODE_FRAME_HEIGHT = 94;

export const GLOSS_PATH =
  'M14 22C22 9 46 5 62 13C65 15 65 17 61 16C46 12 27 15 17 24C15 26 12 25 14 22Z';

export const ICON_A_STAR_PATH =
  'M16 3C17 3 17.7 3.7 18.2 4.7L21.2 10.7L28 11.5C30.1 11.7 30.8 13.7 29.3 15.1L24.2 19.6L25.5 26C25.9 28 24.3 29.2 22.5 28.3L16 25L9.5 28.3C7.7 29.2 6.1 28 6.5 26L7.8 19.6L2.7 15.1C1.2 13.7 1.9 11.7 4 11.5L10.8 10.7L13.8 4.7C14.3 3.7 15 3 16 3Z';

export const ICON_D_FOUR_POINT_PATH =
  'M10 0.62C10.804 0.62 11.005 1.625 11.541 2.898C12.68 5.779 14.087 7.186 17.236 8.392C18.71 8.928 19.246 9.129 19.246 10C19.246 10.871 18.442 11.139 17.236 11.608C14.087 12.814 12.68 14.221 11.541 17.102C11.005 18.375 10.804 19.38 10 19.38C9.196 19.38 8.995 18.375 8.459 17.102C7.32 14.221 5.913 12.814 2.764 11.608C1.558 11.139 0.754 10.871 0.754 10C0.754 9.129 1.29 8.928 2.764 8.392C5.913 7.186 7.32 5.779 8.459 2.898C8.995 1.625 9.196 0.62 10 0.62Z';

export const COMPLETED_CHECK_PATH =
  'M27.8 34.225C26.7333 33.1583 26.7333 32.0917 27.8 31.025L29.3 29.525C30.3667 28.4583 31.4333 28.4583 32.5 29.525L38 35.025L49.5 23.525C50.5667 22.4583 51.6333 22.4583 52.7 23.525L54.2 25.025C55.2667 26.0917 55.2667 27.1583 54.2 28.225L40.3 42.125C38.7667 43.6583 37.2333 43.6583 35.7 42.125L27.8 34.225Z';

export const LOCKED_PADLOCK_PATH =
  'M32 30V28C32 16 50 16 50 28V30H52C54 30 55 31 55 33V44C55 46 54 47 52 47H30C28 47 27 46 27 44V33C27 31 28 30 30 30H32ZM37 30H45V28C45 22 37 22 37 28V30ZM41 34.5C38.5 34.5 37.8 37.8 39.6 39.1L39.1 42H42.9L42.4 39.1C44.2 37.8 43.5 34.5 41 34.5Z';

export const MINI_LOCK_PATH =
  'M2.675 4.675V2.675C2.675 2.14457 2.88571 1.63586 3.26078 1.26078C3.63586 0.885712 4.14457 0.675 4.675 0.675C5.20543 0.675 5.71414 0.885712 6.08922 1.26078C6.46429 1.63586 6.675 2.14457 6.675 2.675V4.675M0.675 4.675H8.675V10.675H0.675V4.675Z';

export const SHORTCUT_LOCK_PATH =
  'M4.68125 8.18125V4.68125C4.68125 3.75299 5.05 2.86275 5.70637 2.20637C6.36275 1.55 7.25299 1.18125 8.18125 1.18125C9.10951 1.18125 9.99975 1.55 10.6561 2.20637C11.3125 2.86275 11.6812 3.75299 11.6812 4.68125V8.18125M1.18125 8.18125H15.1812V18.6812H1.18125V8.18125Z';

export type LessonDiscVariant = 'active' | 'completed' | 'locked';

const DISC_FACE_COLORS: Record<LessonDiscVariant, string> = {
  active: '#1CB0F6',
  completed: '#58CC02',
  locked: '#E2E8F0',
};

const DISC_BEVEL_COLORS: Record<LessonDiscVariant, string> = {
  active: '#148ECC',
  completed: '#46A302',
  locked: '#CBD5E1',
};

export const FourPointStarIcon: React.FC<{ size?: number; color?: string }> = React.memo(({
  size = 20,
  color = '#00689F',
}) => (
  <Svg width={size} height={size} viewBox="0 0 20 20" fill="none" accessible={false}>
    <Path d={ICON_D_FOUR_POINT_PATH} fill={color} />
  </Svg>
));

export const LessonDiscBevelSvg: React.FC<{ variant: LessonDiscVariant }> = React.memo(({ variant }) => (
  <Svg
    width={DISC_WIDTH}
    height={DISC_HEIGHT}
    viewBox="0 0 82 68"
    fill="none"
    accessible={false}
  >
    <Path
      d="M41 0C63.6437 0 82 15.2223 82 34C82 52.7777 63.6437 68 41 68C18.3563 68 0 52.7777 0 34C0 15.2223 18.3563 0 41 0Z"
      fill={DISC_BEVEL_COLORS[variant]}
    />
  </Svg>
));

export const LessonDiscFaceSvg: React.FC<{
  variant: LessonDiscVariant;
  isFreeWord?: boolean;
}> = React.memo(({ variant, isFreeWord = false }) => (
  <Svg
    width={DISC_WIDTH}
    height={DISC_HEIGHT}
    viewBox="0 0 82 68"
    fill="none"
    accessible={false}
  >
    <Path
      d="M41 0C63.6437 0 82 15.2223 82 34C82 52.7777 63.6437 68 41 68C18.3563 68 0 52.7777 0 34C0 15.2223 18.3563 0 41 0Z"
      fill={DISC_FACE_COLORS[variant]}
    />
    <Path d={GLOSS_PATH} fill="#FFFFFF" fillOpacity={0.2} />

    {variant === 'completed' ? (
      <Path d={COMPLETED_CHECK_PATH} fill="#FFFFFF" />
    ) : variant === 'locked' && isFreeWord ? (
      <G transform="translate(27, 20) scale(1.4)">
        <Path d={ICON_D_FOUR_POINT_PATH} fill="#64748B" />
      </G>
    ) : variant === 'locked' ? (
      <Path
        d={LOCKED_PADLOCK_PATH}
        fill="#94A3B8"
        fillRule="evenodd"
        clipRule="evenodd"
      />
    ) : isFreeWord ? (
      <G transform="translate(27, 20) scale(1.4)">
        <Path d={ICON_D_FOUR_POINT_PATH} fill="rgba(0,0,0,0.15)" transform="translate(0, 1.5)" />
        <Path d={ICON_D_FOUR_POINT_PATH} fill="#FFFFFF" />
      </G>
    ) : (
      <G transform="translate(25, 18)">
        <Path d={ICON_A_STAR_PATH} fill="rgba(0,0,0,0.15)" transform="translate(0, 2)" />
        <Path d={ICON_A_STAR_PATH} fill="#FFFFFF" />
      </G>
    )}
  </Svg>
));

export const LockedMiniBadge: React.FC<{ testID?: string }> = React.memo(({ testID }) => (
  <Svg width={22} height={22} viewBox="0 0 22 22" fill="none" accessible={false} testID={testID}>
    <Circle cx={11} cy={11} r={11} fill="#F7F9FC" />
    <Circle cx={11} cy={11} r={9} fill="#CBD5E1" />
    <G transform="translate(6.325, 5.325)">
      <Path
        d={MINI_LOCK_PATH}
        stroke="#475569"
        strokeWidth={1.35}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </G>
  </Svg>
));

export const ShortcutLockIcon: React.FC<{ testID?: string }> = React.memo(({ testID }) => (
  <Svg
    width={17}
    height={20}
    viewBox="0 0 16.3625 19.8625"
    fill="none"
    accessible={false}
    testID={testID}
  >
    <Path
      d={SHORTCUT_LOCK_PATH}
      stroke="#6B7280"
      strokeWidth={2.3625}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
));
