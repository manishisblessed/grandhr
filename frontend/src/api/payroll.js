import api, { unwrap } from './client';

export const payrollApi = {
  myPayrolls: () => api.get('/payroll/my-payrolls').then(unwrap),
  get: (id) => api.get(`/payroll/${id}`).then(unwrap),
  // Admin
  list: (params = {}) => api.get('/payroll', { params }).then(unwrap),
  generate: (payload) => api.post('/payroll/generate', payload).then(unwrap),
  create: (payload) => api.post('/payroll', payload).then(unwrap),
  update: (id, payload) => api.put(`/payroll/${id}`, payload).then(unwrap),
  // P4: lock/unlock + India statutory settings
  lock: (id) => api.post(`/payroll/${id}/lock`).then(unwrap),
  unlock: (id) => api.post(`/payroll/${id}/unlock`).then(unwrap),
  statutory: () => api.get('/payroll/statutory').then(unwrap),
  saveStatutory: (config) => api.put('/payroll/statutory', { config }).then(unwrap),
};

/** Download a server-rendered payslip PDF (cookie-authenticated fetch). */
export async function downloadPayslipPdf(payrollId) {
  const API_URL = import.meta.env.VITE_API_URL || '/api';
  const url = new URL(`${API_URL}/payroll/${payrollId}/payslip.pdf`, window.location.origin);
  const res = await fetch(url.toString(), { credentials: 'include' });
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";]+)"?/.exec(cd);
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = match?.[1] || 'payslip.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
