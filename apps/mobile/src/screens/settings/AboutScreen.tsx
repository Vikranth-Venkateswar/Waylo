import React, { useState } from 'react';
import { View } from 'react-native';
import { Badge, Banner, BottomSheet, Card, Icon, ListRow, LogoMark, Text, type IconName } from '../../components';
import { BRAND } from '../../constants/brand';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

const INCLUDED: { icon: IconName; text: string }[] = [
  { icon: 'home-outline', text: 'Social feed with stories, posts, reels, comments, likes and saves' },
  { icon: 'compass-outline', text: 'Explore with search, hashtags, creators and public activities' },
  { icon: 'pulse-outline', text: 'Activity recording with simulated GPS, stop detection, summaries, analytics and journey replay' },
  { icon: 'map-outline', text: 'Group rides with a live map, separation alerts and an emergency demonstration' },
  { icon: 'chatbubbles-outline', text: 'Direct, group and ride conversations with shared posts and activities' },
  { icon: 'person-outline', text: 'Profiles with activity identity, followers and visibility controls' },
  { icon: 'contrast-outline', text: 'Dark and light themes' },
];

const PLANNED: { name: string; role: string }[] = [
  { name: 'React Native', role: 'This mobile app (already in place)' },
  { name: 'NestJS · Node.js · TypeScript', role: 'API and business logic' },
  { name: 'PostgreSQL + PostGIS · Prisma', role: 'Accounts, content, routes and geospatial queries' },
  { name: 'Redis · Socket.IO', role: 'Live group positions and chat' },
  { name: 'S3-compatible object storage', role: 'Photos and video' },
  { name: 'FCM · APNs', role: 'Push notifications' },
];

const LEGAL = {
  terms: {
    title: 'Terms of service',
    body: [
      `${BRAND.name} is currently a frontend prototype shared for product and design review. It is not a released service, and there is no account, subscription or commercial relationship created by using this build.`,
      'The final terms of service will cover acceptable use, content ownership, safety responsibilities when recording activities on public roads, and how group features may be used.',
      'Final legal documents will be published in the app and on the website before public launch, and you will be asked to accept them then.',
    ],
  },
  privacy: {
    title: 'Privacy policy',
    body: [
      'This prototype does not collect, transmit or store personal data on any server. Everything you do here is saved only on this device and can be cleared from Settings → Reset demo data.',
      'The build does not request location permission and does not read device GPS. All routes and participant positions are simulated.',
      'The final privacy policy will explain exactly what location data is collected while recording, who can see it, how long it is kept, and how to export or delete it. It will be published before public launch.',
    ],
  },
  licences: {
    title: 'Open-source licences',
    body: [
      'This app is built with open-source software, including React Native, Expo, React Navigation, Zustand, TanStack Query, React Hook Form, Zod and react-native-svg, each under its own permissive licence (mostly MIT).',
      'Typefaces: Outfit and Inter, both under the SIL Open Font License. Icons: Ionicons and Material Community Icons.',
      'A complete, generated list of packages and licence texts will be included in the release build before public launch.',
    ],
  },
} as const;

type LegalKey = keyof typeof LEGAL;

export function AboutScreen() {
  const t = useTheme();
  const [sheet, setSheet] = useState<LegalKey | null>(null);
  const [lastSheet, setLastSheet] = useState<LegalKey>('terms');
  const openSheet = (k: LegalKey) => {
    setLastSheet(k);
    setSheet(k);
  };
  const doc = LEGAL[sheet ?? lastSheet];

  return (
    <SettingsPage title="About">
      <View style={{ alignItems: 'center', paddingTop: 8 }}>
        <LogoMark size={84} />
        <Text style={{ fontFamily: t.fonts.display, fontSize: 34, lineHeight: 42, letterSpacing: -1, color: t.colors.text, marginTop: 14 }}>{BRAND.name.toLowerCase()}</Text>
        <Text variant="bodyMedium" color="textSecondary" align="center" style={{ marginTop: 2 }}>
          {BRAND.tagline}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          <Badge label={`Version ${BRAND.version}`} />
          <Badge label="Prototype" tone="warning" icon="flask-outline" />
        </View>
        <Text variant="bodySm" color="textSecondary" align="center" style={{ marginTop: 14, paddingHorizontal: 12 }}>
          {BRAND.description}
        </Text>
      </View>

      <Banner
        tone="warning"
        icon="flask-outline"
        title={BRAND.phase}
        text="This build is a frontend prototype. It runs entirely on bundled demo data with simulated GPS. There is no backend, no real accounts, and nothing you do here leaves this device."
      />

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
          What's in this build
        </Text>
        <Card style={{ gap: 14 }}>
          {INCLUDED.map((it) => (
            <View key={it.text} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
              <Icon name={it.icon} size={18} color="accent" />
              <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
                {it.text}
              </Text>
            </View>
          ))}
        </Card>
      </View>

      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, marginLeft: 4 }}>
          <Text variant="micro" color="textMuted">
            Planned production architecture
          </Text>
          <Badge label="Not implemented" tone="neutral" />
        </View>
        <Card style={{ gap: 14 }}>
          {PLANNED.map((p) => (
            <View key={p.name}>
              <Text variant="label">{p.name}</Text>
              <Text variant="bodySm" color="textSecondary">
                {p.role}
              </Text>
            </View>
          ))}
          <Text variant="caption" color="textMuted">
            The app talks to its data through a single service interface, so these pieces can replace the demo data without redesigning screens.
          </Text>
        </Card>
      </View>

      <SettingsGroup title="Legal">
        <ListRow title="Terms of service" icon="document-text-outline" onPress={() => openSheet('terms')} />
        <ListRow title="Privacy policy" icon="shield-outline" onPress={() => openSheet('privacy')} />
        <ListRow title="Open-source licences" icon="code-slash-outline" onPress={() => openSheet('licences')} />
      </SettingsGroup>

      <Text variant="caption" color="textMuted" align="center">
        {BRAND.name} is a working name and may change before launch.
      </Text>

      <BottomSheet visible={sheet !== null} onClose={() => setSheet(null)} title={doc.title} scroll>
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 12, gap: 12 }}>
          {doc.body.map((p) => (
            <Text key={p} variant="bodySm" color="textSecondary" style={{ lineHeight: 20 }}>
              {p}
            </Text>
          ))}
        </View>
      </BottomSheet>
    </SettingsPage>
  );
}
