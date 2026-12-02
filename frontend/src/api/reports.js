import { api, unwrap } from './client';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export const reportsApi = {
  headcount: () => api.get('/reports/headcount').then(unwrap),
  attendance: ({ month, year }) =>
    api.get('/reports/attendance', { params: { month, year } }).then(unwrap),
  leaves: ({ from, to } = {}) =>
    api.get('/reports/leaves', { params: { from, to } }).then(unwrap),
  payroll: ({ month, year }) =>
    api.get('/reports/payroll', { params: { month, year } }).then(unwrap),
  statutory: ({ month, year }) =>
    api.get('/reports/statutory', { params: { month, year } }).then(unwrap),
  form16: ({ fy } = {}) => api.get('/reports/form16', { params: { fy } }).then(unwrap),
};

/**
 * Trigger a CSV download in the browser. We can't use the axios instance because
 * the response is a binary attachment; instead we fetch with the session cookies
 * and stream the blob into a temporary anchor.
 */
export async function downloadReportCsv(path, params = {}) {
  const url = new URL(API_URL + path, window.location.origin);
  const search = { ...params, format: 'csv' };
  Object.entries(search).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  });
  const res = await fetch(url.toString(), { credentials: 'include' });
  if (!res.ok) {
    throw new Error(`Download failed: ${res.status} ${res.statusText}`);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";]+)"?/.exec(cd);
  const filename = match?.[1] || 'report.csv';
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
  return filename;
}
