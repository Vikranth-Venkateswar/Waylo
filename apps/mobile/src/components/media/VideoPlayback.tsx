import { VideoView, useVideoPlayer } from 'expo-video';
import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

interface VideoPlaybackProps {
  uri: string;
  /** Plays while true, pauses (keeping its position) while false. */
  playing: boolean;
  muted?: boolean;
  loop?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** One video file drawn edge to edge, without native controls (screens draw their own). */
export function VideoPlayback({ uri, playing, muted = false, loop = true, style }: VideoPlaybackProps) {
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

  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);

  return <VideoView player={player} style={style} contentFit="cover" nativeControls={false} />;
}
