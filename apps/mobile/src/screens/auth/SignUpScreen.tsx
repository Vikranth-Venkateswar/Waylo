import { zodResolver } from '@hookform/resolvers/zod';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { z } from 'zod';
import { ActivityIcon, Banner, Button, Chip, IconButton, Input, LogoMark, PressableScale, Screen, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { BRAND } from '../../constants/brand';
import type { ScreenProps } from '../../navigation/types';
import { api } from '../../services';
import { authApi } from '../../services/http/auth';
import { authFormError } from '../../services/http/errors';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { ActivityType } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels } from '../../utils/format';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your name'),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(isLiveMode ? 30 : 24, `Username must be ${isLiveMode ? 30 : 24} characters or fewer`)
    .regex(/^[a-z0-9._]+$/, 'Use lowercase letters, numbers, dots and underscores'),
  email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email address'),
  password: isLiveMode
    ? z
        .string()
        .min(8, 'Use at least 8 characters')
        .regex(/[A-Za-z]/, 'Include at least one letter')
        .regex(/[0-9]/, 'Include at least one number')
    : z.string().min(6, 'Password must be at least 6 characters'),
});
type FormValues = z.infer<typeof schema>;

export function SignUpScreen({ navigation }: ScreenProps<'SignUp'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const signIn = useAuthStore((s) => s.signIn);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null);
  const [interests, setInterests] = useState<ActivityType[]>([]);
  const applyMe = useAuthStore((s) => s.applyMe);
  const { control, handleSubmit, setError } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', username: '', email: '', password: '' },
  });

  const toggleInterest = (type: ActivityType) =>
    setInterests((list) => (list.includes(type) ? list.filter((x) => x !== type) : [...list, type]));

  const submit = async (values: FormValues) => {
    setBusy('form');
    if (isLiveMode) {
      try {
        const me = await authApi.register({
          name: values.name.trim(),
          username: values.username.trim().toLowerCase(),
          email: values.email.trim().toLowerCase(),
          password: values.password,
        });
        applyMe(me, interests.length > 0 ? { interests } : undefined);
        if (!me.emailVerified) toast('Account created. Check your inbox to verify your email.', 'success');
      } catch (e) {
        const err = authFormError(e, 'signUp');
        if (err.field && err.field !== 'current') setError(err.field, { message: err.message });
        else toast(err.message, 'danger');
        setBusy(null);
      }
      return;
    }
    try {
      const user = await api.auth.signUp(values);
      signIn({ name: user.name, username: user.username, ...(interests.length > 0 ? { interests } : {}) });
    } catch {
      toast('Could not create the account. Please try again.', 'danger');
      setBusy(null);
    }
  };

  const demo = async () => {
    setBusy('demo');
    try {
      await api.auth.signIn({ email: 'demo@example.com', password: 'demo-account' });
      signIn();
    } catch {
      setBusy(null);
    }
  };

  return (
    <Screen scroll keyboard padded safeTop contentStyle={{ paddingTop: 28, paddingBottom: insets.bottom + 24 }}>
      <LogoMark size={52} />
      <Text variant="display" style={{ marginTop: 20 }}>
        Join {BRAND.name}
      </Text>
      <Text variant="body" color="textSecondary" style={{ marginTop: 6 }}>
        {BRAND.tagline} Create a profile to share yours.
      </Text>

      <View style={{ gap: 14, marginTop: 24 }}>
        <Controller
          control={control}
          name="name"
          render={({ field, fieldState }) => (
            <Input label="Name" icon="person-outline" placeholder="Your full name" autoCapitalize="words" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />
          )}
        />
        <Controller
          control={control}
          name="username"
          render={({ field, fieldState }) => (
            <Input
              label="Username"
              icon="at-outline"
              placeholder="yourname.rides"
              autoCapitalize="none"
              autoCorrect={false}
              value={field.value}
              onChangeText={(v) => field.onChange(v.toLowerCase().replace(/\s/g, ''))}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              hint="This is how people find and mention you."
            />
          )}
        />
        <Controller
          control={control}
          name="email"
          render={({ field, fieldState }) => (
            <Input label="Email" icon="mail-outline" placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />
          )}
        />
        <Controller
          control={control}
          name="password"
          render={({ field, fieldState }) => (
            <Input
              label="Password"
              icon="lock-closed-outline"
              placeholder={isLiveMode ? 'At least 8 characters, with a letter and a number' : 'At least 6 characters'}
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
      </View>

      <Text variant="label" color="textSecondary" style={{ marginTop: 20, marginBottom: 8 }}>
        What do you do? (optional)
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {ACTIVITY_TYPES.map((type) => {
          const on = interests.includes(type);
          return (
            <Chip
              key={type}
              label={activityLabels[type]}
              selected={on}
              onPress={() => toggleInterest(type)}
              leading={<ActivityIcon type={type} size={16} color={on ? t.colors.onPrimary : undefined} />}
            />
          );
        })}
      </View>

      <Button label="Create account" size="lg" full loading={busy === 'form'} disabled={busy === 'demo'} onPress={handleSubmit(submit)} style={{ marginTop: 24 }} />
      {isLiveMode ? null : (
        <>
          <Button label="Continue with demo account" icon="flash-outline" variant="secondary" size="lg" full loading={busy === 'demo'} disabled={busy === 'form'} onPress={demo} style={{ marginTop: 12 }} />

          <Banner
            tone="info"
            title="Local demo sign-up"
            text="No account is created on a server. Your details stay on this device only and no credentials are verified or stored; the password is discarded."
            style={{ marginTop: 20 }}
          />
        </>
      )}

      <PressableScale onPress={() => navigation.navigate('SignIn')} hitSlop={8} style={{ alignSelf: 'center', marginTop: 22, paddingVertical: 4 }}>
        <Text variant="bodySm" color="textSecondary">
          Already have an account? <Text variant="label" color="accent">Sign in</Text>
        </Text>
      </PressableScale>
    </Screen>
  );
}
