import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { View } from 'react-native';
import { ActivityIcon, Banner, Button, Card, Chip, Header, Input, Screen, SwitchRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useLiveEligibility } from '../../hooks/live';
import { useAppNavigation } from '../../navigation/types';
import { liveApi } from '../../services/http/live';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { ContentCategory } from '../../types/models';
import { DemoLiveBanner } from './LiveParts';

const CATEGORIES: { value: ContentCategory; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'motorcycle', label: 'Motorcycle' },
  { value: 'car', label: 'Car' },
  { value: 'cycling', label: 'Cycling' },
  { value: 'running', label: 'Running' },
  { value: 'hiking', label: 'Hiking' },
  { value: 'walking', label: 'Walking' },
];

/** Title, description and options for a new live session. */
export function GoLiveScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const qc = useQueryClient();
  const { eligibility } = useLiveEligibility();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ContentCategory>('general');
  const [commentsEnabled, setCommentsEnabled] = useState(true);
  const [subscribersOnly, setSubscribersOnly] = useState(false);
  const [recordingConsent, setRecordingConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  const blocked = !isLiveMode || eligibility?.canGoLive === false;
  const canSubmit = !blocked && title.trim().length > 0 && !busy;

  const create = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      const session = await liveApi.create({ title: title.trim(), description: description.trim(), category, commentsEnabled, subscribersOnly, recordingConsent });
      void qc.invalidateQueries({ queryKey: ['live'] });
      nav.replace('LiveHost', { sessionId: session.id });
    } catch (e) {
      toast(errorMessage(e, 'The session could not be created. Try again.'), 'danger');
      setBusy(false);
    }
  };

  return (
    <Screen
      scroll
      keyboard
      contentStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.lg, paddingTop: t.spacing.md }}
      footer={<Button label="Set up session" icon="radio-outline" onPress={create} disabled={!canSubmit} loading={busy} full size="lg" />}
    >
      <Header title="Go live" close />

      {!isLiveMode ? <DemoLiveBanner /> : null}
      {isLiveMode && eligibility && !eligibility.canGoLive ? <Banner tone="warning" title="You cannot go live yet" text={eligibility.reason ?? 'Live streaming is for approved creators.'} /> : null}
      {isLiveMode && eligibility && !eligibility.video.available ? (
        <Banner tone="info" icon="videocam-off-outline" title="No video on this server" text="Video streaming is not configured on this server. Your session will have chat and viewers, but no picture or sound." />
      ) : null}

      <Input label="Title" value={title} onChangeText={setTitle} placeholder="What is this live about?" maxLength={100} accessibilityLabel="Live title" />
      <Input label="Description (optional)" value={description} onChangeText={setDescription} placeholder="Tell viewers what to expect" multiline maxLength={500} accessibilityLabel="Live description" />

      <View>
        <Text variant="label" color="textSecondary" style={{ marginBottom: 8 }}>
          Category
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATEGORIES.map((c) => (
            <Chip key={c.value} label={c.label} selected={category === c.value} onPress={() => setCategory(c.value)} leading={c.value !== 'general' ? <ActivityIcon type={c.value} size={15} color={category === c.value ? t.colors.onPrimary : undefined} /> : undefined} />
          ))}
        </View>
      </View>

      <Card padded={false}>
        <SwitchRow title="Comments" subtitle="Viewers can comment. You can turn this off during the session." icon="chatbubble-outline" value={commentsEnabled} onValueChange={setCommentsEnabled} />
        <SwitchRow title="Subscribers only" subtitle="Only your active subscribers can join." icon="lock-closed-outline" value={subscribersOnly} onValueChange={setSubscribersOnly} />
        <SwitchRow
          title="Allow recording"
          subtitle="You agree to this session being recorded. Nothing is recorded today: no recording service is connected."
          icon="recording-outline"
          value={recordingConsent}
          onValueChange={setRecordingConsent}
        />
      </Card>

      <Text variant="caption" color="textMuted">
        You go on air from the next screen. Viewers can report a session, and sessions that break the rules can be ended by the moderation team.
      </Text>
    </Screen>
  );
}
