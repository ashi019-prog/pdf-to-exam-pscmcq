import { OPTION_KEYS, OptionKey } from '../types/exam';
import { TopicBank } from '../types/studyPlanner';
import { normalizeQuestionText } from './duplicateDetector';

export interface GeneratedMcqCandidate {
  id: string;
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
  explanation: string;
  conceptTags: string[];
  sourceKind: 'table' | 'year' | 'article-number' | 'association' | 'cloze';
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildFourOptions(
  correctAnswer: string,
  distractors: string[]
): { options: Record<OptionKey, string>; correctOption: OptionKey } | null {
  const cleanCorrect = correctAnswer.trim();
  if (!cleanCorrect) return null;

  const uniqueWrong: string[] = [];
  const seen = new Set<string>([cleanCorrect.toLowerCase()]);

  for (const d of distractors) {
    const clean = d.trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    uniqueWrong.push(clean);
    if (uniqueWrong.length === 3) break;
  }

  if (uniqueWrong.length < 3) return null;

  const shuffled = shuffleArray([cleanCorrect, ...uniqueWrong]);
  const options: Record<OptionKey, string> = {
    A: shuffled[0],
    B: shuffled[1],
    C: shuffled[2],
    D: shuffled[3],
  };
  const correctIdx = shuffled.indexOf(cleanCorrect);
  const correctOption = OPTION_KEYS[correctIdx >= 0 ? correctIdx : 0];
  return { options, correctOption };
}

/**
 * Generates 3 realistic, nearby year distractors (e.g. 1924 -> 1922, 1925, 1927).
 */
function buildNearbyYearDistractors(yearStr: string, poolYears: string[]): string[] {
  const year = parseInt(yearStr, 10);
  if (Number.isNaN(year)) return [];

  const candidates: string[] = [];
  // First prefer other real years mentioned in the same topic/subject notes within +/- 30 years
  for (const py of poolYears) {
    const num = parseInt(py, 10);
    if (!Number.isNaN(num) && num !== year && Math.abs(num - year) <= 30) {
      candidates.push(String(num));
    }
  }

  // Fill with realistic close offsets
  const offsets = shuffleArray([-3, -2, -1, 1, 2, 3, 4, -4, 5, -5]);
  const maxYear = new Date().getFullYear();
  for (const off of offsets) {
    const val = year + off;
    if (val >= 1500 && val <= maxYear) {
      candidates.push(String(val));
    }
  }
  return candidates;
}

/**
 * Generates 3 nearby plausible Constitutional Article or Amendment distractors.
 */
function buildNearbyArticleOrNumberDistractors(
  prefix: string,
  numStr: string,
  suffix: string
): string[] {
  const num = parseInt(numStr, 10);
  if (Number.isNaN(num)) return [];
  const offsets = shuffleArray([-3, -2, -1, 1, 2, 3, 4, -4, 5, 6]);
  const out: string[] = [];
  for (const off of offsets) {
    const val = num + off;
    if (val <= 0) continue;
    let formattedSuffix = suffix;
    if (/^(?:st|nd|rd|th)$/i.test(suffix)) {
      const mod100 = val % 100;
      if (mod100 >= 11 && mod100 <= 13) formattedSuffix = 'th';
      else if (val % 10 === 1) formattedSuffix = 'st';
      else if (val % 10 === 2) formattedSuffix = 'nd';
      else if (val % 10 === 3) formattedSuffix = 'rd';
      else formattedSuffix = 'th';
    }
    out.push(`${prefix}${val}${formattedSuffix}`.trim());
  }
  return out;
}

function collectTopicFullText(topic: TopicBank): string {
  const parts: string[] = [];
  if (topic.studyNotes) parts.push(topic.studyNotes);
  if (topic.keyFacts && topic.keyFacts.length > 0) parts.push(topic.keyFacts.join('\n'));
  for (const b of topic.noteBlocks ?? []) {
    if (b.content) parts.push(b.content);
    if (b.extractedText) parts.push(b.extractedText);
  }
  return parts.join('\n');
}

function splitIntoFactualSentences(text: string): string[] {
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-•*▪●\d.)]+\s*/, '').trim())
    .filter(Boolean);

  const sentences: string[] = [];
  for (const line of rawLines) {
    const parts = line.split(/(?<=[.?!])\s+(?=[A-Z\u0D00-\u0D7F])/);
    for (const p of parts) {
      const clean = p.trim();
      if (clean.length >= 20 && clean.length <= 240) {
        sentences.push(clean);
      }
    }
  }
  return sentences;
}

/**
 * Collects same-subject / same-topic entity pools (proper nouns, short values, years)
 * so wrong options look genuinely similar in style and domain to the correct answer.
 */
function buildDomainEntityPools(topic: TopicBank, allTopics: TopicBank[]): {
  years: string[];
  entities: string[];
  shortValues: string[];
} {
  const sameSubjectTopics = allTopics.filter(
    (t) =>
      t.id === topic.id ||
      t.category.trim().toLowerCase() === topic.category.trim().toLowerCase()
  );

  const combined = sameSubjectTopics.map(collectTopicFullText).join('\n');
  const years = Array.from(new Set(combined.match(/\b(?:17|18|19|20)\d{2}\b/g) ?? []));

  const entitySet = new Set<string>();
  const shortValSet = new Set<string>();

  // Gather proper-noun phrases
  const phrases = combined.match(/\b[A-Z][a-z]{2,}(?:\s+(?:of|the|and)?\s*[A-Z][a-z]{2,}){0,3}\b/g) ?? [];
  for (const p of phrases) {
    const clean = p.trim();
    if (clean.length >= 4 && clean.length <= 42) {
      entitySet.add(clean);
    }
  }

  // Gather keywords & table cells from same-subject topics
  for (const t of sameSubjectTopics) {
    for (const kw of t.keywords ?? []) {
      if (kw.trim().length >= 3 && kw.trim().length <= 42) entitySet.add(kw.trim());
    }
    for (const b of t.noteBlocks ?? []) {
      if (b.type === 'table' && b.rows) {
        for (const row of b.rows) {
          for (const cell of row) {
            const c = cell.trim();
            if (c.length >= 2 && c.length <= 50) shortValSet.add(c);
          }
        }
      }
    }
  }

  return {
    years,
    entities: Array.from(entitySet),
    shortValues: Array.from(shortValSet),
  };
}

/**
 * Picks 3 distractors from a pool that closely match the target answer's length and structure
 * (e.g., same word count / similar character length / same numeric vs text type).
 */
function pickSimilarDistractors(target: string, pool: string[]): string[] {
  const targetClean = target.trim();
  const targetWords = targetClean.split(/\s+/).length;
  const targetIsNumeric = /\d/.test(targetClean);

  const scored = pool
    .filter((item) => {
      const c = item.trim();
      if (!c) return false;
      if (c.toLowerCase() === targetClean.toLowerCase()) return false;
      if (c.toLowerCase().includes(targetClean.toLowerCase())) return false;
      if (targetClean.toLowerCase().includes(c.toLowerCase())) return false;
      return true;
    })
    .map((item) => {
      const c = item.trim();
      const words = c.split(/\s+/).length;
      const isNum = /\d/.test(c);
      let score = 0;
      if (isNum === targetIsNumeric) score += 3;
      score -= Math.abs(words - targetWords) * 1.5;
      score -= Math.abs(c.length - targetClean.length) * 0.08;
      // Add slight randomness so repeated runs vary naturally
      score += Math.random() * 0.6;
      return { item: c, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 6).map((s) => s.item);
}

/**
 * Inbuilt Offline Notes -> 4-Option MCQ Generator.
 * Extracts table rows, years, constitutional articles/numbers, and key-value/entity facts
 * from a Topic's notes and synthesizes realistic 4-option MCQs with similar-looking distractors.
 */

function extractTablesFromHtmlBlock(html: string): Array<{ title: string; headers: string[]; rows: string[][] }> {
  if (typeof DOMParser === 'undefined' || !html.trim()) return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables = Array.from(doc.querySelectorAll('table'));
  const out: Array<{ title: string; headers: string[]; rows: string[][] }> = [];

  for (let i = 0; i < tables.length; i += 1) {
    const tbl = tables[i];
    const trList = Array.from(tbl.querySelectorAll('tr'));
    const matrix: string[][] = [];
    for (const tr of trList) {
      const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
        (c.textContent ?? '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length >= 2 && cells.some((c) => c.length > 0)) {
        matrix.push(cells);
      }
    }
    if (matrix.length >= 5) {
      const headers = matrix[0];
      const rows = matrix.slice(1).filter((r) => r.length >= headers.length);
      if (rows.length >= 4) {
        out.push({ title: `HTML Table #${i + 1}`, headers, rows });
      }
    }
  }
  return out;
}

export function generateMcqsFromTopicNotes(
  topic: TopicBank,
  allTopics: TopicBank[],
  maxQuestions = 15
): GeneratedMcqCandidate[] {
  const existingNorms = new Set<string>(
    topic.questions.map((q) => q.normalizedText || normalizeQuestionText(q.text))
  );
  const generated: GeneratedMcqCandidate[] = [];
  const pools = buildDomainEntityPools(topic, allTopics);
  const baseTags = [topic.name, topic.category].filter(Boolean);

  const pushIfUnique = (
    text: string,
    correctAnswer: string,
    distractors: string[],
    explanation: string,
    sourceKind: GeneratedMcqCandidate['sourceKind']
  ) => {
    if (generated.length >= maxQuestions) return;
    const cleanQ = text.trim();
    const norm = normalizeQuestionText(cleanQ);
    if (!norm || existingNorms.has(norm)) return;

    const built = buildFourOptions(correctAnswer, distractors);
    if (!built) return;

    existingNorms.add(norm);
    generated.push({
      id: `gen-${Date.now()}-${generated.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
      text: cleanQ,
      options: built.options,
      correctOption: built.correctOption,
      explanation: explanation.trim(),
      conceptTags: baseTags,
      sourceKind,
    });
  };

  // 1. TABLE-TO-MCQ (Highest accuracy — distractors come from the exact same column!)
  // Includes both explicit 'table' NoteBlocks and <table> elements inside uploaded '.html' rich notes!
  const allTables: Array<{ title: string; headers: string[]; rows: string[][] }> = [];
  for (const block of topic.noteBlocks ?? []) {
    if (block.type === 'table' && block.headers && block.rows && block.rows.length >= 4) {
      allTables.push({
        title: block.title || topic.name,
        headers: block.headers,
        rows: block.rows,
      });
    } else if (block.type === 'html' && block.htmlContent) {
      const htmlTables = extractTablesFromHtmlBlock(block.htmlContent);
      for (const ht of htmlTables) {
        allTables.push({
          title: block.title || ht.title,
          headers: ht.headers,
          rows: ht.rows,
        });
      }
    }
  }

  for (const tbl of allTables) {
    const headers = tbl.headers;
    const rows = tbl.rows;
    const keyHeader = headers[0] || 'Item';

    for (let colIdx = 1; colIdx < Math.min(headers.length, 3); colIdx += 1) {
      const valHeader = headers[colIdx] || 'Detail';
      const colValues = rows.map((r) => (r[colIdx] ?? '').trim()).filter(Boolean);

      for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
        if (generated.length >= maxQuestions) break;
        const rowKey = (rows[rIdx][0] ?? '').trim();
        const rowVal = (rows[rIdx][colIdx] ?? '').trim();
        if (!rowKey || !rowVal || rowKey.length < 2 || rowVal.length < 2) continue;

        const sameColDistractors = pickSimilarDistractors(rowVal, colValues);
        const qText = `With reference to ${topic.name}, what is the ${valHeader} associated with "${rowKey}" (${keyHeader})?`;
        pushIfUnique(
          qText,
          rowVal,
          sameColDistractors,
          `From topic table (${tbl.title}): ${rowKey} — ${valHeader}: ${rowVal}.`,
          'table'
        );
      }
    }
  }

  const fullText = collectTopicFullText(topic);
  const sentences = splitIntoFactualSentences(fullText);

  // Pre-collect right-hand side values of Key:Value / Association statements for same-type distractors
  const associationValues: string[] = [];
  for (const s of sentences) {
    const kv = s.match(/^([^:—–]{3,55})\s*(?::|—|–)\s*([^.]{3,75})$/);
    if (kv) associationValues.push(kv[2].trim());
  }

  // 2. YEAR / DATE MCQs (with realistic nearby year distractors)
  for (const sentence of sentences) {
    if (generated.length >= maxQuestions) break;
    const yearMatch = sentence.match(/\b((?:17|18|19|20)\d{2})\b/);
    if (!yearMatch) continue;
    const year = yearMatch[1];
    const masked = sentence.replace(year, '______');
    if (masked.length < 25) continue;

    const yearDistractors = buildNearbyYearDistractors(year, pools.years);
    pushIfUnique(
      `Fill in the correct year based on ${topic.name}:\n"${masked}"`,
      year,
      yearDistractors,
      `From study notes: ${sentence}`,
      'year'
    );
  }

  // 3. ARTICLE / AMENDMENT / NUMERIC FACT MCQs
  for (const sentence of sentences) {
    if (generated.length >= maxQuestions) break;
    const artMatch = sentence.match(/\b(Article\s+)(\d+)([A-Z]?)\b/i);
    if (artMatch) {
      const fullAns = `${artMatch[1].trim()} ${artMatch[2]}${artMatch[3]}`;
      const masked = sentence.replace(artMatch[0], '______');
      const distractors = buildNearbyArticleOrNumberDistractors('Article ', artMatch[2], artMatch[3]);
      pushIfUnique(
        `Which Constitutional Article correctly completes this statement?\n"${masked}"`,
        fullAns,
        distractors,
        `From study notes: ${sentence}`,
        'article-number'
      );
      continue;
    }

    const amendMatch = sentence.match(/\b(\d{1,3})(st|nd|rd|th)(\s+Amendment)\b/i);
    if (amendMatch) {
      const fullAns = `${amendMatch[1]}${amendMatch[2]}${amendMatch[3]}`;
      const masked = sentence.replace(amendMatch[0], '______');
      const distractors = buildNearbyArticleOrNumberDistractors(
        '',
        amendMatch[1],
        amendMatch[2]
      ).map((n) => `${n} Amendment`);
      pushIfUnique(
        `Which Constitutional Amendment correctly completes this statement?\n"${masked}"`,
        fullAns,
        distractors,
        `From study notes: ${sentence}`,
        'article-number'
      );
    }
  }

  // 4. KEY-VALUE & ENTITY ASSOCIATION MCQs (founded by, known as, capital of, Term : Value)
  const combinedEntityPool = Array.from(
    new Set([...associationValues, ...pools.entities, ...pools.shortValues])
  );

  for (const sentence of sentences) {
    if (generated.length >= maxQuestions) break;

    const assocMatch = sentence.match(
      /^(.{4,75}?)\s+(was founded by|was started by|was led by|was written by|is known as|is called|is located in|is the capital of|was established by)\s+([^.,;]{3,55})/i
    );
    if (assocMatch) {
      const subject = assocMatch[1].trim();
      const verb = assocMatch[2].trim();
      const answer = assocMatch[3].trim();
      const distractors = pickSimilarDistractors(answer, combinedEntityPool);
      pushIfUnique(
        `According to ${topic.name}, ${subject} ${verb} ______.`,
        answer,
        distractors,
        `From study notes: ${sentence}`,
        'association'
      );
      continue;
    }

    const kvMatch = sentence.match(/^([^:—–]{3,55})\s*(?::|—|–)\s*([^.]{3,65})$/);
    if (kvMatch) {
      const lhs = kvMatch[1].trim();
      const rhs = kvMatch[2].trim();
      const distractors = pickSimilarDistractors(rhs, combinedEntityPool);
      pushIfUnique(
        `In ${topic.name}, which of the following correctly matches "${lhs}"?`,
        rhs,
        distractors,
        `From study notes: ${sentence}`,
        'association'
      );
    }
  }

  // 5. CLOZE FILL-IN-THE-BLANK for remaining high-value sentences with proper nouns
  for (const sentence of sentences) {
    if (generated.length >= maxQuestions) break;
    const properMatches = sentence.match(/\b[A-Z][a-z]{3,}(?:\s+[A-Z][a-z]{2,}){0,2}\b/g) ?? [];
    const targetPhrase = properMatches.find(
      (p) =>
        p.length >= 5 &&
        p.length <= 36 &&
        sentence.indexOf(p) > 6 &&
        p.toLowerCase() !== topic.name.toLowerCase()
    );
    if (!targetPhrase) continue;

    const masked = sentence.replace(targetPhrase, '______');
    const distractors = pickSimilarDistractors(targetPhrase, combinedEntityPool);
    pushIfUnique(
      `Complete the statement from ${topic.name}:\n"${masked}"`,
      targetPhrase,
      distractors,
      `From study notes: ${sentence}`,
      'cloze'
    );
  }

  return generated;
}
