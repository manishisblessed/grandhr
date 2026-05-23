import api, { unwrap } from './client';

export const notificationsApi = {
  list: (params = {}) => api.get('/notifications', { params }).then(unwrap),
  markAsRead: (id) => api.put(`/notifications/${id}/read`).then(unwrap),
  markAllAsRead: () => api.put('/notifications/read-all').then(unwrap),
};
