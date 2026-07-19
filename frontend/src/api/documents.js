import api, { unwrap } from './client';

export const documentsApi = {
  myDocuments: () => api.get('/generated-documents').then(unwrap).catch(() => ({ documents: [] })),
  list: (params = {}) => api.get('/generated-documents', { params }).then(unwrap),
  get: (id) => api.get(`/generated-documents/${id}`).then(unwrap),
  create: (payload) => api.post('/generated-documents', payload).then(unwrap),
  remove: (id) => api.delete(`/generated-documents/${id}`).then(unwrap),
  acknowledge: (id, signatureName) =>
    api.post(`/generated-documents/${id}/acknowledge`, { signatureName }).then(unwrap),
  downloadPdf: (id) =>
    api.get(`/generated-documents/${id}/pdf`, { responseType: 'blob' }).then((r) => r.data),
};
