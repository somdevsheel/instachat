import { describe, it, expect } from 'vitest';
import {
  chatTitle,
  otherParticipant,
  isGroupAdmin,
  lastMessagePreview,
  messageStatus,
  messageStatusLabel,
  presenceLabel,
} from '../utils/chatDisplay';

const me = { _id: 'me', username: 'me' };
const p = (n) => ({ _id: n, username: n });

describe('chat display', () => {
  it('1-to-1 chats show the other person', () => {
    const chat = { participants: [me, p('ann')] };
    expect(otherParticipant(chat, 'me').username).toBe('ann');
    expect(chatTitle(chat, 'me')).toBe('ann');
  });

  it('groups show their name, else the members', () => {
    expect(chatTitle({ isGroup: true, groupName: 'Trip', participants: [me] }, 'me')).toBe('Trip');
    expect(chatTitle({ isGroup: true, participants: [me, p('a'), p('b')] }, 'me')).toBe('a, b');
    expect(chatTitle({ isGroup: true, participants: [me, p('a'), p('b'), p('c'), p('d')] }, 'me')).toBe(
      'a, b and 2 others'
    );
    expect(otherParticipant({ isGroup: true, participants: [me, p('a')] }, 'me')).toBeNull();
  });

  it('admins and previews', () => {
    const g = { isGroup: true, admins: ['me'], lastMessage: { text: 'hi', sender: p('ann') } };
    expect(isGroupAdmin(g, 'me')).toBe(true);
    expect(isGroupAdmin(g, 'ann')).toBe(false);
    expect(lastMessagePreview(g, 'me')).toBe('ann: hi');
    expect(lastMessagePreview({ ...g, lastMessage: { text: 'yo', sender: 'me' } }, 'me')).toBe('You: yo');
    expect(lastMessagePreview({ ...g, lastMessage: { type: 'system', text: 'ann added bob' } }, 'me')).toBe(
      'ann added bob'
    );
    expect(lastMessagePreview({ lastMessage: { type: 'image', sender: p('ann') } }, 'me')).toBe('Sent a photo');
  });
});

describe('messageStatus', () => {
  const me = 'me';
  it('is sent, then delivered, then seen', () => {
    const m = { readBy: [{ user: me }], deliveredTo: [] };
    expect(messageStatus(m, me)).toEqual({ status: 'sent', count: 0 });
    m.deliveredTo.push({ user: 'b' });
    expect(messageStatus(m, me)).toEqual({ status: 'delivered', count: 1 });
    m.readBy.push({ user: { _id: 'b' } }, { user: 'c' });
    expect(messageStatus(m, me)).toEqual({ status: 'seen', count: 2 });
    expect(messageStatusLabel(messageStatus(m, me), true)).toBe('Seen by 2');
    expect(messageStatusLabel(messageStatus(m, me), false)).toBe('Seen');
  });

  it('labels presence', () => {
    expect(presenceLabel({ online: true })).toBe('Active now');
    expect(presenceLabel({ online: false, lastSeen: '5 minutes ago' })).toBe('Active 5 minutes ago');
    expect(presenceLabel({ online: false, lastSeen: null })).toBe('');
  });
});
