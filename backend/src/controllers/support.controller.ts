import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { companyWhere, ownsCompany } from '../utils/scope';
import { createNotificationHelper } from './notification.controller';

/**
 * Where a ticket opens for the person being notified. Employees have no /hr
 * pages on the web; everyone else uses the admin console's support page.
 * The mobile app reads the ticket id from either form.
 */
export const supportTicketLink = (role: string | null | undefined, ticketId: string) =>
  role === 'EMPLOYEE' ? `/employee/support/${ticketId}` : `/hr/support/${ticketId}`;

/**
 * The people who handle a company's tickets: its active admins and HR.
 * A ticket without a company (only a platform super admin can raise one) has
 * none: super admins can open only their own tickets, so alerting them would
 * link to a page that refuses them.
 */
async function ticketStaff(companyId: string | null | undefined) {
  if (!companyId) return [];
  return prisma.user.findMany({
    where: { role: { in: ['COMPANY_ADMIN', 'HR'] }, companyId, isActive: true },
    select: { id: true, role: true },
  });
}

const createTicketSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  category: z.enum(['TECHNICAL', 'BILLING', 'FEATURE_REQUEST', 'BUG', 'OTHER']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
});

const replyTicketSchema = z.object({
  message: z.string().min(1),
  isInternal: z.boolean().optional(),
});

// Get all support tickets
export const getTickets = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { company: true },
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isAdmin = ['COMPANY_ADMIN', 'HR'].includes(user.role);
    
    const tickets = await prisma.supportTicket.findMany({
      where: {
        ...(isAdmin ? companyWhere(req) : { userId }),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            employee: {
              select: {
                firstName: true,
                lastName: true,
                employeeId: true,
              },
            },
          },
        },
        replies: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                employee: {
                  select: {
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ tickets });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch tickets' });
  }
};

// Create support ticket
export const createTicket = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const data = createTicketSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { company: true },
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const ticket = await prisma.supportTicket.create({
      data: {
        companyId: user.companyId || undefined,
        userId,
        title: data.title,
        description: data.description,
        category: data.category,
        priority: data.priority || 'MEDIUM',
      },
      include: {
        user: {
          select: {
            email: true,
            employee: {
              select: {
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    });

    // Notify the company's HR / admins (in-app + push).
    const admins = await ticketStaff(user.companyId);

    for (const admin of admins) {
      if (admin.id === userId) continue;
      await createNotificationHelper(
        admin.id,
        'New Support Ticket',
        `New ticket created: ${data.title}`,
        'INFO',
        supportTicketLink(admin.role, ticket.id),
      );
    }

    res.status(201).json({ message: 'Ticket created successfully', ticket });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to create ticket' });
  }
};

// Get single ticket
export const getTicket = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            employee: {
              select: {
                firstName: true,
                lastName: true,
                employeeId: true,
              },
            },
          },
        },
        replies: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                employee: {
                  select: {
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Company ownership check (the ticket's creator keeps access to legacy
    // tickets that predate company scoping).
    if (!ownsCompany(req, ticket.companyId) && ticket.userId !== userId) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Check access
    const isAdmin = ['COMPANY_ADMIN', 'HR'].includes(user.role);
    if (!isAdmin && ticket.userId !== userId) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    res.json({ ticket });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch ticket' });
  }
};

// Reply to ticket
export const replyTicket = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const data = replyTicketSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
    });

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // A reply must stay inside the ticket's tenant.
    if (!ownsCompany(req, ticket.companyId) && ticket.userId !== userId) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    // Check access
    const isAdmin = ['COMPANY_ADMIN', 'HR'].includes(user.role);
    if (!isAdmin && ticket.userId !== userId) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    const reply = await prisma.ticketReply.create({
      data: {
        ticketId: id,
        userId,
        message: data.message,
        // Only staff can mark a reply internal; internal notes from ticket
        // creators would otherwise be echoed back to them.
        isInternal: isAdmin ? data.isInternal || false : false,
      },
      include: {
        user: {
          select: {
            email: true,
            employee: {
              select: {
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    });

    // Update ticket status if admin replied
    if (isAdmin && ticket.status === 'OPEN') {
      await prisma.supportTicket.update({
        where: { id },
        data: { status: 'IN_PROGRESS' },
      });
    }

    // The creator answered: tell the staff already working on the ticket, or
    // every admin/HR in the company while no one has replied yet.
    if (ticket.userId === userId) {
      const staff = await ticketStaff(ticket.companyId);
      const earlier = await prisma.ticketReply.findMany({
        where: { ticketId: id, userId: { not: ticket.userId } },
        select: { userId: true },
        distinct: ['userId'],
      });
      const handlerIds = new Set(earlier.map((r) => r.userId));
      const handlers = staff.filter((s) => handlerIds.has(s.id));
      const audience = (handlers.length ? handlers : staff).filter((s) => s.id !== userId);
      const name = [reply.user?.employee?.firstName, reply.user?.employee?.lastName].filter(Boolean).join(' ');
      const who = name || reply.user?.email || 'The requester';
      // A reply on a finished ticket usually means the problem is back.
      const finished = ticket.status === 'RESOLVED' || ticket.status === 'CLOSED';
      const message = `${who} replied on "${ticket.title}"${
        finished ? `, which is marked ${ticket.status.toLowerCase()}` : ''
      }.`;
      for (const member of audience) {
        await createNotificationHelper(member.id, 'Ticket Reply', message, 'INFO', supportTicketLink(member.role, id));
      }
    }

    // Notify ticket creator (if not internal reply)
    if (!data.isInternal && ticket.userId !== userId) {
      const creator = await prisma.user.findUnique({ where: { id: ticket.userId }, select: { role: true } });
      await createNotificationHelper(
        ticket.userId,
        'Ticket Reply',
        `Your ticket "${ticket.title}" has a new reply.`,
        'INFO',
        supportTicketLink(creator?.role, id),
      );
    }

    res.status(201).json({ message: 'Reply added successfully', reply });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to add reply' });
  }
};

// Update ticket status
export const updateTicketStatus = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const { status, resolution } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || !['COMPANY_ADMIN', 'HR'].includes(user.role)) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    // Company ownership check
    const existingTicket = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existingTicket) {
      return res.status(404).json({ message: 'Ticket not found' });
    }
    if (!ownsCompany(req, existingTicket.companyId)) {
      return res.status(404).json({ message: 'Ticket not found' });
    }

    const updateData: any = { status };
    if (status === 'RESOLVED' && resolution) {
      updateData.resolution = resolution;
      updateData.resolvedAt = new Date();
    }

    const ticket = await prisma.supportTicket.update({
      where: { id },
      data: updateData,
      include: {
        user: {
          select: {
            email: true,
            employee: {
              select: {
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    });

    // Notify ticket creator
    if (status === 'RESOLVED' && ticket.userId !== userId) {
      const creator = await prisma.user.findUnique({ where: { id: ticket.userId }, select: { role: true } });
      await createNotificationHelper(
        ticket.userId,
        'Ticket Resolved',
        `Your ticket "${ticket.title}" has been resolved.`,
        'SUCCESS',
        supportTicketLink(creator?.role, id),
      );
    }

    res.json({ message: 'Ticket updated', ticket });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to update ticket' });
  }
};


// ---------------------------------------------------------------------------
// Public contact form (landing page) — no auth. Sends the inquiry to the
// support inbox with reply-to set to the visitor, so support can answer
// directly. Rate-limited at the route (sensitiveLimiter).
// ---------------------------------------------------------------------------

const contactFormSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  message: z.string().trim().min(1).max(5000),
});

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const submitContactForm = async (req: AuthRequest, res: Response) => {
  try {
    const parsed = contactFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Please provide your name, a valid email, and a message.' });
    }
    const { name, email, phone, message } = parsed.data;

    const { env } = await import('../config/env');
    const { sendEmail } = await import('../utils/email.util');
    const inbox = process.env.SUPPORT_EMAIL || env.SMTP.from || env.SMTP.user;
    if (!inbox) {
      return res.status(503).json({
        message: 'Contact form is temporarily unavailable. Please email us directly.',
      });
    }

    const html = `
      <p><strong>New contact form submission</strong></p>
      <p><strong>Name:</strong> ${escapeHtml(name)}<br/>
      <strong>Email:</strong> ${escapeHtml(email)}<br/>
      <strong>Phone:</strong> ${escapeHtml(phone || '-')}</p>
      <p style="white-space:pre-wrap">${escapeHtml(message)}</p>
    `;
    // Strip control characters so visitor input can't tamper with headers.
    const safeName = name.replace(/[\r\n\t]+/g, ' ').slice(0, 80);
    const result = await sendEmail(inbox, `Contact form: ${safeName}`, html);
    if (!result.success) {
      return res.status(502).json({
        message: 'We could not send your message right now. Please email us directly.',
      });
    }

    res.json({ message: 'Thanks! We received your message and will get back to you soon.' });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to submit the contact form' });
  }
};
