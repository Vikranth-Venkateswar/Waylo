import React, { useMemo } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { BRAND } from '../../constants/brand';
import { useTheme } from '../../theme';
import type { Media } from '../../types/models';
import { formatClock } from '../../utils/format';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { SceneImage } from './SceneImage';
import { VideoPlayback } from './VideoPlayback';
import { currentConnection } from './videoNetwork';
import { pickVideoUri } from './videoSource';

interface MediaViewProps {
  /** Missing media (a post whose upload never finished, a locked post) draws an empty surface. */
  media: Media | undefined;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** Show the play glyph and duration for videos (default true). */
  showVideoBadge?: boolean;
  /** Videos: play the video itself instead of showing its poster frame. */
  play?: boolean;
  muted?: boolean;
  /** Videos that play: called when playback actually starts (or the video fails to load). */
  onVideoStart?: () => void;
}

const isRemote = (uri: string) => /^https?:\/\//i.test(uri);

/** Renders any `Media`: bundled illustrated scenes, device / remote photos, and videos (poster frame, or playing). */
export function MediaView({ media, style, radius = 0, showVideoBadge = true, play, muted, onVideoStart }: MediaViewProps) {
  const t = useTheme();
  // Chosen once per file, so a network change mid-video does not restart it.
  const mediaType = media?.type;
  const fileUri = media?.uri;
  const lowUri = media?.uriLow;
  const videoUri = useMemo(() => (mediaType === 'video' ? pickVideoUri({ uri: fileUri, uriLow: lowUri }, currentConnection()) : undefined), [mediaType, fileUri, lowUri]);
  if (!media) {
    return (
      <View style={[{ overflow: 'hidden', borderRadius: radius, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }, style]}>
        <Icon name="image-outline" size={22} color="textMuted" />
      </View>
    );
  }
  return (
    <View style={[{ overflow: 'hidden', borderRadius: radius, backgroundColor: t.colors.surfaceAlt }, style]}>
      {media.type === 'video' && media.uri && (play !== undefined || !isRemote(media.uri)) && !(play === undefined && media.posterUri) ? (
        // A playing video, or a just-picked one on this phone (its first frame stands in for a poster).
        <VideoPlayback uri={videoUri ?? media.uri} posterUri={media.posterUri} playing={!!play} muted={muted ?? !play} style={{ width: '100%', height: '100%' }} onStart={onVideoStart} />
      ) : media.type === 'video' && media.posterUri ? (
        <Image source={{ uri: media.posterUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      ) : media.type === 'video' && media.uri ? (
        // A server video still being processed has no poster yet.
        <View style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: '#000000' }}>
          <Icon name="videocam-outline" size={26} color="#FFFFFF" />
        </View>
      ) : media.uri ? (
        <Image source={{ uri: media.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      ) : (
        <SceneImage scene={media.scene ?? 'mountainRoad'} seed={media.seed} style={{ width: '100%', height: '100%' }} />
      )}
      {media.type === 'video' && showVideoBadge ? (
        <View style={{ position: 'absolute', top: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.55)' }}>
          <Icon name="play" size={10} color="#FFFFFF" />
          {media.durationSec ? (
            <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 10.5, color: '#FFFFFF' }}>{formatClock(media.durationSec)}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Aspect ratio to display a media item at, clamped to feed-friendly bounds. */
export const mediaAspect = (m: Media | undefined, min = 0.8, max = 1.91) => Math.max(min, Math.min(max, m?.aspect ?? 0.8));

/**
 * Brand mark: a route that draws a "W" and ends in a location dot.
 * Rename the product in `constants/brand.ts`; the wordmark follows.
 */
export function LogoMark({ size = 40, color, background }: { size?: number; color?: string; background?: string }) {
  const t = useTheme();
  const fg = color ?? t.colors.onPrimary;
  const bg = background ?? t.colors.primary;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size * 0.66} height={size * 0.66} viewBox="0 0 48 48">
        <Path d="M6 13 L15 37 L24 19 L33 37 L39.5 19.5" stroke={fg} strokeWidth={5.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={41.5} cy={12} r={4.6} fill={fg} />
      </Svg>
    </View>
  );
}

export function Logo({ size = 28, showMark = true }: { size?: number; showMark?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.3 }}>
      {showMark ? <LogoMark size={size * 1.15} /> : null}
      <Text style={{ fontFamily: t.fonts.display, fontSize: size, lineHeight: size * 1.2, letterSpacing: -0.8, color: t.colors.text }}>{BRAND.name.toLowerCase()}</Text>
    </View>
  );
}
