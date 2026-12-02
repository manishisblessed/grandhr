import api from './api';
import { Holiday, OrgChartPerson } from '../types';

export const OrgService = {
  /** Active employees with their manager links; no salary data. */
  getChart: () => api.get<{ employees: OrgChartPerson[] }>('/org/chart'),

  /**
   * The company's holidays for a calendar year, plus every holiday marked
   * "repeats every year" (whatever year it was entered for). Lay them out
   * with `buildHolidayCalendar()` from utils/holidays.
   */
  getHolidays: (year: number) =>
    api.get<{ holidays: Holiday[]; year: number }>('/org/holidays', { params: { year } }),
};
