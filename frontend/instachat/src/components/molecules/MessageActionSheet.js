/**
 * Long-press menu for a chat message: react, reply, unsend (own
 * messages) and delete for me. A sheet rather than Alert.alert, which
 * shows at most three buttons on Android.
 */
import React from 'react';
import { Modal, Pressable, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MESSAGE_REACTIONS } from '@instachat/shared/src/redux/slices/chatSlice';
import colors from '../../theme/colors';

const MessageActionSheet = ({
  message,
  isOwnMessage,
  myReaction,
  onReact,
  onReply,
  onUnsend,
  onDeleteForMe,
  onClose,
}) => {
  const act = fn => () => {
    onClose();
    fn(message);
  };

  return (
    <Modal visible={!!message} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.reactions}>
            {MESSAGE_REACTIONS.map(emoji => (
              <TouchableOpacity
                key={emoji}
                style={[styles.reaction, emoji === myReaction && styles.reactionSelected]}
                onPress={() => {
                  onClose();
                  onReact(message, emoji === myReaction ? null : emoji);
                }}
                accessibilityLabel={emoji === myReaction ? `Remove ${emoji}` : `React ${emoji}`}
              >
                <Text style={styles.reactionText}>{emoji}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.item} onPress={act(onReply)}>
            <Text style={styles.itemText}>Reply</Text>
          </TouchableOpacity>
          {isOwnMessage && (
            <TouchableOpacity style={styles.item} onPress={act(onUnsend)}>
              <Text style={[styles.itemText, styles.danger]}>Unsend</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.item} onPress={act(onDeleteForMe)}>
            <Text style={[styles.itemText, styles.danger]}>Delete for me</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.item} onPress={onClose}>
            <Text style={[styles.itemText, styles.cancel]}>Cancel</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export default MessageActionSheet;

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingBottom: 24,
  },
  reactions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
  },
  reaction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionSelected: { backgroundColor: colors.surfaceRaised },
  reactionText: { fontSize: 26 },
  item: { paddingVertical: 14, paddingHorizontal: 20 },
  itemText: { fontSize: 16, color: colors.textPrimary },
  danger: { color: colors.danger },
  cancel: { color: colors.textSecondary },
});
