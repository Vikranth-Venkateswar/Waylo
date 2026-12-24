import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Badge, Banner, BottomSheet, Card, Icon, ListRow, LogoMark, Text, type IconName } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { BRAND } from '../../constants/brand';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

const INCLUDED: { icon: IconName; text: string }[] = [
  {
    icon: 'home-outline',
    text: 'Social feed with stories, posts, reels, comments, likes and saves',
  },
  {
    icon: 'compass-outline',
    text: 'Explore with search, hashtags, creators and public activities',
  },
  {
    icon: 'pulse-outline',
    text: 'Activity recording with simulated GPS, stop detection, summaries, analytics and journey replay',
  },
  {
    icon: 'map-outline',
    text: 'Group rides with a live map, separation alerts and an emergency demonstration',
  },
  {
    icon: 'chatbubbles-outline',
    text: 'Direct, group and ride conversations with shared posts and activities',
  },
  {
    icon: 'person-outline',
    text: 'Profiles with activity identity, followers and visibility controls',
  },
  { icon: 'contrast-outline', text: 'Dark and light themes' },
];

const INCLUDED_LIVE: { icon: IconName; text: string }[] = [
  {
    icon: 'home-outline',
    text: 'Feed with stories, posts, reels, comments, likes and saves',
  },
  {
    icon: 'navigate-outline',
    text: 'Journey recording with real GPS, stop detection, summaries and analytics',
  },
  {
    icon: 'map-outline',
    text: 'Group rides with a live map, separation alerts and emergency (SOS) alerts to your group',
  },
  { icon: 'chatbubbles-outline', text: 'Direct, group and ride chats' },
  {
    icon: 'compass-outline',
    text: 'Explore stays, experiences and riding gear from partners',
  },
  {
    icon: 'people-outline',
    text: 'Communities, profiles, followers and visibility controls',
  },
];

const PLANNED: { name: string; role: string }[] = [
  { name: 'React Native', role: 'This mobile app (already in place)' },
  { name: 'NestJS · Node.js · TypeScript', role: 'API and business logic' },
  {
    name: 'PostgreSQL + PostGIS · Prisma',
    role: 'Accounts, content, routes and geospatial queries',
  },
  { name: 'Redis · Socket.IO', role: 'Live group positions and chat' },
  { name: 'S3-compatible object storage', role: 'Photos and video' },
  { name: 'FCM · APNs', role: 'Push notifications' },
];

const LEGAL_LIVE = {
  terms: {
    title: 'Terms of service',
    body: [
      `${BRAND.name} is in early testing. By using this build you agree to use it lawfully, to post only content you have the right to share, and to ride and drive safely: never use the app while operating a vehicle.`,
      'Group and emergency features help riders look out for each other but do not replace emergency services. In an emergency, call your local emergency number (112 in India).',
      'The full terms of service will be published in the app and on the website before public launch, and you will be asked to accept them then.',
    ],
  },
  privacy: {
    title: 'Privacy policy',
    body: [
      `${BRAND.name} stores your account, profile, posts, messages and recorded journeys on our servers so they work across sessions and devices.`,
      'Location is read only while you record a journey, or during a group ride after you turn on location sharing for that ride. Who sees a journey is set by its visibility (public, followers or only you).',
      'You can delete posts and journeys at any time. The full privacy policy, including retention and data export, will be published before public launch.',
    ],
  },
  licences: {
    title: 'Open-source licences',
    body: [
      'This app is built with open-source software, including React Native, Expo, React Navigation, Zustand, TanStack Query, React Hook Form, Zod and react-native-svg, each under its own permissive licence (mostly MIT).',
      'Typefaces: Outfit and Inter, both under the SIL Open Font License. Icons: Ionicons and Material Community Icons.',
    ],
  },
} as const;

const LEGAL_DEMO = {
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

const LEGAL = isLiveMode ? LEGAL_LIVE : LEGAL_DEMO;
type LegalKey = keyof typeof LEGAL_DEMO;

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
      <View style={{ alignItems: 'center', paddingTop: t.spacing.sm }}>
        <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 84 * 0.28 }}>
          <LogoMark size={84} background="transparent" color="#FFFFFF" />
        </LinearGradient>
        <Text
          variant="h1"
          style={{
            fontFamily: t.fonts.display,
            fontSize: 34,
            lineHeight: 42,
            letterSpacing: -1,
            marginTop: t.spacing.md,
          }}
        >
          {BRAND.name.toLowerCase()}
        </Text>
        <Text variant="bodyMedium" color="textSecondary" align="center" style={{ marginTop: 2 }}>
          {BRAND.tagline}
        </Text>
        <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md }}>
          <Badge label={`Version ${BRAND.version}`} />
          <Badge label={isLiveMode ? 'Beta' : 'Prototype'} tone="warning" icon="flask-outline" />
        </View>
        <Text variant="bodySm" color="textSecondary" align="center" style={{ marginTop: t.spacing.md, paddingHorizontal: t.spacing.md }}>
          {BRAND.description}
        </Text>
      </View>

      {isLiveMode ? (
        <Banner tone="info" icon="flask-outline" title="Early testing" text="You are using a test build. Features may change, and your feedback shapes what comes next." />
      ) : (
        <Banner
          tone="warning"
          icon="flask-outline"
          title={BRAND.phase}
          text="This build is a frontend prototype. It runs entirely on bundled demo data with simulated GPS. There is no backend, no real accounts, and nothing you do here leaves this device."
        />
      )}

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          What’s in this build
        </Text>
        <Card style={{ gap: t.spacing.md }}>
          {(isLiveMode ? INCLUDED_LIVE : INCLUDED).map((it) => (
            <View
              key={it.text}
              style={{
                flexDirection: 'row',
                gap: t.spacing.md,
                alignItems: 'center',
              }}
            >
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: t.radius.xs,
                  backgroundColor: t.colors.accentSoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name={it.icon} size={17} color="accent" />
              </View>
              <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
                {it.text}
              </Text>
            </View>
          ))}
        </Card>
      </View>

      {isLiveMode ? null : (
        <View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: t.spacing.sm,
              marginBottom: t.spacing.sm,
              marginLeft: t.spacing.xs,
            }}
          >
            <Text variant="micro" color="textMuted">
              Planned production architecture
            </Text>
            <Badge label="Not implemented" tone="neutral" />
          </View>
          <Card style={{ gap: t.spacing.md }}>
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
      )}

      <SettingsGroup title="Legal">
        <ListRow title="Terms of service" icon="document-text-outline" onPress={() => openSheet('terms')} />
        <ListRow title="Privacy policy" icon="shield-outline" onPress={() => openSheet('privacy')} />
        <ListRow title="Open-source licences" icon="code-slash-outline" onPress={() => openSheet('licences')} />
      </SettingsGroup>

      <Text variant="caption" color="textMuted" align="center">
        {BRAND.name} is a working name and may change before launch.
      </Text>

      <BottomSheet visible={sheet !== null} onClose={() => setSheet(null)} title={doc.title} scroll>
        <View
          style={{
            paddingHorizontal: t.spacing.lg,
            paddingBottom: t.spacing.md,
            gap: t.spacing.md,
          }}
        >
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
