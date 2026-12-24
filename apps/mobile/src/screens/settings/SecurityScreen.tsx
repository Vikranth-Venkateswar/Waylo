import { zodResolver } from '@hookform/resolvers/zod';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Platform, View } from 'react-native';
import { z } from 'zod';
import { Badge, Banner, Button, Card, Divider, Icon, IconButton, Input, SwitchRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { authApi } from '../../services/http/auth';
import { authFormError } from '../../services/http/errors';
import { useAuthStore } from '../../stores/authStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

const schema = z
  .object({
    current: z.string().min(1, 'Enter your current password'),
    next: z
      .string()
      .min(8, 'Use at least 8 characters')
      .regex(/[A-Za-z]/, 'Include at least one letter')
      .regex(/[0-9]/, 'Include at least one number'),
    confirm: z.string().min(1, 'Confirm your new password'),
  })
  .refine((v) => v.next === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
  .refine((v) => v.next !== v.current, { path: ['next'], message: 'Choose a password different from the current one' });

type FormValues = z.infer<typeof schema>;

export function SecurityScreen() {
  const t = useTheme();
  const twoFactor = useSettingsStore((s) => s.twoFactorEnabled);
  const setTwoFactor = useSettingsStore((s) => s.setTwoFactor);
  const [show, setShow] = useState(false);
  const [loginAlerts, setLoginAlerts] = useState(true);
  const [otherSession, setOtherSession] = useState(true);

  const signOut = useAuthStore((s) => s.signOut);
  const [signingOutAll, setSigningOutAll] = useState(false);

  const { control, handleSubmit, reset, setError, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { current: '', next: '', confirm: '' },
  });

  const onSubmit = async (values: FormValues) => {
    if (isLiveMode) {
      try {
        await authApi.changePassword(values.current, values.next);
        reset();
        toast('Password updated. Other devices have been signed out.', 'success');
      } catch (e) {
        const err = authFormError(e, 'password');
        if (err.field === 'current') setError('current', { message: err.message });
        else if (err.field === 'password') setError('next', { message: err.message });
        else toast(err.message, 'danger');
      }
      return;
    }
    reset();
    toast('Demo: the form is valid, but no password was changed on a server.', 'info');
  };

  const eye = <IconButton icon={show ? 'eye-off-outline' : 'eye-outline'} size={32} color="textMuted" onPress={() => setShow((v) => !v)} accessibilityLabel={show ? 'Hide passwords' : 'Show passwords'} />;

  return (
    <SettingsPage title="Security" keyboard>
      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          Change password
        </Text>
        <Card style={{ gap: t.spacing.md }}>
          <Controller
            control={control}
            name="current"
            render={({ field, fieldState }) => (
              <Input
                label="Current password"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                secureTextEntry={!show}
                autoCapitalize="none"
                icon="lock-closed-outline"
                error={fieldState.error?.message}
                right={eye}
              />
            )}
          />
          <Controller
            control={control}
            name="next"
            render={({ field, fieldState }) => (
              <Input
                label="New password"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                secureTextEntry={!show}
                autoCapitalize="none"
                icon="key-outline"
                error={fieldState.error?.message}
                hint="At least 8 characters, with a letter and a number"
              />
            )}
          />
          <Controller
            control={control}
            name="confirm"
            render={({ field, fieldState }) => (
              <Input
                label="Confirm new password"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                secureTextEntry={!show}
                autoCapitalize="none"
                icon="key-outline"
                error={fieldState.error?.message}
              />
            )}
          />
          <Button label="Update password" full onPress={handleSubmit(onSubmit)} loading={formState.isSubmitting} />
        </Card>
      </View>

      {isLiveMode ? (
        <SettingsGroup title="Sessions" footer="Signs you out everywhere, including this device. You will need to sign in again.">
          <View style={{ padding: t.spacing.lg }}>
            <Button
              label="Sign out of all devices"
              variant="secondary"
              icon="log-out-outline"
              full
              loading={signingOutAll}
              onPress={async () => {
                setSigningOutAll(true);
                try {
                  await authApi.logoutAll();
                  signOut();
                } catch (e) {
                  toast(authFormError(e).message, 'danger');
                  setSigningOutAll(false);
                }
              }}
            />
          </View>
        </SettingsGroup>
      ) : (
        <>
      <SettingsGroup title="Sign-in protection" footer="Two-factor will use an authenticator app or SMS code once real accounts exist. The switch only saves your preference for now.">
        <SwitchRow
          title="Two-factor authentication"
          subtitle={twoFactor ? 'Preference saved (demo)' : 'Add a second step when signing in'}
          icon="shield-checkmark-outline"
          value={twoFactor}
          onValueChange={(v) => {
            setTwoFactor(v);
            toast(v ? 'Two-factor preference turned on (demo)' : 'Two-factor preference turned off', v ? 'success' : 'default');
          }}
        />
        <SwitchRow title="Login alerts" subtitle="Tell me when a new device signs in" icon="notifications-outline" value={loginAlerts} onValueChange={setLoginAlerts} />
      </SettingsGroup>

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          Active sessions
        </Text>
        <Card padded={false}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.lg }}>
            <Icon name="phone-portrait-outline" size={22} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium">This device</Text>
              <Text variant="bodySm" color="textSecondary">
                {Platform.OS === 'ios' ? 'iOS' : 'Android'} · Active now
              </Text>
            </View>
            <Badge label="Current" tone="success" />
          </View>
          {otherSession ? (
            <>
              <Divider inset={50} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.lg }}>
                <Icon name="tablet-landscape-outline" size={22} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyMedium">Tablet · Chennai</Text>
                  <Text variant="bodySm" color="textSecondary">
                    Sample entry · Last active 2 days ago
                  </Text>
                </View>
                <Badge label="Demo" tone="warning" />
              </View>
            </>
          ) : null}
        </Card>
        <Button
          label={otherSession ? 'Sign out other sessions' : 'No other sessions'}
          variant="secondary"
          full
          disabled={!otherSession}
          style={{ marginTop: t.spacing.md }}
          onPress={() => {
            setOtherSession(false);
            toast('Demo: the sample session was removed from this list.', 'info');
          }}
        />
      </View>

      <Banner tone="info" text="Sign-in in this prototype is local only. No credentials are verified, stored or transmitted." />
        </>
      )}
    </SettingsPage>
  );
}
