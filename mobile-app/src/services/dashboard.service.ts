import api from './api';
import { AdminDashboard, EmployeeDashboard } from '../types';

export const DashboardService = {
  getAdminStats: () => api.get<AdminDashboard>('/dashboard/admin'),

  getEmployeeStats: () => api.get<EmployeeDashboard>('/dashboard/employee'),
};
