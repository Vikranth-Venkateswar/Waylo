import React from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState, Header, PostTile, Screen, Skeleton, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useSavedPosts } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../theme';

const GAP = 2;
const COLUMNS = 3;

export function SavedPostsScreen({ navigation }: ScreenProps<'SavedPosts'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { posts, isLoading } = useSavedPosts();
  const size = (width - GAP * (COLUMNS - 1)) / COLUMNS;

  return (
    <Screen>
      <Header title="Saved" subtitle={posts.length > 0 ? `${posts.length} ${posts.length === 1 ? 'post' : 'posts'} · only you can see these` : 'Only you can see what you save'} />
      {isLoading ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} width={size} height={size} radius={0} />
          ))}
        </View>
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(p) => p.id}
          numColumns={COLUMNS}
          columnWrapperStyle={{ gap: GAP }}
          contentContainerStyle={{ gap: GAP, paddingBottom: insets.bottom + t.spacing.xxl, flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => <PostTile post={item} size={size} radius={0} />}
          ListEmptyComponent={
            <EmptyState
              icon="bookmark-outline"
              title="Nothing saved yet"
              message="Tap the bookmark on any post, reel or journey to keep it here for later."
              action="Browse the feed"
              onAction={() => navigation.navigate('Main', { screen: 'Home' })}
            />
          }
          ListFooterComponent={
            posts.length > 0 && !isLiveMode ? (
              <Text variant="caption" color="textMuted" align="center" style={{ marginTop: 18 }}>
                Saved posts are stored on this device in the prototype.
              </Text>
            ) : undefined
          }
        />
      )}
    </Screen>
  );
}
