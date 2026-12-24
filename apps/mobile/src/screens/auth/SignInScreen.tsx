import { zodResolver } from '@hookform/resolvers/zod';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { z } from 'zod';
import { Banner, Button, IconButton, Input, PressableScale, Screen, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { BRAND } from '../../constants/brand';
import type { ScreenProps } from '../../navigation/types';
import { api } from '../../services';
import { authApi } from '../../services/http/auth';
import { authFormError } from '../../services/http/errors';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { AuthHero } from './AuthHero';

const schema = z.object({
  email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email address'),
  password: isLiveMode ? z.string().min(1, 'Enter your password') : z.string().min(6, 'Password must be at least 6 characters'),
});
type FormValues = z.infer<typeof schema>;

export function SignInScreen({ navigation }: ScreenProps<'SignIn'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const signIn = useAuthStore((s) => s.signIn);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null);
  const applyMe = useAuthStore((s) => s.applyMe);
  const [resetBusy, setResetBusy] = useState(false);
  const { control, handleSubmit, setError, getValues } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const runLive = async (values: FormValues) => {
    setBusy('form');
    try {
      applyMe(await authApi.login({ email: values.email.trim().toLowerCase(), password: values.password }));
    } catch (e) {
      const err = authFormError(e, 'signIn');
      if (err.field === 'email' || err.field === 'password') setError(err.field, { message: err.message });
      else toast(err.message, 'danger');
      setBusy(null);
    }
  };

  const forgotPassword = async () => {
    if (!isLiveMode) {
      toast('Password reset is not available in this prototype', 'info');
      return;
    }
    const email = getValues('email').trim().toLowerCase();
    if (!z.string().email().safeParse(email).success) {
      setError('email', { message: 'Enter your email above, then tap Forgot password' });
      return;
    }
    if (resetBusy) return;
    setResetBusy(true);
    try {
      await authApi.forgotPassword(email);
      toast(`If an account exists for ${email}, a reset link is on its way.`, 'success');
    } catch (e) {
      toast(authFormError(e).message, 'danger');
    } finally {
      setResetBusy(false);
    }
  };

  const run = async (kind: 'form' | 'demo', values: FormValues) => {
    setBusy(kind);
    try {
      await api.auth.signIn(values);
      // Local session only: the stored demo profile is kept as-is.
      signIn();
    } catch {
      toast('Could not sign in. Please try again.', 'danger');
      setBusy(null);
    }
  };

  return (
    <Screen scroll keyboard contentStyle={{ paddingBottom: insets.bottom + t.spacing.xxl }}>
      <AuthHero title="Welcome back" subtitle="Sign in to pick up where your last journey ended." />
      <View style={{ paddingHorizontal: t.spacing.xl }}>
      <View style={{ gap: t.spacing.md, marginTop: t.spacing.xxl }}>
        <Controller
          control={control}
          name="email"
          render={({ field, fieldState }) => (
            <Input
              label="Email"
              icon="mail-outline"
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={control}
          name="password"
          render={({ field, fieldState }) => (
            <Input
              label="Password"
              icon="lock-closed-outline"
              placeholder={isLiveMode ? 'Your password' : 'At least 6 characters'}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              right={
                <IconButton
                  icon={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={34}
                  color="textMuted"
                  onPress={() => setShowPassword((v) => !v)}
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                />
              }
            />
          )}
        />
        <PressableScale
          onPress={forgotPassword}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Forgot password"
          style={{ alignSelf: 'flex-end', minHeight: 40, justifyContent: 'center', paddingHorizontal: t.spacing.xs }}
        >
          <Text variant="label" color="accent">
            Forgot password?
          </Text>
        </PressableScale>
      </View>

      <Button label="Sign in" size="lg" full loading={busy === 'form'} disabled={busy === 'demo'} onPress={handleSubmit((v) => (isLiveMode ? runLive(v) : run('form', v)))} style={{ marginTop: t.spacing.lg }} />

      {isLiveMode ? null : (
        <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, marginVertical: t.spacing.lg }}>
        <View style={{ flex: 1, height: 1, backgroundColor: t.colors.border }} />
        <Text variant="caption" color="textMuted">
          or
        </Text>
        <View style={{ flex: 1, height: 1, backgroundColor: t.colors.border }} />
      </View>

      <Button
        label="Continue with demo account"
        icon="flash-outline"
        variant="secondary"
        size="lg"
        full
        loading={busy === 'demo'}
        disabled={busy === 'form'}
        onPress={() => run('demo', { email: 'demo@example.com', password: 'demo-account' })}
      />

      <Banner
        tone="info"
        title="Local demo sign-in"
        text={`${BRAND.name} is running as a frontend prototype. Nothing you type here is verified, sent anywhere or stored — any valid-looking email and password will sign you in to the demo profile.`}
        style={{ marginTop: t.spacing.xl }}
      />
        </>
      )}

      <PressableScale onPress={() => navigation.navigate('SignUp')} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'center', marginTop: t.spacing.xl, minHeight: 40, justifyContent: 'center' }}>
        <Text variant="bodySm" color="textSecondary">
          New to {BRAND.name}? <Text variant="label" color="accent">Create an account</Text>
        </Text>
      </PressableScale>
      </View>
    </Screen>
  );
}
