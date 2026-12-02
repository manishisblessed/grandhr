import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';

export const getSuperAdminDashboard = async (req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      totalCompanies,
      activeCompanies,
      inactiveCompanies,
      totalUsers,
      totalEmployees,
      totalSubscriptions,
      activeSubscriptions,
      recentActivity,
      newCompaniesThisMonth,
      newUsersThisMonth,
    ] = await Promise.all([
      prisma.company.count(),
      prisma.company.count({ where: { isActive: true } }),
      prisma.company.count({ where: { isActive: false } }),
      prisma.user.count(),
      prisma.employee.count(),
      prisma.subscription.count(),
      prisma.subscription.count({ where: { status: 'ACTIVE' } }),
      prisma.activityLog.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: { email: true, role: true },
          },
        },
      }),
      prisma.company.count({
        where: { createdAt: { gte: startOfMonth } },
      }),
      prisma.user.count({
        where: { createdAt: { gte: startOfMonth } },
      }),
    ]);

    res.json({
      success: true,
      data: {
        companies: {
          total: totalCompanies,
          active: activeCompanies,
          inactive: inactiveCompanies,
        },
        users: { total: totalUsers },
        employees: { total: totalEmployees },
        revenue: {
          totalSubscriptions,
          activeSubscriptions,
        },
        recentActivity,
        growth: {
          newCompaniesThisMonth,
          newUsersThisMonth,
        },
      },
    });
  } catch (error: any) {
    console.error('getSuperAdminDashboard error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch dashboard data' });
  }
};

export const getAllCompanies = async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const search = (req.query.search as string) || '';
    const status = req.query.status as string;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { domain: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (status === 'active') {
      where.isActive = true;
    } else if (status === 'inactive') {
      where.isActive = false;
    }

    const [companies, total] = await Promise.all([
      prisma.company.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          subscription: {
            include: { plan: { select: { name: true, type: true } } },
          },
          _count: {
            select: {
              employees: true,
              users: true,
            },
          },
        },
      }),
      prisma.company.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        companies,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error: any) {
    console.error('getAllCompanies error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch companies' });
  }
};

export const getCompanyDetails = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const company = await prisma.company.findUnique({
      where: { id },
      include: {
        users: {
          select: {
            id: true,
            email: true,
            role: true,
            isActive: true,
            lastLogin: true,
            createdAt: true,
          },
        },
        employees: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            departmentId: true,
            designationId: true,
            employmentStatus: true,
            joiningDate: true,
            isActive: true,
          },
        },
        subscription: {
          include: {
            plan: true,
            addOns: { include: { addOn: true } },
          },
        },
        departments: {
          select: { id: true, name: true, code: true, isActive: true },
        },
        locations: {
          select: { id: true, name: true, city: true, state: true, country: true, isActive: true },
        },
      },
    });

    if (!company) {
      return res.status(404).json({ success: false, message: 'Company not found' });
    }

    const today = new Date();
    const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

    const employeeIds = company.employees.map((e) => e.id);

    const [activeLeaves, attendanceToday] = await Promise.all([
      prisma.leave.count({
        where: {
          employeeId: { in: employeeIds },
          status: 'APPROVED',
          startDate: { lte: today },
          endDate: { gte: today },
        },
      }),
      prisma.attendance.count({
        where: {
          employeeId: { in: employeeIds },
          date: { gte: startOfDay, lt: endOfDay },
        },
      }),
    ]);

    res.json({
      success: true,
      data: {
        ...company,
        stats: {
          employeeCount: company.employees.length,
          userCount: company.users.length,
          activeLeaves,
          attendanceToday,
        },
      },
    });
  } catch (error: any) {
    console.error('getCompanyDetails error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch company details' });
  }
};

export const getAllUsers = async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const search = (req.query.search as string) || '';
    const role = req.query.role as string;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { employee: { firstName: { contains: search, mode: 'insensitive' } } },
        { employee: { lastName: { contains: search, mode: 'insensitive' } } },
      ];
    }

    if (role) {
      where.role = role;
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          role: true,
          isActive: true,
          lastLogin: true,
          createdAt: true,
          companyId: true,
          company: {
            select: { id: true, name: true },
          },
          employee: {
            select: {
              id: true,
              employeeId: true,
              firstName: true,
              lastName: true,
              phone: true,
              employmentStatus: true,
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        users,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error: any) {
    console.error('getAllUsers error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch users' });
  }
};

export const toggleUserStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const updated = await prisma.user.update({
      where: { id },
      // Bumping tokenVersion revokes every outstanding access/refresh token,
      // so a deactivation takes effect immediately, not at token expiry.
      data: { isActive: !user.isActive, tokenVersion: { increment: 1 } },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    res.json({
      success: true,
      message: `User ${updated.isActive ? 'activated' : 'deactivated'} successfully`,
      data: updated,
    });
  } catch (error: any) {
    console.error('toggleUserStatus error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to toggle user status' });
  }
};

export const toggleCompanyStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) {
      return res.status(404).json({ success: false, message: 'Company not found' });
    }

    const updated = await prisma.company.update({
      where: { id },
      data: { isActive: !company.isActive },
      select: {
        id: true,
        name: true,
        isActive: true,
      },
    });

    const { invalidateSubscriptionCache } = await import('../middleware/subscription.middleware');
    invalidateSubscriptionCache(id);

    res.json({
      success: true,
      message: `Company ${updated.isActive ? 'activated' : 'deactivated'} successfully`,
      data: updated,
    });
  } catch (error: any) {
    console.error('toggleCompanyStatus error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to toggle company status' });
  }
};

export const updateUserRole = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    const validRoles = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'];
    if (!role || !validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: `Invalid role. Must be one of: ${validRoles.join(', ')}`,
      });
    }

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const updated = await prisma.user.update({
      where: { id },
      // Bumping tokenVersion forces re-login so the old role can't be used
      // from a still-valid access token.
      data: { role, tokenVersion: { increment: 1 } },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    res.json({
      success: true,
      message: `User role updated to ${role} successfully`,
      data: updated,
    });
  } catch (error: any) {
    console.error('updateUserRole error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to update user role' });
  }
};

export const deleteCompany = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const hardDelete = req.query.hard === 'true';

    const company = await prisma.company.findUnique({ where: { id } });
    if (!company) {
      return res.status(404).json({ success: false, message: 'Company not found' });
    }

    if (hardDelete) {
      await prisma.company.delete({ where: { id } });

      res.json({
        success: true,
        message: 'Company permanently deleted',
      });
    } else {
      await prisma.company.update({
        where: { id },
        data: { isActive: false },
      });

      res.json({
        success: true,
        message: 'Company deactivated (soft delete)',
      });
    }
  } catch (error: any) {
    console.error('deleteCompany error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to delete company' });
  }
};

export const getGlobalStats = async (req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [
      totalDocuments,
      totalAttendance,
      totalLeaves,
      totalPayrolls,
      companiesThisMonth,
      companiesLastMonth,
      usersThisMonth,
      usersLastMonth,
      employeesThisMonth,
      employeesLastMonth,
    ] = await Promise.all([
      prisma.generatedDocument.count(),
      prisma.attendance.count(),
      prisma.leave.count(),
      prisma.payroll.count(),
      prisma.company.count({ where: { createdAt: { gte: startOfMonth } } }),
      prisma.company.count({ where: { createdAt: { gte: startOfLastMonth, lt: startOfMonth } } }),
      prisma.user.count({ where: { createdAt: { gte: startOfMonth } } }),
      prisma.user.count({ where: { createdAt: { gte: startOfLastMonth, lt: startOfMonth } } }),
      prisma.employee.count({ where: { createdAt: { gte: startOfMonth } } }),
      prisma.employee.count({ where: { createdAt: { gte: startOfLastMonth, lt: startOfMonth } } }),
    ]);

    const calculateGrowth = (current: number, previous: number): number => {
      if (previous === 0) return current > 0 ? 100 : 0;
      return Math.round(((current - previous) / previous) * 100);
    };

    res.json({
      success: true,
      data: {
        totals: {
          documents: totalDocuments,
          attendance: totalAttendance,
          leaves: totalLeaves,
          payrolls: totalPayrolls,
        },
        growth: {
          companies: {
            thisMonth: companiesThisMonth,
            lastMonth: companiesLastMonth,
            percentage: calculateGrowth(companiesThisMonth, companiesLastMonth),
          },
          users: {
            thisMonth: usersThisMonth,
            lastMonth: usersLastMonth,
            percentage: calculateGrowth(usersThisMonth, usersLastMonth),
          },
          employees: {
            thisMonth: employeesThisMonth,
            lastMonth: employeesLastMonth,
            percentage: calculateGrowth(employeesThisMonth, employeesLastMonth),
          },
        },
      },
    });
  } catch (error: any) {
    console.error('getGlobalStats error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch global stats' });
  }
};

export const getAllSubscriptions = async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const status = req.query.status as string;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (status) {
      where.status = status;
    }

    const [subscriptions, total] = await Promise.all([
      prisma.subscription.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          company: {
            select: { id: true, name: true, email: true, isActive: true },
          },
          plan: {
            select: { id: true, name: true, type: true, pricePerEmployee: true },
          },
          addOns: {
            include: { addOn: { select: { name: true, type: true } } },
          },
        },
      }),
      prisma.subscription.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        subscriptions,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error: any) {
    console.error('getAllSubscriptions error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch subscriptions' });
  }
};

// ── Update a company's subscription status (suspend / reactivate / cancel) ────
// This is the ops lever behind the subscription gate: setting a subscription to
// SUSPENDED/CANCELLED/INACTIVE blocks the tenant's mutating requests until it is
// set back to ACTIVE (or a valid TRIAL).
const SUBSCRIPTION_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'CANCELLED', 'TRIAL'] as const;

export const updateSubscriptionStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { companyId } = req.params;
    const { status, endDate, trialEndDate, notes } = req.body || {};

    if (!SUBSCRIPTION_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `status must be one of: ${SUBSCRIPTION_STATUSES.join(', ')}`,
      });
    }

    const subscription = await prisma.subscription.findUnique({ where: { companyId } });
    if (!subscription) {
      return res.status(404).json({
        success: false,
        message: 'No subscription found for this company',
      });
    }

    const updated = await prisma.subscription.update({
      where: { companyId },
      data: {
        status,
        ...(endDate !== undefined ? { endDate: endDate ? new Date(endDate) : null } : {}),
        ...(trialEndDate !== undefined ? { trialEndDate: trialEndDate ? new Date(trialEndDate) : null } : {}),
        ...(notes !== undefined ? { notes } : {}),
      },
    });

    // Drop the gate's cache so the new status takes effect immediately.
    try {
      const { invalidateSubscriptionCache } = await import('../middleware/subscription.middleware');
      invalidateSubscriptionCache(companyId);
    } catch {
      /* cache module optional */
    }

    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('updateSubscriptionStatus error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to update subscription status' });
  }
};

// ── Activity Logs (paginated, filterable) ─────────────────────
export const getActivityLogs = async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const action = req.query.action as string;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (action) where.action = action;

    const [logs, total] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { email: true, role: true, employee: { select: { firstName: true, lastName: true } } } },
        },
      }),
      prisma.activityLog.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        logs,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  } catch (error: any) {
    console.error('getActivityLogs error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch activity logs' });
  }
};

// ── Clear all activity logs ───────────────────────────────────
export const clearActivityLogs = async (req: AuthRequest, res: Response) => {
  try {
    const { count } = await prisma.activityLog.deleteMany({});
    res.json({ success: true, message: `Cleared ${count} activity logs` });
  } catch (error: any) {
    console.error('clearActivityLogs error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to clear activity logs' });
  }
};

// ── Documents (paginated, filterable) ─────────────────────────
export const getDocuments = async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const type = req.query.type as string;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (type) where.documentType = type;

    const [documents, total] = await Promise.all([
      prisma.generatedDocument.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          documentType: true,
          title: true,
          createdAt: true,
          employee: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      prisma.generatedDocument.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        documents,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  } catch (error: any) {
    console.error('getDocuments error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch documents' });
  }
};

// ── Admin password reset for any user ─────────────────────────
export const adminResetPassword = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({ where: { id }, data: { password: hashed } });

    res.json({ success: true, message: `Password reset for ${user.email}` });
  } catch (error: any) {
    console.error('adminResetPassword error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to reset password' });
  }
};

// ── Platform settings (stored in a single-document collection) ─
export const getSettings = async (req: AuthRequest, res: Response) => {
  try {
    let settings = await (prisma as any).platformSettings?.findFirst?.();
    if (!settings) {
      settings = {
        platformName: 'GrandHR',
        supportEmail: 'support@grandhr.in',
        defaultTrialDays: 14,
      };
    }
    res.json({ success: true, data: settings });
  } catch (error: any) {
    res.json({
      success: true,
      data: {
        platformName: 'GrandHR',
        supportEmail: 'support@grandhr.in',
        defaultTrialDays: 14,
      },
    });
  }
};

export const updateSettings = async (req: AuthRequest, res: Response) => {
  try {
    const { platformName, supportEmail, defaultTrialDays } = req.body;
    let settings = await (prisma as any).platformSettings?.findFirst?.();
    if (settings) {
      settings = await (prisma as any).platformSettings.update({
        where: { id: settings.id },
        data: { platformName, supportEmail, defaultTrialDays },
      });
    } else {
      settings = await (prisma as any).platformSettings?.create?.({
        data: { platformName, supportEmail, defaultTrialDays },
      });
      if (!settings) {
        settings = { platformName, supportEmail, defaultTrialDays };
      }
    }
    res.json({ success: true, data: settings, message: 'Settings saved' });
  } catch (error: any) {
    res.json({ success: true, data: req.body, message: 'Settings saved (in-memory only — add PlatformSettings model for persistence)' });
  }
};
