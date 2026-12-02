import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { DocumentStorageService } from '../services/documentStorage.service';
import { sendDocumentEmail } from '../utils/email.util';
import { htmlToPdfBuffer } from '../services/pdf.service';
import prisma from '../lib/prisma';
import { clampLimit } from '../utils/pagination';
import { findEmployeeInScope } from '../utils/scope';
import { z } from 'zod';

const HR_LEVEL_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'];

// Resolve the caller's own employee id (if they are an employee) so they can
// view documents HR generated for them.
async function viewerEmployeeId(userId: string): Promise<string | undefined> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { employee: { select: { id: true } } },
  });
  return user?.employee?.id;
}

const saveDocumentSchema = z.object({
  employeeId: z.string().optional(),
  documentType: z.string(),
  title: z.string().min(1),
  content: z.string(),
  pdfData: z.string().optional(),
  metadata: z.record(z.any()).optional(),
  // When true, the addressed employee must acknowledge/e-sign the document.
  requiresAck: z.boolean().optional(),
});

/**
 * Save a generated document
 */
export const saveDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const companyId = req.companyId;
    const data = saveDocumentSchema.parse(req.body);

    // Only HR-level staff may address a document to another employee, and the
    // addressee must be in the caller's own company (an employee forging an
    // offer/termination letter for someone else must be impossible).
    if (data.employeeId) {
      const ownEmployeeId = await viewerEmployeeId(userId);
      if (data.employeeId !== ownEmployeeId) {
        if (!HR_LEVEL_ROLES.includes(req.userRole || '')) {
          return res.status(403).json({ message: 'Only HR can generate documents for other employees' });
        }
        const target = await findEmployeeInScope(req, data.employeeId);
        if (!target) {
          return res.status(404).json({ message: 'Employee not found' });
        }
      }
    }

    const document = await DocumentStorageService.saveDocument({
      userId,
      employeeId: data.employeeId,
      companyId: companyId || undefined,
      documentType: data.documentType,
      title: data.title,
      content: data.content,
      pdfData: data.pdfData,
      metadata: data.metadata,
      requiresAck: data.requiresAck,
    });

    res.status(201).json({
      message: 'Document saved successfully',
      document,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        message: 'Validation error',
        errors: error.errors,
      });
    }
    res.status(500).json({
      message: error.message || 'Failed to save document',
    });
  }
};

/**
 * Get user's documents
 */
export const getMyDocuments = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { documentType, employeeId, page, limit } = req.query;

    const result = await DocumentStorageService.getUserDocuments(userId, {
      documentType: documentType as string,
      employeeId: employeeId as string,
      companyId: req.companyId,
      viewerEmployeeId: await viewerEmployeeId(userId),
      page: page ? parseInt(page as string) : undefined,
      limit: limit ? clampLimit(limit, 20, 100) : undefined,
    });

    res.json(result);
  } catch (error: any) {
    res.status(500).json({
      message: error.message || 'Failed to fetch documents',
    });
  }
};

/**
 * Get a specific document
 */
export const getDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;

    const document = await DocumentStorageService.getDocument(
      id,
      userId,
      await viewerEmployeeId(userId),
    );

    res.json({ document });
  } catch (error: any) {
    res.status(404).json({
      message: error.message || 'Document not found',
    });
  }
};

/**
 * Delete a document
 */
export const deleteDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;

    await DocumentStorageService.deleteDocument(id, userId);

    res.json({ message: 'Document deleted successfully' });
  } catch (error: any) {
    res.status(404).json({
      message: error.message || 'Failed to delete document',
    });
  }
};

/**
 * Get document statistics
 */
export const getDocumentStats = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const companyId = req.companyId;

    const stats = await DocumentStorageService.getDocumentStats(userId, companyId || undefined);

    res.json({ stats });
  } catch (error: any) {
    res.status(500).json({
      message: error.message || 'Failed to fetch document stats',
    });
  }
};

/**
 * GET /generated-documents/:id/pdf
 * Streams a server-generated PDF of the document. Access is limited to the
 * author or the addressed employee (same ownership rule as getDocument).
 */
export const downloadDocumentPdf = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;

    const document = await DocumentStorageService.getDocument(
      id,
      userId,
      await viewerEmployeeId(userId),
    );

    const pdf = await htmlToPdfBuffer(document.content || '', {
      title: document.title,
    });

    const safeName = (document.title || 'document').replace(/[^a-z0-9\-_. ]/gi, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
    res.send(pdf);
  } catch (error: any) {
    res.status(404).json({ message: error.message || 'Document not found' });
  }
};

const acknowledgeSchema = z.object({
  signatureName: z.string().min(1, 'Please type your full name to sign.'),
});

/**
 * POST /generated-documents/:id/acknowledge
 * The addressed employee e-signs / acknowledges a document. Only the employee
 * the document is addressed to may acknowledge, and only once.
 */
export const acknowledgeDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const { signatureName } = acknowledgeSchema.parse(req.body);

    const empId = await viewerEmployeeId(userId);
    if (!empId) {
      return res.status(403).json({ message: 'Only employees can acknowledge documents.' });
    }

    const doc = await prisma.generatedDocument.findUnique({ where: { id } });
    if (!doc) return res.status(404).json({ message: 'Document not found' });

    // Must be addressed to this employee.
    if (doc.employeeId !== empId) {
      return res.status(403).json({ message: 'This document is not addressed to you.' });
    }
    if (doc.acknowledgedAt) {
      return res.status(400).json({ message: 'This document has already been acknowledged.' });
    }

    const ipHeader = (req.headers['x-forwarded-for'] as string) || '';
    const ip = ipHeader.split(',')[0]?.trim() || req.socket?.remoteAddress || undefined;

    const updated = await prisma.generatedDocument.update({
      where: { id },
      data: {
        acknowledgedAt: new Date(),
        acknowledgedBy: userId,
        signatureName,
        signatureIp: ip,
      },
    });

    res.json({ message: 'Document acknowledged', document: updated });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to acknowledge document' });
  }
};

const sendDocumentToEmailSchema = z.object({
  toEmail: z.string().email('Valid recipient email required'),
  subject: z.string().min(1, 'Subject required'),
  htmlContent: z.string().min(1, 'Email content required'),
  pdfBase64: z.string().optional(),
  attachmentFilename: z.string().optional(),
});

/**
 * Send a document (e.g. offer letter) to a candidate's email from noreply@grandhr.in
 */
export const sendDocumentToEmail = async (req: AuthRequest, res: Response) => {
  try {
    const allowedRoles = ['COMPANY_ADMIN', 'HR', 'MANAGER'];
    if (!req.userRole || !allowedRoles.includes(req.userRole)) {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }

    const data = sendDocumentToEmailSchema.parse(req.body);

    const result = await sendDocumentEmail(
      data.toEmail,
      data.subject,
      data.htmlContent,
      data.pdfBase64,
      data.attachmentFilename || 'offer-letter.pdf'
    );

    if (!result.success) {
      return res.status(500).json({
        message: result.error || 'Failed to send email',
      });
    }

    res.json({
      message: 'Email sent successfully to ' + data.toEmail,
      success: true,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        message: 'Validation error',
        errors: error.errors,
      });
    }
    res.status(500).json({
      message: error.message || 'Failed to send email',
    });
  }
};

