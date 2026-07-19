import api from './client';

export const gdprApi = {
  // Downloads the authenticated user's personal data as a JSON file.
  async exportMyData() {
    const res = await api.get('/gdpr/export', { responseType: 'blob' });
    return res.data;
  },
  async exportEmployee(employeeId) {
    const res = await api.get(`/gdpr/export/${employeeId}`, { responseType: 'blob' });
    return res.data;
  },
  eraseEmployee: (employeeId) =>
    api.delete(`/gdpr/employees/${employeeId}`, { data: { confirm: true } }).then((r) => r.data),
};

// Helper: trigger a browser download for a Blob.
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
