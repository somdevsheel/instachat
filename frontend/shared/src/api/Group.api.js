import api from '../services/api';

const query = (params) => {
  const q = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  });
  const s = q.toString();
  return s ? `?${s}` : '';
};
export { query as buildQuery };

/** { q?, filter?: 'mine', page?, limit? } */
export const getGroups = async (params = {}) => {
  const res = await api.get(`/groups${query(params)}`);
  return res.data;
};

export const createGroup = async ({ name, description, coverImageKey }) => {
  const res = await api.post('/groups', { name, description, coverImageKey });
  return res.data;
};

export const getGroupById = async (groupId) => {
  const res = await api.get(`/groups/${groupId}`);
  return res.data;
};

/** Admins: { name?, description?, coverImageKey? (null removes the cover) } */
export const updateGroup = async (groupId, changes) => {
  const res = await api.patch(`/groups/${groupId}`, changes);
  return res.data;
};

export const deleteGroup = async (groupId) => {
  const res = await api.delete(`/groups/${groupId}`);
  return res.data;
};

export const toggleGroupMembership = async (groupId) => {
  const res = await api.put(`/groups/${groupId}/membership`);
  return res.data;
};

export const removeGroupMember = async (groupId, userId) => {
  const res = await api.delete(`/groups/${groupId}/members/${userId}`);
  return res.data;
};

/** { data, nextCursor, hasMore } */
export const getGroupPosts = async (groupId, { before, limit } = {}) => {
  const res = await api.get(`/groups/${groupId}/posts${query({ before, limit })}`);
  return res.data;
};

export const createGroupPost = async (groupId, { text, imageKey }) => {
  const res = await api.post(`/groups/${groupId}/posts`, { text, imageKey });
  return res.data;
};

export const deleteGroupPost = async (groupId, postId) => {
  const res = await api.delete(`/groups/${groupId}/posts/${postId}`);
  return res.data;
};
