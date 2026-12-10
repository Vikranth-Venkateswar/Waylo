import { VideoView, useVideoPlayer } from 'expo-video';
import React, { useEffect, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

interface VideoPlaybackProps {
  uri: string;
  /** Plays while true, pauses (keeping its position) while false. */
  playing: boolean;
  muted?: boolean;
  loop?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Called once, when the video first starts playing or turns out not to load (so callers never wait forever). */
  onStart?: () => void;
}

/** One video file drawn edge to edge, without native controls (screens draw their own). */
export function VideoPlayback({ uri, playing, muted = false, loop = true, style, onStart }: VideoPlaybackProps) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = loop;
    p.muted = muted;
  });

  useEffect(() => {
    // expo-video players are configured by assigning their properties (its documented API).
    // eslint-disable-next-line react-hooks/immutability
    player.muted = muted;
    player.loop = loop;
  }, [player, muted, loop]);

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
      if (status === 'error') fire();
    });
    return () => {
      playingSub.remove();
      statusSub.remove();
    };
  }, [player]);

  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);

  return <VideoView player={player} style={style} contentFit="cover" nativeControls={false} />;
}
