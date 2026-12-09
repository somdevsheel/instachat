import { describe, it, expect } from 'vitest';
import { notificationText, notificationIds, notificationActors } from '../utils/notificationDisplay';

const a = (n) => ({ _id: n, username: n });

describe('notification display', () => {
  it('names one, two or many people', () => {
    expect(notificationText({ type: 'like', sender: a('ann') })).toEqual({ who: 'ann', what: 'liked your post' });
    expect(notificationText({ type: 'like', actors: [a('ann'), a('bob')], actorCount: 2 }).who).toBe('ann and bob');
    expect(notificationText({ type: 'like', actors: [a('ann'), a('bob'), a('cy')], actorCount: 3 }).who).toBe(
      'ann and 2 others'
    );
    expect(notificationText({ type: 'like', actors: [a('ann'), a('bob')], actorCount: 13 }).who).toBe(
      'ann and 12 others'
    );
    expect(notificationText({ type: 'comment', sender: a('x'), message: 'replied to your comment' }).what).toBe(
      'replied to your comment'
    );
  });

  it('falls back for plain (socket) notifications', () => {
    expect(notificationIds({ _id: '1' })).toEqual(['1']);
    expect(notificationIds({ _id: '1', ids: ['1', '2'] })).toEqual(['1', '2']);
    expect(notificationActors({ sender: a('ann') })).toHaveLength(1);
  });
});
