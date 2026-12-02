import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { OptionKey } from '../types/exam';
import {
  ExamCountdown,
  NoteBlock,
  PlannerScope,
  PlannerTask,
  StudyPlannerSnapshot,
  SyllabusSubject,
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
  background?: string;
  conceptTags?: string[];
}

export type NewNoteBlockInput = Omit<NoteBlock, 'id' | 'createdAt'>;

interface StudyPlannerState {
  subjects: SyllabusSubject[];
  topics: TopicBank[];
  countdowns: ExamCountdown[];
  plannerTasks: PlannerTask[];

  // Custom Subject actions
  createSubject: (name: string, categoryId?: string) => SyllabusSubject;
  renameSubject: (subjectId: string, newName: string) => void;
  deleteSubject: (subjectId: string, deleteChildTopics?: boolean) => void;
  deleteCategorySyllabusData: (categoryId: string) => void;

  // Topic Bank (Syllabus) actions
  createTopic: (
    name: string,
    category: string,
    targetQuestions?: number,
    options?: {
      categoryId?: string;
      studyNotes?: string;
      keyFacts?: string[];
      keywords?: string[];
      noteBlocks?: NoteBlock[];
    }
  ) => TopicBank;
  renameTopic: (topicId: string, name: string, category?: string, targetQuestions?: number) => void;
  updateTopicDetails: (
    topicId: string,
    patch: Partial<
      Pick<
        TopicBank,
        | 'name'
        | 'category'
        | 'categoryId'
        | 'studyNotes'
        | 'keyFacts'
        | 'keywords'
        | 'noteBlocks'
        | 'targetQuestions'
      >
    >
  ) => void;
  addNoteBlocksToTopic: (topicId: string, blocks: NewNoteBlockInput[]) => NoteBlock[];
  deleteNoteBlockFromTopic: (topicId: string, blockId: string) => void;
  clearTopicNotes: (topicId: string) => void;
  deleteTopic: (topicId: string) => void;
  appendQuestionsToTopic: (
    topicId: string,
    incoming: NewTopicQuestionInput[]
  ) => { addedCount: number; skippedDuplicates: number };
  updateTopicQuestion: (
    topicId: string,
    questionId: string,
    patch: Partial<
      Pick<
        TopicQuestion,
        'text' | 'options' | 'correctOption' | 'explanation' | 'background' | 'conceptTags'
      >
    >
  ) => void;
  deleteTopicQuestion: (topicId: string, questionId: string) => void;
  recordTopicOutcomes: (
    outcomes: Array<{ questionId: string; result: 'correct' | 'wrong' | 'skipped' }>
  ) => void;

  // Exam Countdown actions
  addCountdown: (
    examName: string,
    examDate: string,
    targetScore?: number,
    notes?: string,
    categoryId?: string
  ) => void;
  deleteCountdown: (countdownId: string) => void;

  // Daily / Weekly / Monthly Planner actions
  addPlannerTask: (input: {
    scope: PlannerScope;
    title: string;
    dateKey?: string;
    weekday?: WeekdayKey;
    monthKey?: string;
    topicId?: string;
    topicIds?: string[];
  }) => void;
  togglePlannerTask: (taskId: string) => void;
  deletePlannerTask: (taskId: string) => void;
  clearCompletedTasks: (scope: PlannerScope) => void;

  // Full Backup v2 / Master JSON non-destructive merge
  mergeSnapshot: (snapshot: StudyPlannerSnapshot) => {
    topicsAdded: number;
    questionsAdded: number;
    countdownsAdded: number;
    tasksAdded: number;
  };
}

export const useStudyPlannerStore = create<StudyPlannerState>()(
  persist(
    (set, get) => ({
      subjects: [],
      topics: [],
      countdowns: [],
      plannerTasks: [],

      createSubject: (name, categoryId) => {
        const clean = name.trim() || 'Untitled Subject';
        const existing = get().subjects.find(
          (s) =>
            s.name.trim().toLowerCase() === clean.toLowerCase() &&
            (s.categoryId ?? '') === (categoryId ?? '')
        );
        if (existing) return existing;

        const created: SyllabusSubject = {
          id: makeId('subj'),
          name: clean,
          categoryId: categoryId || undefined,
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          subjects: [...state.subjects, created],
        }));
        return created;
      },

      renameSubject: (subjectId, newName) => {
        const clean = newName.trim();
        if (!clean) return;
        const target = get().subjects.find((s) => s.id === subjectId);
        if (!target) return;
        const oldName = target.name;
        const targetCatId = target.categoryId;

        set((state) => ({
          subjects: state.subjects.map((s) => (s.id === subjectId ? { ...s, name: clean } : s)),
          topics: state.topics.map((t) => {
            const sameName = t.category.trim().toLowerCase() === oldName.trim().toLowerCase();
            const sameCat = !targetCatId || t.categoryId === targetCatId;
            return sameName && sameCat
              ? { ...t, category: clean, updatedAt: new Date().toISOString() }
              : t;
          }),
        }));
      },

      deleteSubject: (subjectId, deleteChildTopics = false) =>
        set((state) => {
          const target = state.subjects.find((s) => s.id === subjectId);
          return {
            subjects: state.subjects.filter((s) => s.id !== subjectId),
            topics:
              deleteChildTopics && target
                ? state.topics.filter((t) => {
                    const sameName =
                      t.category.trim().toLowerCase() === target.name.trim().toLowerCase();
                    const sameCat = !target.categoryId || t.categoryId === target.categoryId;
                    return !(sameName && sameCat);
                  })
                : state.topics,
          };
        }),

      deleteCategorySyllabusData: (categoryId) =>
        set((state) => ({
          subjects: state.subjects.filter((s) => s.categoryId !== categoryId),
          topics: state.topics.filter((t) => t.categoryId !== categoryId),
        })),

      createTopic: (name, category, targetQuestions = 50, options) => {
        const now = new Date().toISOString();
        const subjName = category.trim() || 'General';
        const catId = options && options.categoryId ? options.categoryId : undefined;

        const existingSubj = get().subjects.find(
          (s) =>
            s.name.trim().toLowerCase() === subjName.toLowerCase() &&
            (s.categoryId ?? '') === (catId ?? '')
        );

        const created: TopicBank = {
          id: makeId('topic'),
          name: name.trim() || 'Untitled Topic',
          category: subjName,
          categoryId: catId,
          studyNotes: options && options.studyNotes ? options.studyNotes.trim() : undefined,
          keyFacts: options && options.keyFacts ? options.keyFacts : undefined,
          keywords: options && options.keywords ? options.keywords : undefined,
          noteBlocks:
            options && options.noteBlocks && options.noteBlocks.length > 0
              ? options.noteBlocks
              : undefined,
          targetQuestions: Math.max(10, Math.round(targetQuestions || 50)),
          createdAt: now,
          updatedAt: now,
          questions: [],
        };

        set((state) => ({
          subjects: existingSubj
            ? state.subjects
            : [
                ...state.subjects,
                {
                  id: makeId('subj'),
                  name: subjName,
                  categoryId: catId,
                  createdAt: now,
                },
              ],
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

      updateTopicDetails: (topicId, patch) =>
        set((state) => ({
          topics: state.topics.map((t) => {
            if (t.id !== topicId) return t;
            const nextName = patch.name !== undefined ? patch.name.trim() || t.name : t.name;
            return {
              ...t,
              ...patch,
              name: nextName,
              updatedAt: new Date().toISOString(),
              questions:
                patch.name !== undefined
                  ? t.questions.map((q) => ({ ...q, topicName: nextName }))
                  : t.questions,
            };
          }),
        })),

      addNoteBlocksToTopic: (topicId, blocks) => {
        if (blocks.length === 0) return [];
        const now = new Date().toISOString();
        const createdBlocks: NoteBlock[] = blocks.map((b) => ({
          ...b,
          id: makeId('nb'),
          createdAt: now,
        }));

        set((state) => ({
          topics: state.topics.map((t) =>
            t.id === topicId
              ? {
                  ...t,
                  noteBlocks: [...(t.noteBlocks ?? []), ...createdBlocks],
                  updatedAt: now,
                }
              : t
          ),
        }));
        return createdBlocks;
      },

      deleteNoteBlockFromTopic: (topicId, blockId) =>
        set((state) => ({
          topics: state.topics.map((t) => {
            if (t.id !== topicId) return t;
            const remaining = (t.noteBlocks ?? []).filter((b) => b.id !== blockId);
            return {
              ...t,
              noteBlocks: remaining.length > 0 ? remaining : undefined,
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      clearTopicNotes: (topicId) =>
        set((state) => ({
          topics: state.topics.map((t) =>
            t.id === topicId
              ? {
                  ...t,
                  studyNotes: undefined,
                  keyFacts: undefined,
                  noteBlocks: undefined,
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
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
            background: item.background ? item.background.trim() : undefined,
            conceptTags:
              item.conceptTags && item.conceptTags.length > 0
                ? item.conceptTags.map((tag) => tag.trim()).filter(Boolean)
                : undefined,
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
                  timesAttempted:
                    (q.stats ? q.stats.timesAttempted : 0) + (res === 'skipped' ? 0 : 1),
                  timesCorrect:
                    (q.stats ? q.stats.timesCorrect : 0) + (res === 'correct' ? 1 : 0),
                  lastResult: res,
                  lastAttemptedAt: now,
                },
              };
            });
            return changed ? { ...t, updatedAt: now, questions: nextQuestions } : t;
          }),
        }));
      },

      addCountdown: (examName, examDate, targetScore, notes, categoryId) => {
        if (!examName.trim() || !examDate.trim()) return;
        const item: ExamCountdown = {
          id: makeId('cd'),
          examName: examName.trim(),
          examDate: examDate.trim(),
          categoryId: categoryId || undefined,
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
          topicIds: input.topicIds,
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

      mergeSnapshot: (snapshot) => {
        const current = get();
        let topicsAdded = 0;
        let questionsAdded = 0;
        let countdownsAdded = 0;
        let tasksAdded = 0;

        // 0. Merge Custom Subjects
        const nextSubjects = [...current.subjects];
        for (const incSubj of snapshot.subjects || []) {
          const exists = nextSubjects.some(
            (s) =>
              s.id === incSubj.id ||
              (s.name.trim().toLowerCase() === incSubj.name.trim().toLowerCase() &&
                (s.categoryId ?? '') === (incSubj.categoryId ?? ''))
          );
          if (!exists) nextSubjects.push(incSubj);
        }

        // 1. Merge Topics, Notes, NoteBlocks & Questions without duplicating existing questions
        const nextTopics: TopicBank[] = current.topics.map((t) => ({
          ...t,
          questions: [...t.questions],
          noteBlocks: t.noteBlocks ? [...t.noteBlocks] : undefined,
        }));
        for (const inc of snapshot.topics || []) {
          const existing = nextTopics.find(
            (t) =>
              t.id === inc.id ||
              (t.name.trim().toLowerCase() === inc.name.trim().toLowerCase() &&
                t.category.trim().toLowerCase() === inc.category.trim().toLowerCase())
          );

          if (!existing) {
            nextTopics.push(inc);
            topicsAdded += 1;
            questionsAdded += inc.questions.length;
          } else {
            const norms = new Set(
              existing.questions.map((q) => q.normalizedText || normalizeQuestionText(q.text))
            );
            for (const q of inc.questions) {
              const norm = q.normalizedText || normalizeQuestionText(q.text);
              if (norm && norms.has(norm)) continue;
              if (norm) norms.add(norm);
              existing.questions.push({ ...q, topicId: existing.id, topicName: existing.name });
              questionsAdded += 1;
            }
            if (!existing.studyNotes && inc.studyNotes) existing.studyNotes = inc.studyNotes;
            if (!existing.categoryId && inc.categoryId) existing.categoryId = inc.categoryId;
            if ((!existing.keywords || existing.keywords.length === 0) && inc.keywords) {
              existing.keywords = inc.keywords;
            }
            if ((!existing.keyFacts || existing.keyFacts.length === 0) && inc.keyFacts) {
              existing.keyFacts = inc.keyFacts;
            }
            if (inc.noteBlocks && inc.noteBlocks.length > 0) {
              const existingBlockIds = new Set((existing.noteBlocks ?? []).map((b) => b.id));
              const mergedBlocks = [...(existing.noteBlocks ?? [])];
              for (const nb of inc.noteBlocks) {
                if (!existingBlockIds.has(nb.id)) {
                  mergedBlocks.push(nb);
                  existingBlockIds.add(nb.id);
                }
              }
              existing.noteBlocks = mergedBlocks;
            }
          }
        }

        // 2. Merge Countdowns
        const nextCountdowns = [...current.countdowns];
        const existingCdIds = new Set(nextCountdowns.map((c) => c.id));
        for (const cd of snapshot.countdowns || []) {
          if (!existingCdIds.has(cd.id)) {
            nextCountdowns.push(cd);
            existingCdIds.add(cd.id);
            countdownsAdded += 1;
          }
        }
        nextCountdowns.sort((a, b) => a.examDate.localeCompare(b.examDate));

        // 3. Merge Planner Tasks
        const nextTasks = [...current.plannerTasks];
        const existingTaskIds = new Set(nextTasks.map((t) => t.id));
        for (const task of snapshot.plannerTasks || []) {
          if (!existingTaskIds.has(task.id)) {
            nextTasks.push(task);
            existingTaskIds.add(task.id);
            tasksAdded += 1;
          }
        }

        set({
          subjects: nextSubjects,
          topics: nextTopics,
          countdowns: nextCountdowns,
          plannerTasks: nextTasks,
        });

        return { topicsAdded, questionsAdded, countdownsAdded, tasksAdded };
      },
    }),
    {
      name: 'psc-study-planner-and-topics-v1',
    }
  )
);
