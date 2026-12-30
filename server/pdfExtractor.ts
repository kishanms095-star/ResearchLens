import fs from 'node:fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface ExtractedPage {
  pageNumber: number;
  rawText: string;
  cleanedText: string;
  charCount: number;
  wordCount: number;
  hasText: boolean;
}

export interface PdfExtractionResult {
  status: 'extracted' | 'scanned_image_only' | 'failed';
  errorMessage?: string;
  pageCount: number;
  pages: ExtractedPage[];
  metadata: {
    title: string;
    authors: string;
    publicationYear: number | null;
    abstract: string;
    needsReview: boolean;
  };
}

interface TextItemPos {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function cleanExtractedText(raw: string): string {
  if (!raw) return '';
  let text = raw
    // Rejoin hyphenated line breaks typical of 2-column academic papers
    .replace(/([A-Za-z])-\s*\n\s*([a-z])/g, '$1$2')
    // Normalize carriage returns
    .replace(/\r\n?/g, '\n')
    // Collapse excessive horizontal whitespace
    .replace(/[ \t]{2,}/g, ' ')
    // Collapse 3+ consecutive newlines
    .replace(/\n{3,}/g, '\n\n');

  // Remove isolated page-number-only lines at top/bottom
  const lines = text.split('\n').map((l) => l.trimEnd());
  const filtered = lines.filter((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return true;
    if ((idx === 0 || idx === lines.length - 1) && /^(page\s*)?\d{1,3}$/i.test(trimmed)) {
      return false;
    }
    return true;
  });

  return filtered.join('\n').trim();
}

/**
 * Reconstructs reading order for single-column and two-column academic layouts
 * using bounding coordinates (x, y) from pdfjs-dist text items.
 */
function reconstructPageReadingOrder(items: TextItemPos[], pageWidth: number): string {
  if (items.length === 0) return '';

  const midpoint = pageWidth / 2;
  // Check whether the page exhibits a genuine two-column split around the midpoint
  const leftItems = items.filter((it) => it.x + it.width * 0.5 < midpoint - 12 && it.str.trim().length > 0);
  const rightItems = items.filter((it) => it.x > midpoint + 12 && it.str.trim().length > 0);
  const spanningItems = items.filter(
    (it) =>
      it.x < midpoint - 20 &&
      it.x + it.width > midpoint + 20 &&
      it.str.trim().length > 8
  );

  const isTwoColumn =
    leftItems.length >= 15 &&
    rightItems.length >= 15 &&
    spanningItems.length < Math.max(4, Math.floor(items.length * 0.12));

  if (!isTwoColumn) {
    return groupItemsIntoLines(items);
  }

  // Separate top header/title region (e.g., title + abstract spanning full width on page 1)
  // vs two-column body region below any wide spanning block
  let splitY = Infinity;
  if (spanningItems.length > 0) {
    const minSpanY = Math.min(...spanningItems.map((it) => it.y));
    // Only treat as top banner if spanning items sit in top 45% of page
    const maxY = Math.max(...items.map((it) => it.y));
    if (minSpanY > maxY * 0.55) {
      splitY = minSpanY - 6;
    }
  }

  const topItems = items.filter((it) => it.y >= splitY);
  const colLeft = items.filter((it) => it.y < splitY && it.x + it.width * 0.4 < midpoint);
  const colRight = items.filter((it) => it.y < splitY && it.x + it.width * 0.4 >= midpoint);

  const parts = [
    groupItemsIntoLines(topItems),
    groupItemsIntoLines(colLeft),
    groupItemsIntoLines(colRight),
  ].filter(Boolean);

  return parts.join('\n\n');
}

function groupItemsIntoLines(items: TextItemPos[]): string {
  if (items.length === 0) return '';
  // Sort top-to-bottom (higher y is top in PDF coordinate space), then left-to-right
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });

  const lines: TextItemPos[][] = [];
  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine || Math.abs(lastLine[0].y - item.y) > 4.5) {
      lines.push([item]);
    } else {
      lastLine.push(item);
    }
  }

  return lines
    .map((line) => {
      line.sort((a, b) => a.x - b.x);
      let lineStr = '';
      let prevEnd = -1;
      for (const seg of line) {
        if (prevEnd >= 0 && seg.x - prevEnd > 2.5 && !lineStr.endsWith(' ') && !seg.str.startsWith(' ')) {
          lineStr += ' ';
        }
        lineStr += seg.str;
        prevEnd = seg.x + seg.width;
      }
      return lineStr.trim();
    })
    .filter((l) => l.length > 0)
    .join('\n');
}

function inferMetadataFromText(
  firstPageText: string,
  pdfInfo: Record<string, unknown>,
  fallbackFilename: string
): {
  title: string;
  authors: string;
  publicationYear: number | null;
  abstract: string;
  needsReview: boolean;
} {
  let needsReview = false;
  const infoTitle = typeof pdfInfo?.Title === 'string' ? pdfInfo.Title.trim() : '';
  const infoAuthor = typeof pdfInfo?.Author === 'string' ? pdfInfo.Author.trim() : '';
  const infoDate = typeof pdfInfo?.CreationDate === 'string' ? pdfInfo.CreationDate : '';

  const lines = firstPageText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let title = infoTitle;
  if (!title || /^(untitled|microsoft word|latex|document|\d+)$/i.test(title) || title.length < 6) {
    // Heuristic: take first substantive non-header lines before Abstract/Introduction
    const candidateLines: string[] = [];
    for (const line of lines.slice(0, 8)) {
      if (/^(abstract|1\.?\s*introduction|keywords|arxiv|proceedings|ieee|acm|journal)/i.test(line)) {
        break;
      }
      if (line.length >= 12 && line.length <= 180 && !/@/.test(line)) {
        candidateLines.push(line);
        if (candidateLines.length >= 2) break;
      }
    }
    title = candidateLines.join(' ').trim();
    if (!title) {
      title = fallbackFilename.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
      needsReview = true;
    }
  }

  let authors = infoAuthor;
  if (!authors || /^(unknown|admin|user|author)$/i.test(authors)) {
    // Look for author-like line after title and before Abstract
    const abstractIdx = lines.findIndex((l) => /^abstract\b/i.test(l));
    const searchSlice = lines.slice(1, abstractIdx > 1 ? Math.min(abstractIdx, 8) : 6);
    const authorLine = searchSlice.find(
      (l) =>
        l.length > 4 &&
        l.length < 160 &&
        !/^(abstract|keywords|university|department|institute|http)/i.test(l) &&
        (/[A-Z][a-z]+\s+[A-Z][a-z]+/.test(l) || /,/.test(l))
    );
    authors = authorLine ? authorLine.replace(/[\d*†‡]+/g, '').trim() : '';
    if (!authors) {
      authors = 'Not explicitly identified — please verify';
      needsReview = true;
    }
  }

  let publicationYear: number | null = null;
  const yearMatchInText = firstPageText.slice(0, 1500).match(/\b(199\d|20[0-3]\d)\b/);
  if (yearMatchInText) {
    publicationYear = Number(yearMatchInText[1]);
  } else if (infoDate) {
    const infoYear = infoDate.match(/(199\d|20[0-3]\d)/);
    if (infoYear) publicationYear = Number(infoYear[1]);
  }
  if (!publicationYear) needsReview = true;

  let abstract = '';
  const absMatch = firstPageText.match(
    /(?:^|\n)\s*ABSTRACT[:.\s—-]*([\s\S]{60,2200}?)(?=\n\s*(?:1\.?\s*INTRODUCTION|KEYWORDS|INDEX TERMS|I\.\s*INTRODUCTION)\b)/i
  );
  if (absMatch) {
    abstract = absMatch[1].replace(/\s+/g, ' ').trim();
  } else {
    const absFallback = firstPageText.match(/(?:^|\n)\s*ABSTRACT[:.\s—-]*([^\n]{60,1200})/i);
    if (absFallback) {
      abstract = absFallback[1].replace(/\s+/g, ' ').trim();
    } else {
      needsReview = true;
    }
  }

  return {
    title,
    authors,
    publicationYear,
    abstract: abstract || 'Abstract not automatically isolated — verify in extracted page text.',
    needsReview,
  };
}

export async function extractPdfDocument(
  filePath: string,
  originalFilename: string,
  preReadBuffer?: Buffer
): Promise<PdfExtractionResult> {
  try {
    const buffer = preReadBuffer ?? fs.readFileSync(filePath);
    if (buffer.length < 10 || !buffer.subarray(0, 5).toString('ascii').includes('%PDF-')) {
      return {
        status: 'failed',
        errorMessage: 'Invalid PDF header. File is not a valid PDF document.',
        pageCount: 0,
        pages: [],
        metadata: {
          title: originalFilename,
          authors: '',
          publicationYear: null,
          abstract: '',
          needsReview: true,
        },
      };
    }

    const uint8 = new Uint8Array(buffer);
    const loadingTask = pdfjsLib.getDocument({
      data: uint8,
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;
    const pageCount = pdfDoc.numPages;

    if (pageCount === 0) {
      return {
        status: 'failed',
        errorMessage: 'PDF contains zero pages.',
        pageCount: 0,
        pages: [],
        metadata: {
          title: originalFilename,
          authors: '',
          publicationYear: null,
          abstract: '',
          needsReview: true,
        },
      };
    }

    let pdfInfo: Record<string, unknown> = {};
    try {
      const meta = await pdfDoc.getMetadata();
      if (meta?.info && typeof meta.info === 'object') {
        pdfInfo = meta.info as Record<string, unknown>;
      }
    } catch {
      // Metadata dictionary may be absent or malformed; proceed with text heuristics
    }

    const pages: ExtractedPage[] = [];
    let totalChars = 0;

    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.0 });
      const textContent = await page.getTextContent();

      const items: TextItemPos[] = [];
      for (const item of textContent.items) {
        if ('str' in item && typeof item.str === 'string') {
          const tx = item.transform || [1, 0, 0, 1, 0, 0];
          items.push({
            str: item.str,
            x: Number(tx[4] || 0),
            y: Number(tx[5] || 0),
            width: Number(item.width || 0),
            height: Number(item.height || 0),
          });
        }
      }

      const rawText = reconstructPageReadingOrder(items, viewport.width);
      const cleanedText = cleanExtractedText(rawText);
      const charCount = cleanedText.length;
      const wordCount = cleanedText ? cleanedText.split(/\s+/).filter(Boolean).length : 0;
      totalChars += charCount;

      pages.push({
        pageNumber: pageNum,
        rawText,
        cleanedText,
        charCount,
        wordCount,
        hasText: charCount >= 20,
      });
    }

    // Detect scanned / image-only PDFs cleanly without pretending text was extracted
    const avgCharsPerPage = totalChars / Math.max(1, pageCount);
    if (totalChars < 80 || avgCharsPerPage < 25) {
      return {
        status: 'scanned_image_only',
        errorMessage:
          'No extractable text layer detected. This PDF appears to be scanned or image-based. OCR (e.g., Tesseract) is required before automated NLP characteristic extraction.',
        pageCount,
        pages,
        metadata: {
          title:
            (typeof pdfInfo.Title === 'string' && pdfInfo.Title.trim()) ||
            originalFilename.replace(/\.pdf$/i, ''),
          authors: (typeof pdfInfo.Author === 'string' && pdfInfo.Author.trim()) || '',
          publicationYear: null,
          abstract: '',
          needsReview: true,
        },
      };
    }

    const firstPageText = pages[0]?.cleanedText || '';
    const metadata = inferMetadataFromText(firstPageText, pdfInfo, originalFilename);

    return {
      status: 'extracted',
      pageCount,
      pages,
      metadata,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown PDF parsing error';
    return {
      status: 'failed',
      errorMessage: `Failed to parse PDF document: ${msg}`,
      pageCount: 0,
      pages: [],
      metadata: {
        title: originalFilename,
        authors: '',
        publicationYear: null,
        abstract: '',
        needsReview: true,
      },
    };
  }
}
