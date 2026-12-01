import { ExamQuestion, OptionKey } from '../types/exam';
import { ExamHead, PooledQuestion } from '../types/examHead';
import { TopicBank, TopicQuestion } from '../types/studyPlanner';
import { normalizeQuestionText } from './duplicateDetector';

export interface LinkedPyqMatch {
  examHeadId: string;
  examHeadName: string;
  question: PooledQuestion;
}

export interface AutoLinkSuggestion {
  examHeadId: string;
  links: Array<{ questionId: string; topicId: string; topicName: string }>;
}

export interface RelatedQuestionSummary {
  id: string;
  sourceType: 'pyq' | 'syllabus';
  sourceLabel: string;
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
  explanation?: string;
  background?: string;
  conceptTags?: string[];
  topicId?: string;
  topicName?: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'which', 'what', 'when', 'where',
  'who', 'whom', 'whose', 'into', 'over', 'under', 'about', 'after', 'before', 'between',
  'during', 'first', 'second', 'third', 'following', 'correct', 'incorrect', 'statement',
  'statements', 'option', 'options', 'answer', 'question', 'kerala', 'india', 'indian',
  'state', 'year', 'known', 'called', 'among', 'below', 'above', 'given', 'based', 'under',
]);

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDistinctTokens(text: string): string[] {
  const norm = normalizeForMatch(text);
  if (!norm) return [];
  const words = norm.split(' ');
  const out = new Set<string>();
  for (const w of words) {
    if (w.length >= 4 && !STOP_WORDS.has(w)) {
      out.add(w);
    }
  }
  return Array.from(out);
}

/**
 * Collects all searchable text from a Topic's studyNotes, keyFacts, and rich noteBlocks
 * (including extracted PDF/Word/Photo OCR text and table cells).
 */
function buildTopicNoteCorpus(topic: TopicBank): string {
  const parts: string[] = [];
  if (topic.studyNotes) parts.push(topic.studyNotes);
  if (topic.keyFacts && topic.keyFacts.length > 0) parts.push(topic.keyFacts.join(' '));
  for (const block of topic.noteBlocks ?? []) {
    if (block.title) parts.push(block.title);
    if (block.content) parts.push(block.content);
    if (block.extractedText) parts.push(block.extractedText);
    if (block.headers && block.headers.length > 0) parts.push(block.headers.join(' '));
    if (block.rows && block.rows.length > 0) {
      for (const row of block.rows) {
        parts.push(row.join(' '));
      }
    }
  }
  return parts.join(' ');
}

/**
 * Returns all PYQ questions across all Categories linked to a given Syllabus Topic ID.
 */
export function getLinkedPyqsForTopic(
  topicId: string,
  examHeads: ExamHead[]
): LinkedPyqMatch[] {
  const matches: LinkedPyqMatch[] = [];
  for (const head of examHeads) {
    for (const q of head.questions) {
      if (q.topicId === topicId) {
        matches.push({
          examHeadId: head.id,
          examHeadName: head.name,
          question: q,
        });
      }
    }
  }
  return matches;
}

/**
 * Computes combined mastery stats (Syllabus Bank + Linked PYQs) for a single Syllabus Topic.
 */
export function computeTopicCombinedStats(
  topic: TopicBank,
  examHeads: ExamHead[]
): {
  syllabusCount: number;
  linkedPyqCount: number;
  totalCount: number;
  masteredCount: number;
  wrongCount: number;
  completenessPct: number;
} {
  const linkedPyqs = getLinkedPyqsForTopic(topic.id, examHeads);
  const syllabusCount = topic.questions.length;
  const linkedPyqCount = linkedPyqs.length;
  const totalCount = syllabusCount + linkedPyqCount;

  let masteredCount = 0;
  let wrongCount = 0;

  for (const q of topic.questions) {
    if (q.stats && q.stats.lastResult === 'correct') masteredCount += 1;
    else if (q.stats && q.stats.lastResult === 'wrong') wrongCount += 1;
  }
  for (const m of linkedPyqs) {
    if (m.question.stats && m.question.stats.lastResult === 'correct') masteredCount += 1;
    else if (m.question.stats && m.question.stats.lastResult === 'wrong') wrongCount += 1;
  }

  const completenessPct =
    totalCount > 0 ? Math.min(100, Math.round((masteredCount / totalCount) * 100)) : 0;

  return {
    syllabusCount,
    linkedPyqCount,
    totalCount,
    masteredCount,
    wrongCount,
    completenessPct,
  };
}

/**
 * Offline 4-Signal Weighted Smart Auto-Linker (with Rich Study Notes + PDF/Word/Photo/Table TF-IDF overlap):
 * 1. Exact Topic Name match (+5 pts)
 * 2. Custom Topic Keywords / Aliases (+3..+3.5 pts each)
 * 3. Rare-word overlap with Topic Study Notes, Key Facts & Rich NoteBlocks (+1..+1.5 pts each)
 * 4. Category alignment tie-breaker (+1 pt)
 */
export function autoMatchPyqsToTopics(
  examHeads: ExamHead[],
  topics: TopicBank[],
  onlyCategoryId?: string
): AutoLinkSuggestion[] {
  if (topics.length === 0) return [];

  // Build document-frequency map of tokens across all topics' full Study Notes + Rich NoteBlocks
  const docFreq = new Map<string, number>();
  const topicNoteTokens = new Map<string, string[]>();

  for (const t of topics) {
    const noteText = buildTopicNoteCorpus(t);
    const tokens = extractDistinctTokens(noteText);
    topicNoteTokens.set(t.id, tokens);
    for (const tok of tokens) {
      docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
    }
  }

  const totalTopics = Math.max(1, topics.length);

  const topicMatchers = topics.map((t) => {
    const exactName = normalizeForMatch(t.name);
    const keywords = Array.from(
      new Set(
        (t.keywords ?? [])
          .map((p) => normalizeForMatch(p))
          .filter((p) => p.length >= 3 && p !== exactName)
      )
    );
    // Keep only rare/distinctive note tokens (appear in <= 35% of topics or <= 2 topics)
    const rawNoteTokens = topicNoteTokens.get(t.id) ?? [];
    const rareNoteTokens = rawNoteTokens.filter((tok) => {
      const df = docFreq.get(tok) ?? 1;
      return df <= 2 || df / totalTopics <= 0.35;
    });
    return { topic: t, exactName, keywords, rareNoteTokens };
  });

  const results: AutoLinkSuggestion[] = [];

  for (const head of examHeads) {
    if (onlyCategoryId && head.id !== onlyCategoryId) continue;

    const eligible = topicMatchers.filter(
      (m) => !m.topic.categoryId || m.topic.categoryId === head.id
    );
    if (eligible.length === 0) continue;

    const links: Array<{ questionId: string; topicId: string; topicName: string }> = [];

    for (const q of head.questions) {
      if (q.topicId) continue;

      const haystack = normalizeForMatch(
        `${q.text} ${q.options.A} ${q.options.B} ${q.options.C} ${q.options.D} ${q.explanation ?? ''} ${q.background ?? ''} ${(q.conceptTags ?? []).join(' ')}`
      );
      if (!haystack) continue;
      const qTokens = new Set(extractDistinctTokens(haystack));

      let bestTopic: TopicBank | null = null;
      let bestScore = 0;
      let secondScore = 0;

      for (const matcher of eligible) {
        let score = 0;

        if (matcher.exactName.length >= 3 && haystack.includes(matcher.exactName)) {
          score += 5;
        }
        for (const kw of matcher.keywords) {
          if (haystack.includes(kw)) {
            score += kw.length >= 8 ? 3.5 : 3;
          }
        }
        let noteHits = 0;
        for (const tok of matcher.rareNoteTokens) {
          if (qTokens.has(tok)) {
            noteHits += 1;
            score += (docFreq.get(tok) ?? 1) === 1 ? 1.5 : 1;
            if (noteHits >= 5) break;
          }
        }
        if (score > 0 && matcher.topic.categoryId === head.id) {
          score += 1;
        }

        if (score > bestScore) {
          secondScore = bestScore;
          bestScore = score;
          bestTopic = matcher.topic;
        } else if (score > secondScore) {
          secondScore = score;
        }
      }

      // Confidence guardrail: minimum 3 points and clear lead over runner-up
      if (bestTopic && bestScore >= 3 && bestScore - secondScore >= 1) {
        links.push({
          questionId: q.id,
          topicId: bestTopic.id,
          topicName: bestTopic.name,
        });
      }
    }

    if (links.length > 0) {
      results.push({ examHeadId: head.id, links });
    }
  }

  return results;
}

/**
 * Finds related questions across BOTH PYQ Categories and Syllabus Question Banks
 * that share the same topicId or overlapping conceptTags (used by the 'i' Info Popup).
 */
export function findRelatedQuestions(
  current: {
    id?: string;
    text: string;
    topicId?: string;
    conceptTags?: string[];
  },
  examHeads: ExamHead[],
  topics: TopicBank[],
  limit = 15
): RelatedQuestionSummary[] {
  const currentNorm = normalizeQuestionText(current.text);
  const tagSet = new Set(
    (current.conceptTags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
  );

  if (!current.topicId && tagSet.size === 0) return [];

  const matches: Array<{ item: RelatedQuestionSummary; score: number }> = [];
  const seenNorms = new Set<string>([currentNorm]);

  const checkMatch = (
    item: RelatedQuestionSummary,
    qTopicId?: string,
    qTags?: string[]
  ) => {
    if (current.id && item.id === current.id) return;
    const norm = normalizeQuestionText(item.text);
    if (norm && seenNorms.has(norm)) return;

    let score = 0;
    if (current.topicId && qTopicId && current.topicId === qTopicId) {
      score += 2;
    }
    if (tagSet.size > 0 && qTags && qTags.length > 0) {
      for (const t of qTags) {
        if (tagSet.has(t.trim().toLowerCase())) score += 3;
      }
    }
    if (score > 0) {
      if (norm) seenNorms.add(norm);
      matches.push({ item, score });
    }
  };

  for (const head of examHeads) {
    for (const q of head.questions) {
      checkMatch(
        {
          id: q.id,
          sourceType: 'pyq',
          sourceLabel: `PYQ • ${head.name}`,
          text: q.text,
          options: q.options,
          correctOption: q.correctOption,
          explanation: q.explanation,
          background: q.background,
          conceptTags: q.conceptTags,
          topicId: q.topicId,
          topicName: q.topicName,
        },
        q.topicId,
        q.conceptTags
      );
    }
  }

  for (const topic of topics) {
    for (const q of topic.questions) {
      checkMatch(
        {
          id: q.id,
          sourceType: 'syllabus',
          sourceLabel: `Syllabus • ${topic.name}`,
          text: q.text,
          options: q.options,
          correctOption: q.correctOption,
          explanation: q.explanation,
          background: q.background,
          conceptTags: q.conceptTags,
          topicId: q.topicId,
          topicName: q.topicName,
        },
        q.topicId,
        q.conceptTags
      );
    }
  }

  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((m) => m.item);
}

/**
 * Converts RelatedQuestionSummary[] into ExamQuestion[] so users can launch a quick drill
 * directly from the 'i' Info Popup.
 */
export function relatedToExamQuestions(items: RelatedQuestionSummary[]): ExamQuestion[] {
  return items.map((item, idx) => ({
    number: idx + 1,
    text: item.text,
    options: { ...item.options },
    correctOption: item.correctOption,
    explanation: item.explanation,
    background: item.background,
    conceptTags: item.conceptTags,
    topicId: item.topicId,
    topicName: item.topicName,
    paperLabel: item.sourceLabel,
    sourceQuestionId: item.id,
    warnings: [],
  }));
}

export function topicQuestionToSummary(q: TopicQuestion): RelatedQuestionSummary {
  return {
    id: q.id,
    sourceType: 'syllabus',
    sourceLabel: `Syllabus • ${q.topicName}`,
    text: q.text,
    options: q.options,
    correctOption: q.correctOption,
    explanation: q.explanation,
    background: q.background,
    conceptTags: q.conceptTags,
    topicId: q.topicId,
    topicName: q.topicName,
  };
}
