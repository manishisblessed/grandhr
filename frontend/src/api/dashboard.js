import api, { unwrap } from './client';

export const dashboardApi = {
  /** HR / admin / manager overview. */
  stats: () => api.get('/dashboard/admin').then(unwrap).catch(() => ({})),
  /** The signed-in employee's own numbers (any role with an employee profile). */
  employee: () => api.get('/dashboard/employee').then(unwrap),
};
