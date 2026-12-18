/**
 * קובץ הגדרות תצורת רשת וכתובות שרת (API Configuration).
 * קובע את כתובת הבסיס לחיבור בין אפליקציית המובייל לבין שרת ה-NestJS (פורט 4000).
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';

const configuredApiUrl = (globalThis as any).process?.env?.EXPO_PUBLIC_API_URL?.trim();
const rawHostUri =
  Constants.expoConfig?.hostUri ||
  (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ||
  (Constants as any).manifest?.debuggerHost;
const parsedHost = rawHostUri?.split(':')[0];
const expoHostIp = parsedHost && /^\d+\.\d+\.\d+\.\d+$/.test(parsedHost) ? parsedHost : undefined;

/**
 * כתובת ה-IP המקומית של המחשב ברשת ה-Wi-Fi.
 * מאפשרת למכשיר פיזי (אייפון/אנדרואיד) לתקשר עם השרת המקומי בפורט 4000.
 */
const CURRENT_LAN_IP = expoHostIp || '10.100.102.14';

/**
 * כתובת השרת הראשית:
 * בדפדפן (Web): מתחבר ל-localhost:4000
 * במכשיר נייד (iOS/Android): מתחבר לכתובת ה-IP המקומית של המחשב ברשת.
 */
const webDefaultApiUrl =
  typeof window !== 'undefined' && window.location?.hostname
    ? `http://${window.location.hostname}:4000`
    : 'http://localhost:4000';

export const API_BASE_URL =
  configuredApiUrl ||
  (Platform.OS === 'web' ? webDefaultApiUrl : `http://${CURRENT_LAN_IP}:4000`);

/**
 * מיפוי כל נתיבי ה-Endpoints הזמינים בשרת:
 * - auth: הרשמה והתחברות משתמשים
 * - taamim: שליפת רשימת טעמי המקרא, קווי גובה וסאונד ייחוס
 * - audio: בדיקת והערכת הקלטת המשתמש מול הקלטת החזן (DTW)
 */
export const API_ENDPOINTS = {
  auth: {
    register: `${API_BASE_URL}/auth/register`,
    login: `${API_BASE_URL}/auth/login`,
  },
  taamim: {
    list: `${API_BASE_URL}/taamim`,
    freeWordChallenge: `${API_BASE_URL}/taamim/free-word-challenge`,
  },
  audio: {
    evaluate: `${API_BASE_URL}/audio/evaluate`,
  },
  gamification: {
    addXp: `${API_BASE_URL}/gamification/add-xp`,
    deductHeart: `${API_BASE_URL}/gamification/deduct-heart`,
    completeLesson: `${API_BASE_URL}/gamification/complete-lesson`,
    progress: (userId: string) => `${API_BASE_URL}/gamification/progress/${userId}`,
    leaderboard: (tier: string) => `${API_BASE_URL}/gamification/leaderboard/${tier}`,
  },
} as const;
