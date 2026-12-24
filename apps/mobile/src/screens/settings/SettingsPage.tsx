import React from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Divider, Header, Screen, Text, type HeaderAction } from '../../components';
import { useTheme } from '../../theme';

/** Fixed header + scrolling body used by every settings-style screen. */
export function SettingsPage({
  title,
  subtitle,
  children,
  keyboard,
  actions,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  keyboard?: boolean;
  actions?: HeaderAction[];
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Screen keyboard={keyboard}>
      <Header title={title} subtitle={subtitle} actions={actions} />
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xs, paddingBottom: insets.bottom + t.spacing.xxxl, gap: t.spacing.xl }}
      >
        {children}
      </ScrollView>
    </Screen>
  );
}

/** Labelled card that separates its children with inset hairlines. */
export function SettingsGroup({ title, footer, children, inset = 64 }: { title?: string; footer?: string; children: React.ReactNode; inset?: number }) {
  const t = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View>
      {title ? (
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          {title}
        </Text>
      ) : null}
      <Card padded={false}>
        {items.map((child, i) => (
          <View key={i}>
            {i > 0 ? <Divider inset={inset} /> : null}
            {child}
          </View>
        ))}
      </Card>
      {footer ? (
        <Text variant="caption" color="textMuted" style={{ marginTop: t.spacing.sm, marginHorizontal: t.spacing.xs }}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}
