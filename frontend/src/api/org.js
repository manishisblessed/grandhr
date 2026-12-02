import api, { unwrap } from './client';

/**
 * Organization structure (P4): departments, designations, locations, shifts,
 * holidays, leave policies and the org chart. Entity names mirror the
 * backend's /api/org/<entity> paths.
 */
export const orgApi = {
  chart: () => api.get('/org/chart').then(unwrap),
  list: (entity, params = {}) => api.get(`/org/${entity}`, { params }).then(unwrap),
  create: (entity, payload) => api.post(`/org/${entity}`, payload).then(unwrap),
  update: (entity, id, payload) => api.put(`/org/${entity}/${id}`, payload).then(unwrap),
  remove: (entity, id) => api.delete(`/org/${entity}/${id}`).then(unwrap),
};
