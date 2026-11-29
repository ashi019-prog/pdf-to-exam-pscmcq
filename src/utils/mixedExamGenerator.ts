import { ExamQuestion, OPTION_KEYS, OptionKey } from '../types/exam';
import { ExamHead, PooledQuestion } from '../types/examHead';
import { TopicBank, TopicQuestion } from '../types/studyPlanner';
import { normalizeQuestionText } from './duplicateDetector';

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function shuffleQuestionOptions(
  options: Record<OptionKey, string>,
  correctOption: OptionKey
): { options: Record<OptionKey, string>; correctOption: OptionKey } {
  const entries = shuffleArray(OPTION_KEYS.map((key) => ({ key, text: options[key] })));
  const nextOptions: Record<OptionKey, string> = { A: '', B: '', C: '', D: '' };
  let nextCorrect: OptionKey = correctOption;

  entries.forEach((entry, idx) => {
    const newKey = OPTION_KEYS[idx];
    nextOptions[newKey] = entry.text;
    if (entry.key === correctOption) {
      nextCorrect = newKey;
    }
  });

  return { options: nextOptions, correctOption: nextCorrect };
}

function pooledToExamQuestion(
  q: PooledQuestion,
  headId: string,
  headName: string,
  index: number,
  shouldShuffleOptions: boolean
): ExamQuestion {
  const optResult = shouldShuffleOptions
    ? shuffleQuestionOptions(q.options, q.correctOption)
    : { options: { ...q.options }, correctOption: q.correctOption };

  return {
    number: index + 1,
    text: q.text,
    options: optResult.options,
    correctOption: optResult.correctOption,
    explanation: q.explanation,
    background: q.background,
    conceptTags: q.conceptTags,
    categoryId: headId,
    topicId: q.topicId,
    topicName: q.topicName,
    imageDataUrl: q.imageDataUrl,
    table: q.table,
    paperLabel: `PYQ • ${headName}`,
    sourceQuestionId: q.id,
    warnings: [],
  };
}

function topicQuestionToExamQuestion(
  q: TopicQuestion,
  categoryId: string | undefined,
  index: number,
  shouldShuffleOptions: boolean
): ExamQuestion {
  const optResult = shouldShuffleOptions
    ? shuffleQuestionOptions(q.options, q.correctOption)
    : { options: { ...q.options }, correctOption: q.correctOption };

  return {
    number: index + 1,
    text: q.text,
    options: optResult.options,
    correctOption: optResult.correctOption,
    explanation: q.explanation,
    background: q.background,
    conceptTags: q.conceptTags,
    categoryId,
    topicId: q.topicId,
    topicName: q.topicName,
    imageDataUrl: q.imageDataUrl,
    table: q.table,
    paperLabel: `Syllabus • ${q.topicName}`,
    sourceQuestionId: q.id,
    warnings: [],
  };
}

function dedupeExamQuestions(items: ExamQuestion[]): ExamQuestion[] {
  const seen = new Set<string>();
  const unique: ExamQuestion[] = [];
  for (const item of items) {
    const norm = normalizeQuestionText(item.text);
    if (norm && seen.has(norm)) continue;
    if (norm) seen.add(norm);
    unique.push(item);
  }
  return unique.map((q, idx) => ({ ...q, number: idx + 1 }));
}

export interface MixedExamOptions {
  totalCount: number;
  pyqSharePercent: number; // 0..100 (rest comes from Syllabus Topic banks)
  shuffleOptions?: boolean;
  prioritizeUnattempted?: boolean;
  restrictToTopicIds?: string[]; // Optional syllabus-controlled filter
  restrictToCategoryId?: string; // Optional category filter
}

/**
 * Generates a mixed Daily or Weekly Mock Exam combining Previous Year Questions (Categories)
 * and Syllabus Topic Bank questions, optionally scoped to specific syllabus topics or a Category.
 */
export function buildMixedMockExam(
  examHeads: ExamHead[],
  topics: TopicBank[],
  options: MixedExamOptions
): { questions: ExamQuestion[]; pyqCount: number; topicCount: number } {
  const shuffleOpts = options.shuffleOptions !== false;
  const wantTotal = Math.max(1, Math.round(options.totalCount));
  const clampedPyqPct = Math.max(0, Math.min(100, options.pyqSharePercent));
  const topicFilterSet =
    options.restrictToTopicIds && options.restrictToTopicIds.length > 0
      ? new Set(options.restrictToTopicIds)
      : null;

  const allPyqs: Array<{ q: PooledQuestion; headId: string; headName: string }> = [];
  for (const head of examHeads) {
    if (options.restrictToCategoryId && head.id !== options.restrictToCategoryId) continue;
    for (const q of head.questions) {
      if (topicFilterSet && (!q.topicId || !topicFilterSet.has(q.topicId))) continue;
      allPyqs.push({ q, headId: head.id, headName: head.name });
    }
  }

  const allTopics: Array<{ q: TopicQuestion; categoryId?: string }> = [];
  for (const topic of topics) {
    if (
      options.restrictToCategoryId &&
      topic.categoryId &&
      topic.categoryId !== options.restrictToCategoryId
    ) {
      continue;
    }
    if (topicFilterSet && !topicFilterSet.has(topic.id)) continue;
    for (const q of topic.questions) {
      allTopics.push({ q, categoryId: topic.categoryId });
    }
  }

  const sortPyqs = (list: Array<{ q: PooledQuestion; headId: string; headName: string }>) => {
    if (!options.prioritizeUnattempted) return shuffleArray(list);
    const unattempted = shuffleArray(list.filter((x) => !x.q.stats || x.q.stats.timesAttempted === 0));
    const attempted = shuffleArray(list.filter((x) => x.q.stats && x.q.stats.timesAttempted > 0));
    return [...unattempted, ...attempted];
  };

  const sortTopics = (list: Array<{ q: TopicQuestion; categoryId?: string }>) => {
    if (!options.prioritizeUnattempted) return shuffleArray(list);
    const unattempted = shuffleArray(list.filter((x) => !x.q.stats || x.q.stats.timesAttempted === 0));
    const attempted = shuffleArray(list.filter((x) => x.q.stats && x.q.stats.timesAttempted > 0));
    return [...unattempted, ...attempted];
  };

  const orderedPyqs = sortPyqs(allPyqs);
  const orderedTopics = sortTopics(allTopics);

  let targetPyq = Math.round((wantTotal * clampedPyqPct) / 100);
  let targetTopic = wantTotal - targetPyq;

  // Auto-rebalance if one pool has fewer questions than requested
  if (orderedPyqs.length < targetPyq) {
    const deficit = targetPyq - orderedPyqs.length;
    targetPyq = orderedPyqs.length;
    targetTopic = Math.min(orderedTopics.length, targetTopic + deficit);
  }
  if (orderedTopics.length < targetTopic) {
    const deficit = targetTopic - orderedTopics.length;
    targetTopic = orderedTopics.length;
    targetPyq = Math.min(orderedPyqs.length, targetPyq + deficit);
  }

  const chosenPyqs = orderedPyqs
    .slice(0, targetPyq)
    .map((x, idx) => pooledToExamQuestion(x.q, x.headId, x.headName, idx, shuffleOpts));
  const chosenTopics = orderedTopics
    .slice(0, targetTopic)
    .map((x, idx) => topicQuestionToExamQuestion(x.q, x.categoryId, idx, shuffleOpts));

  const combined = dedupeExamQuestions(shuffleArray([...chosenPyqs, ...chosenTopics]));
  return {
    questions: combined,
    pyqCount: chosenPyqs.length,
    topicCount: chosenTopics.length,
  };
}

/**
 * Generates a Weekly Revision Exam prioritizing Previously Wrong & Skipped questions
 * across BOTH PYQ Categories and Syllabus Topic Banks (optionally scoped to topic IDs).
 */
export function buildWeeklyRevisionExam(
  examHeads: ExamHead[],
  topics: TopicBank[],
  totalCount: number,
  shuffleOptions = true,
  restrictToTopicIds?: string[]
): { questions: ExamQuestion[]; weakCount: number } {
  const wantTotal = Math.max(1, Math.round(totalCount));
  const topicFilterSet =
    restrictToTopicIds && restrictToTopicIds.length > 0 ? new Set(restrictToTopicIds) : null;

  const wrongOrSkipped: ExamQuestion[] = [];
  const otherAttempted: ExamQuestion[] = [];
  const freshFallback: ExamQuestion[] = [];

  for (const head of examHeads) {
    for (const q of head.questions) {
      if (topicFilterSet && (!q.topicId || !topicFilterSet.has(q.topicId))) continue;
      const converted = pooledToExamQuestion(q, head.id, head.name, 0, shuffleOptions);
      if (q.stats && (q.stats.lastResult === 'wrong' || q.stats.lastResult === 'skipped')) {
        wrongOrSkipped.push(converted);
      } else if (q.stats && q.stats.timesAttempted > 0) {
        otherAttempted.push(converted);
      } else {
        freshFallback.push(converted);
      }
    }
  }

  for (const topic of topics) {
    if (topicFilterSet && !topicFilterSet.has(topic.id)) continue;
    for (const q of topic.questions) {
      const converted = topicQuestionToExamQuestion(q, topic.categoryId, 0, shuffleOptions);
      if (q.stats && (q.stats.lastResult === 'wrong' || q.stats.lastResult === 'skipped')) {
        wrongOrSkipped.push(converted);
      } else if (q.stats && q.stats.timesAttempted > 0) {
        otherAttempted.push(converted);
      } else {
        freshFallback.push(converted);
      }
    }
  }

  const prioritized = [
    ...shuffleArray(wrongOrSkipped),
    ...shuffleArray(otherAttempted),
    ...shuffleArray(freshFallback),
  ];

  const deduped = dedupeExamQuestions(prioritized).slice(0, wantTotal);
  const weakCount = Math.min(wrongOrSkipped.length, deduped.length);
  return {
    questions: deduped.map((q, idx) => ({ ...q, number: idx + 1 })),
    weakCount,
  };
}

export type TopicFilterMode = 'all' | 'unattempted' | 'previously-wrong';

/**
 * Generates a Syllabus Topic Practice Exam combining Syllabus Bank questions
 * and any linked PYQ questions for the selected Topic(s).
 */
export function buildTopicWiseExam(
  selectedTopics: TopicBank[],
  count: number,
  filterMode: TopicFilterMode = 'all',
  shuffleOptions = true,
  examHeads: ExamHead[] = []
): ExamQuestion[] {
  const topicIds = new Set(selectedTopics.map((t) => t.id));
  const pool: ExamQuestion[] = [];

  for (const t of selectedTopics) {
    for (const q of t.questions) {
      if (filterMode === 'unattempted' && q.stats && q.stats.timesAttempted > 0) continue;
      if (filterMode === 'previously-wrong' && (!q.stats || q.stats.lastResult !== 'wrong')) {
        continue;
      }
      pool.push(topicQuestionToExamQuestion(q, t.categoryId, 0, shuffleOptions));
    }
  }

  for (const head of examHeads) {
    for (const q of head.questions) {
      if (!q.topicId || !topicIds.has(q.topicId)) continue;
      if (filterMode === 'unattempted' && q.stats && q.stats.timesAttempted > 0) continue;
      if (filterMode === 'previously-wrong' && (!q.stats || q.stats.lastResult !== 'wrong')) {
        continue;
      }
      pool.push(pooledToExamQuestion(q, head.id, head.name, 0, shuffleOptions));
    }
  }

  const deduped = dedupeExamQuestions(shuffleArray(pool)).slice(0, Math.max(1, count));
  return deduped.map((q, idx) => ({ ...q, number: idx + 1 }));
}
