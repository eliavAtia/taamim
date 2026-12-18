/**
 * מסך כניסה והרשמה (Login & Registration Screen).
 * תומך בהתחברות רגילה, הרשמה לחשבון חדש וכניסת דמו מהירה,
 * בשפה הוויזואלית האחידה של "טעמים" (תכלת שמיים, קלפים לבנים מוגבהים ופריסת RTL מלאה).
 */
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { PathIcon } from '../components/PathIcon';
import { TactileButton } from '../components/ui/TactileButton';
import { createGentleShakeSequence, TRANSITION_MS } from '../constants/motion';
import { getTropeAssets } from '../constants/tropeAssets';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { hapticError, hapticSelect } from '../utils/haptics';

type FocusedField = 'displayName' | 'email' | 'password' | null;

const WEB_INPUT_NO_OUTLINE =
  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : undefined;

export const LoginScreen: React.FC = () => {
  const { login, register, loginAsDemo, isLoading } = useAuth();
  const { heading, body } = useLessonTypography();
  const reducedMotion = useReducedMotion();
  const shakeX = useSharedValue(0);
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [email, setEmail] = useState('david@taamim.app');
  const [password, setPassword] = useState('123456');
  const [displayName, setDisplayName] = useState('');
  const [focusedField, setFocusedField] = useState<FocusedField>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const emblemSymbol = getTropeAssets('אתנח')?.symbol;

  const formShakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const triggerErrorFeedback = (message: string) => {
    setErrorMessage(message);
    hapticError();
    shakeX.value = createGentleShakeSequence(reducedMotion);
  };

  const handleSubmit = async () => {
    setErrorMessage(null);
    if (!email.trim() || !password) {
      triggerErrorFeedback('נא למלא את כל השדות');
      return;
    }

    if (isRegisterMode && !displayName.trim()) {
      triggerErrorFeedback('נא להזין שם מלא');
      return;
    }

    const result = isRegisterMode
      ? await register(email.trim(), password, displayName.trim())
      : await login(email.trim(), password);

    if (!result.success) {
      triggerErrorFeedback(result.error || 'הפעולה נכשלה, נא לנסות שוב');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.centeredColumn}>
            {/* Brand Header */}
            <View style={styles.brandContainer}>
              <View style={styles.emblemBadge} accessible={false}>
                {emblemSymbol ? (
                  <Image
                    source={emblemSymbol}
                    style={styles.emblemSymbolImage}
                    resizeMode="contain"
                  />
                ) : (
                  <PathIcon name="musicNote" color={theme.colors.primaryDark} size={32} />
                )}
              </View>
              <Text accessibilityRole="header" style={[styles.brandTitle, heading]}>
                טְעָמִים
              </Text>
              <Text style={[styles.brandSubtitle, body]}>
                לימוד טעמי המקרא במסורת יהדות מרוקו
              </Text>
              <View style={styles.traditionPill}>
                <PathIcon name="sparkles" color={theme.colors.primaryDark} size={14} />
                <Text style={[styles.traditionPillText, body]}>
                  מסורת קזבלנקה, פאס, מקנס ומרקש
                </Text>
              </View>
            </View>

            {/* Elevated Auth Form Card */}
            <Animated.View
              entering={reducedMotion ? undefined : FadeInDown.duration(TRANSITION_MS)}
              style={[styles.formCard, formShakeStyle]}
            >
              {/* RTL Segmented Mode Toggle */}
              <View style={styles.modeToggleContainer} accessibilityRole="tablist">
                <TouchableOpacity
                  style={[styles.toggleTab, !isRegisterMode && styles.activeToggleTab]}
                  onPress={() => {
                    hapticSelect();
                    setIsRegisterMode(false);
                    setErrorMessage(null);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: !isRegisterMode }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.toggleTabText,
                      body,
                      !isRegisterMode && [styles.activeToggleTabText, heading],
                    ]}
                  >
                    התחברות
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.toggleTab, isRegisterMode && styles.activeToggleTab]}
                  onPress={() => {
                    hapticSelect();
                    setIsRegisterMode(true);
                    setErrorMessage(null);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isRegisterMode }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.toggleTabText,
                      body,
                      isRegisterMode && [styles.activeToggleTabText, heading],
                    ]}
                  >
                    הרשמה
                  </Text>
                </TouchableOpacity>
              </View>

              {errorMessage && (
                <View
                  testID="login-error-banner"
                  accessibilityLiveRegion="polite"
                  style={styles.errorBanner}
                >
                  <Text style={[styles.errorText, body]}>{errorMessage}</Text>
                </View>
              )}

              {isRegisterMode && (
                <View style={styles.inputGroup}>
                  <Text style={[styles.inputLabel, heading]}>שם מלא</Text>
                  <TextInput
                    testID="login-display-name-input"
                    style={[
                      styles.input,
                      body,
                      WEB_INPUT_NO_OUTLINE,
                      focusedField === 'displayName' && styles.inputFocused,
                    ]}
                    placeholder="לדוגמה: יוסף כהן"
                    placeholderTextColor={theme.colors.placeholderText}
                    value={displayName}
                    onChangeText={setDisplayName}
                    onFocus={() => setFocusedField('displayName')}
                    onBlur={() => setFocusedField(null)}
                    textAlign="right"
                    autoCapitalize="words"
                    accessibilityLabel="שם מלא"
                  />
                </View>
              )}

              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, heading]}>כתובת אימייל</Text>
                <TextInput
                  testID="login-email-input"
                  style={[
                    styles.input,
                    body,
                    WEB_INPUT_NO_OUTLINE,
                    focusedField === 'email' && styles.inputFocused,
                  ]}
                  placeholder="name@example.com"
                  placeholderTextColor={theme.colors.placeholderText}
                  value={email}
                  onChangeText={setEmail}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField(null)}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textAlign="right"
                  accessibilityLabel="כתובת אימייל"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, heading]}>סיסמה</Text>
                <TextInput
                  testID="login-password-input"
                  style={[
                    styles.input,
                    body,
                    WEB_INPUT_NO_OUTLINE,
                    focusedField === 'password' && styles.inputFocused,
                  ]}
                  placeholder="••••••••"
                  placeholderTextColor={theme.colors.placeholderText}
                  value={password}
                  onChangeText={setPassword}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField(null)}
                  secureTextEntry
                  textAlign="right"
                  accessibilityLabel="סיסמה"
                />
              </View>

              <TactileButton
                testID="login-submit-button"
                variant="primary"
                onPress={handleSubmit}
                disabled={isLoading}
                accessibilityLabel={isRegisterMode ? 'צור חשבון והתחל ללמוד' : 'כניסה למערכת'}
                contentStyle={styles.submitButton}
              >
                {isLoading ? (
                  <ActivityIndicator color={theme.colors.textOnPrimary} size="small" />
                ) : (
                  <Text style={[styles.submitButtonText, heading]}>
                    {isRegisterMode ? 'צור חשבון והתחל ללמוד' : 'כניסה למערכת'}
                  </Text>
                )}
              </TactileButton>

              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={[styles.dividerLabel, body]}>או</Text>
                <View style={styles.dividerLine} />
              </View>

              <TactileButton
                testID="login-demo-button"
                variant="secondary"
                onPress={loginAsDemo}
                accessibilityLabel="כניסה מיידית לבדיקה (דמו)"
                contentStyle={styles.demoButton}
              >
                <PathIcon name="bolt" color={theme.colors.primaryDark} size={18} />
                <Text style={[styles.demoButtonText, heading]}>כניסה מיידית לבדיקה (דמו)</Text>
              </TactileButton>
            </Animated.View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const fontRegular = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md + 4,
    paddingVertical: theme.spacing.lg,
  },
  centeredColumn: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    gap: theme.spacing.lg,
  },
  brandContainer: {
    alignItems: 'center',
    gap: theme.spacing.xs + 2,
  },
  emblemBadge: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.xs,
    ...theme.shadows.sm,
  },
  emblemSymbolImage: {
    width: 44,
    height: 44,
  },
  brandTitle: {
    fontFamily: fontRegular,
    fontSize: 34,
    color: theme.colors.primaryDark,
    fontWeight: '700',
    textAlign: 'center',
  },
  brandSubtitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textPrimary,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  traditionPill: {
    marginTop: theme.spacing.xs,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.xs + 2,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    borderRadius: theme.borderRadius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs + 2,
  },
  traditionPillText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.primaryDark,
    writingDirection: 'rtl',
  },
  formCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.borderSubtle,
    borderRadius: 24,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    ...theme.shadows.md,
  },
  modeToggleContainer: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row-reverse',
    backgroundColor: theme.colors.primaryLight,
    borderRadius: theme.borderRadius.md + 2,
    padding: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
  },
  toggleTab: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.borderRadius.md - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeToggleTab: {
    backgroundColor: theme.colors.surface,
    ...theme.shadows.sm,
  },
  toggleTabText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.textSecondary,
  },
  activeToggleTabText: {
    color: theme.colors.primaryDark,
    fontWeight: '600',
  },
  errorBanner: {
    backgroundColor: theme.colors.errorLight,
    borderColor: theme.colors.errorSoft,
    borderWidth: 1.5,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm + 2,
  },
  errorText: {
    color: theme.colors.errorDark,
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  inputGroup: {
    gap: theme.spacing.xs + 2,
  },
  inputLabel: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.textPrimary,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  input: {
    minHeight: 52,
    backgroundColor: theme.colors.inputBackground,
    borderWidth: 1.5,
    borderColor: theme.colors.inputBorder,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm + 2,
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.inputText,
    writingDirection: 'rtl',
  },
  inputFocused: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.primary,
    borderWidth: 2,
  },
  submitButton: {
    minHeight: 52,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.md + 2,
    borderBottomWidth: 4,
    borderBottomColor: theme.colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.xs,
    paddingHorizontal: theme.spacing.lg,
  },
  submitButtonDisabled: {
    opacity: 0.65,
  },
  submitButtonText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
  dividerRow: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginVertical: theme.spacing.xs,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: theme.colors.borderSubtle,
  },
  dividerLabel: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.textSecondary,
  },
  demoButton: {
    minHeight: 48,
    backgroundColor: theme.colors.backgroundSecondary,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    borderColor: theme.colors.primarySoft,
    borderBottomColor: '#7DD3FC',
    borderRadius: theme.borderRadius.md + 2,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
  },
  demoButtonText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    fontWeight: '600',
    color: theme.colors.primaryDark,
  },
});
