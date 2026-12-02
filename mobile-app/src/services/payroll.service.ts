import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import api from './api';
import { API_BASE_URL, TOKEN_KEY } from '../constants/config';
import { Pagination, Payroll } from '../types';

/** The API caps a page at 100 rows. */
const PAGE_SIZE = 100;
/** Enough for 1,000 employees in a month; stops a runaway loop. */
const MAX_PAGES = 10;

export const PayrollService = {
  /** Newest first; two years of payslips is plenty for a phone. */
  getMyPayrolls: () =>
    api.get<{ payrolls: Payroll[]; pagination: Pagination }>('/payroll/my-payrolls', {
      params: { limit: 24 },
    }),

  getAll: (params?: { month?: number; year?: number; page?: number; limit?: number }) =>
    api.get<{ payrolls: Payroll[]; pagination: Pagination }>('/payroll', { params }),

  /** Every employee's payroll row for one month (HR / admin), all pages. */
  async getMonth(month: number, year: number): Promise<Payroll[]> {
    const rows: Payroll[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await api.get<{ payrolls: Payroll[]; pagination: Pagination }>('/payroll', {
        params: { month, year, page, limit: PAGE_SIZE },
      });
      const batch = Array.isArray(res.data?.payrolls) ? res.data.payrolls : [];
      rows.push(...batch);
      const pages = res.data?.pagination?.pages ?? 1;
      if (page >= pages || batch.length < PAGE_SIZE) break;
    }
    return rows;
  },

  getById: (id: string) => api.get<{ payroll: Payroll }>(`/payroll/${id}`),

  /**
   * Calculate (or recalculate) the month for every active employee from
   * salary, attendance and approved leave. Locked rows are left as they are
   * and come back in `skipped`.
   */
  generate: (month: number, year: number) =>
    api.post<{ message: string; payrolls: Payroll[]; skipped: { employeeId: string; reason: string }[] }>(
      '/payroll/generate',
      { month, year },
    ),

  /** Status-only update; the employee is notified when it becomes PAID. */
  setStatus: (id: string, status: 'PAID' | 'PROCESSED' | 'PENDING') =>
    api.put<{ message: string; payroll: Payroll }>(`/payroll/${id}`, { status }),

  lock: (id: string) => api.post<{ message: string; payroll: Payroll }>(`/payroll/${id}/lock`),

  /** Company admins only. */
  unlock: (id: string) => api.post<{ message: string; payroll: Payroll }>(`/payroll/${id}/unlock`),

  /**
   * Download the server-rendered payslip PDF (authenticated), then hand it to
   * the OS share sheet so the user can open/save/print it.
   * Returns false when sharing isn't available on this device.
   */
  async downloadPayslipAndShare(payrollId: string, fileLabel: string): Promise<boolean> {
    // downloadAsync bypasses the axios refresh interceptor. Touch the API
    // first so an access token that expired while the screen sat open is
    // refreshed before we read it (this also 404s early for a bad id).
    await api.get(`/payroll/${payrollId}`);
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    const safe = (fileLabel || 'payslip').replace(/[^a-z0-9\-_ ]/gi, '').trim().replace(/\s+/g, '_');
    const target = `${FileSystem.cacheDirectory}${safe || 'payslip'}.pdf`;
    const url = `${API_BASE_URL}/payroll/${payrollId}/payslip.pdf`;

    const result = await FileSystem.downloadAsync(url, target, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });

    if (result.status !== 200) {
      throw new Error(`Download failed (${result.status})`);
    }

    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) return false;

    await Sharing.shareAsync(result.uri, {
      mimeType: 'application/pdf',
      dialogTitle: fileLabel,
      UTI: 'com.adobe.pdf',
    });
    return true;
  },
};
