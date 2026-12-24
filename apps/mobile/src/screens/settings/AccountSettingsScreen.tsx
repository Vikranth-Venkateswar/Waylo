import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ActionSheet, Banner, BottomSheet, Button, ConfirmDialog, Input, ListRow } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { authApi } from '../../services/http/auth';
import { authFormError } from '../../services/http/errors';
import { clearAllPersistedState } from '../../stores/storage';
import type { ScreenProps } from '../../navigation/types';
import { useActivityStore } from '../../stores/activityStore';
import { useAuthStore } from '../../stores/authStore';
import { useGroupStore } from '../../stores/groupStore';
import { useMessageStore } from '../../stores/messageStore';
import { useNotificationStore } from '../../stores/notificationStore';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ]{8,16}$/;

export function AccountSettingsScreen({ navigation }: ScreenProps<'AccountSettings'>) {
  const t = useTheme();
  const me = useAuthStore((s) => s.me);
  const signOut = useAuthStore((s) => s.signOut);
  // Contact details are demo-only: kept in screen state, never sent anywhere.
  const account = useAuthStore((s) => s.account);
  const refreshMe = useAuthStore((s) => s.refreshMe);
  const [email, setEmail] = useState(isLiveMode ? (account?.email ?? '') : `${me.username.replace(/[^a-z0-9.]/gi, '')}@example.com`);
  // Live mode: deactivating or deleting needs the password again.
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [working, setWorking] = useState(false);
  const [resending, setResending] = useState(false);

  // Pick up a verification completed in the browser since the last launch.
  useEffect(() => {
    if (isLiveMode) void refreshMe().catch(() => undefined);
  }, [refreshMe]);

  const closeDialog = () => {
    setDialog(null);
    setPassword('');
    setPasswordError(undefined);
  };

  const resendVerification = async () => {
    if (resending) return;
    setResending(true);
    try {
      await authApi.resendVerification();
      toast(`Verification email sent to ${account?.email ?? 'your inbox'}.`, 'success');
    } catch (e) {
      toast(authFormError(e).message, 'danger');
    } finally {
      setResending(false);
    }
  };

  const confirmLive = async () => {
    if (!password) {
      setPasswordError('Enter your password to continue');
      return;
    }
    setWorking(true);
    try {
      if (dialog === 'delete') {
        await authApi.deleteAccount(password);
        wipeLocal();
        await clearAllPersistedState().catch(() => undefined);
        toast('Your account is scheduled for deletion.', 'success');
      } else {
        await authApi.deactivate(password);
        toast('Account deactivated. Sign in again to reactivate it.', 'success');
      }
      closeDialog();
      signOut();
    } catch (e) {
      const err = authFormError(e, 'password');
      if (err.field === 'current' || err.field === 'password') setPasswordError(err.message);
      else toast(err.message, 'danger');
    } finally {
      setWorking(false);
    }
  };
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<{ email?: string; phone?: string }>({});
  const [sheet, setSheet] = useState<'language' | 'units' | null>(null);
  const [dialog, setDialog] = useState<'deactivate' | 'delete' | null>(null);

  const save = () => {
    const next: { email?: string; phone?: string } = {};
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address';
    if (phone.trim() && !PHONE_RE.test(phone.trim())) next.phone = 'Use digits only, with an optional country code';
    setErrors(next);
    if (Object.keys(next).length === 0) toast('Contact details updated for this session (demo)', 'success');
  };

  const wipeLocal = () => {
    useSocialStore.getState().reset();
    useActivityStore.getState().reset();
    useGroupStore.getState().reset();
    useMessageStore.getState().reset();
    useNotificationStore.getState().reset();
  };

  return (
    <SettingsPage title="Account" keyboard>
      <View style={{ gap: t.spacing.md }}>
        <Input
          label="Email"
          value={email}
          onChangeText={setEmail}
          icon="mail-outline"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          error={errors.email}
          editable={!isLiveMode}
          hint={isLiveMode ? (account?.emailVerified ? 'Verified' : undefined) : undefined}
        />
        {isLiveMode && account && !account.emailVerified ? (
          <Banner
            tone="warning"
            title="Verify your email"
            text={`We sent a link to ${account.email}. Verifying lets you recover the account if you forget your password.`}
            action={resending ? 'Sending…' : 'Resend email'}
            onAction={resendVerification}
          />
        ) : null}
        {isLiveMode ? null : (
          <>
        <Input
          label="Phone"
          value={phone}
          onChangeText={setPhone}
          icon="call-outline"
          keyboardType="phone-pad"
          placeholder="+91 98765 43210"
          error={errors.phone}
          hint="Optional. Used for account recovery once the backend exists."
        />
        <Button label="Save contact details" onPress={save} full />
          </>
        )}
      </View>

      <SettingsGroup title="Profile">
        <ListRow title="Username" icon="at-outline" value={`@${me.username}`} onPress={() => navigation.navigate('EditProfile')} />
      </SettingsGroup>

      <SettingsGroup title="Regional">
        <ListRow title="Language" icon="language-outline" value="English" onPress={() => setSheet('language')} />
        <ListRow title="Units" icon="speedometer-outline" value="Kilometres" onPress={() => setSheet('units')} />
      </SettingsGroup>

      <SettingsGroup title="Your data" footer="Exports will include your posts, activities with GPS tracks, and messages.">
        <ListRow
          title="Request data export"
          subtitle="Download a copy of everything you've shared"
          icon="download-outline"
          chevron={false}
          onPress={() =>
            toast(isLiveMode ? 'Data export is not available in the app yet. Nothing was requested.' : 'Demo: exports become available once the backend exists. Nothing was requested.', 'info')
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Danger zone">
        <ListRow title="Deactivate account" subtitle="Hide your profile until you sign back in" icon="pause-circle-outline" danger chevron={false} onPress={() => setDialog('deactivate')} />
        <ListRow title="Delete account" subtitle="Permanently remove your account and data" icon="trash-outline" danger chevron={false} onPress={() => setDialog('delete')} />
      </SettingsGroup>

      {isLiveMode ? null : <Banner tone="info" text="Account details in this prototype live only on this device. No account exists on a server yet." />}

      <ActionSheet
        visible={sheet === 'language'}
        onClose={() => setSheet(null)}
        title="Language"
        subtitle="More languages are planned"
        options={[
          { label: 'English', icon: 'checkmark-circle-outline', selected: true, onPress: () => undefined },
          { label: 'हिन्दी (Hindi)', subtitle: 'Coming later', icon: 'time-outline', onPress: () => toast('Hindi is planned for a later release', 'info') },
          { label: 'தமிழ் (Tamil)', subtitle: 'Coming later', icon: 'time-outline', onPress: () => toast('Tamil is planned for a later release', 'info') },
          { label: 'ಕನ್ನಡ (Kannada)', subtitle: 'Coming later', icon: 'time-outline', onPress: () => toast('Kannada is planned for a later release', 'info') },
          { label: 'മലയാളം (Malayalam)', subtitle: 'Coming later', icon: 'time-outline', onPress: () => toast('Malayalam is planned for a later release', 'info') },
        ]}
      />
      <ActionSheet
        visible={sheet === 'units'}
        onClose={() => setSheet(null)}
        title="Units"
        options={[
          { label: 'Kilometres', subtitle: 'km, km/h, min/km, metres', icon: 'speedometer-outline', selected: true, onPress: () => undefined },
          { label: 'Miles', subtitle: 'Planned — not available in this build', icon: 'time-outline', onPress: () => toast('Imperial units are planned for a later release', 'info') },
        ]}
      />

      <ConfirmDialog
        visible={!isLiveMode && dialog === 'deactivate'}
        title="Deactivate account?"
        message="This is a prototype, so there is no server account to deactivate. Confirming simply signs you out on this device; your local demo data stays."
        confirmLabel="Sign out"
        danger
        icon="pause-circle-outline"
        onConfirm={() => {
          setDialog(null);
          signOut();
        }}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        visible={!isLiveMode && dialog === 'delete'}
        title="Delete account?"
        message="This is a prototype, so nothing is deleted from a server. Confirming clears the demo data stored on this device and signs you out."
        confirmLabel="Clear & sign out"
        danger
        icon="trash-outline"
        onConfirm={() => {
          setDialog(null);
          wipeLocal();
          signOut();
        }}
        onCancel={() => setDialog(null)}
      />

      <BottomSheet
        visible={isLiveMode && dialog !== null}
        onClose={closeDialog}
        title={dialog === 'delete' ? 'Delete account?' : 'Deactivate account?'}
        subtitle={
          dialog === 'delete'
            ? 'Your profile, posts, activities and GPS tracks are removed permanently after a short grace period. Signing in before then cancels the deletion.'
            : 'Your profile and content are hidden until you sign in again.'
        }
      >
        <View style={{ gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: t.spacing.sm }}>
          <Input
            label="Password"
            icon="lock-closed-outline"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setPasswordError(undefined);
            }}
            secureTextEntry
            autoCapitalize="none"
            error={passwordError}
          />
          <Button label={dialog === 'delete' ? 'Delete my account' : 'Deactivate'} variant="danger" full loading={working} onPress={confirmLive} />
          <Button label="Cancel" variant="secondary" full disabled={working} onPress={closeDialog} />
        </View>
      </BottomSheet>
    </SettingsPage>
  );
}
