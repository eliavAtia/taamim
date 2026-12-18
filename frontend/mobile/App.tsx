/**
 * נקודת הכניסה הראשית לאפליקציית "טעמים" (App Root).
 * מאתחלת את כיווניות השפה (RTL לעברית), עוטפת את המערכת ב-ErrorBoundary לתפיסת קריסות,
 * ומנהלת את הניתוב הראשי בין מסך התחברות (LoginScreen) למסך הבית הראשי (MainTabNavigator).
 */
import React from 'react';
import {
  I18nManager,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { LoginScreen } from './src/screens/LoginScreen';
import { MainTabNavigator } from './src/navigation/MainTabNavigator';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { ReducedMotionConfig, ReduceMotion } from 'react-native-reanimated';
import { theme } from './src/theme';

// אכיפת פריסת מימין-לשמאל (RTL) עבור השפה העברית בצורה בטוחה
try {
  if (!I18nManager.isRTL) {
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(true);
  }
} catch {
  // התעלמות בטוחה במידה וההגדרה כבר הוחלה
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * רכיב ErrorBoundary:
 * מונע קריסה מוחלטת של האפליקציה במקרה של שגיאת JavaScript לא צפויה,
 * ומציג במקום זאת מסך שגיאה מסודר עם אפשרות לנסות שוב.
 */
class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  // עדכון ה-state כאשר נזרקת שגיאה באחד הרכיבים הפנימיים
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  // רישום פרטי השגיאה לקונסול לצורכי דיבוג
  componentDidCatch(error: Error, errorInfo: any) {
    console.error('App Crash Caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.errorContainer}>
          <Text style={styles.errorTitle}>התרחשה שגיאה בטעינת האפליקציה</Text>
          <Text style={styles.errorMessage}>{this.state.error?.message || 'שגיאה לא ידועה'}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => this.setState({ hasError: false, error: null })}
          >
            <Text style={styles.retryText}>נסה שוב</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

/**
 * רכיב ניתוב מותנה (Conditional Navigation Root):
 * בודק אם המשתמש מחובר (user קיים).
 * אם כן - מציג את תפריט הטאבים הראשי (MainTabNavigator).
 * אם לא - מציג את מסך ההתחברות (LoginScreen).
 */
function NavigationRoot() {
  const { user } = useAuth();
  return user ? <MainTabNavigator /> : <LoginScreen />;
}

/**
 * הפונקציה הראשית של האפליקציה:
 * עוטפת את ההיררכיה ב-ErrorBoundary, מפעילה סרגל סטטוס (StatusBar),
 * ומספקת את הקונטקסט של ניהול המשתמש (AuthProvider).
 */
export default function App() {
  const { width } = useWindowDimensions();
  const isWideWebFrame = Platform.OS === 'web' && width >= 540;

  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.lang = 'he';
    document.body.style.backgroundColor = theme.colors.canvasOuter;
    const styleId = 'taamim-web-polish-styles';
    if (!document.getElementById(styleId)) {
      const styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.textContent = [
        '::selection { background-color: #BAE6FD; color: #0F172A; }',
        'input, textarea { caret-color: #0EA5E9; }',
        '::-webkit-scrollbar { width: 6px; height: 6px; }',
        '::-webkit-scrollbar-thumb { background: #CBD5E1; border-radius: 9999px; }',
      ].join('\n');
      document.head.appendChild(styleEl);
    }
  }, []);

  return (
    <ErrorBoundary>
      <ReducedMotionConfig mode={ReduceMotion.System} />
      <View style={[styles.outerCanvas, isWideWebFrame && styles.outerCanvasFramed]}>
        <SafeAreaProvider
          initialMetrics={initialWindowMetrics}
          style={[styles.appRoot, isWideWebFrame && styles.webMobileFrame]}
        >
          <StatusBar barStyle="dark-content" />
          <AuthProvider>
            <NavigationRoot />
          </AuthProvider>
        </SafeAreaProvider>
      </View>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  outerCanvas: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  outerCanvasFramed: {
    backgroundColor: theme.colors.canvasOuter,
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  appRoot: {
    flex: 1,
    width: '100%',
    backgroundColor: theme.colors.background,
  },
  webMobileFrame: {
    maxWidth: 480,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: '#DCE7F2',
    ...theme.shadows.lg,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: '#0F172A',
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#EF4444',
    marginBottom: 12,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 14,
    color: '#E2E8F0',
    textAlign: 'center',
    marginBottom: 24,
  },
  retryButton: {
    backgroundColor: '#3B82F6',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
});
