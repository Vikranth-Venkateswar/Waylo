import React from 'react';
import { View } from 'react-native';
import { Card, Icon, PressableScale, Text, tapFeedback } from '../../components';
import { BRAND } from '../../constants/brand';
import { useSettingsStore, type ThemeMode } from '../../stores/settingsStore';
import { darkColors, lightColors, palette, useTheme, type ThemeColors } from '../../theme';
import { SettingsPage } from './SettingsPage';

/** Tiny mock of the home feed drawn in a given colour set. */
function MiniUi({ c }: { c: ThemeColors }) {
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, padding: 7, gap: 5 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: c.primary }} />
        <View style={{ width: 26, height: 5, borderRadius: 3, backgroundColor: c.text }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: c.accent, backgroundColor: c.surfaceAlt }} />
        ))}
      </View>
      <View style={{ flex: 1, borderRadius: 6, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, padding: 5, gap: 4 }}>
        <View style={{ flex: 1, borderRadius: 4, backgroundColor: c.surfaceAlt }} />
        <View style={{ width: '70%', height: 4, borderRadius: 2, backgroundColor: c.textSecondary }} />
        <View style={{ width: '45%', height: 4, borderRadius: 2, backgroundColor: c.textMuted }} />
      </View>
      <View style={{ height: 12, borderRadius: 6, backgroundColor: c.primary }} />
    </View>
  );
}

function Preview({ mode }: { mode: ThemeMode }) {
  if (mode !== 'system') return <MiniUi c={mode === 'dark' ? darkColors : lightColors} />;
  return (
    <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <View style={{ width: '200%', height: '100%' }}>
          <MiniUi c={lightColors} />
        </View>
      </View>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <View style={{ width: '200%', height: '100%', marginLeft: '-100%' }}>
          <MiniUi c={darkColors} />
        </View>
      </View>
    </View>
  );
}

const OPTIONS: { mode: ThemeMode; label: string; hint: string }[] = [
  { mode: 'system', label: 'System', hint: 'Follows your phone' },
  { mode: 'light', label: 'Light', hint: 'Bright, daytime' },
  { mode: 'dark', label: 'Dark', hint: 'Easy at night' },
];

export function AppearanceScreen() {
  const t = useTheme();
  const mode = useSettingsStore((s) => s.themeMode);
  const setMode = useSettingsStore((s) => s.setThemeMode);

  return (
    <SettingsPage title="Appearance">
      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          Theme
        </Text>
        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          {OPTIONS.map((o) => {
            const active = mode === o.mode;
            return (
              <PressableScale
                key={o.mode}
                onPress={() => {
                  tapFeedback();
                  setMode(o.mode);
                }}
                accessibilityRole="radio"
                accessibilityLabel={`${o.label} theme`}
                accessibilityState={{ selected: active, checked: active }}
                style={{ flex: 1 }}
              >
                <View
                  style={{
                    height: 168,
                    borderRadius: t.radius.lg,
                    overflow: 'hidden',
                    borderWidth: 2.5,
                    borderColor: active ? t.colors.accent : t.colors.border,
                  }}
                >
                  <Preview mode={o.mode} />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: t.spacing.sm }}>
                  <Icon name={active ? 'radio-button-on' : 'radio-button-off'} size={16} color={active ? 'accent' : 'textMuted'} />
                  <Text variant="label">{o.label}</Text>
                </View>
                <Text variant="caption" color="textMuted" align="center" style={{ marginTop: 2 }}>
                  {o.hint}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      </View>

      <Card>
        <Text variant="title">Brand colours</Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: t.spacing.xs }}>
          {BRAND.name} uses midnight navy and electric blue, with electric blue for primary actions in both themes. Each activity type has its own colour on maps, charts and cards.
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, marginTop: t.spacing.md }}>
          <View style={{ width: 44, height: 44, borderRadius: t.radius.sm, backgroundColor: palette.electric, borderWidth: 1, borderColor: t.colors.border }} />
          <View style={{ flex: 1 }}>
            <Text variant="label">Electric blue</Text>
            <Text variant="caption" color="textMuted">
              {palette.electric} · primary actions
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm, marginTop: t.spacing.md }}>
          {(Object.keys(t.activityColors) as (keyof typeof t.activityColors)[]).map((k) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: t.activityColors[k] }} />
              <Text variant="caption" color="textSecondary" style={{ textTransform: 'capitalize' }}>
                {k}
              </Text>
            </View>
          ))}
        </View>
      </Card>

      <Text variant="caption" color="textMuted" align="center">
        The theme applies instantly and is remembered on this device.
      </Text>
    </SettingsPage>
  );
}
