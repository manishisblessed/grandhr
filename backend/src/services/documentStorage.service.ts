import prisma from '../lib/prisma';

export interface SaveDocumentParams {
  userId: string;
  employeeId?: string;
  companyId?: string;
  documentType: string; // OFFER_LETTER, APPOINTMENT_LETTER, SALARY_SLIP, etc.
  title: string;
  content: string; // HTML or text content
  pdfData?: string; // Base64 encoded PDF or file URL
  metadata?: Record<string, any>; // Document-specific data
  requiresAck?: boolean; // employee must acknowledge / e-sign
}

/**
 * Document Storage Service
 * Saves all generated documents to database for record keeping
 */
export class DocumentStorageService {
  /**
   * Save a generated document to database
   */
  static async saveDocument(params: SaveDocumentParams) {
    try {
      const document = await prisma.generatedDocument.create({
        data: {
          userId: params.userId,
          employeeId: params.employeeId || null,
          companyId: params.companyId || null,
          documentType: params.documentType,
          title: params.title,
          content: params.content,
          pdfData: params.pdfData || null,
          metadata: params.metadata || {},
          requiresAck: params.requiresAck ?? false,
        },
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeId: true,
            },
          },
        },
      });

      return document;
    } catch (error: any) {
      console.error('Error saving document:', error);
      throw new Error(`Failed to save document: ${error.message}`);
    }
  }

  /**
   * Get all documents for a user
   */
  static async getUserDocuments(
    userId: string,
    options?: {
      documentType?: string;
      employeeId?: string;
      companyId?: string;
      // The caller's own employee id, if they are an employee. Lets a user see
      // documents HR generated FOR them (employeeId match), not only ones they
      // authored (userId match).
      viewerEmployeeId?: string;
      page?: number;
      limit?: number;
    }
  ) {
    try {
      const page = options?.page || 1;
      const limit = options?.limit || 20;
      const skip = (page - 1) * limit;

      // Ownership: documents the user authored OR documents addressed to them.
      const ownership: any[] = [{ userId }];
      if (options?.viewerEmployeeId) ownership.push({ employeeId: options.viewerEmployeeId });

      const where: any = { OR: ownership };
      // Tenant isolation: never surface another company's documents.
      if (options?.companyId) where.companyId = options.companyId;
      if (options?.documentType) where.documentType = options.documentType;
      if (options?.employeeId) where.employeeId = options.employeeId;

      const [documents, total] = await Promise.all([
        prisma.generatedDocument.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            employee: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                employeeId: true,
              },
            },
          },
        }),
        prisma.generatedDocument.count({ where }),
      ]);

      return {
        documents,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      };
    } catch (error: any) {
      console.error('Error fetching documents:', error);
      throw new Error(`Failed to fetch documents: ${error.message}`);
    }
  }

  /**
   * Get a specific document by ID
   */
  static async getDocument(documentId: string, userId: string, viewerEmployeeId?: string) {
    try {
      // Accessible if the caller authored it OR it is addressed to them.
      const ownership: any[] = [{ userId }];
      if (viewerEmployeeId) ownership.push({ employeeId: viewerEmployeeId });

      const document = await prisma.generatedDocument.findFirst({
        where: {
          id: documentId,
          OR: ownership,
        },
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeId: true,
            },
          },
        },
      });

      if (!document) {
        throw new Error('Document not found');
      }

      return document;
    } catch (error: any) {
      console.error('Error fetching document:', error);
      throw new Error(`Failed to fetch document: ${error.message}`);
    }
  }

  /**
   * Delete a document
   */
  static async deleteDocument(documentId: string, userId: string) {
    try {
      const document = await prisma.generatedDocument.findFirst({
        where: {
          id: documentId,
          userId,
        },
      });

      if (!document) {
        throw new Error('Document not found or access denied');
      }

      await prisma.generatedDocument.delete({
        where: { id: documentId },
      });

      return { success: true };
    } catch (error: any) {
      console.error('Error deleting document:', error);
      throw new Error(`Failed to delete document: ${error.message}`);
    }
  }

  /**
   * Get document statistics for a user
   */
  static async getDocumentStats(userId: string, companyId?: string) {
    try {
      const where: any = { userId };
      if (companyId) where.companyId = companyId;

      const [total, byType] = await Promise.all([
        prisma.generatedDocument.count({ where }),
        prisma.generatedDocument.groupBy({
          by: ['documentType'],
          where,
          _count: true,
        }),
      ]);

      return {
        total,
        byType: byType.reduce((acc, item) => {
          acc[item.documentType] = item._count;
          return acc;
        }, {} as Record<string, number>),
      };
    } catch (error: any) {
      console.error('Error fetching document stats:', error);
      throw new Error(`Failed to fetch document stats: ${error.message}`);
    }
  }
}

