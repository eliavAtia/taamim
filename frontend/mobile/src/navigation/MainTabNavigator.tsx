import React, { useRef, useState } from 'react';
import { Text, View, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { PathIcon, PathIconName } from '../components/PathIcon';
import { HomeScreen } from '../screens/HomeScreen';
import { ReviewScreen } from '../screens/ReviewScreen';
import { ProfileScreen } from '../screens/ProfileScreen';

type TabKey = 'home' | 'review' | 'profile';

const TABS: { key: TabKey; label: string; icon: PathIconName }[] = [
  { key: 'home', label: 'מסלול', icon: 'route' },
  { key: 'review', label: 'חזרה', icon: 'review' },
  { key: 'profile', label: 'פרופיל', icon: 'profile' },
];

/**
 * Lightweight bottom tab navigator (no extra native navigation or SafeAreaContext dependency required).
 */
export const MainTabNavigator: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const { heading, body } = useLessonTypography();
  const { bottom } = useSafeAreaInsets();
  const [showStats, setShowStats] = useState(false);
  const [tabBarVisible, setTabBarVisible] = useState(true);
  const scrollPosition = useRef<{ offset?: number }>({});

  return (
    <View style={theme.presets.backgrounds.mainScreen}>
      <View style={{ flex: 1 }}>
        {activeTab === 'home' && <HomeScreen scrollPosition={scrollPosition.current}
          onLessonVisibilityChange={(active) => setTabBarVisible(!active)}
          onStats={() => { setShowStats(true); setActiveTab('profile'); }} />}
        {activeTab === 'review' && <ReviewScreen onMap={() => setActiveTab('home')}
          onLessonVisibilityChange={(active) => setTabBarVisible(!active)} />}
        {activeTab === 'profile' && <ProfileScreen initialPage={showStats ? 'stats' : 'profile'} />}
      </View>

      {tabBarVisible && <View style={[theme.presets.tabBar.container, {
        ...theme.layoutDirection.ltr, flexDirection: 'row-reverse',
        borderTopWidth: 1, borderTopColor: theme.colors.borderSubtle,
        paddingBottom: Math.max(theme.spacing.sm + 2, bottom),
      }]}>
        {TABS.map((tab) => {
          const isActive = tab.key === activeTab;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[
                theme.presets.tabBar.item,
                { minHeight: 48, borderRadius: theme.borderRadius.md },
                isActive && theme.presets.tabBar.itemActive,
              ]}
              onPress={() => { setShowStats(false); setActiveTab(tab.key); }}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
            >
              <PathIcon name={tab.icon} color={isActive ? theme.colors.primaryDark : theme.colors.textSecondary} />
              <Text style={[
                theme.presets.tabBar.label,
                body,
                isActive && heading,
                { color: isActive ? theme.colors.primaryDark : theme.colors.textSecondary },
              ]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>}
    </View>
  );
};
