import { LinearGradient } from 'expo-linear-gradient';
import React, { useMemo, useState } from 'react';
import { FlatList, Share, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, ChipRow, EmptyState, Header, PostTile, Skeleton, Text } from '../../components';
import { BRAND } from '../../constants/brand';
import { useHashtagPosts, useHashtags } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatCount } from '../../utils/format';

const GAP = 2;

export function HashtagScreen({ navigation, route }: ScreenProps<'Hashtag'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tag = route.params.tag.replace('#', '').toLowerCase();
  const { posts, isLoading } = useHashtagPosts(tag);
  const { hashtags } = useHashtags();
  const [following, setFollowing] = useState(false);

  const known = hashtags.find((h) => h.tag === tag);
  const related = useMemo(() => {
    const fromPosts = posts.flatMap((p) => p.hashtags);
    const sameCategory = known ? hashtags.filter((h) => h.category === known.category).map((h) => h.tag) : [];
    return [...new Set([...fromPosts, ...sameCategory])].filter((x) => x !== tag).slice(0, 10);
  }, [posts, hashtags, known, tag]);

  const tile = (width - GAP * 2) / 3;
  const count = known ? known.postCount : posts.length;

  const header = (
    <View style={{ paddingBottom: t.spacing.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: t.spacing.lg, paddingTop: 8 }}>
        <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', ...t.shadow.glow }}>
          <Text variant="display" color="onPrimary">
            #
          </Text>
        </LinearGradient>
        <View style={{ flex: 1 }}>
          <Text variant="h2" numberOfLines={1}>
            #{tag}
          </Text>
          <Text variant="bodySm" color="textSecondary" tabular>
            {formatCount(count)} post{count === 1 ? '' : 's'}
          </Text>
          <Button
            label={following ? 'Following' : 'Follow tag'}
            size="sm"
            variant={following ? 'secondary' : 'primary'}
            icon={following ? 'checkmark' : 'add'}
            style={{ marginTop: 10 }}
            onPress={() => {
              setFollowing((f) => !f);
              toast(following ? `Unfollowed #${tag}` : `Following #${tag} — top posts will appear in your feed`, 'success');
            }}
          />
        </View>
      </View>
      {related.length > 0 ? (
        <>
          <Text variant="micro" color="textMuted" style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xl, marginBottom: 8 }}>
            Related tags
          </Text>
          <ChipRow>
            {related.map((r) => (
              <Chip key={r} label={`#${r}`} size="sm" onPress={() => navigation.push('Hashtag', { tag: r })} />
            ))}
          </ChipRow>
        </>
      ) : null}
      {isLoading ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, marginTop: t.spacing.lg }}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} width={tile} height={tile} radius={4} />
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <Header
        title={`#${tag}`}
        actions={[{ icon: 'share-outline', label: 'Share hashtag', onPress: () => Share.share({ message: `Explore #${tag} on ${BRAND.name}` }).catch(() => undefined) }]}
      />
      <FlatList
        data={isLoading ? [] : posts}
        keyExtractor={(p) => p.id}
        numColumns={3}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={header}
        columnWrapperStyle={{ gap: GAP, marginBottom: GAP }}
        contentContainerStyle={{ paddingBottom: insets.bottom + t.spacing.xxl }}
        renderItem={({ item }) => <PostTile post={item} size={tile} />}
        ListEmptyComponent={
          isLoading ? undefined : (
            <EmptyState icon="pricetag-outline" title="No posts with this tag yet" message={`Be the first to share something with #${tag}.`} action="Create a post" onAction={() => navigation.navigate('CreatePost')} />
          )
        }
      />
    </View>
  );
}
