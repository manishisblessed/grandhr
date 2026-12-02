import api from './api';
import { Notification } from '../types';

export const NotificationService = {
  /** Latest 50, newest first; `unreadCount` covers all of them, not just this page. */
  getAll: () =>
    api.get<{ notifications: Notification[]; unreadCount: number; total: number }>('/notifications'),

  markAsRead: (id: string) => api.put(`/notifications/${id}/read`),

  markAllAsRead: () => api.put('/notifications/read-all'),

  delete: (id: string) => api.delete(`/notifications/${id}`),

  clearAll: () => api.delete('/notifications'),
};
