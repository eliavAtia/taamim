---
name: taamim-mobile-ux-polish
description: Cohesive React Native, Expo Web, and Hebrew RTL UI polish guidelines for all Taamim screens (Auth, Learning Path, Practice, Games, Profile).
---

# Taamim Mobile UX Polish Guidelines

This companion skill synthesizes `taamim-design-system`, responsive React Native / Expo Web craft, and Hebrew RTL ergonomics across every screen of Taamim.

## 1. Visual Surfaces & Tactile Depth
- **Warm Canvas & Elevated Cards:** Use warm off-white `#F8FAFC` for scrolling screen canvases and pure white `#FFFFFF` for elevated cards with subtle `#E6EEF5` borders and soft neutral shadows (`#0F172A` low opacity).
- **Duolingo-Style Tactile Depth:** Give primary CTAs and interactive cards solid lower-edge depth (`borderBottomWidth: 4` on buttons, `borderBottomWidth: 4–5` on selectable exercise cards).
- **Semantic Palette Discipline:**
  - Brand Sky: `#0EA5E9` primary, `#0369A1` deep sky (`borderBottomColor` and high-contrast ink), `#E0F2FE` selected tint, `#F0F9FF` pale accent wash.
  - Success (Excellent pass): `#047857` on `#D1FAE5` (`#10B981` border).
  - Guidance Pass (Good tier): `#0369A1` on `#E0F2FE` (`#0EA5E9` border).
  - Retry / Error: `#BE123C` on `#FFE4E6` (`#F43F5E` / `#FECDD3` border).
  - Never use legacy dark/amber-gold themes anywhere in entry, leaderboard, or secondary screens.

## 2. Responsive Desktop Web Frame
- On native (`iOS` / `Android`) and narrow viewports (`width < 540`), render full-bleed edge-to-edge.
- On wide desktop Web (`width >= 540`), center the app cleanly inside a rounded mobile frame (`maxWidth: 480`, `borderRadius: 24`, `#EDF3F8` outer canvas) so screens never stretch awkwardly across widescreen monitors.

## 3. Hebrew RTL, Typography & Web Input Polish
- Load `Fredoka_400Regular` / `Fredoka_500Medium` via `useLessonTypography` for Hebrew UI headings and controls; reserve `Ezra SIL` (`HebrewVerseText`) for pointed biblical Hebrew (`NFC` normalized).
- Right-align Hebrew headings, input labels, and helper copy (`textAlign: 'right'`, `writingDirection: 'rtl'`). Isolate mixed numbers/fractions cleanly.
- On Web inputs, disable harsh browser default focus outlines (`outlineStyle: 'none'`) and style explicit focus states (`borderColor: '#0EA5E9'`, `#FFFFFF` background).

## 4. Iconography & Touch Accessibility
- Prefer crisp 24×24 rounded-stroke SVG icons from `PathIcon` over raw emoji in navigation, buttons, and stats pills.
- Maintain `>= 48×48` logical point touch targets, readable `>= 4.5:1` contrast, `accessibilityRole`, `accessibilityLabel`, and stable `testID`s across all interactive controls.
