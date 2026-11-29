import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { OptionKey } from '../types/exam';
import {
  ExamCountdown,
  PlannerScope,
  PlannerTask,
  TopicBank,
  TopicQuestion,
  WeekdayKey,
} from '../types/studyPlanner';
import { normalizeQuestionText } from '../utils/duplicateDetector';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface NewTopicQuestionInput {
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
  explanation?: string;
}

interface StudyPlannerState {
  topics: TopicBank[];
  countdowns: ExamCountdown[];
  plannerTasks: PlannerTask[];

  // Topic Bank actions
  createTopic: (name: string, category: string, targetQuestions?: number) => TopicBank;
  renameTopic: (topicId: string, name: string, category?: string, targetQuestions?: number) => void;
  deleteTopic: (topicId: string) => void;
  appendQuestionsToTopic: (
    topicId: string,
    incoming: NewTopicQuestionInput[]
  ) => { addedCount: number; skippedDuplicates: number };
  updateTopicQuestion: (
    topicId: string,
    questionId: string,
    patch: Partial<Pick<TopicQuestion, 'text' | 'options' | 'correctOption' | 'explanation'>>
  ) => void;
  deleteTopicQuestion: (topicId: string, questionId: string) => void;
  recordTopicOutcomes: (
    outcomes: Array<{ questionId: string; result: 'correct' | 'wrong' | 'skipped' }>
  ) => void;

  // Exam Countdown actions
  addCountdown: (examName: string, examDate: string, targetScore?: number, notes?: string) => void;
  deleteCountdown: (countdownId: string) => void;

  // Daily / Weekly / Monthly Planner actions
  addPlannerTask: (input: {
    scope: PlannerScope;
    title: string;
    dateKey?: string;
    weekday?: WeekdayKey;
    monthKey?: string;
    topicId?: string;
  }) => void;
  togglePlannerTask: (taskId: string) => void;
  deletePlannerTask: (taskId: string) => void;
  clearCompletedTasks: (scope: PlannerScope) => void;
}

export const useStudyPlannerStore = create<StudyPlannerState>()(
  persist(
    (set, get) => ({
      topics: [],
      countdowns: [],
      plannerTasks: [],

      createTopic: (name, category, targetQuestions = 50) => {
        const now = new Date().toISOString();
        const created: TopicBank = {
          id: makeId('topic'),
          name: name.trim() || 'Untitled Topic',
          category: category.trim() || 'General',
          targetQuestions: Math.max(10, Math.round(targetQuestions || 50)),
          createdAt: now,
          updatedAt: now,
          questions: [],
        };
        set((state) => ({
          topics: [created, ...state.topics],
        }));
        return created;
      },

      renameTopic: (topicId, name, category, targetQuestions) =>
        set((state) => ({
          topics: state.topics.map((t) => {
            if (t.id !== topicId) return t;
            const nextName = name.trim() || t.name;
            return {
              ...t,
              name: nextName,
              category: category !== undefined ? category.trim() || t.category : t.category,
              targetQuestions:
                targetQuestions !== undefined
                  ? Math.max(10, Math.round(targetQuestions))
                  : t.targetQuestions,
              updatedAt: new Date().toISOString(),
              questions: t.questions.map((q) => ({ ...q, topicName: nextName })),
            };
          }),
        })),

      deleteTopic: (topicId) =>
        set((state) => ({
          topics: state.topics.filter((t) => t.id !== topicId),
        })),

      appendQuestionsToTopic: (topicId, incoming) => {
        const target = get().topics.find((t) => t.id === topicId);
        if (!target) return { addedCount: 0, skippedDuplicates: 0 };

        const existingNorms = new Set<string>(
          target.questions.map((q) => q.normalizedText || normalizeQuestionText(q.text))
        );
        const now = new Date().toISOString();
        const toAdd: TopicQuestion[] = [];
        let skippedDuplicates = 0;

        for (const item of incoming) {
          const cleanText = item.text.trim();
          if (!cleanText) continue;
          const norm = normalizeQuestionText(cleanText);
          if (norm && existingNorms.has(norm)) {
            skippedDuplicates += 1;
            continue;
          }
          if (norm) existingNorms.add(norm);

          toAdd.push({
            id: makeId('tq'),
            topicId: target.id,
            topicName: target.name,
            text: cleanText,
            normalizedText: norm,
            options: {
              A: item.options.A.trim(),
              B: item.options.B.trim(),
              C: item.options.C.trim(),
              D: item.options.D.trim(),
            },
            correctOption: item.correctOption,
            explanation: item.explanation ? item.explanation.trim() : undefined,
            addedAt: now,
            stats: {
              timesAttempted: 0,
              timesCorrect: 0,
            },
          });
        }

        if (toAdd.length > 0) {
          set((state) => ({
            topics: state.topics.map((t) =>
              t.id === topicId
                ? {
                    ...t,
                    updatedAt: now,
                    questions: [...t.questions, ...toAdd],
                  }
                : t
            ),
          }));
        }

        return { addedCount: toAdd.length, skippedDuplicates };
      },

      updateTopicQuestion: (topicId, questionId, patch) =>
        set((state) => ({
          topics: state.topics.map((t) => {
            if (t.id !== topicId) return t;
            return {
              ...t,
              updatedAt: new Date().toISOString(),
              questions: t.questions.map((q) => {
                if (q.id !== questionId) return q;
                const nextText = patch.text !== undefined ? patch.text.trim() : q.text;
                return {
                  ...q,
                  ...patch,
                  text: nextText,
                  normalizedText: normalizeQuestionText(nextText),
                  options: patch.options ? { ...q.options, ...patch.options } : q.options,
                };
              }),
            };
          }),
        })),

      deleteTopicQuestion: (topicId, questionId) =>
        set((state) => ({
          topics: state.topics.map((t) =>
            t.id === topicId
              ? {
                  ...t,
                  updatedAt: new Date().toISOString(),
                  questions: t.questions.filter((q) => q.id !== questionId),
                }
              : t
          ),
        })),

      recordTopicOutcomes: (outcomes) => {
        if (outcomes.length === 0) return;
        const outcomeMap = new Map<string, 'correct' | 'wrong' | 'skipped'>();
        for (const o of outcomes) {
          outcomeMap.set(o.questionId, o.result);
        }
        const now = new Date().toISOString();

        set((state) => ({
          topics: state.topics.map((t) => {
            let changed = false;
            const nextQuestions = t.questions.map((q) => {
              const res = outcomeMap.get(q.id);
              if (!res) return q;
              changed = true;
              return {
                ...q,
                stats: {
                  timesAttempted: (q.stats ? q.stats.timesAttempted : 0) + (res === 'skipped' ? 0 : 1),
                  timesCorrect: (q.stats ? q.stats.timesCorrect : 0) + (res === 'correct' ? 1 : 0),
                  lastResult: res,
                  lastAttemptedAt: now,
                },
              };
            });
            return changed ? { ...t, updatedAt: now, questions: nextQuestions } : t;
          }),
        }));
      },

      addCountdown: (examName, examDate, targetScore, notes) => {
        if (!examName.trim() || !examDate.trim()) return;
        const item: ExamCountdown = {
          id: makeId('cd'),
          examName: examName.trim(),
          examDate: examDate.trim(),
          targetScore,
          notes: notes ? notes.trim() : undefined,
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          countdowns: [...state.countdowns, item].sort((a, b) =>
            a.examDate.localeCompare(b.examDate)
          ),
        }));
      },

      deleteCountdown: (countdownId) =>
        set((state) => ({
          countdowns: state.countdowns.filter((c) => c.id !== countdownId),
        })),

      addPlannerTask: (input) => {
        if (!input.title.trim()) return;
        const task: PlannerTask = {
          id: makeId('task'),
          scope: input.scope,
          title: input.title.trim(),
          completed: false,
          dateKey: input.dateKey,
          weekday: input.weekday,
          monthKey: input.monthKey,
          topicId: input.topicId,
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          plannerTasks: [task, ...state.plannerTasks],
        }));
      },

      togglePlannerTask: (taskId) =>
        set((state) => ({
          plannerTasks: state.plannerTasks.map((t) =>
            t.id === taskId ? { ...t, completed: !t.completed } : t
          ),
        })),

      deletePlannerTask: (taskId) =>
        set((state) => ({
          plannerTasks: state.plannerTasks.filter((t) => t.id !== taskId),
        })),

      clearCompletedTasks: (scope) =>
        set((state) => ({
          plannerTasks: state.plannerTasks.filter((t) => !(t.scope === scope && t.completed)),
        })),
    }),
    {
      name: 'psc-study-planner-and-topics-v1',
    }
  )
);
