import React from 'react';
import { I18nManager } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const icons = {
  bolt: 'M13 2 4 14h7l-1 8 10-12h-7l1-8Z',
  flame: 'M12 22c-4 0-7-3-7-7 0-3 2-6 4-8 0 2 1 3 2 3 2-2 3-5 2-8 4 3 6 8 6 12 0 5-3 8-7 8Zm0-3c2 0 3-1 3-3 0-1-1-3-2-4 0 2-1 3-2 2-1 1-2 2-2 3s1 2 3 2Z',
  heart: 'M12 21 4 13C-2 7 6-1 12 6c6-7 14 1 8 7l-8 8Z',
  chevron: 'm6 9 6 6 6-6',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm4 12 5 5L20 6',
  lock: 'M8 11V7a4 4 0 0 1 8 0v4M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Zm6 4v2',
  play: 'M8 5v14l12-7L8 5Z',
  sound: 'M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4',
  book: 'M12 5a13 13 0 0 0-9-2v16a13 13 0 0 1 9 2 13 13 0 0 1 9-2V3a13 13 0 0 0-9 2Zm0 0v16',
  route: 'M5 5h10a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h10M3 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm18 12a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  review: 'M4 8h15l-4-4m4 12H4l4 4m-4-4 4-4m11-4-4 4',
  profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Zm7 10a7 7 0 0 1-14 0m7 7v3m-4 0h8',
  stop: 'M7 7h10v10H7V7Z',
  speaker: 'M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7m3-9.5a8.5 8.5 0 0 1 0 12',
  sparkles: 'M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Zm6.5 12 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z',
  trophy: 'M8 21h8m-4-4v4m-5-16h10v5a5 5 0 0 1-10 0V5Zm0 2H4v2a3 3 0 0 0 3 3m10-5h3v2a3 3 0 0 1-3 3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-2.1-.9-.5a6 6 0 0 0 0-1.8l.9-.5 1-1.7-1.2-2-1 .5a6 6 0 0 0-1.6-.9V5l-2-.5-.4 1a6 6 0 0 0-2.4 0l-.4-1-2 .5v1a6 6 0 0 0-1.6.9l-1-.5-1.2 2 1 1.7.9.5a6 6 0 0 0 0 1.8l-.9.5-1 1.7 1.2 2 1-.5a6 6 0 0 0 1.6.9v1l2 .5.4-1a6 6 0 0 0 2.4 0l.4 1 2-.5v-1a6 6 0 0 0 1.6-.9l1 .5 1.2-2-1-1.7Z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9',
  arrowBack: 'M5 12h14m-6-6 6 6-6 6',
  musicNote: 'M9 18V5l10-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  shield: 'M12 3 4 7v5c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V7l-8-4Z',
};

export type PathIconName = keyof typeof icons;

const DIRECTIONAL_ICONS = new Set<PathIconName>(['arrowBack', 'review', 'logout']);

export function PathIcon({ name, color, size = 20 }: { name: PathIconName; color: string; size?: number }) {
  const filled = name === 'bolt' || name === 'flame' || name === 'heart';
  const flipRtl = DIRECTIONAL_ICONS.has(name) && I18nManager.isRTL;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={false}
      style={flipRtl ? { transform: [{ scaleX: -1 }] } : undefined}
    >
      <Path
        d={icons[name]}
        fill={filled ? color : 'none'}
        fillRule="evenodd"
        stroke={filled ? 'none' : color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
