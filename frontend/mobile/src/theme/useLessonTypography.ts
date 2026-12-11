import { useFonts } from 'expo-font';
import { Fredoka_400Regular } from '@expo-google-fonts/fredoka/400Regular';
import { Fredoka_500Medium } from '@expo-google-fonts/fredoka/500Medium';
import { typography } from './typography';

const fontAssets = { Fredoka_400Regular, Fredoka_500Medium };

export function useLessonTypography() {
  const [loaded] = useFonts(fontAssets);
  return {
    body: { fontFamily: loaded ? 'Fredoka_400Regular' : typography.fonts.regular },
    heading: loaded ? { fontFamily: 'Fredoka_500Medium' } : { fontWeight: typography.weights.medium },
  };
}
