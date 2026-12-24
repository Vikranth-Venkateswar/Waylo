import React, { useMemo, useRef, useState } from 'react';
import { FlatList, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityEmbed,
  Avatar,
  Caption,
  EmptyState,
  FollowButton,
  GroupEmbed,
  Header,
  Icon,
  IconButton,
  LoadingState,
  PostActions,
  PostMedia,
  PostMenu,
  PressableScale,
  Screen,
  Text,
  UserName,
} from '../../components';
import { useComments, usePost } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useMe, isMe } from '../../stores/authStore';
import { useIsFollowing, usePostInteraction, useSocialStore } from '../../stores/socialStore';
import { useTheme } from '../../theme';
import type { Comment, Post } from '../../types/models';
import { formatCount, formatDateTime, timeAgo } from '../../utils/format';

interface Row {
  comment: Comment;
  isReply: boolean;
}

function CommentRow({ row, onReply, onProfile }: { row: Row; onReply: (c: Comment) => void; onProfile: (userId: string) => void }) {
  const t = useTheme();
  const { comment: c, isReply } = row;
  const liked = useSocialStore((s) => !!s.likedComments[c.id]);
  const toggle = useSocialStore((s) => s.toggleCommentLike);
  const likes = c.likeCount + (liked ? 1 : 0);
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingLeft: t.spacing.lg + (isReply ? 42 : 0), paddingRight: 6, paddingVertical: 8 }}>
      <Avatar user={c.author} size={isReply ? 28 : 34} onPress={() => onProfile(c.author.id)} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <PressableScale onPress={() => onProfile(c.author.id)} scaleTo={0.98} hitSlop={4} style={{ flexShrink: 1 }}>
            <UserName user={c.author} showHandle />
          </PressableScale>
          <Text variant="caption" color="textMuted">
            {timeAgo(c.createdAt)}
          </Text>
        </View>
        <Text variant="body" style={{ marginTop: 1 }}>
          {c.text}
        </Text>
        <View style={{ flexDirection: 'row', gap: 16, marginTop: 4 }}>
          {likes > 0 ? (
            <Text variant="caption" color="textMuted">
              {formatCount(likes)} {likes === 1 ? 'like' : 'likes'}
            </Text>
          ) : null}
          <PressableScale onPress={() => onReply(c)} hitSlop={8} accessibilityLabel={`Reply to ${c.author.username}`}>
            <Text variant="caption" color="textSecondary" style={{ fontFamily: t.fonts.bodySemi }}>
              Reply
            </Text>
          </PressableScale>
        </View>
      </View>
      <IconButton
        icon={liked ? 'heart' : 'heart-outline'}
        size={36}
        color={liked ? t.colors.danger : 'textMuted'}
        onPress={() => toggle(c.id)}
        accessibilityLabel={liked ? 'Unlike comment' : 'Like comment'}
      />
    </View>
  );
}

function PostBody({ post, onComment }: { post: Post; onComment: () => void }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const { liked } = usePostInteraction(post);
  const toggleLike = useSocialStore((s) => s.toggleLike);
  return (
    <View>
      <PostMedia
        post={post}
        width={width}
        onDoubleTap={() => {
          if (!liked) toggleLike(post.id);
        }}
      />
      {post.activity ? <ActivityEmbed activity={post.activity} style={{ marginHorizontal: t.spacing.lg, marginTop: 12 }} /> : null}
      {post.group ? <GroupEmbed group={post.group} style={{ marginHorizontal: t.spacing.lg, marginTop: 12 }} /> : null}
      <PostActions post={post} onComment={onComment} style={{ marginTop: 4 }} />
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        {post.locked ? (
          <Text variant="bodySm" color="textSecondary">
            <Text variant="label">{post.author.username} </Text>
            shared a post for subscribers.
          </Text>
        ) : (
          <Caption post={post} />
        )}
        <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
          {formatDateTime(post.createdAt)}
          {post.viewCount ? ` · ${formatCount(post.viewCount)} views` : ''}
        </Text>
      </View>
      <View style={{ height: 1, backgroundColor: t.colors.border, marginTop: 14 }} />
      <Text variant="h3" style={{ paddingHorizontal: t.spacing.lg, paddingTop: 14, paddingBottom: 4 }}>
        Comments
      </Text>
    </View>
  );
}

export function PostDetailScreen({ route, navigation }: ScreenProps<'PostDetail'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { postId, focusComment } = route.params;
  const { post, isLoading } = usePost(postId);
  // Comments on exclusive content are for subscribers: they are not requested until the post is known to be unlocked.
  const { comments } = useComments(postId, !!post && !post.locked);
  const me = useMe();
  const addComment = useSocialStore((s) => s.addComment);
  const following = useIsFollowing(post?.author.id ?? '');
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [menu, setMenu] = useState(false);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const list = useRef<FlatList<Row>>(null);

  // Top-level comments in order, each followed by its replies.
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const ids = new Set(comments.map((c) => c.id));
    for (const c of comments) {
      if (c.parentId && ids.has(c.parentId)) continue;
      out.push({ comment: c, isReply: false });
      for (const r of comments) if (r.parentId === c.id) out.push({ comment: r, isReply: true });
    }
    return out;
  }, [comments]);

  const openProfile = (userId: string) => navigation.push('UserProfile', { userId });

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    // Replies to a reply attach to the same top-level thread.
    addComment(postId, value, replyTo ? (replyTo.parentId ?? replyTo.id) : undefined);
    const wasReply = !!replyTo;
    setText('');
    setReplyTo(null);
    if (!wasReply) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 150);
  };

  const startReply = (c: Comment) => {
    setReplyTo(c);
    setText((cur) => (cur.trim() ? cur : `@${c.author.username} `));
    input.current?.focus();
  };

  if (!post) {
    return (
      <Screen>
        <Header title="Post" />
        {isLoading ? <LoadingState /> : <EmptyState icon="alert-circle-outline" title="Post unavailable" message="This post may have been deleted." action="Go back" onAction={() => navigation.goBack()} />}
      </Screen>
    );
  }

  const isMine = isMe(post.author.id);
  const canSend = text.trim().length > 0;

  return (
    <Screen keyboard>
      <Header
        center={
          <PressableScale onPress={() => openProfile(post.author.id)} scaleTo={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar user={post.author} size={34} />
            <View style={{ flexShrink: 1 }}>
              <UserName user={post.author} showHandle />
              <Text variant="caption" color="textMuted" numberOfLines={1}>
                {post.location ?? timeAgo(post.createdAt)}
              </Text>
            </View>
          </PressableScale>
        }
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {!following && !isMine ? <FollowButton user={post.author} /> : null}
            <IconButton icon="ellipsis-horizontal" onPress={() => setMenu(true)} accessibilityLabel="Post options" size={44} />
          </View>
        }
      />
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={(r) => r.comment.id}
        renderItem={({ item }) => <CommentRow row={item} onReply={startReply} onProfile={openProfile} />}
        ListHeaderComponent={<PostBody post={post} onComment={() => input.current?.focus()} />}
        ListEmptyComponent={
          post.locked ? (
            <EmptyState icon="lock-closed-outline" title="Comments are for subscribers" message={`Subscribe to ${post.author.name} to read and join the conversation.`} style={{ paddingVertical: 28 }} />
          ) : (
            <EmptyState icon="chatbubble-ellipses-outline" title="No comments yet" message="Start the conversation." style={{ paddingVertical: 28 }} />
          )
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 16 }}
      />
      <View style={{ display: post.locked ? 'none' : 'flex', borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.bg, paddingBottom: Math.max(insets.bottom, 8) }}>
        {replyTo ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: t.spacing.lg, paddingRight: 6, height: 34, backgroundColor: t.colors.surfaceAlt }}>
            <Text variant="caption" color="textSecondary" style={{ flex: 1 }} numberOfLines={1}>
              Replying to @{replyTo.author.username}
            </Text>
            <IconButton icon="close" size={30} color="textMuted" onPress={() => setReplyTo(null)} accessibilityLabel="Cancel reply" />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: t.spacing.md, paddingTop: 8 }}>
          <Avatar user={me} size={36} style={{ marginBottom: 4 }} />
          <View style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceAlt, paddingHorizontal: t.spacing.lg, justifyContent: 'center' }}>
            <TextInput
              ref={input}
              value={text}
              onChangeText={setText}
              autoFocus={!!focusComment && !post.locked}
              placeholder={`Comment as ${me.username}…`}
              placeholderTextColor={t.colors.textMuted}
              selectionColor={t.colors.accent}
              multiline
              style={{ color: t.colors.text, fontFamily: t.typography.body.fontFamily, fontSize: t.typography.body.fontSize, paddingVertical: 10 }}
              accessibilityLabel="Write a comment"
            />
          </View>
          <PressableScale
            onPress={submit}
            disabled={!canSend}
            haptic
            accessibilityLabel="Post comment"
            accessibilityState={{ disabled: !canSend }}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: canSend ? t.colors.primary : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="arrow-up" size={20} color={canSend ? t.colors.onPrimary : t.colors.textMuted} />
          </PressableScale>
        </View>
      </View>
      <PostMenu post={post} visible={menu} onClose={() => setMenu(false)} onDeleted={() => navigation.goBack()} />
    </Screen>
  );
}
