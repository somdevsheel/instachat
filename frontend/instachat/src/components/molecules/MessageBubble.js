/**
 * MessageBubble.js
 * + Story Reply Support
 * + Shared Post/Reel Support
 * + Attachment Support (photo/video)
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Image,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import colors from '../../theme/colors';
import SharedContentCard from './SharedContentCard';
import { messageStatus } from '@instachat/shared/src/utils/chatDisplay';
import { formatPrice } from '@instachat/shared/src/api/Marketplace.api';
import { useNavigation } from '@react-navigation/native';
import { ROUTES } from '../../navigation/routes.constants';

/** Short text for a quoted message. */
export const quotePreview = m => {
  if (!m || typeof m !== 'object' || m.deletedForEveryone) return 'Original message unavailable';
  if (m.text) return m.text;
  if (m.type === 'image' || m.attachment?.type === 'image') return 'Photo';
  if (m.type === 'video' || m.attachment?.type === 'video') return 'Video';
  return 'Message';
};

const MessageBubble = ({
  message,
  isOwnMessage,
  currentUserId,
  onOpenAttachment,
  onLongPress,
  onRemoveReaction,
  senderName,
}) => {
  const navigation = useNavigation();
  // Hidden while an unsend can still be undone.
  if (!message || message.pendingUnsend) return null;

  // Group events ("ann added bob"): a centered line, no bubble.
  if (message.type === 'system') {
    return <Text style={styles.system}>{message.text}</Text>;
  }

  /* =========================
     SHARED CONTENT DETECTION
  ========================= */
  const isSharedPost = message.type === 'shared_post' && message.sharedPost;
  const isSharedReel = message.type === 'shared_reel' && message.sharedReel;
  const isSharedContent = isSharedPost || isSharedReel;
  const attachment = message.attachment;

  /* =========================
     MESSAGE TEXT
  ========================= */
  let displayText = 'Message';

  if (message.deletedForEveryone) {
    displayText = 'This message was deleted';
  } else if (typeof message.text === 'string' && message.text.trim()) {
    displayText = message.text;
  } else if (isSharedContent || attachment) {
    displayText = '';
  }

  /* =========================
     STORY REPLY DETECTION
  ========================= */
  const isStoryReply =
    message.story &&
    (typeof message.story === 'object' ||
      typeof message.story === 'string');

  // ✅ SAFE ACCESS (populated OR id-only)
  const storyMediaUrl =
    typeof message.story === 'object'
      ? message.story?.media?.url || null
      : null;

  /* =========================
     READ STATUS
  ========================= */
  // ✓ sent · ✓✓ delivered · ✓✓ (coloured) seen
  const { status } = messageStatus(message, currentUserId);
  const isRead = isOwnMessage && status === 'seen';
  const isDelivered = isOwnMessage && status !== 'sent';

  /* =========================
     REPLY QUOTE + REACTIONS
  ========================= */
  const hasReply = message.replyTo != null && !message.deletedForEveryone;
  const quoted = hasReply && typeof message.replyTo === 'object' ? message.replyTo : null;

  const reactionCounts = new Map();
  for (const r of message.deletedForEveryone ? [] : message.reactions || []) {
    reactionCounts.set(r.emoji, (reactionCounts.get(r.emoji) || 0) + 1);
  }
  const myReaction = (message.reactions || []).find(r => String(r.user) === currentUserId)?.emoji;

  return (
    <Pressable
      onLongPress={message.deletedForEveryone ? undefined : () => onLongPress?.(message, myReaction)}
      delayLongPress={300}
      style={[styles.wrap, isOwnMessage ? styles.own : styles.other]}
    >
      {!!senderName && !isOwnMessage && <Text style={styles.senderName}>{senderName}</Text>}

      {/* ===== QUOTED MESSAGE (REPLY) ===== */}
      {hasReply && (
        <View style={styles.replyQuote}>
          {quoted?.sender?.username && !quoted.deletedForEveryone && (
            <Text style={styles.replyAuthor}>{quoted.sender.username}</Text>
          )}
          <Text style={styles.replyText} numberOfLines={2}>
            {quotePreview(quoted)}
          </Text>
        </View>
      )}

      {/* ===== MARKETPLACE LISTING ("Message seller") ===== */}
      {!!message.listing?._id && !message.deletedForEveryone && (
        <Pressable
          style={styles.listingCard}
          onPress={() => navigation.navigate(ROUTES.LISTING_DETAIL, { listingId: message.listing._id })}
          accessibilityRole="button"
          accessibilityLabel={`Listing: ${message.listing.title}`}
        >
          {!!message.listing.image && <Image source={{ uri: message.listing.image }} style={styles.listingImage} />}
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.listingTitle} numberOfLines={1}>{message.listing.title}</Text>
            <Text style={styles.listingPrice}>
              {message.listing.isSold ? 'Sold' : formatPrice(message.listing.price)}
            </Text>
          </View>
        </Pressable>
      )}

      {/* ===== SHARED CONTENT CARD ===== */}
      {isSharedContent && !message.deletedForEveryone && (
        <SharedContentCard
          type={message.type}
          post={message.sharedPost}
          reel={message.sharedReel}
          isOwnMessage={isOwnMessage}
        />
      )}

      {/* ===== ATTACHMENT (PHOTO/VIDEO) ===== */}
      {attachment && !message.deletedForEveryone && (
        <View style={styles.attachmentWrap}>
          {attachment.type === 'video' ? (
            <Video
              source={{ uri: attachment.variants?.original }}
              style={styles.attachment}
              resizeMode={ResizeMode.COVER}
              useNativeControls
            />
          ) : (
            <Pressable onPress={() => onOpenAttachment?.(attachment)}>
              <Image
                source={{ uri: attachment.variants?.original }}
                style={styles.attachment}
              />
            </Pressable>
          )}
        </View>
      )}

      {/* ===== BUBBLE (text, story reply, or deleted) ===== */}
      {(displayText || isStoryReply || message.deletedForEveryone) && (
        <View
          style={[
            styles.bubble,
            isOwnMessage ? styles.ownBubble : styles.otherBubble,
            (isSharedContent || attachment) && displayText && styles.sharedTextBubble,
          ]}
        >
          {/* ===== STORY REPLY PREVIEW ===== */}
          {isStoryReply && !isSharedContent && (
            <View style={styles.storyReplyContainer}>
              <View style={styles.storyReplyBar} />

              <View style={styles.storyReplyContent}>
                {storyMediaUrl && (
                  <Image
                    source={{ uri: storyMediaUrl }}
                    style={styles.storyThumbnail}
                  />
                )}

                <Text style={styles.storyReplyText}>
                  Replied to your story
                </Text>
              </View>
            </View>
          )}

          {/* ===== MESSAGE TEXT ===== */}
          {(!!displayText || message.deletedForEveryone) && (
            <Text
              style={[
                styles.text,
                message.deletedForEveryone && styles.deleted,
              ]}
            >
              {message.deletedForEveryone ? 'This message was deleted' : displayText}
            </Text>
          )}
        </View>
      )}

      {/* ===== REACTIONS ===== */}
      {reactionCounts.size > 0 && (
        <View style={styles.reactions}>
          {[...reactionCounts].map(([emoji, n]) => (
            <Pressable
              key={emoji}
              onPress={emoji === myReaction ? () => onRemoveReaction?.(message) : undefined}
              style={[styles.reactionChip, emoji === myReaction && styles.reactionChipMine]}
            >
              <Text style={styles.reactionEmoji}>{emoji}</Text>
              {n > 1 && <Text style={styles.reactionCount}>{n}</Text>}
            </Pressable>
          ))}
        </View>
      )}

      {/* ===== META ===== */}
      <View style={styles.meta}>
        <Text style={styles.time}>
          {new Date(message.createdAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </Text>

        {isOwnMessage && (
          <Text
            style={[styles.tick, isRead && styles.tickRead]}
            accessibilityLabel={isRead ? 'Seen' : isDelivered ? 'Delivered' : 'Sent'}
          >
            {isDelivered ? '✓✓' : '✓'}
          </Text>
        )}
      </View>
    </Pressable>
  );
};

export default MessageBubble;

/* =========================
   STYLES
========================= */
const styles = StyleSheet.create({
  listingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    marginBottom: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  listingImage: { width: 40, height: 40, borderRadius: 6 },
  listingTitle: { color: '#fff', fontWeight: '700', fontSize: 13 },
  listingPrice: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  wrap: { marginBottom: 10, maxWidth: '80%' },
  own: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  other: { alignSelf: 'flex-start', alignItems: 'flex-start' },

  bubble: {
    padding: 12,
    borderRadius: 20,
    minWidth: 50,
  },
  ownBubble: {
    backgroundColor: colors.accent,
    borderBottomRightRadius: 2,
  },
  otherBubble: {
    backgroundColor: colors.surfaceRaised,
    borderBottomLeftRadius: 2,
  },
  sharedTextBubble: {
    marginTop: 4,
    borderRadius: 16,
  },

  /* ===== ATTACHMENT ===== */
  attachmentWrap: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  attachment: {
    width: 220,
    height: 220,
    backgroundColor: colors.surfaceRaised,
  },

  /* ===== STORY REPLY ===== */
  storyReplyContainer: {
    marginBottom: 6,
  },
  storyReplyBar: {
    width: 3,
    height: '100%',
    backgroundColor: colors.textFaint,
    position: 'absolute',
    left: -6,
    top: 0,
    bottom: 0,
    borderRadius: 2,
  },
  storyReplyContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  storyThumbnail: {
    width: 28,
    height: 40,
    borderRadius: 6,
    marginRight: 8,
    backgroundColor: colors.bg,
  },
  storyReplyText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },

  system: {
    alignSelf: 'center',
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 12,
    marginVertical: 8,
    paddingHorizontal: 24,
  },
  senderName: { fontSize: 11, color: colors.textSecondary, marginBottom: 2, marginLeft: 4 },

  /* ===== REPLY QUOTE ===== */
  replyQuote: {
    borderLeftWidth: 3,
    borderLeftColor: colors.accentLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 4,
    maxWidth: 240,
  },
  replyAuthor: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  replyText: { fontSize: 12, color: colors.textSecondary },

  /* ===== REACTIONS ===== */
  reactions: { flexDirection: 'row', marginTop: -6 },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginRight: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
  },
  reactionChipMine: { borderColor: colors.accent },
  reactionEmoji: { fontSize: 13 },
  reactionCount: { fontSize: 11, color: colors.textSecondary, marginLeft: 2 },

  /* ===== TEXT ===== */
  text: {
    fontSize: 16,
    color: '#fff',
  },
  deleted: {
    fontStyle: 'italic',
    opacity: 0.7,
  },

  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  time: {
    fontSize: 10,
    color: colors.textFaint,
    marginRight: 6,
  },
  tick: {
    fontSize: 12,
    color: colors.textFaint,
  },
  tickRead: {
    color: colors.accent,
    fontWeight: '600',
  },
});
