/**
 * מנהל הקשר האימות והמשתמש (Auth Context Provider).
 * שומר ומספק לכל רכיבי האפליקציה את פרטי המשתמש המחובר, ה-Token, נקודות ה-XP,
 * כמות הלבבות הפעילים ורצף הימים (Daily Streak).
 */
import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { API_ENDPOINTS } from '../config/api';
import { readCourseProgress, writeCourseProgress } from '../utils/courseProgress';

// מבנה נתוני המשתמש באפליקציה
export interface User {
  id: string;            // מזהה ייחודי של המשתמש
  email: string;         // כתובת אימייל
  displayName: string;   // שם מלא לתצוגה
  username: string;      // שם משתמש
  totalXp: number;       // סך נקודות הניסיון שנצברו
  hearts: number;        // מספר הלבבות הנוכחי (למשל: 5 מתוך 5)
  streak: number;        // רצף ימי למידה רצופים
  createdAt?: string;
}

export interface AuthResult {
  success: boolean;
  error?: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  completedLessonKeys: string[];
  completedParts: Record<string, number>;
  login: (email: string, password: string) => Promise<AuthResult>;
  register: (email: string, password: string, displayName: string) => Promise<AuthResult>;
  loginAsDemo: () => void;
  logout: () => void;
  syncUserStats: (partial: Partial<Pick<User, 'totalXp' | 'hearts' | 'streak'>>) => void;
  deductHeart: () => Promise<number>;
  completeLesson: (unitId: number, lessonId: number, xpPoints?: number) => Promise<void>;
  completePart: (unitId: number, lessonId: number, part: number, partCount: number) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [completedLessonKeys, setCompletedLessonKeys] = useState<string[]>([]);
  const [completedParts, setCompletedParts] = useState<Record<string, number>>({});
  const userId = user?.id;

  const restoreLocalProgress = (id: string) => {
    const local = readCourseProgress(id);
    setCompletedLessonKeys(local.lessons);
    setCompletedParts(local.parts);
  };

  useEffect(() => {
    if (!userId || !token || token === 'demo-token') return;
    const controller = new AbortController();
    void fetch(API_ENDPOINTS.gamification.progress(userId), {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const records: { lessonId: string; status: string }[] = await response.json();
      if (controller.signal.aborted) return;
      const completed = records.flatMap(({ lessonId, status }) => {
        const match = /^seed-lesson-u(\d+)-l(\d+)$/.exec(lessonId);
        return status === 'COMPLETED' && match ? [`${match[1]}-${match[2]}`] : [];
      });
      setCompletedLessonKeys((current) => [...new Set([...current, ...completed])]);
    }).catch(() => {});
    return () => controller.abort();
  }, [token, userId]);

  useEffect(() => {
    if (userId) writeCourseProgress(userId, { parts: completedParts, lessons: completedLessonKeys });
  }, [userId, completedParts, completedLessonKeys]);

  /**
   * התחברות לחשבון קיים:
   * שולח אימייל וסיסמה לנתיב /auth/login בשרת ומקבל בחזרה משתמש ו-JWT Token.
   */
  const login = async (email: string, password: string): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const response = await fetch(API_ENDPOINTS.auth.login, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const errorMsg =
          data?.message && typeof data.message === 'string'
            ? data.message
            : Array.isArray(data?.message)
            ? data.message[0]
            : response.status === 401
            ? 'אימייל או סיסמה שגויים'
            : 'שגיאה בהתחברות למערכת';
        return { success: false, error: errorMsg };
      }

      if (data?.accessToken && data?.user) {
        restoreLocalProgress(data.user.id);
        setToken(data.accessToken);
        setUser(data.user);
        return { success: true };
      }

      return { success: false, error: 'תגובה לא תקינה מהשרת' };
    } catch (err: any) {
      return {
        success: false,
        error: 'לא ניתן להתחבר לשרת. בדוק שהשרת פועל ושיש חיבור לרשת.',
      };
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (
    email: string,
    password: string,
    displayName: string
  ): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const response = await fetch(API_ENDPOINTS.auth.register, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          displayName: displayName.trim(),
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const errorMsg =
          data?.message && typeof data.message === 'string'
            ? data.message
            : Array.isArray(data?.message)
            ? data.message[0]
            : response.status === 409
            ? 'משתמש עם אימייל זה כבר קיים'
            : 'שגיאה בהרשמה למערכת';
        return { success: false, error: errorMsg };
      }

      if (data?.accessToken && data?.user) {
        restoreLocalProgress(data.user.id);
        setToken(data.accessToken);
        setUser(data.user);
        return { success: true };
      }

      return { success: false, error: 'תגובה לא תקינה מהשרת' };
    } catch (err: any) {
      return {
        success: false,
        error: 'לא ניתן להתחבר לשרת. בדוק שהשרת פועל ושיש חיבור לרשת.',
      };
    } finally {
      setIsLoading(false);
    }
  };

  const loginAsDemo = () => {
    restoreLocalProgress('seed-user-david-001');
    setUser({
      id: 'seed-user-david-001',
      email: 'david@taamim.app',
      displayName: 'דוד (דמו)',
      username: 'david_demo',
      totalXp: 120,
      hearts: 5,
      streak: 3,
    });
    setToken('demo-token');
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    setCompletedLessonKeys([]);
    setCompletedParts({});
  };

  const syncUserStats = (partial: Partial<Pick<User, 'totalXp' | 'hearts' | 'streak'>>) => {
    setUser((prev) => (prev ? { ...prev, ...partial } : prev));
  };

  const deductHeart = async (): Promise<number> => {
    if (!user) return 0;
    const optimisticHearts = Math.max(0, user.hearts - 1);

    try {
      const response = await fetch(API_ENDPOINTS.gamification.deductHeart, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ userId: user.id }),
      });

      const data = await response.json().catch(() => null);
      if (response.ok && typeof data?.hearts === 'number') {
        syncUserStats({ hearts: data.hearts });
        return data.hearts;
      }
    } catch {
      // Fallback to optimistic local state when offline
    }

    syncUserStats({ hearts: optimisticHearts });
    return optimisticHearts;
  };

  const completeLesson = async (
    unitId: number,
    lessonId: number,
    xpPoints: number = 20,
  ): Promise<void> => {
    const lessonKey = `${unitId}-${lessonId}`;
    setCompletedLessonKeys((prev) => (prev.includes(lessonKey) ? prev : [...prev, lessonKey]));

    if (!user) return;

    try {
      const response = await fetch(API_ENDPOINTS.gamification.completeLesson, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          userId: user.id,
          lessonId: `seed-lesson-u${unitId}-l${lessonId}`,
          xpPoints,
        }),
      });

      const data = await response.json().catch(() => null);
      if (response.ok && data?.user) {
        syncUserStats({
          totalXp: typeof data.user.totalXp === 'number' ? data.user.totalXp : user.totalXp + xpPoints,
          streak: typeof data.user.streakCount === 'number' ? data.user.streakCount : user.streak,
        });
        return;
      }
    } catch {
      // Fallback to optimistic local XP increment when offline
    }

    syncUserStats({ totalXp: user.totalXp + xpPoints });
  };

  const completePart = (unitId: number, lessonId: number, part: number, partCount: number) => {
    const key = `${unitId}-${lessonId}`;
    if (completedLessonKeys.includes(key) || part !== (completedParts[key] ?? 0) + 1) return;
    setCompletedParts((previous) => ({ ...previous, [key]: part }));
    if (part === partCount) void completeLesson(unitId, lessonId);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        completedLessonKeys,
        completedParts,
        login,
        register,
        loginAsDemo,
        logout,
        syncUserStats,
        deductHeart,
        completeLesson,
        completePart,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
