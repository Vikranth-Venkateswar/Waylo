import React, { memo, useState } from 'react';
import { Linking, View, useWindowDimensions } from 'react-native';
import { adsApi } from '../../services/http/ads';
import { REPORT_REASONS, reportsApi, type ReportReason, type ReportTarget } from '../../services/http/reports';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { SponsoredAd } from '../../types/models';
import { MediaView, mediaAspect } from '../media/MediaView';
import { Avatar } from '../ui/Avatar';
import { Button, PressableScale } from '../ui/Buttons';
import { Icon } from '../ui/Icon';
import { BottomSheet } from '../ui/Overlays';
import { Text } from '../ui/Text';

/** Records the tap, then opens the advertiser's page in the browser. */
export function openAd(ad: SponsoredAd) {
  if (!ad.ctaUrl) return;
  void adsApi.click(ad.id).catch(() => undefined);
  Linking.openURL(ad.ctaUrl).catch(() => toast('That link could not be opened', 'danger'));
}

const reported = new Set<string>();
/** Tells the server the ad was on screen. Once per ad per app session; the server also ignores repeats. */
export function recordAdImpression(adId: string) {
  if (reported.has(adId)) return;
  reported.add(adId);
  adsApi.impression(adId).catch(() => reported.delete(adId));
}

/** A sponsored card in the home feed. Laid out like a post, always carrying the sponsor's label. */
export const AdCard = memo(function AdCard({ ad }: { ad: SponsoredAd }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const open = () => openAd(ad);
  return (
    <View style={{ backgroundColor: t.colors.bg, paddingBottom: 14 }} accessibilityLabel={`${ad.label}: ${ad.headline}, from ${ad.sponsor.name}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}>
        <Avatar user={{ name: ad.sponsor.name, avatarSeed: 0, avatarUri: ad.sponsor.logoUri }} size={38} />
        <View style={{ flex: 1 }}>
          <Text variant="label" numberOfLines={1}>
            {ad.sponsor.name}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="megaphone-outline" size={11} color="textMuted" />
            <Text variant="caption" color="textMuted">
              {ad.label}
            </Text>
          </View>
        </View>
      </View>
      {ad.media ? (
        <PressableScale onPress={open} scaleTo={1} disabled={!ad.ctaUrl} accessibilityLabel={ad.ctaLabel ?? 'Open sponsor link'}>
          <MediaView media={ad.media} style={{ width, height: width / mediaAspect(ad.media, 1, 1.91) }} showVideoBadge={false} />
        </PressableScale>
      ) : null}
      <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: 12, gap: 4 }}>
        <Text variant="title">{ad.headline}</Text>
        {ad.body ? (
          <Text variant="body" color="textSecondary">
            {ad.body}
          </Text>
        ) : null}
        {ad.ctaUrl ? <Button label={ad.ctaLabel ?? 'Learn more'} variant="secondary" size="sm" icon="open-outline" onPress={open} style={{ alignSelf: 'flex-start', marginTop: 8 }} /> : null}
      </View>
    </View>
  );
});

/** Asks why something is being reported, then sends it to the moderation team (live mode). */
export function ReportSheet({ visible, onClose, targetType, targetId, title = 'Report' }: { visible: boolean; onClose: () => void; targetType: ReportTarget; targetId: string; title?: string }) {
  const t = useTheme();
  const [sending, setSending] = useState(false);

  const send = async (reason: ReportReason) => {
    if (sending) return;
    setSending(true);
    try {
      const res = await reportsApi.create({ targetType, targetId, reason });
      toast(res?.alreadyReported ? 'You have already reported this. Our team is reviewing it.' : 'Thanks. Your report was sent to our moderation team.', 'success');
    } catch (e) {
      toast(errorMessage(e, 'Your report could not be sent. Try again.'), 'danger');
    } finally {
      setSending(false);
      onClose();
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={title} subtitle="Why are you reporting this? The person is not told who reported them." scroll>
      <View style={{ paddingVertical: 4, opacity: sending ? 0.5 : 1 }}>
        {REPORT_REASONS.map((r) => (
          <PressableScale key={r.value} scaleTo={0.99} disabled={sending} onPress={() => send(r.value)} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.lg, minHeight: 50 }}>
            <Text variant="bodyMedium" style={{ flex: 1 }}>
              {r.label}
            </Text>
            <Icon name="chevron-forward" size={16} color="textMuted" />
          </PressableScale>
        ))}
      </View>
    </BottomSheet>
  );
}
