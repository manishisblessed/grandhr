import PDFDocument from 'pdfkit';
import { convert } from 'html-to-text';

/**
 * Server-side PDF generation.
 *
 * Uses pdfkit (pure JS — no headless Chromium/system binaries) so it runs
 * reliably on any EC2/container without extra provisioning. HTML document
 * bodies are converted to structured text (headings, paragraphs, tables) and
 * laid out into a clean A4 document. Suitable for letters, payslips and other
 * generated documents that need to be emailed or archived server-side.
 */

export interface PdfOptions {
  title?: string;
  companyName?: string;
}

/** Render an HTML document body to a PDF Buffer. */
export function htmlToPdfBuffer(html: string, opts: PdfOptions = {}): Promise<Buffer> {
  const text = convert(html || '', {
    wordwrap: false,
    selectors: [
      { selector: 'h1', options: { uppercase: false } },
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'img', format: 'skip' },
    ],
  });

  return renderTextToPdf(text, opts);
}

/** Render already-plain text to a PDF Buffer. */
export function renderTextToPdf(text: string, opts: PdfOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 56 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      if (opts.companyName) {
        doc.fontSize(18).font('Helvetica-Bold').text(opts.companyName, { align: 'right' });
        doc.moveDown(0.5);
      }
      if (opts.title) {
        doc.fontSize(16).font('Helvetica-Bold').text(opts.title);
        doc.moveDown(0.5);
        doc
          .strokeColor('#e5e7eb')
          .moveTo(doc.x, doc.y)
          .lineTo(doc.page.width - doc.page.margins.right, doc.y)
          .stroke();
        doc.moveDown(0.8);
      }

      doc.fontSize(11).font('Helvetica').fillColor('#111827');
      for (const rawLine of text.split('\n')) {
        const line = rawLine.replace(/\s+$/g, '');
        if (line.trim() === '') {
          doc.moveDown(0.6);
        } else {
          doc.text(line, { align: 'left' });
        }
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
