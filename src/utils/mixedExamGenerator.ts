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
    imageDataUrl: q.imageDataUrl,
    table: q.table,
    paperLabel: `PYQ • ${headName}`,
    sourceQuestionId: q.id,
    warnings: [],
  };
}

function topicQuestionToExamQuestion(
  q: TopicQuestion,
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
    imageDataUrl: q.imageDataUrl,
    table: q.table,
    paperLabel: `Topic • ${q.topicName}`,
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
  pyqSharePercent: number; // 0..100 (rest comes from Topic-Wise banks)
  shuffleOptions?: boolean;
  prioritizeUnattempted?: boolean;
}

/**
 * Generates a mixed Daily or Weekly Mock Exam combining Previous Year Questions (Exam Heads)
 * and Topic-Wise MCQ Bank questions, deduplicated and shuffled.
 */
export function buildMixedMockExam(
  examHeads: ExamHead[],
  topics: TopicBank[],
  options: MixedExamOptions
): { questions: ExamQuestion[]; pyqCount: number; topicCount: number } {
  const shuffleOpts = options.shuffleOptions !== false;
  const wantTotal = Math.max(1, Math.round(options.totalCount));
  const clampedPyqPct = Math.max(0, Math.min(100, options.pyqSharePercent));

  const allPyqs: Array<{ q: PooledQuestion; headName: string }> = [];
  for (const head of examHeads) {
    for (const q of head.questions) {
      allPyqs.push({ q, headName: head.name });
    }
  }

  const allTopics: TopicQuestion[] = [];
  for (const topic of topics) {
    for (const q of topic.questions) {
      allTopics.push(q);
    }
  }

  const sortPyqs = (list: Array<{ q: PooledQuestion; headName: string }>) => {
    if (!options.prioritizeUnattempted) return shuffleArray(list);
    const unattempted = shuffleArray(list.filter((x) => !x.q.stats || x.q.stats.timesAttempted === 0));
    const attempted = shuffleArray(list.filter((x) => x.q.stats && x.q.stats.timesAttempted > 0));
    return [...unattempted, ...attempted];
  };

  const sortTopics = (list: TopicQuestion[]) => {
    if (!options.prioritizeUnattempted) return shuffleArray(list);
    const unattempted = shuffleArray(list.filter((q) => !q.stats || q.stats.timesAttempted === 0));
    const attempted = shuffleArray(list.filter((q) => q.stats && q.stats.timesAttempted > 0));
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
    .map((x, idx) => pooledToExamQuestion(x.q, x.headName, idx, shuffleOpts));
  const chosenTopics = orderedTopics
    .slice(0, targetTopic)
    .map((q, idx) => topicQuestionToExamQuestion(q, idx, shuffleOpts));

  const combined = dedupeExamQuestions(shuffleArray([...chosenPyqs, ...chosenTopics]));
  return {
    questions: combined,
    pyqCount: chosenPyqs.length,
    topicCount: chosenTopics.length,
  };
}

/**
 * Generates a Weekly Revision Exam prioritizing Previously Wrong & Skipped questions
 * across BOTH PYQ Exam Heads and Topic-Wise Banks (falling back to least-practiced questions).
 */
export function buildWeeklyRevisionExam(
  examHeads: ExamHead[],
  topics: TopicBank[],
  totalCount: number,
  shuffleOptions = true
): { questions: ExamQuestion[]; weakCount: number } {
  const wantTotal = Math.max(1, Math.round(totalCount));

  const wrongOrSkipped: ExamQuestion[] = [];
  const otherAttempted: ExamQuestion[] = [];
  const freshFallback: ExamQuestion[] = [];

  for (const head of examHeads) {
    for (const q of head.questions) {
      const converted = pooledToExamQuestion(q, head.name, 0, shuffleOptions);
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
    for (const q of topic.questions) {
      const converted = topicQuestionToExamQuestion(q, 0, shuffleOptions);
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
 * Generates a Topic-Wise Practice Exam from one or multiple selected Topic Banks.
 */
export function buildTopicWiseExam(
  selectedTopics: TopicBank[],
  count: number,
  filterMode: TopicFilterMode = 'all',
  shuffleOptions = true
): ExamQuestion[] {
  const pool: TopicQuestion[] = [];
  for (const t of selectedTopics) {
    for (const q of t.questions) {
      if (filterMode === 'unattempted' && q.stats && q.stats.timesAttempted > 0) continue;
      if (filterMode === 'previously-wrong' && (!q.stats || q.stats.lastResult !== 'wrong')) {
        continue;
      }
      pool.push(q);
    }
  }

  const shuffled = shuffleArray(pool).slice(0, Math.max(1, count));
  return shuffled.map((q, idx) => topicQuestionToExamQuestion(q, idx, shuffleOptions));
}
