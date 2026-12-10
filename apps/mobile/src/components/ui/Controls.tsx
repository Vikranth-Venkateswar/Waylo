import React, { forwardRef, useState } from 'react';
import { ScrollView, Switch, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { SIMULATED_LABEL } from '../../constants/brand';
import { useTheme, type ThemeColors } from '../../theme';
import type { Visibility } from '../../types/models';
import { visibilityLabels } from '../../utils/format';
import { PressableScale } from './Buttons';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/* ───────── Chip ───────── */

interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  /** Custom leading node (e.g. an ActivityIcon). */
  leading?: React.ReactNode;
  color?: string;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}

export function Chip({ label, selected, onPress, icon, leading, color, size = 'md', style }: ChipProps) {
  const t = useTheme();
  const bg = selected ? (color ?? t.colors.primary) : t.colors.surfaceAlt;
  const fg = selected ? (color ? '#FFFFFF' : t.colors.onPrimary) : t.colors.text;
  const h = size === 'sm' ? 30 : 38;
  const content = (
    <>
      {leading}
      {icon ? <Icon name={icon} size={size === 'sm' ? 13 : 15} color={fg} /> : null}
      <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: size === 'sm' ? 12 : 13.5, color: fg }}>{label}</Text>
    </>
  );
  const s: StyleProp<ViewStyle> = [
    { height: h, paddingHorizontal: size === 'sm' ? 11 : 14, borderRadius: h / 2, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', gap: 6 },
    style,
  ];
  if (!onPress) return <View style={s}>{content}</View>;
  return (
    <PressableScale onPress={onPress} haptic accessibilityState={{ selected: !!selected }} style={s}>
      {content}
    </PressableScale>
  );
}

/** Horizontally scrolling row of chips with screen-edge padding. */
export function ChipRow({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[{ flexGrow: 0 }, style]}
      contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 8 }}
    >
      {children}
    </ScrollView>
  );
}

/* ───────── Badges ───────── */

type Tone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

const toneColors = (c: ThemeColors, tone: Tone) =>
  ({
    neutral: { bg: c.surfaceAlt, fg: c.textSecondary },
    accent: { bg: c.accentSoft, fg: c.accent },
    info: { bg: c.infoSoft, fg: c.info },
    success: { bg: c.successSoft, fg: c.success },
    warning: { bg: c.warningSoft, fg: c.warning },
    danger: { bg: c.dangerSoft, fg: c.danger },
  })[tone];

export function Badge({ label, tone = 'neutral', icon, style }: { label: string; tone?: Tone; icon?: IconName; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const k = toneColors(t.colors, tone);
  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: k.bg, alignSelf: 'flex-start' },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={11} color={k.fg} /> : null}
      <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 10.5, letterSpacing: 0.4, color: k.fg, textTransform: 'uppercase' }}>{label}</Text>
    </View>
  );
}

/** Marks any surface whose GPS / participant data comes from the local simulator. */
export function SimulatedBadge({ label = SIMULATED_LABEL, style }: { label?: string; style?: StyleProp<ViewStyle> }) {
  return <Badge label={label} tone="warning" icon="flask-outline" style={style} />;
}

export const VISIBILITY_ICONS: Record<Visibility, IconName> = {
  public: 'earth',
  followers: 'people',
  private: 'lock-closed',
};

/** Shows whether a piece of activity information is public, followers-only or private. */
export function VisibilityPill({ visibility, onPress, style }: { visibility: Visibility; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const tone: Tone = visibility === 'public' ? 'success' : visibility === 'followers' ? 'info' : 'neutral';
  const k = toneColors(t.colors, tone);
  const body = (
    <>
      <Icon name={VISIBILITY_ICONS[visibility]} size={12} color={k.fg} />
      <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11.5, color: k.fg }}>{visibilityLabels[visibility]}</Text>
      {onPress ? <Icon name="chevron-down" size={11} color={k.fg} /> : null}
    </>
  );
  const s: StyleProp<ViewStyle> = [
    { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: 13, backgroundColor: k.bg, alignSelf: 'flex-start' },
    style,
  ];
  return onPress ? (
    <PressableScale onPress={onPress} hitSlop={8} accessibilityLabel={`Visibility: ${visibilityLabels[visibility]}. Tap to change.`} style={s}>
      {body}
    </PressableScale>
  ) : (
    <View style={s}>{body}</View>
  );
}

/** Inline note: demo disclaimers, privacy hints, warnings. */
export function Banner({
  text,
  title,
  tone = 'info',
  icon,
  style,
  action,
  onAction,
}: {
  text: string;
  title?: string;
  tone?: Tone;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  action?: string;
  onAction?: () => void;
}) {
  const t = useTheme();
  const k = toneColors(t.colors, tone);
  const defaultIcon: IconName = tone === 'danger' || tone === 'warning' ? 'alert-circle-outline' : 'information-circle-outline';
  return (
    <View style={[{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: t.radius.md, backgroundColor: k.bg }, style]}>
      <Icon name={icon ?? defaultIcon} size={18} color={k.fg} />
      <View style={{ flex: 1 }}>
        {title ? (
          <Text variant="label" style={{ color: k.fg, marginBottom: 2 }}>
            {title}
          </Text>
        ) : null}
        <Text variant="bodySm" color="textSecondary">
          {text}
        </Text>
        {action && onAction ? (
          <PressableScale onPress={onAction} hitSlop={8} style={{ marginTop: 8 }}>
            <Text variant="label" style={{ color: k.fg }}>
              {action}
            </Text>
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

/* ───────── Inputs ───────── */

export interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  hint?: string;
  icon?: IconName;
  right?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
}

export const Input = forwardRef<React.ComponentRef<typeof TextInput>, InputProps>(function Input(
  { label, error, hint, icon, right, containerStyle, style, multiline, onFocus, onBlur, ...rest },
  ref,
) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={containerStyle}>
      {label ? (
        <Text variant="label" color="textSecondary" style={{ marginBottom: 6 }}>
          {label}
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          gap: 10,
          minHeight: 50,
          paddingHorizontal: 14,
          paddingVertical: multiline ? 12 : 0,
          borderRadius: t.radius.md,
          backgroundColor: t.colors.surfaceAlt,
          borderWidth: 1.5,
          borderColor: error ? t.colors.danger : focused ? t.colors.accent : 'transparent',
        }}
      >
        {icon ? <Icon name={icon} size={18} color="textMuted" /> : null}
        <TextInput
          ref={ref}
          placeholderTextColor={t.colors.textMuted}
          selectionColor={t.colors.accent}
          multiline={multiline}
          {...rest}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            { flex: 1, color: t.colors.text, fontFamily: t.fonts.body, fontSize: 15, paddingVertical: 0, minHeight: multiline ? 84 : undefined, textAlignVertical: multiline ? 'top' : 'center' },
            style,
          ]}
        />
        {right}
      </View>
      {error ? (
        <Text variant="caption" color="danger" style={{ marginTop: 5 }}>
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" color="textMuted" style={{ marginTop: 5 }}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
});

export function SearchBar({
  value,
  onChangeText,
  placeholder = 'Search',
  onSubmit,
  autoFocus,
  onPress,
  style,
}: {
  value?: string;
  onChangeText?: (v: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  autoFocus?: boolean;
  /** Render as a button that opens a search screen instead of an editable field. */
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const box: ViewStyle = {
    height: 44,
    borderRadius: 22,
    backgroundColor: t.colors.surfaceAlt,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 8,
  };
  if (onPress) {
    return (
      <PressableScale onPress={onPress} accessibilityLabel={placeholder} style={[box, style]}>
        <Icon name="search" size={18} color="textMuted" />
        <Text color="textMuted">{placeholder}</Text>
      </PressableScale>
    );
  }
  return (
    <View style={[box, style]}>
      <Icon name="search" size={18} color="textMuted" />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.colors.textMuted}
        selectionColor={t.colors.accent}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        style={{ flex: 1, color: t.colors.text, fontFamily: t.fonts.body, fontSize: 15, paddingVertical: 0 }}
      />
      {value ? (
        <PressableScale onPress={() => onChangeText?.('')} hitSlop={10} accessibilityLabel="Clear search">
          <Icon name="close-circle" size={18} color="textMuted" />
        </PressableScale>
      ) : null}
    </View>
  );
}

/* ───────── Segmented control ───────── */

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string; icon?: IconName }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', backgroundColor: t.colors.surfaceAlt, borderRadius: t.radius.md, padding: 4 }, style]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <PressableScale
            key={o.value}
            onPress={() => onChange(o.value)}
            haptic
            accessibilityState={{ selected: active }}
            style={{
              flex: 1,
              height: 36,
              borderRadius: t.radius.sm,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
              backgroundColor: active ? t.colors.elevated : 'transparent',
              borderWidth: active && !t.dark ? 1 : 0,
              borderColor: t.colors.border,
            }}
          >
            {o.icon ? <Icon name={o.icon} size={15} color={active ? 'text' : 'textMuted'} /> : null}
            <Text variant="label" color={active ? 'text' : 'textMuted'} numberOfLines={1}>
              {o.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** Underlined tab strip (profile sections, search result types). */
export function Tabs<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label?: string; icon?: IconName; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: t.colors.border }, style]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <PressableScale
            key={o.value}
            onPress={() => onChange(o.value)}
            scaleTo={1}
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.label ?? o.value}
            style={{ flex: 1, height: 46, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}
          >
            {o.icon ? <Icon name={o.icon} size={20} color={active ? 'text' : 'textMuted'} /> : null}
            {o.label ? (
              <Text variant="label" color={active ? 'text' : 'textMuted'}>
                {o.label}
                {o.count !== undefined ? ` ${o.count}` : ''}
              </Text>
            ) : null}
            {active ? (
              <View style={{ position: 'absolute', bottom: -1, left: '18%', right: '18%', height: 2.5, borderRadius: 2, backgroundColor: t.colors.accent }} />
            ) : null}
          </PressableScale>
        );
      })}
    </View>
  );
}

/* ───────── List rows ───────── */

interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  iconColor?: keyof ThemeColors | (string & {});
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** Text shown before the chevron. */
  value?: string;
  onPress?: () => void;
  chevron?: boolean;
  danger?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function ListRow({ title, subtitle, icon, iconColor, left, right, value, onPress, chevron, danger, style }: ListRowProps) {
  const t = useTheme();
  const showChevron = chevron ?? (!!onPress && !right);
  const body = (
    <>
      {left ??
        (icon ? (
          <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: danger ? t.colors.dangerSoft : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} size={18} color={danger ? 'danger' : (iconColor ?? 'text')} />
          </View>
        ) : null)}
      <View style={{ flex: 1 }}>
        <Text variant="bodyMedium" color={danger ? 'danger' : 'text'} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" color="textSecondary" numberOfLines={2} style={{ marginTop: 1 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text variant="bodySm" color="textMuted" numberOfLines={1} style={{ maxWidth: 130 }}>
          {value}
        </Text>
      ) : null}
      {right}
      {showChevron ? <Icon name="chevron-forward" size={16} color="textMuted" /> : null}
    </>
  );
  const s: StyleProp<ViewStyle> = [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: t.spacing.lg, minHeight: 56 }, style];
  return onPress ? (
    <PressableScale onPress={onPress} scaleTo={0.99} style={s}>
      {body}
    </PressableScale>
  ) : (
    <View style={s}>{body}</View>
  );
}

export function SwitchRow({
  title,
  subtitle,
  icon,
  value,
  onValueChange,
  disabled,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <ListRow
      title={title}
      subtitle={subtitle}
      icon={icon}
      chevron={false}
      right={
        <Switch
          value={value}
          onValueChange={onValueChange}
          disabled={disabled}
          trackColor={{ false: t.colors.borderStrong, true: t.dark ? t.colors.primary : t.colors.accent }}
          thumbColor={t.dark && value ? t.colors.onPrimary : '#FFFFFF'}
          ios_backgroundColor={t.colors.borderStrong}
          accessibilityLabel={title}
        />
      }
    />
  );
}

/** Radio-style selectable row. */
export function OptionRow({
  title,
  subtitle,
  icon,
  selected,
  onPress,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  selected: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <ListRow
      title={title}
      subtitle={subtitle}
      icon={icon}
      onPress={onPress}
      chevron={false}
      right={
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            borderWidth: 2,
            borderColor: selected ? t.colors.accent : t.colors.borderStrong,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {selected ? <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: t.colors.accent }} /> : null}
        </View>
      }
    />
  );
}

/* ───────── Stats ───────── */

export function StatTile({
  label,
  value,
  unit,
  icon,
  size = 'md',
  align = 'left',
  style,
  color,
}: {
  label: string;
  value: string;
  unit?: string;
  icon?: IconName;
  size?: 'sm' | 'md' | 'lg';
  align?: 'left' | 'center';
  style?: StyleProp<ViewStyle>;
  color?: keyof ThemeColors | (string & {});
}) {
  const variant = size === 'lg' ? 'statLg' : size === 'sm' ? 'statSm' : 'stat';
  return (
    <View style={[{ alignItems: align === 'center' ? 'center' : 'flex-start' }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }}>
        {icon ? <Icon name={icon} size={12} color="textMuted" /> : null}
        <Text variant="micro" color="textMuted" numberOfLines={1}>
          {label}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
        <Text variant={variant} tabular color={color ?? 'text'} numberOfLines={1}>
          {value}
        </Text>
        {unit ? (
          <Text variant="caption" color="textSecondary">
            {unit}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Grid of stat tiles with hairline separators. */
export function StatGrid({
  items,
  columns = 3,
  style,
}: {
  items: { label: string; value: string; unit?: string; icon?: IconName }[];
  columns?: 2 | 3;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.spacing.lg }, style]}>
      {items.map((it) => (
        <View key={it.label} style={{ width: `${100 / columns}%`, paddingRight: 8 }}>
          <StatTile {...it} />
        </View>
      ))}
    </View>
  );
}

export function ProgressBar({ progress, color, height = 6, style }: { progress: number; color?: string; height?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ height, borderRadius: height / 2, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }, style]}>
      <View style={{ width: `${Math.max(0, Math.min(1, progress)) * 100}%`, height, borderRadius: height / 2, backgroundColor: color ?? t.colors.accent }} />
    </View>
  );
}
