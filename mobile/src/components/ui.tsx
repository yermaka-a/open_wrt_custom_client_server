import React, { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { radius, type ThemeColors } from '../theme/tokens';

export type IoniconName = keyof typeof Ionicons.glyphMap;
export type Tone = 'accent' | 'blue' | 'amber' | 'violet' | 'red' | 'muted';

export function toneColors(colors: ThemeColors, tone: Tone): { fg: string; bg: string } {
  switch (tone) {
    case 'blue':
      return { fg: colors.blue, bg: colors.blueSoft };
    case 'amber':
      return { fg: colors.amber, bg: colors.amberSoft };
    case 'violet':
      return { fg: colors.violet, bg: colors.violetSoft };
    case 'red':
      return { fg: colors.red, bg: colors.redSoft };
    case 'muted':
      return { fg: colors.muted, bg: colors.surface2 };
    default:
      return { fg: colors.accent, bg: colors.accentSoft };
  }
}

export function Card({
  colors,
  children,
  style,
}: {
  colors: ThemeColors;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          shadowColor: colors.shadow,
          shadowOpacity: colors.cardShadowOpacity,
          elevation: colors.elevation,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function LivePill({
  colors,
  label,
  tone = 'accent',
}: {
  colors: ThemeColors;
  label: string;
  tone?: Tone;
}) {
  const palette = toneColors(colors, tone);
  return (
    <View style={[styles.pill, { backgroundColor: palette.bg, borderColor: palette.fg + '33' }]}>
      <View style={[styles.pillDot, { backgroundColor: palette.fg }]} />
      <Text style={[styles.pillText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

export function IconBox({
  colors,
  name,
  tone = 'accent',
  size = 30,
}: {
  colors: ThemeColors;
  name: IoniconName;
  tone?: Tone;
  size?: number;
}) {
  const palette = toneColors(colors, tone);
  return (
    <View
      style={[
        styles.iconBox,
        { width: size, height: size, borderRadius: Math.round(size * 0.32), backgroundColor: palette.bg },
      ]}
    >
      <Ionicons name={name} size={Math.round(size * 0.54)} color={palette.fg} />
    </View>
  );
}

export function SectionHeader({
  colors,
  title,
  actionLabel,
  onAction,
  meta,
}: {
  colors: ThemeColors;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  meta?: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} style={styles.sectionAction}>
          <Text style={[styles.sectionActionText, { color: colors.accent }]}>{actionLabel}</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.accent} />
        </Pressable>
      ) : meta ? (
        <Text style={[styles.sectionMeta, { color: colors.muted }]}>{meta}</Text>
      ) : null}
    </View>
  );
}

export function Bar({
  colors,
  value,
  tone = 'accent',
  style,
}: {
  colors: ThemeColors;
  value: number;
  tone?: Exclude<Tone, 'muted'>;
  style?: StyleProp<ViewStyle>;
}) {
  const percentage = Math.min(100, Math.max(0, value));
  return (
    <View style={[styles.barTrack, { backgroundColor: colors.track }, style]}>
      <View style={[styles.barFill, { width: `${percentage}%`, backgroundColor: toneColors(colors, tone).fg }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 22,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 5,
    gap: 5,
  },
  pillDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  pillText: {
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 13,
  },
  iconBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 21,
    marginBottom: 9,
    paddingHorizontal: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  sectionActionText: {
    fontSize: 11,
    fontWeight: '600',
  },
  sectionMeta: {
    fontSize: 10.5,
  },
  barTrack: {
    height: 4,
    borderRadius: 99,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 99,
  },
});
