import api, { unwrap } from './client';

export const recruitmentApi = {
  requisitions: (params = {}) => api.get('/recruitment/requisitions', { params }).then(unwrap),
  createRequisition: (payload) => api.post('/recruitment/requisitions', payload).then(unwrap),
  updateRequisition: (id, payload) => api.put(`/recruitment/requisitions/${id}`, payload).then(unwrap),

  candidates: (params = {}) => api.get('/recruitment/candidates', { params }).then(unwrap),
  candidate: (id) => api.get(`/recruitment/candidates/${id}`).then(unwrap),
  createCandidate: (payload) => api.post('/recruitment/candidates', payload).then(unwrap),
  updateCandidate: (id, payload) => api.put(`/recruitment/candidates/${id}`, payload).then(unwrap),
  moveStage: (id, stage, notes) => api.post(`/recruitment/candidates/${id}/stage`, { stage, notes }).then(unwrap),
  scheduleInterview: (id, payload) => api.post(`/recruitment/candidates/${id}/interviews`, payload).then(unwrap),
  interviewFeedback: (interviewId, payload) => api.put(`/recruitment/candidates/interviews/${interviewId}`, payload).then(unwrap),
  convert: (id, payload) => api.post(`/recruitment/candidates/${id}/convert`, payload).then(unwrap),
};

export const lifecycleApi = {
  history: (employeeId) => api.get(`/lifecycle/${employeeId}/history`).then(unwrap),
  confirm: (employeeId, payload = {}) => api.post(`/lifecycle/${employeeId}/confirm`, payload).then(unwrap),
  transfer: (employeeId, payload) => api.post(`/lifecycle/${employeeId}/transfer`, payload).then(unwrap),
  promote: (employeeId, payload) => api.post(`/lifecycle/${employeeId}/promote`, payload).then(unwrap),
  resign: (employeeId, payload) => api.post(`/lifecycle/${employeeId}/resign`, payload).then(unwrap),
  terminate: (employeeId, payload) => api.post(`/lifecycle/${employeeId}/terminate`, payload).then(unwrap),
};
