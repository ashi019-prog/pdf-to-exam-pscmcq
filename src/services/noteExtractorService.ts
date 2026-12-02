import * as pdfjsLib from 'pdfjs-dist';
import { createWorker } from 'tesseract.js';
import { NewNoteBlockInput } from '../store/useStudyPlannerStore';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
}

export interface ExtractedNotePayload {
  blocks: NewNoteBlockInput[];
  extractedText: string;
  suggestedKeyFacts: string[];
  suggestedKeywords: string[];
  summary: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'which', 'what', 'when', 'where',
  'who', 'whom', 'whose', 'into', 'over', 'under', 'about', 'after', 'before', 'between',
  'during', 'first', 'second', 'third', 'following', 'correct', 'incorrect', 'statement',
  'there', 'their', 'these', 'those', 'have', 'been', 'were', 'also', 'such', 'more',
  'most', 'some', 'many', 'very', 'only', 'then', 'than', 'into', 'onto', 'upon', 'will',
  'would', 'could', 'should', 'known', 'called', 'note', 'notes', 'page', 'chapter',
]);

/**
 * Extracts high-signal keywords (years, constitutional articles, proper nouns, Malayalam/English terms)
 * from uploaded note text so existing and future PYQs auto-link accurately.
 */
export function extractKeywordsFromNoteText(text: string, maxCount = 20): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const scores = new Map<string, number>();

  // 1. Multi-word Proper Noun phrases (e.g., "Vaikom Satyagraha", "Bohr Model")
  const phraseMatches = clean.match(/\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){1,3}\b/g) ?? [];
  for (const phrase of phraseMatches) {
    const p = phrase.trim();
    if (p.length >= 5 && p.length <= 45) {
      scores.set(p, (scores.get(p) ?? 0) + 3);
    }
  }

  // 2. Constitutional Articles / Amendments / Years
  const specialMatches =
    clean.match(/\b(?:Article\s+\d+[A-Z]?|\d{1,3}(?:st|nd|rd|th)\s+Amendment|(?:17|18|19|20)\d{2})\b/gi) ??
    [];
  for (const sp of specialMatches) {
    const val = sp.trim();
    scores.set(val, (scores.get(val) ?? 0) + 2.5);
  }

  // 3. Distinctive single words (including Malayalam Unicode words)
  const wordMatches = clean.match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const freq = new Map<string, number>();
  for (const raw of wordMatches) {
    const lower = raw.toLowerCase();
    if (STOP_WORDS.has(lower) || /^\d+$/.test(lower)) continue;
    freq.set(raw, (freq.get(raw) ?? 0) + 1);
  }
  for (const [word, count] of freq.entries()) {
    if (count >= 2 || word.length >= 7) {
      scores.set(word, (scores.get(word) ?? 0) + Math.min(4, count));
    }
  }

  return Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCount)
    .map((entry) => entry[0]);
}

/**
 * Extracts concise bullet key facts from raw note text (supports English & Malayalam).
 */
export function extractKeyFactsFromNoteText(text: string, maxCount = 10): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-•*▪●\d.)]+\s*/, '').trim())
    .filter((l) => l.length >= 18 && l.length <= 200);

  const facts: string[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (seen.has(lower)) continue;
    const looksFactual =
      /(?:17|18|19|20)\d{2}|:|—|–|=|\b(?:article|amendment|founded|established|started|known as|capital|river|wrote|author|act|treaty|award|rule|principle)\b/i.test(
        line
      );
    if (looksFactual) {
      seen.add(lower);
      facts.push(line);
      if (facts.length >= maxCount) break;
    }
  }

  return facts;
}

/**
 * Compresses an uploaded image Blob/File onto an offscreen canvas so it stays fast and
 * lightweight inside browser storage and .json exports (PC & iPad Safari compatible).
 */
export async function compressImageFileToDataUrl(
  file: Blob,
  maxWidth = 1200,
  quality = 0.78
): Promise<string> {
  const rawUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = rawUrl;
    });

    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(rawUrl);
  }
}

/**
 * Detects simple structured tables inside plain/PDF lines (pipe-separated or 3+ consecutive Key : Value rows).
 */
function detectTablesFromLines(lines: string[]): Array<{ headers: string[]; rows: string[][] }> {
  const tables: Array<{ headers: string[]; rows: string[][] }> = [];

  let currentDelimRows: string[][] = [];
  const flushDelim = () => {
    if (currentDelimRows.length >= 2) {
      const colCount = currentDelimRows[0].length;
      const normalized = currentDelimRows.filter((r) => r.length >= 2 && r.length <= colCount + 1);
      if (normalized.length >= 2) {
        tables.push({
          headers: normalized[0],
          rows: normalized.slice(1).map((r) => {
            const copy = [...r];
            while (copy.length < normalized[0].length) copy.push('');
            return copy.slice(0, normalized[0].length);
          }),
        });
      }
    }
    currentDelimRows = [];
  };

  for (const line of lines) {
    if (line.includes('|') || line.includes('\t')) {
      const sep = line.includes('|') ? '|' : '\t';
      const cells = line
        .split(sep)
        .map((c) => c.trim())
        .filter((c, idx, arr) => !(c === '' && (idx === 0 || idx === arr.length - 1)));
      if (cells.length >= 2 && !cells.every((c) => /^[-:]+$/.test(c))) {
        currentDelimRows.push(cells);
        continue;
      }
    }
    flushDelim();
  }
  flushDelim();

  let kvRows: string[][] = [];
  const flushKv = () => {
    if (kvRows.length >= 3) {
      tables.push({
        headers: ['Item / Term', 'Detail / Fact'],
        rows: kvRows,
      });
    }
    kvRows = [];
  };

  for (const line of lines) {
    if (line.includes('|') || line.includes('\t')) {
      flushKv();
      continue;
    }
    const m = line.match(/^([^:—–-]{2,45})\s*(?::|—|–| - )\s*(.{2,110})$/);
    if (m) {
      kvRows.push([m[1].trim(), m[2].trim()]);
    } else {
      flushKv();
    }
  }
  flushKv();

  return tables.slice(0, 4);
}

/**
 * 0. SELF-CONTAINED HTML RICH NOTE EXTRACTOR (.html, .htm)
 * Preserves 100% exact PDF-like styling, Malayalam Unicode fonts, SVG/PNG graphs, callout boxes,
 * and tables inside a sandboxed HTML block, while extracting clean DOM text & table rows for
 * Auto-Linking PYQs and Generating 4-Option MCQs.
 */
async function extractHtmlNote(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ExtractedNotePayload> {
  if (onProgress) onProgress('Reading self-contained HTML note...');
  const rawHtml = await file.text();
  if (!rawHtml.trim()) {
    throw new Error('The selected HTML file is empty.');
  }

  // Strip <script> tags cleanly while preserving all CSS, HTML, SVG, tables & Malayalam text
  const safeHtml = rawHtml.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');

  const parser = new DOMParser();
  const doc = parser.parseFromString(safeHtml, 'text/html');

  // Remove style/script/svg text noise from a cloned body to extract clean readable Unicode text
  const bodyClone = doc.body ? (doc.body.cloneNode(true) as HTMLElement) : null;
  let cleanText = '';
  let tableCount = 0;

  if (bodyClone) {
    const noisy = Array.from(bodyClone.querySelectorAll('style, script, noscript'));
    for (const el of noisy) el.remove();

    tableCount = bodyClone.querySelectorAll('table').length;

    // Collect paragraph, list, heading, and table-row lines cleanly
    const textLines: string[] = [];
    const blockEls = Array.from(
      bodyClone.querySelectorAll('h1, h2, h3, h4, p, li, tr')
    );
    for (const el of blockEls) {
      if (el.tagName.toLowerCase() === 'tr') {
        const cells = Array.from(el.querySelectorAll('th, td'))
          .map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (cells.length >= 2) {
          textLines.push(cells.join(' : '));
        }
      } else {
        const txt = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (txt) textLines.push(txt);
      }
    }
    cleanText =
      textLines.length > 0
        ? textLines.join('\n')
        : (bodyClone.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  const titleEl = doc.querySelector('title, h1');
  const detectedTitle =
    titleEl && titleEl.textContent && titleEl.textContent.trim()
      ? titleEl.textContent.trim().slice(0, 90)
      : file.name.replace(/\.html?$/i, '');

  const blocks: NewNoteBlockInput[] = [
    {
      type: 'html',
      title: detectedTitle,
      htmlContent: safeHtml,
      sourceFileName: file.name,
      extractedText: cleanText.slice(0, 20000) || undefined,
    },
  ];

  const suggestedKeywords = extractKeywordsFromNoteText(cleanText);
  const suggestedKeyFacts = extractKeyFactsFromNoteText(cleanText);

  return {
    blocks,
    extractedText: cleanText,
    suggestedKeyFacts,
    suggestedKeywords,
    summary: `Loaded HTML Rich Note "${detectedTitle}" (${tableCount} table${tableCount === 1 ? '' : 's'}, ${suggestedKeywords.length} keywords ready for PYQ linking & MCQ generation).`,
  };
}

/**
 * 1. PHOTO NOTE EXTRACTOR (.png, .jpg, .jpeg, .webp)
 * Saves the compressed picture as an Image NoteBlock AND runs offline OCR via tesseract.js.
 */
async function extractPhotoNote(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ExtractedNotePayload> {
  if (onProgress) onProgress('Compressing photo...');
  const imageDataUrl = await compressImageFileToDataUrl(file);

  let ocrText = '';
  try {
    if (onProgress) onProgress('Reading text from photo (OCR)...');
    const worker = await createWorker('eng');
    try {
      const result = await worker.recognize(imageDataUrl);
      ocrText = (result.data.text || '').trim();
    } finally {
      await worker.terminate();
    }
  } catch {
    ocrText = '';
  }

  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const detectedTables = detectTablesFromLines(lines);

  const blocks: NewNoteBlockInput[] = [
    {
      type: 'image',
      title: file.name.replace(/\.[^.]+$/, ''),
      imageDataUrl,
      sourceFileName: file.name,
      extractedText: ocrText || undefined,
    },
  ];

  for (let i = 0; i < detectedTables.length; i += 1) {
    blocks.push({
      type: 'table',
      title: `Extracted Table #${i + 1} (${file.name})`,
      headers: detectedTables[i].headers,
      rows: detectedTables[i].rows,
      sourceFileName: file.name,
    });
  }

  const suggestedKeywords = extractKeywordsFromNoteText(ocrText);
  const suggestedKeyFacts = extractKeyFactsFromNoteText(ocrText);

  return {
    blocks,
    extractedText: ocrText,
    suggestedKeyFacts,
    suggestedKeywords,
    summary: ocrText
      ? `Photo added + OCR extracted ${ocrText.length} characters (${suggestedKeywords.length} keywords).`
      : 'Photo added to notes (no readable OCR text detected).',
  };
}

/**
 * 2. VISUAL PDF NOTE EXTRACTOR (.pdf)
 * Renders each PDF page via pdfjs-dist canvas into crisp visual pages so Malayalam fonts,
 * diagrams, graphs, tables & math formulas display 100% identically to the original PDF,
 * while extracting background text silently for PYQ Auto-Linking & MCQ generation.
 */
async function extractPdfNote(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ExtractedNotePayload> {
  if (onProgress) onProgress('Opening PDF...');
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  const blocks: NewNoteBlockInput[] = [];
  const maxPages = Math.min(pdf.numPages, 20);
  const baseTitle = file.name.replace(/\.pdf$/i, '');

  for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
    if (onProgress) onProgress(`Rendering PDF page ${pageNum} of ${maxPages}...`);
    const page = await pdf.getPage(pageNum);

    // A. Extract background text for Auto-Linker & MCQ generator
    const content = await page.getTextContent();
    let currentLine = '';
    let lastY: number | null = null;
    const lines: string[] = [];

    for (const rawItem of content.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      const transform = rawItem.transform as number[] | undefined;
      const y = transform && transform.length >= 6 ? Math.round(transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = str;
      } else {
        currentLine = currentLine ? `${currentLine} ${str}` : str;
      }
      if (y !== null) lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    const pageText = lines.join('\n').trim();
    if (pageText) pageTexts.push(pageText);

    // B. Render exact visual PDF page onto canvas (preserves 100% Malayalam fonts, graphs & layout!)
    try {
      const viewport = page.getViewport({ scale: 1.35 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        const pageDataUrl = canvas.toDataURL('image/jpeg', 0.8);
        blocks.push({
          type: 'image',
          title: `${baseTitle} — Page ${pageNum} / ${maxPages}`,
          imageDataUrl: pageDataUrl,
          sourceFileName: file.name,
          extractedText: pageText || undefined,
        });
      }
    } catch {
      if (pageText) {
        blocks.push({
          type: 'text',
          title: `${baseTitle} — Page ${pageNum}`,
          content: pageText,
          sourceFileName: file.name,
          extractedText: pageText,
        });
      }
    }
  }

  const fullText = pageTexts.join('\n\n').trim();
  const suggestedKeywords = extractKeywordsFromNoteText(fullText);
  const suggestedKeyFacts = extractKeyFactsFromNoteText(fullText);

  return {
    blocks,
    extractedText: fullText,
    suggestedKeyFacts,
    suggestedKeywords,
    summary: `Rendered ${maxPages} visual PDF page${maxPages === 1 ? '' : 's'} with exact fonts & diagrams (${suggestedKeywords.length} keywords indexed).`,
  };
}

type ZipEntryMap = Map<string, Uint8Array>;

/**
 * Minimal pure-TypeScript ZIP reader using native DecompressionStream('deflate-raw')
 * so .docx files can be unpacked 100% offline in Chrome, Edge, and iPadOS Safari without extra npm packages.
 */
async function readZipEntries(buffer: ArrayBuffer): Promise<ZipEntryMap> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntryMap = new Map<string, Uint8Array>();

  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid .docx file (not a valid ZIP archive).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) break;
    const compression = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    const isTarget =
      name === 'word/document.xml' ||
      /^word\/media\/.+\.(?:png|jpe?g|webp)$/i.test(name);
    if (!isTarget) continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compression === 0) {
      entries.set(name, rawSlice);
    } else if (compression === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(rawSlice.byteLength);
      copy.set(rawSlice);
      void writer.write(copy).then(() => writer.close());
      const decompressed = await new Response(ds.readable).arrayBuffer();
      entries.set(name, new Uint8Array(decompressed));
    }
  }

  return entries;
}

/**
 * 3. WORD NOTE EXTRACTOR (.docx)
 * Extracts paragraphs, native Word tables (<w:tbl>), and embedded images (word/media/).
 */
async function extractDocxNote(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ExtractedNotePayload> {
  if (onProgress) onProgress('Unpacking Word document (.docx)...');
  const buffer = await file.arrayBuffer();
  const entries = await readZipEntries(buffer);

  const docXmlBytes = entries.get('word/document.xml');
  if (!docXmlBytes) {
    throw new Error('Could not find document content inside this .docx file.');
  }

  const xmlText = new TextDecoder('utf-8').decode(docXmlBytes);
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');

  const blocks: NewNoteBlockInput[] = [];
  const paragraphs: string[] = [];
  const tableTextParts: string[] = [];

  const body = xmlDoc.getElementsByTagNameNS('*', 'body')[0] ?? xmlDoc.documentElement;
  const children = Array.from(body.childNodes);

  let tableIndex = 0;
  for (const node of children) {
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const localName = el.localName;

    if (localName === 'p') {
      const textNodes = Array.from(el.getElementsByTagNameNS('*', 't'));
      const line = textNodes.map((t) => t.textContent ?? '').join('').trim();
      if (line) paragraphs.push(line);
    } else if (localName === 'tbl') {
      const rowEls = Array.from(el.getElementsByTagNameNS('*', 'tr'));
      const matrix: string[][] = [];
      for (const tr of rowEls) {
        const cellEls = Array.from(tr.getElementsByTagNameNS('*', 'tc'));
        const rowVals = cellEls.map((tc) => {
          const tNodes = Array.from(tc.getElementsByTagNameNS('*', 't'));
          return tNodes.map((t) => t.textContent ?? '').join('').replace(/\s+/g, ' ').trim();
        });
        if (rowVals.some((c) => c.length > 0)) {
          matrix.push(rowVals);
          tableTextParts.push(rowVals.join(' : '));
        }
      }
      if (matrix.length >= 2) {
        tableIndex += 1;
        const headers = matrix[0];
        const rows = matrix.slice(1).map((r) => {
          const copy = [...r];
          while (copy.length < headers.length) copy.push('');
          return copy.slice(0, headers.length);
        });
        blocks.push({
          type: 'table',
          title: `Word Table #${tableIndex} (${file.name.replace(/\.docx$/i, '')})`,
          headers,
          rows,
          sourceFileName: file.name,
        });
      }
    }
  }

  const bodyText = paragraphs.join('\n').trim();
  if (bodyText) {
    blocks.unshift({
      type: 'text',
      title: `Word Notes: ${file.name.replace(/\.docx$/i, '')}`,
      content: bodyText.slice(0, 12000),
      sourceFileName: file.name,
      extractedText: bodyText.slice(0, 12000),
    });
  }

  let imgCount = 0;
  for (const [entryName, imgBytes] of entries.entries()) {
    if (!/^word\/media\/.+\.(?:png|jpe?g|webp)$/i.test(entryName)) continue;
    if (imgCount >= 4) break;
    try {
      const copy = new Uint8Array(imgBytes.byteLength);
      copy.set(imgBytes);
      const blob = new Blob([copy]);
      const dataUrl = await compressImageFileToDataUrl(blob, 1100, 0.75);
      imgCount += 1;
      blocks.push({
        type: 'image',
        title: `Figure #${imgCount} (${file.name.replace(/\.docx$/i, '')})`,
        imageDataUrl: dataUrl,
        sourceFileName: file.name,
      });
    } catch {
      // Skip unsupported image encoding
    }
  }

  const combinedText = `${bodyText}\n${tableTextParts.join('\n')}`.trim();
  const suggestedKeywords = extractKeywordsFromNoteText(combinedText);
  const suggestedKeyFacts = extractKeyFactsFromNoteText(combinedText);

  return {
    blocks,
    extractedText: combinedText,
    suggestedKeyFacts,
    suggestedKeywords,
    summary: `Extracted Word notes: ${paragraphs.length} paragraphs, ${tableIndex} table${tableIndex === 1 ? '' : 's'}, ${imgCount} image${imgCount === 1 ? '' : 's'}.`,
  };
}

/**
 * 4. PLAIN TEXT / MARKDOWN NOTE EXTRACTOR (.txt, .md)
 */
async function extractPlainTextNote(file: File): Promise<ExtractedNotePayload> {
  const fullText = (await file.text()).trim();
  const lines = fullText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const detectedTables = detectTablesFromLines(lines);

  const blocks: NewNoteBlockInput[] = [];
  if (fullText) {
    blocks.push({
      type: 'text',
      title: file.name.replace(/\.[^.]+$/, ''),
      content: fullText.slice(0, 12000),
      sourceFileName: file.name,
      extractedText: fullText.slice(0, 12000),
    });
  }
  for (let i = 0; i < detectedTables.length; i += 1) {
    blocks.push({
      type: 'table',
      title: `Table #${i + 1} (${file.name})`,
      headers: detectedTables[i].headers,
      rows: detectedTables[i].rows,
      sourceFileName: file.name,
    });
  }

  return {
    blocks,
    extractedText: fullText,
    suggestedKeyFacts: extractKeyFactsFromNoteText(fullText),
    suggestedKeywords: extractKeywordsFromNoteText(fullText),
    summary: `Imported text notes (${fullText.length} chars, ${detectedTables.length} tables).`,
  };
}

/**
 * Unified offline entry point: accepts HTML (.html/.htm), Photo (.png/.jpg/.webp),
 * PDF (.pdf rendered visually with exact Malayalam fonts), Word (.docx), or Text (.txt/.md).
 */
export async function extractRichNoteFromFile(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ExtractedNotePayload> {
  const lower = file.name.toLowerCase();
  if (file.type === 'text/html' || /\.html?$/.test(lower)) {
    return extractHtmlNote(file, onProgress);
  }
  if (file.type.startsWith('image/') || /\.(?:png|jpe?g|webp)$/.test(lower)) {
    return extractPhotoNote(file, onProgress);
  }
  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    return extractPdfNote(file, onProgress);
  }
  if (
    lower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return extractDocxNote(file, onProgress);
  }
  if (lower.endsWith('.doc')) {
    throw new Error('Legacy .doc format is not supported directly. Please save as .docx, .html, or .pdf and upload.');
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    return extractPlainTextNote(file);
  }

  throw new Error('Unsupported note file. Please upload an HTML (.html), PDF (.pdf), Word (.docx), Photo (.jpg/.png), or Text (.txt/.md) file.');
}
