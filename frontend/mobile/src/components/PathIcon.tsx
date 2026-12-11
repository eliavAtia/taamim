import React from 'react';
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
};

export type PathIconName = keyof typeof icons;

export function PathIcon({ name, color, size = 20 }: { name: PathIconName; color: string; size?: number }) {
  const filled = name === 'bolt' || name === 'flame' || name === 'heart';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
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
