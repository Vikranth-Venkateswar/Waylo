import React, { useEffect, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToastStore } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { Button, PressableScale } from './Buttons';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  /** Make the content scrollable (for long lists). */
  scroll?: boolean;
  /** Maximum height as a fraction of the screen. */
  maxHeight?: number;
  /** Prevent closing by tapping the backdrop. */
  locked?: boolean;
}

/** Modal bottom sheet with slide-up animation and a dimmed backdrop. */
export function BottomSheet({ visible, onClose, title, subtitle, children, scroll, maxHeight = 0.86, locked }: BottomSheetProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  const anim = useState(() => new Animated.Value(0))[0];
  const screenH = Dimensions.get('window').height;

  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    if (visible) {
      Animated.timing(anim, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(anim, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, anim, mounted]);

  if (!mounted) return null;
  const Body = scroll ? ScrollView : View;
  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.colors.overlay, opacity: anim }}>
          <Pressable style={{ flex: 1 }} onPress={locked ? undefined : onClose} accessibilityLabel="Close sheet" />
        </Animated.View>
        <Animated.View
          style={{
            maxHeight: screenH * maxHeight,
            backgroundColor: t.colors.surface,
            borderTopLeftRadius: t.radius.xl,
            borderTopRightRadius: t.radius.xl,
            paddingBottom: Math.max(insets.bottom, 16),
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [screenH * 0.6, 0] }) }],
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 6 }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.borderStrong }} />
          </View>
          {title ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.lg, paddingVertical: 8 }}>
              <View style={{ flex: 1 }}>
                <Text variant="h3">{title}</Text>
                {subtitle ? (
                  <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <PressableScale onPress={onClose} hitSlop={10} accessibilityLabel="Close" style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="close" size={18} color="textSecondary" />
              </PressableScale>
            </View>
          ) : null}
          <Body
            {...(scroll ? { showsVerticalScrollIndicator: false, keyboardShouldPersistTaps: 'handled' as const } : {})}
            style={scroll ? undefined : { paddingTop: 4 }}
          >
            {children}
          </Body>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export interface ActionSheetOption {
  label: string;
  icon?: IconName;
  onPress: () => void;
  danger?: boolean;
  subtitle?: string;
  selected?: boolean;
}

/** Bottom sheet listing actions (share, report, visibility choices …). */
export function ActionSheet({
  visible,
  onClose,
  title,
  subtitle,
  options,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  options: ActionSheetOption[];
}) {
  const t = useTheme();
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title} subtitle={subtitle}>
      <View style={{ paddingVertical: 4 }}>
        {options.map((o) => (
          <PressableScale
            key={o.label}
            scaleTo={0.99}
            onPress={() => {
              onClose();
              o.onPress();
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: t.spacing.lg, minHeight: 54, paddingVertical: 8 }}
          >
            {o.icon ? (
              <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: o.danger ? t.colors.dangerSoft : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={o.icon} size={18} color={o.danger ? 'danger' : 'text'} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium" color={o.danger ? 'danger' : 'text'}>
                {o.label}
              </Text>
              {o.subtitle ? (
                <Text variant="bodySm" color="textSecondary">
                  {o.subtitle}
                </Text>
              ) : null}
            </View>
            {o.selected ? <Icon name="checkmark-circle" size={22} color="accent" /> : null}
          </PressableScale>
        ))}
      </View>
    </BottomSheet>
  );
}

/** Centered confirmation dialog for destructive or important choices. */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger,
  icon,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: IconName;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTheme();
  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onCancel}>
      <Pressable onPress={onCancel} style={{ flex: 1, backgroundColor: t.colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <Pressable
          onPress={() => undefined}
          style={{ width: '100%', maxWidth: 380, backgroundColor: t.colors.surface, borderRadius: t.radius.xl, padding: t.spacing.xxl, borderWidth: 1, borderColor: t.colors.border }}
        >
          {icon ? (
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: danger ? t.colors.dangerSoft : t.colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
              <Icon name={icon} size={24} color={danger ? 'danger' : 'accent'} />
            </View>
          ) : null}
          <Text variant="h3">{title}</Text>
          {message ? (
            <Text variant="bodySm" color="textSecondary" style={{ marginTop: 8 }}>
              {message}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: t.spacing.xl }}>
            <Button label={cancelLabel} variant="secondary" onPress={onCancel} style={{ flex: 1 }} />
            <Button label={confirmLabel} variant={danger ? 'danger' : 'primary'} onPress={onConfirm} style={{ flex: 1 }} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Global toast. Mounted once at the app root; trigger with `toast('Saved')`. */
export function ToastHost() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { message, tone, key, hide } = useToastStore();
  const anim = useState(() => new Animated.Value(0))[0];

  useEffect(() => {
    if (!message) return;
    Animated.timing(anim, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const timer = setTimeout(() => {
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => hide());
    }, 2200);
    return () => clearTimeout(timer);
  }, [message, key, anim, hide]);

  if (!message) return null;
  const icon: IconName = tone === 'success' ? 'checkmark-circle' : tone === 'danger' ? 'alert-circle' : tone === 'info' ? 'information-circle' : 'checkmark-circle';
  const color = tone === 'danger' ? t.colors.danger : tone === 'info' ? t.colors.info : t.colors.success;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: insets.bottom + 84,
        alignItems: 'center',
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
      }}
    >
      <View
        style={[
          { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, backgroundColor: t.colors.elevated, borderWidth: 1, borderColor: t.colors.borderStrong, maxWidth: 420 },
          t.shadow.floating,
        ]}
      >
        <Icon name={icon} size={18} color={color} />
        <Text variant="bodySm" style={{ flexShrink: 1 }}>
          {message}
        </Text>
      </View>
    </Animated.View>
  );
}
