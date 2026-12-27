import { extractText, getDocumentProxy } from 'unpdf';

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_PAGES = 80;
export const MAX_TEXT_CHARS = 120000;

export interface ExtractedPage {
  pageNumber: number;
  content: string;
}

export class UploadValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function validatePdfBuffer(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
): void {
  if (!originalName.toLowerCase().endsWith('.pdf')) {
    throw new UploadValidationError('Only PDF files (.pdf) are allowed.');
  }
  if (mimeType && mimeType !== 'application/pdf' && mimeType !== 'application/octet-stream') {
    throw new UploadValidationError('Invalid file type. Please upload a valid PDF document.');
  }
  if (buffer.length === 0) {
    throw new UploadValidationError('The uploaded PDF file is empty.');
  }
  if (buffer.length > MAX_PDF_BYTES) {
    throw new UploadValidationError('PDF file is too large. Maximum allowed size is 10 MB.', 413);
  }
  // Check PDF magic bytes "%PDF-"
  const header = buffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new UploadValidationError('This file does not appear to be a valid PDF document.');
  }
}

export async function extractPdfPages(buffer: Buffer): Promise<ExtractedPage[]> {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
    if (pdf.numPages > MAX_PAGES) {
      throw new UploadValidationError(
        `This PDF has ${pdf.numPages} pages. Please upload a PDF with ${MAX_PAGES} pages or fewer.`,
        400,
      );
    }
    const result = await extractText(pdf, { mergePages: false });
    const rawPages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];

    const pages: ExtractedPage[] = [];
    let totalChars = 0;

    rawPages.forEach((pageText, index) => {
      const cleaned = String(pageText ?? '')
        .replace(/\u0000/g, '')
        .replace(/[ \t]+/g, ' ')
        .trim();
      if (cleaned.length > 0) {
        totalChars += cleaned.length;
        if (totalChars <= MAX_TEXT_CHARS) {
          pages.push({ pageNumber: index + 1, content: cleaned });
        }
      }
    });

    if (pages.length === 0) {
      throw new UploadValidationError(
        'No readable text was found in this PDF. Scanned image-only PDFs are not supported yet—try pasting typed notes instead.',
      );
    }

    return pages;
  } catch (err) {
    if (err instanceof UploadValidationError) throw err;
    console.error('PDF parsing error:', err);
    throw new UploadValidationError(
      'We could not read this PDF. Make sure it is not password-protected or corrupted.',
    );
  }
}

export function splitTypedTextIntoPages(text: string): ExtractedPage[] {
  const cleaned = text.replace(/\u0000/g, '').trim();
  if (cleaned.length < 30) {
    throw new UploadValidationError('Please enter at least 30 characters of study notes.');
  }
  if (cleaned.length > MAX_TEXT_CHARS) {
    throw new UploadValidationError(
      `Your notes exceed the maximum length of ${MAX_TEXT_CHARS.toLocaleString()} characters.`,
    );
  }

  // Split by explicit page break markers if present, otherwise chunk ~2,500 chars per virtual page
  const explicitChunks = cleaned.split(/\n-{3,}\s*page\s*\d*\s*-{3,}\n/i).map((c) => c.trim());
  if (explicitChunks.length > 1) {
    return explicitChunks
      .filter((c) => c.length > 0)
      .map((content, idx) => ({ pageNumber: idx + 1, content }));
  }

  const chunkSize = 2500;
  const paragraphs = cleaned.split(/\n\s*\n/);
  const pages: ExtractedPage[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (current.length > 0 && current.length + para.length > chunkSize) {
      pages.push({ pageNumber: pages.length + 1, content: current.trim() });
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim().length > 0) {
    pages.push({ pageNumber: pages.length + 1, content: current.trim() });
  }

  return pages.length > 0 ? pages : [{ pageNumber: 1, content: cleaned }];
}
