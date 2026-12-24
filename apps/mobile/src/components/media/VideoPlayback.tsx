import { NavigationContext } from '@react-navigation/native';
import { VideoView, useVideoPlayer, type VideoSource } from 'expo-video';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { IDLE_BUFFER_SEC, PLAYING_BUFFER_SEC } from './videoSource';

interface VideoPlaybackProps {
  uri: string;
  /** Plays while true, pauses (keeping its position) while false. */
  playing: boolean;
  muted?: boolean;
  loop?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Still frame shown until the first video frame is drawn, so there is never a black flash. */
  posterUri?: string;
  /** Called once, when the video first starts playing or turns out not to load (so callers never wait forever). */
  onStart?: () => void;
}

/** True while the screen showing this video is the focused one (always true outside a navigator). */
function useScreenFocused(): boolean {
  const nav = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => nav?.isFocused() ?? true);
  useEffect(() => {
    if (!nav) return;
    const offFocus = nav.addListener('focus', () => setFocused(true));
    const offBlur = nav.addListener('blur', () => setFocused(false));
    return () => {
      offFocus();
      offBlur();
    };
  }, [nav]);
  return focused;
}

/**
 * One video file drawn edge to edge, without native controls (screens draw their own).
 *
 * Data use is kept small on purpose: files are cached on the phone (a looping
 * reel downloads once), only a few seconds are buffered ahead (a paused or
 * upcoming video buffers just its opening), playback pauses when the app goes
 * to the background (expo-video's default) or another screen is pushed on top.
 */
export function VideoPlayback({ uri, playing, muted = false, loop = true, style, posterUri, onStart }: VideoPlaybackProps) {
  // Bunny Stream videos are adaptive HLS (quality follows the connection). expo-video cannot cache HLS on iOS.
  const source = useMemo<VideoSource>(() => {
    const remote = /^https?:\/\//i.test(uri);
    const hls = /\.m3u8(\?|$)/i.test(uri);
    return { uri, useCaching: remote && !(hls && Platform.OS === 'ios') };
  }, [uri]);
  const player = useVideoPlayer(source, (p) => {
    p.loop = loop;
    p.muted = muted;
    p.staysActiveInBackground = false;
  });
  const focused = useScreenFocused();
  const active = playing && focused;
  // Remembered per file, so a new source shows its poster again until its own first frame.
  const [frameFor, setFrameFor] = useState<string | null>(null);
  const firstFrame = frameFor === uri;

  useEffect(() => {
    // expo-video players are configured by assigning their properties (its documented API).
    // eslint-disable-next-line react-hooks/immutability
    player.muted = muted;
    player.loop = loop;
  }, [player, muted, loop]);

  useEffect(() => {
    const ahead = active ? PLAYING_BUFFER_SEC : IDLE_BUFFER_SEC;
    try {
      // eslint-disable-next-line react-hooks/immutability
      player.bufferOptions = { preferredForwardBufferDuration: ahead, minBufferForPlayback: Math.min(1.5, ahead) };
    } catch {
      // Older native module without buffer control: keep its defaults.
    }
  }, [player, active]);

  const onStartRef = useRef(onStart);
  useEffect(() => {
    onStartRef.current = onStart;
  }, [onStart]);
  useEffect(() => {
    let started = false;
    const fire = () => {
      if (started) return;
      started = true;
      onStartRef.current?.();
    };
    const playingSub = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) fire();
    });
    const statusSub = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') {
        fire();
        setFrameFor(uri); // show whatever the view has rather than a poster forever
      }
    });
    return () => {
      playingSub.remove();
      statusSub.remove();
    };
  }, [player, uri]);

  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [player, active]);

  return (
    <View style={[{ overflow: 'hidden' }, style]}>
      <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="cover" nativeControls={false} onFirstFrameRender={() => setFrameFor(uri)} />
      {posterUri && !firstFrame ? <Image source={{ uri: posterUri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} resizeMode="cover" /> : null}
    </View>
  );
}
