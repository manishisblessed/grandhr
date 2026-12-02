import api from './api';
import { Leave, LeaveBalanceResponse, Pagination } from '../types';

export const LeaveService = {
  /** HR/managers: the company's leave requests, newest first (server caps at 100). */
  getAll: (params?: { status?: string; type?: string; limit?: number }) =>
    api.get<{ leaves: Leave[]; pagination: Pagination }>('/leaves', {
      params: { limit: 100, ...params },
    }),

  getMyLeaves: () => api.get<{ leaves: Leave[] }>('/leaves/my-leaves'),

  /** Normalise with `toLeaveBalances()` from utils/leave. */
  getBalance: () => api.get<LeaveBalanceResponse>('/leaves/balance'),

  apply: (data: {
    type: string;
    durationType: string;
    startDate: string;
    endDate: string;
    reason: string;
  }) => api.post<{ message?: string; leave: Leave }>('/leaves', data),

  updateStatus: (
    id: string,
    data: { status: string; rejectedReason?: string },
  ) => api.put<{ message?: string; leave: Leave }>(`/leaves/${id}/status`, data),
};
