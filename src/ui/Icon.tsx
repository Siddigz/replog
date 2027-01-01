import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colours } from './theme';
import type { Colour } from './theme';

const icons = {
  back: <Path d="M15 5l-7 7 7 7" />,
  forward: <Path d="M9 5l7 7-7 7" />,
  down: <Path d="M5 9l7 7 7-7" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  minus: <Path d="M5 12h14" />,
  close: <Path d="M6 6l12 12M18 6L6 18" />,
  tick: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
  search: <><Circle cx="11" cy="11" r="6" /><Path d="M20 20l-4.5-4.5" /></>,
  bell: <Path d="M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4" />,
  house: <Path d="M4 11.5L12 4.5l8 7M6.5 9.5V20h11V9.5" />,
  scale: <><Rect x="4" y="4" width="16" height="16" rx="4" /><Path d="M8 10a5 5 0 018 0M12 11l2-3" /></>,
  settings: <><Path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><Circle cx="16" cy="7" r="2.6" /><Circle cx="8" cy="17" r="2.6" /></>,
  trophy: <Path d="M8 4h8v6a4 4 0 01-8 0zM8 6H4.5c0 3 1.5 4.5 3.8 4.5M16 6h3.5c0 3-1.5 4.5-3.8 4.5M12 14v4M8.5 20h7" />,
  pencil: <Path d="M4.5 19.5l1-4.2L16 4.8a1.8 1.8 0 012.6 0l.6.6a1.8 1.8 0 010 2.6L8.7 18.5zM14 7l3 3" />,
};

export type IconName = keyof typeof icons;

export function Icon({ name, size = 24, colour = 'text' }: { name: IconName; size?: number; colour?: Colour }) {
  return (
    <Svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colours[colour]} strokeWidth={2.2}
      strokeLinecap="round" strokeLinejoin="round"
    >
      {icons[name]}
    </Svg>
  );
}
