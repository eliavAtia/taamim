/* global jest */
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View, Text, TextInput, Image } = require('react-native');

  const createAnimBuilder = () => {
    const builder = {
      duration: () => builder,
      delay: () => builder,
      springify: () => builder,
      damping: () => builder,
      stiffness: () => builder,
      withInitialValues: () => builder,
      withCallback: () => builder,
    };
    return builder;
  };

  return {
    __esModule: true,
    default: {
      View,
      Text,
      TextInput,
      Image,
      createAnimatedComponent: (Component) =>
        React.forwardRef((props, ref) => React.createElement(Component, { ...props, ref })),
    },
    View,
    Text,
    TextInput,
    Image,
    createAnimatedComponent: (Component) =>
      React.forwardRef((props, ref) => React.createElement(Component, { ...props, ref })),
    useSharedValue: (initial) => React.useRef({ value: initial }).current,
    useAnimatedStyle: (updater) => updater(),
    useAnimatedProps: (updater) => (typeof updater === 'function' ? updater() : {}),
    useDerivedValue: (updater) => ({ value: updater() }),
    useAnimatedReaction: () => {},
    useReducedMotion: jest.fn(() => false),
    ReducedMotionConfig: ({ children }) => children ?? null,
    ReduceMotion: {
      System: 'system',
      Always: 'always',
      Never: 'never',
    },
    withSpring: (toValue, _config, cb) => {
      if (typeof cb === 'function') cb(true);
      return toValue;
    },
    withTiming: (toValue, _config, cb) => {
      if (typeof cb === 'function') cb(true);
      return toValue;
    },
    withSequence: (...values) => values[values.length - 1] ?? 0,
    withRepeat: (val) => val,
    withDelay: (_ms, val) => val,
    cancelAnimation: jest.fn(),
    runOnJS: (fn) => fn,
    Easing: {
      linear: (v) => v,
      ease: (v) => v,
      inOut: (fn) => fn,
      out: (fn) => fn,
      cubic: (v) => v,
    },
    FadeIn: createAnimBuilder(),
    FadeInDown: createAnimBuilder(),
    FadeOut: createAnimBuilder(),
    SlideInRight: createAnimBuilder(),
    SlideInLeft: createAnimBuilder(),
  };
});

jest.mock('expo-haptics', () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  performAndroidHapticsAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
    Soft: 'soft',
    Rigid: 'rigid',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  AndroidHaptics: {
    Confirm: 'confirm',
    Reject: 'reject',
    Virtual_Key: 'virtual_key',
    Clock_Tick: 'clock_tick',
    Context_Click: 'context_click',
  },
}));

