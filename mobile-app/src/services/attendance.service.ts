import api from './api';
import { Attendance, Pagination, PunchFix, PunchFixStatus } from '../types';

type PunchResult = { message: string; attendance: Attendance };

export const AttendanceService = {
  /**
   * The signed-in employee's attendance, newest first. Build the params with
   * `attendanceQuery()` from utils/attendance: it pads the date range so rows
   * keyed at company-local midnight aren't cut off at the edges.
   */
  getMyAttendance: (params?: { startDate?: string; endDate?: string; limit?: number }) =>
    api.get<{ attendances: Attendance[]; pagination: Pagination }>('/attendance/my-attendance', { params }),

  clockIn: () => api.post<PunchResult>('/attendance/clock-in'),

  clockOut: () => api.post<PunchResult>('/attendance/clock-out'),

  /** Employee: ask HR to fix a missed or wrong punch. */
  requestPunchFix: (body: { date: string; clockIn?: string; clockOut?: string; reason: string }) =>
    api.post<{ message: string; regularization: PunchFix }>('/attendance/regularization', body),

  getMyPunchFixes: () =>
    api.get<{ requests: PunchFix[] }>('/attendance/regularization/mine'),

  /** HR/managers: the company's punch-fix queue. */
  getPunchFixes: (status: PunchFixStatus | 'ALL' = 'PENDING') =>
    api.get<{ requests: PunchFix[] }>('/attendance/regularization', { params: { status } }),

  decidePunchFix: (id: string, action: 'APPROVE' | 'REJECT', rejectedReason?: string) =>
    api.put<{ message: string }>(`/attendance/regularization/${id}`, { action, rejectedReason }),
};
