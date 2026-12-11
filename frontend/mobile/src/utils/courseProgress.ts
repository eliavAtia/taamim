import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';

export interface CourseProgress {
  parts: Record<string, number>;
  lessons: string[];
}

export function readCourseProgress(userId: string): CourseProgress {
  const key = `taamim-progress-${encodeURIComponent(userId)}`;
  try {
    const raw = Platform.OS === 'web'
      ? globalThis.localStorage.getItem(key)
      : new File(Paths.document, `${key}.json`).textSync();
    if (raw) {
      const saved = JSON.parse(raw) as Partial<CourseProgress>;
      const parts = Object.fromEntries(Object.entries(saved.parts ?? {})
        .filter(([key, count]) => /^\d+-\d+$/.test(key) && Number.isInteger(count) && count > 0));
      const lessons = Array.isArray(saved.lessons)
        ? saved.lessons.filter((key) => typeof key === 'string' && /^\d+-\d+$/.test(key))
        : [];
      return { parts, lessons };
    }
  } catch {
    // A new account or unavailable storage starts with the server's progress.
  }
  return { parts: {}, lessons: [] };
}

export function writeCourseProgress(userId: string, progress: CourseProgress) {
  const key = `taamim-progress-${encodeURIComponent(userId)}`;
  try {
    const value = JSON.stringify(progress);
    if (Platform.OS === 'web') {
      globalThis.localStorage.setItem(key, value);
    } else {
      const file = new File(Paths.document, `${key}.json`);
      if (!file.exists) file.create();
      file.writeSync(value);
    }
  } catch (error) {
    console.warn('Unable to save course progress', error);
  }
}
