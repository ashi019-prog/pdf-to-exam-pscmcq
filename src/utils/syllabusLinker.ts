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

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
 * Offline Smart Auto-Linker:
 * Scans untagged PYQ questions in each Category and matches them against Syllabus Topics
 * using topic names and custom keywords[] (supports English & Malayalam).
 */
export function autoMatchPyqsToTopics(
  examHeads: ExamHead[],
  topics: TopicBank[],
  onlyCategoryId?: string
): AutoLinkSuggestion[] {
  if (topics.length === 0) return [];

  // Pre-compile normalized phrases per topic
  const topicMatchers = topics.map((t) => {
    const rawPhrases: string[] = [t.name];
    if (t.keywords && t.keywords.length > 0) {
      rawPhrases.push(...t.keywords);
    }
    const phrases = Array.from(
      new Set(
        rawPhrases
          .map((p) => normalizeForMatch(p))
          .filter((p) => p.length >= 3)
      )
    );
    return { topic: t, phrases };
  });

  const results: AutoLinkSuggestion[] = [];

  for (const head of examHeads) {
    if (onlyCategoryId && head.id !== onlyCategoryId) continue;

    // Prefer topics belonging to this Category or global topics (no categoryId)
    const eligible = topicMatchers.filter(
      (m) => !m.topic.categoryId || m.topic.categoryId === head.id
    );
    if (eligible.length === 0) continue;

    const links: Array<{ questionId: string; topicId: string; topicName: string }> = [];

    for (const q of head.questions) {
      if (q.topicId) continue; // Keep existing manual/imported link

      const haystack = normalizeForMatch(
        `${q.text} ${q.options.A} ${q.options.B} ${q.options.C} ${q.options.D} ${q.explanation ?? ''} ${q.background ?? ''} ${(q.conceptTags ?? []).join(' ')}`
      );
      if (!haystack) continue;

      let bestTopic: TopicBank | null = null;
      let bestScore = 0;

      for (const matcher of eligible) {
        let score = 0;
        for (const phrase of matcher.phrases) {
          if (haystack.includes(phrase)) {
            // Longer multi-word phrases get higher weight
            score += phrase.length >= 10 ? 3 : 2;
          }
        }
        // Bonus if topic explicitly belongs to this Category
        if (score > 0 && matcher.topic.categoryId === head.id) {
          score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestTopic = matcher.topic;
        }
      }

      if (bestTopic && bestScore >= 2) {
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
