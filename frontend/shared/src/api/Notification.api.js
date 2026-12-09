import api from '../services/api';

export const getNotifications = async (page = 1, limit = 20) => {
  const res = await api.get(`/notifications?page=${page}&limit=${limit}`);
  return res.data;
};

export const getUnreadCount = async () => {
  const res = await api.get('/notifications/unread-count');
  return res.data;
};

export const markNotificationAsRead = async (notificationId) => {
  const res = await api.put(`/notifications/${notificationId}/read`);
  return res.data;
};

export const markAllNotificationsAsRead = async () => {
  const res = await api.put('/notifications/read/all');
  return res.data;
};

export const deleteNotification = async (notificationId) => {
  const res = await api.delete(`/notifications/${notificationId}`);
  return res.data;
};
/** Marks every notification a grouped item stands for. */
export const markNotificationsAsRead = async (ids) => {
  const res = await api.put('/notifications/read', { ids });
  return res.data;
};

/** { likes: { inApp, push }, comments, follows, mentions, reposts, messages } */
export const getNotificationSettings = async () => {
  const res = await api.get('/notifications/settings');
  return res.data;
};

/** Partial update, e.g. { likes: { push: false } }. Returns the full settings. */
export const updateNotificationSettings = async (changes) => {
  const res = await api.patch('/notifications/settings', changes);
  return res.data;
};
