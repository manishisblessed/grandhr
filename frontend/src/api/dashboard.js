import api, { unwrap } from './client';

export const dashboardApi = {
  stats: () => api.get('/dashboard/admin').then(unwrap).catch(() => ({})),
};
