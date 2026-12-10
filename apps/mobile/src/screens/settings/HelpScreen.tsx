import React, { useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import { isLiveMode } from '../../config/runtime';
import { Banner, Button, Card, Divider, EmptyState, Icon, Input, ListRow, PressableScale, SearchBar, Text, type IconName } from '../../components';
import { BRAND, EMERGENCY_DEMO_NOTE } from '../../constants/brand';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

const FAQ: { q: string; a: string }[] = [
  {
    q: 'How do I record an activity?',
    a: 'Open the Activity tab and tap Start. Pick an activity type, choose solo or group, optionally set a destination and title, then start recording. Pause and resume at any time, and press Finish to save the activity with its route, stats and stops. In this prototype the GPS track is simulated.',
  },
  {
    q: 'How does automatic stop detection work?',
    a: 'When you stay in one place for a while during a recording, the app asks whether it was a stop. Confirm it and choose a category (food, fuel, rest, photo, mechanical issue, traffic or other), or ignore it. You can also add a stop manually and edit stops afterwards. Each stop records when you arrived, how long you stayed, and the distance and average speed of the segment before it.',
  },
  {
    q: 'How do group rides work?',
    a: 'Create a group from the Live Map tab: name it, choose the activity type, route, date and participant limit, and make it public or private. Invite people by username or share the invite link. Organisers approve or reject join requests. When the ride is live, everyone sees the route, checkpoints and each participant on a shared map.',
  },
  {
    q: 'What is a separation alert?',
    a: 'If a participant falls well behind the main group during a live ride, the group sees an alert with that rider\'s last known position and the gap. The organiser can ask the group to hold position so the rider can rejoin at a normal, safe pace. The app never suggests speeding up to catch the group.',
  },
  {
    q: 'Who can see my activities and location?',
    a: 'Every activity is Public, Followers or Only me, shown by a coloured indicator. Set your default in Settings → Privacy and change any single activity from its detail screen. Live location is only shared during a live group activity, and you can hide the start and end of your routes with a privacy zone.',
  },
  {
    q: 'Does the emergency button contact anyone?',
    a: `Not in this build. ${EMERGENCY_DEMO_NOTE} In a real emergency, call your local emergency number directly.`,
  },
  {
    q: 'How do I change who can see one activity?',
    a: 'Open the activity and tap the visibility indicator near the title. Choose Public, Followers or Only me. The change applies immediately and the indicator updates everywhere that activity appears.',
  },
  {
    q: 'Can I delete an activity?',
    a: 'Yes. Open the activity, use the menu in the top corner and choose Delete. It is removed from your history, profile and statistics on this device. Posts that shared it keep their photos but lose the linked journey.',
  },
  {
    q: 'Why does everything say "Simulated" or "Demo"?',
    a: 'This is a frontend prototype for reviewing the design and flows. Posts, people, routes and participant positions are bundled sample data, and GPS is generated on the device. Real tracking, accounts and notifications arrive with the backend.',
  },
];

const SAFETY: { icon: IconName; text: string }[] = [
  { icon: 'eye-outline', text: 'Set up your route before you move. Never interact with the app while riding or driving.' },
  { icon: 'speedometer-outline', text: 'Statistics are for reflection, not competition on public roads. Obey speed limits and local laws.' },
  { icon: 'people-outline', text: 'In a group, ride your own pace. If you get separated, the group waits. Do not rush to catch up.' },
  { icon: 'shield-outline', text: 'Wear appropriate safety gear, and stop somewhere safe before using your phone.' },
  { icon: 'call-outline', text: 'In an emergency, call your local emergency number first.' },
];

export function HelpScreen() {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(FAQ[0].q);
  const [report, setReport] = useState('');
  const [reportError, setReportError] = useState<string | undefined>();

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? FAQ.filter((f) => f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q)) : FAQ;
  }, [query]);

  const contact = () => {
    const url = `mailto:${BRAND.supportEmail}?subject=${encodeURIComponent(`${BRAND.name} support`)}`;
    Linking.openURL(url).catch(() => toast(`No mail app found. Write to ${BRAND.supportEmail}`, 'info'));
  };

  const submitReport = () => {
    if (report.trim().length < 10) {
      setReportError('Please describe the problem in a little more detail');
      return;
    }
    setReportError(undefined);
    setReport('');
    toast(isLiveMode ? 'Problem reports from this screen are not connected yet. Nothing was sent.' : 'Demo: thanks. Reports are not sent anywhere in this build.', 'info');
  };

  return (
    <SettingsPage title="Help & support" keyboard>
      <SearchBar value={query} onChangeText={setQuery} placeholder="Search help" />

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
          Frequently asked
        </Text>
        {items.length === 0 ? (
          <Card>
            <EmptyState icon="search-outline" title="No answers found" message="Try different words, or contact support below." style={{ paddingVertical: 20 }} />
          </Card>
        ) : (
          <Card padded={false}>
            {items.map((f, i) => {
              const isOpen = open === f.q;
              return (
                <View key={f.q}>
                  {i > 0 ? <Divider inset={t.spacing.lg} /> : null}
                  <PressableScale
                    onPress={() => setOpen(isOpen ? null : f.q)}
                    scaleTo={0.995}
                    accessibilityLabel={f.q}
                    accessibilityState={{ expanded: isOpen }}
                    style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 14 }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Text variant="bodyMedium" style={{ flex: 1 }}>
                        {f.q}
                      </Text>
                      <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} color="textMuted" />
                    </View>
                    {isOpen ? (
                      <Text variant="bodySm" color="textSecondary" style={{ marginTop: 8, lineHeight: 20 }}>
                        {f.a}
                      </Text>
                    ) : null}
                  </PressableScale>
                </View>
              );
            })}
          </Card>
        )}
      </View>

      <SettingsGroup title="Contact">
        <ListRow title="Email support" subtitle={BRAND.supportEmail} icon="mail-outline" onPress={contact} />
      </SettingsGroup>

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
          Report a problem
        </Text>
        <Card style={{ gap: 12 }}>
          <Input
            value={report}
            onChangeText={(v) => {
              setReport(v);
              if (reportError) setReportError(undefined);
            }}
            placeholder="What happened? Which screen were you on?"
            multiline
            maxLength={600}
            error={reportError}
          />
          <Button label="Submit report" variant="secondary" full onPress={submitReport} />
        </Card>
      </View>

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
          Safety guidelines
        </Text>
        <Card style={{ gap: 14 }}>
          {SAFETY.map((s) => (
            <View key={s.text} style={{ flexDirection: 'row', gap: 12 }}>
              <Icon name={s.icon} size={18} color="accent" />
              <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
                {s.text}
              </Text>
            </View>
          ))}
        </Card>
      </View>

      <Banner tone="danger" icon="medkit-outline" title="Emergency features are a demonstration" text={EMERGENCY_DEMO_NOTE} />
    </SettingsPage>
  );
}
