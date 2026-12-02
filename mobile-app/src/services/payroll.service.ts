import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import api from './api';
import { API_BASE_URL, TOKEN_KEY } from '../constants/config';
import { Payroll } from '../types';

export const PayrollService = {
  getMyPayrolls: () => api.get<Payroll[]>('/payroll/my-payrolls'),

  getAll: (params?: { month?: number; year?: number; status?: string }) =>
    api.get<Payroll[]>('/payroll', { params }),

  getById: (id: string) => api.get<Payroll>(`/payroll/${id}`),

  /**
   * Download the server-rendered payslip PDF (authenticated), then hand it to
   * the OS share sheet so the user can open/save/print it.
   * Returns false when sharing isn't available on this device.
   */
  async downloadPayslipAndShare(payrollId: string, fileLabel: string): Promise<boolean> {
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
