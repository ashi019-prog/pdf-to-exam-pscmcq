import React, { useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Check,
  Download,
  Edit3,
  Plus,
  Search,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ExamQuestion, OPTION_KEYS, OptionKey } from '../../types/exam';
import { TopicBank, TopicQuestion } from '../../types/studyPlanner';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import { parseImportJsonFile } from '../../services/examImportService';
import { downloadShareFile } from '../../services/examShareService';
import { ExamSharePackage } from '../../types/sharePackage';
import { buildTopicWiseExam, TopicFilterMode } from '../../utils/mixedExamGenerator';

interface TopicWiseTabProps {
  onStartTopicExam: (title: string, questions: ExamQuestion[]) => void;
  onStatusToast?: (message: string) => void;
}

const TOPIC_CATEGORIES = [
  'All',
  'Kerala History & Renaissance',
  'Indian Polity & Constitution',
  'Geography & Economy',
  'General Science',
  'Maths & Mental Ability',
  'English Grammar',
  'Malayalam',
  'Current Affairs',
  'IT & Cyber Law',
  'General',
];

export const TopicWiseTab: React.FC<TopicWiseTabProps> = ({
  onStartTopicExam,
  onStatusToast,
}) => {
  const topics = useStudyPlannerStore((s) => s.topics);
  const createTopic = useStudyPlannerStore((s) => s.createTopic);
  const renameTopic = useStudyPlannerStore((s) => s.renameTopic);
  const deleteTopic = useStudyPlannerStore((s) => s.deleteTopic);
  const appendQuestionsToTopic = useStudyPlannerStore((s) => s.appendQuestionsToTopic);
  const updateTopicQuestion = useStudyPlannerStore((s) => s.updateTopicQuestion);
  const deleteTopicQuestion = useStudyPlannerStore((s) => s.deleteTopicQuestion);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('General');
  const [newTarget, setNewTarget] = useState('50');

  // Multi-topic practice bar
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [practiceCount, setPracticeCount] = useState<number>(25);
  const [practiceFilter, setPracticeFilter] = useState<TopicFilterMode>('all');

  // Delete / Rename topic states
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Import JSON ref & target topic
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const [importTargetTopicId, setImportTargetTopicId] = useState<string | null>(null);

  // Manage drawer
  const [managingTopicId, setManagingTopicId] = useState<string | null>(null);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [addingManual, setAddingManual] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualOpts, setManualOpts] = useState<Record<OptionKey, string>>({
    A: '',
    B: '',
    C: '',
    D: '',
  });
  const [manualCorrect, setManualCorrect] = useState<OptionKey>('A');
  const [manualExp, setManualExp] = useState('');

  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    text: string;
    options: Record<OptionKey, string>;
    correctOption: OptionKey;
    explanation: string;
  } | null>(null);

  const filteredTopics = useMemo(() => {
    const q = search.trim().toLowerCase();
    return topics.filter((t) => {
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q);
    });
  }, [topics, search, categoryFilter]);

  const selectedTopics = useMemo(
    () => topics.filter((t) => Boolean(selectedIds[t.id]) && t.questions.length > 0),
    [topics, selectedIds]
  );

  const managingTopic = useMemo(
    () => topics.find((t) => t.id === managingTopicId) ?? null,
    [topics, managingTopicId]
  );

  const drawerQuestions = useMemo(() => {
    if (!managingTopic) return [];
    const q = drawerSearch.trim().toLowerCase();
    if (!q) return managingTopic.questions;
    return managingTopic.questions.filter((item) => item.text.toLowerCase().includes(q));
  }, [managingTopic, drawerSearch]);

  const handleCreateTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    createTopic(newName.trim(), newCategory, Number(newTarget) || 50);
    setNewName('');
    setNewTarget('50');
    setShowNewForm(false);
    if (onStatusToast) onStatusToast(`Created topic "${newName.trim()}".`);
  };

  const handleExportTopic = (topic: TopicBank) => {
    if (topic.questions.length === 0) return;
    const now = new Date().toISOString();
    const pkg: ExamSharePackage = {
      schema: 'mcq-exam-bank-v1',
      exportType: 'full',
      exportedAt: now,
      examHeadId: topic.id,
      examHeadName: topic.name,
      includedPapers: [
        {
          paperId: topic.id,
          paperLabel: `${topic.name} (${topic.category})`,
          importedAt: now,
          parsedCount: topic.questions.length,
          duplicatesRemoved: 0,
          addedCount: topic.questions.length,
        },
      ],
      questionCount: topic.questions.length,
      questions: topic.questions.map((q) => ({
        id: q.id,
        paperId: topic.id,
        paperLabel: topic.name,
        text: q.text,
        normalizedText: q.normalizedText,
        options: { ...q.options },
        correctOption: q.correctOption,
        explanation: q.explanation,
        imageDataUrl: q.imageDataUrl,
        table: q.table,
        addedAt: q.addedAt,
      })),
    };
    const filename = downloadShareFile(pkg);
    if (onStatusToast) onStatusToast(`Exported "${topic.name}" to ${filename}.`);
  };

  const handleJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files ? e.target.files[0] : undefined;
    e.target.value = '';
    if (!file || !importTargetTopicId) return;

    try {
      const parsed = await parseImportJsonFile(file);
      const incoming =
        parsed.kind === 'full-backup'
          ? parsed.backupData.examHeads.flatMap((h) => h.questions)
          : parsed.packageData.questions;

      const res = appendQuestionsToTopic(
        importTargetTopicId,
        incoming.map((q) => ({
          text: q.text,
          options: q.options,
          correctOption: q.correctOption,
          explanation: q.explanation,
        }))
      );
      if (onStatusToast) {
        onStatusToast(
          `Added ${res.addedCount} topic questions (${res.skippedDuplicates} duplicates skipped).`
        );
      }
    } catch (err) {
      if (onStatusToast) {
        onStatusToast(err instanceof Error ? err.message : 'Invalid .json file.');
      }
    } finally {
      setImportTargetTopicId(null);
    }
  };

  const handleLaunchSingleTopic = (topic: TopicBank, mode: TopicFilterMode = 'all') => {
    const qs = buildTopicWiseExam([topic], Math.min(topic.questions.length, practiceCount || 25), mode, true);
    if (qs.length === 0) {
      if (onStatusToast) onStatusToast('No questions match this filter in that topic.');
      return;
    }
    onStartTopicExam(`Topic: ${topic.name}`, qs);
  };

  const handleLaunchMultiTopic = () => {
    if (selectedTopics.length === 0) return;
    const qs = buildTopicWiseExam(selectedTopics, practiceCount, practiceFilter, true);
    if (qs.length === 0) {
      if (onStatusToast) onStatusToast('No questions match the selected filter.');
      return;
    }
    const label =
      selectedTopics.length === 1
        ? `Topic: ${selectedTopics[0].name}`
        : `Topic Mix (${selectedTopics.length} Topics)`;
    onStartTopicExam(label, qs);
  };

  const handleAddManualQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!managingTopic || !manualText.trim()) return;
    if (OPTION_KEYS.some((k) => !manualOpts[k].trim())) return;
    appendQuestionsToTopic(managingTopic.id, [
      {
        text: manualText.trim(),
        options: { ...manualOpts },
        correctOption: manualCorrect,
        explanation: manualExp.trim() || undefined,
      },
    ]);
    setManualText('');
    setManualOpts({ A: '', B: '', C: '', D: '' });
    setManualExp('');
    setAddingManual(false);
  };

  const startEditQuestion = (q: TopicQuestion) => {
    setEditingQId(q.id);
    setEditDraft({
      text: q.text,
      options: { ...q.options },
      correctOption: q.correctOption,
      explanation: q.explanation ?? '',
    });
  };

  const saveEditQuestion = (topicId: string, qId: string) => {
    if (!editDraft || !editDraft.text.trim()) return;
    updateTopicQuestion(topicId, qId, {
      text: editDraft.text.trim(),
      options: editDraft.options,
      correctOption: editDraft.correctOption,
      explanation: editDraft.explanation.trim() || undefined,
    });
    setEditingQId(null);
    setEditDraft(null);
  };

  return (
    <div className="space-y-5">
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleJsonImport}
      />

      {/* Top Compact Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search topics or subjects..."
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              {TOPIC_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Subjects' : cat}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowNewForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Topic Bank
          </button>
        </div>

        {/* Inline New Topic Form */}
        {showNewForm && (
          <form
            onSubmit={handleCreateTopic}
            className="grid gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 sm:grid-cols-12"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Topic name (e.g., Kerala Renaissance, Indian Constitution)"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 sm:col-span-5 focus:border-indigo-500 focus:outline-none"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 sm:col-span-3"
            >
              {TOPIC_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={10}
              max={1000}
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              placeholder="Target Qs"
              title="Target number of questions for completeness %"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 sm:col-span-2"
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 sm:col-span-2"
            >
              Create
            </button>
          </form>
        )}

        {/* Multi-Topic Mixed Practice Bar */}
        {selectedTopics.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
            <span className="font-bold text-emerald-900">
              {selectedTopics.length} Topic{selectedTopics.length === 1 ? '' : 's'} Selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={practiceFilter}
                onChange={(e) => setPracticeFilter(e.target.value as TopicFilterMode)}
                className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                <option value="all">All Questions</option>
                <option value="unattempted">Unattempted Only</option>
                <option value="previously-wrong">Wrong Only</option>
              </select>
              <select
                value={practiceCount}
                onChange={(e) => setPracticeCount(Number(e.target.value))}
                className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                <option value={10}>10 Qs</option>
                <option value={25}>25 Qs</option>
                <option value={50}>50 Qs</option>
                <option value={100}>100 Qs</option>
              </select>
              <button
                type="button"
                onClick={handleLaunchMultiTopic}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Start Topic Exam
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Topic Cards Grid */}
      {filteredTopics.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <BookMarked className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 text-sm font-bold text-slate-900">
            {topics.length === 0 ? 'No Topic-Wise MCQ Banks Yet' : 'No Matching Topics'}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Create topics like <strong>Kerala Renaissance</strong>, <strong>Constitution</strong>, or{' '}
            <strong>Maths</strong>, then import <code className="rounded bg-slate-100 px-1">.json</code>{' '}
            question packs or add questions directly.
          </p>
          {topics.length === 0 && (
            <button
              type="button"
              onClick={() => setShowNewForm(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Create First Topic
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredTopics.map((topic) => {
            const total = topic.questions.length;
            let mastered = 0;
            let wrong = 0;
            for (const q of topic.questions) {
              if (q.stats && q.stats.lastResult === 'correct') mastered += 1;
              else if (q.stats && q.stats.lastResult === 'wrong') wrong += 1;
            }
            const completenessPct =
              total > 0 ? Math.min(100, Math.round((mastered / total) * 100)) : 0;
            const isChecked = Boolean(selectedIds[topic.id]);

            return (
              <div
                key={topic.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm transition ${
                  isChecked ? 'border-indigo-400 ring-1 ring-indigo-200' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={total === 0}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({ ...prev, [topic.id]: e.target.checked }))
                        }
                        title="Select for multi-topic exam"
                        className="mt-1 h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                      />
                      {renamingId === topic.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            autoFocus
                            className="w-36 rounded border border-indigo-400 px-2 py-0.5 text-xs font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              renameTopic(topic.id, renameDraft);
                              setRenamingId(null);
                            }}
                            className="rounded bg-emerald-600 p-1 text-white"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="rounded border border-slate-200 p-1 text-slate-500"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <h3 className="truncate text-sm font-bold text-slate-900">
                              {topic.name}
                            </h3>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(topic.id);
                                setRenameDraft(topic.name);
                              }}
                              className="rounded p-0.5 text-slate-400 hover:text-indigo-600"
                              title="Rename Topic"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                          </div>
                          <span className="mt-0.5 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {topic.category}
                          </span>
                        </div>
                      )}
                    </div>

                    <span className="shrink-0 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                      {total} Qs
                    </span>
                  </div>

                  {/* Completeness Bar */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                      <span>Topic Completeness</span>
                      <span className="text-emerald-700">{completenessPct}% mastered</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${completenessPct}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">
                      {mastered} mastered • {wrong} wrong • {Math.max(0, total - mastered - wrong)}{' '}
                      remaining (target: {topic.targetQuestions} Qs)
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    disabled={total === 0}
                    onClick={() => handleLaunchSingleTopic(topic, 'all')}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Practice Topic ({Math.min(total, practiceCount)} Qs)
                  </button>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setImportTargetTopicId(topic.id);
                        jsonInputRef.current?.click();
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Upload className="h-3 w-3" />
                      Import
                    </button>
                    <button
                      type="button"
                      disabled={total === 0}
                      onClick={() => handleExportTopic(topic)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <Download className="h-3 w-3" />
                      Export
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManagingTopicId(topic.id);
                        setDrawerSearch('');
                        setAddingManual(false);
                        setEditingQId(null);
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      Manage
                    </button>
                  </div>

                  {confirmDeleteId === topic.id ? (
                    <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px]">
                      <span className="font-semibold text-rose-800">Delete topic?</span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            deleteTopic(topic.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(topic.id)}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-rose-100 bg-rose-50/40 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove Topic
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manage Topic Questions Drawer */}
      {managingTopic && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {managingTopic.name} ({managingTopic.questions.length} Qs)
                </h3>
                <p className="text-xs text-slate-500">{managingTopic.category}</p>
              </div>
              <button
                type="button"
                onClick={() => setManagingTopicId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={drawerSearch}
                  onChange={(e) => setDrawerSearch(e.target.value)}
                  placeholder="Search questions in this topic..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => setAddingManual((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Question
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {addingManual && (
                <form
                  onSubmit={handleAddManualQuestion}
                  className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs"
                >
                  <p className="font-bold text-indigo-900">New Topic Question</p>
                  <textarea
                    rows={2}
                    required
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    placeholder="Question text..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    {OPTION_KEYS.map((k) => (
                      <input
                        key={k}
                        type="text"
                        required
                        value={manualOpts[k]}
                        onChange={(e) => setManualOpts({ ...manualOpts, [k]: e.target.value })}
                        placeholder={`Option ${k}`}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="font-semibold text-slate-700">
                      Answer:
                      <select
                        value={manualCorrect}
                        onChange={(e) => setManualCorrect(e.target.value as OptionKey)}
                        className="ml-2 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 font-bold text-emerald-800"
                      >
                        {OPTION_KEYS.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </label>
                    <input
                      type="text"
                      value={manualExp}
                      onChange={(e) => setManualExp(e.target.value)}
                      placeholder="Optional explanation..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingManual(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
                    >
                      Save Question
                    </button>
                  </div>
                </form>
              )}

              {drawerQuestions.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No questions yet. Use <strong>Import</strong> or <strong>Add Question</strong>.
                </p>
              ) : (
                drawerQuestions.map((q, idx) => {
                  const isEditing = editingQId === q.id && editDraft !== null;
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                            #{idx + 1}
                          </span>
                          <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            Key: {q.correctOption}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => saveEditQuestion(managingTopic.id, q.id)}
                                className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQId(null);
                                  setEditDraft(null);
                                }}
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startEditQuestion(q)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700"
                            >
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteTopicQuestion(managingTopic.id, q.id)}
                            className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {isEditing && editDraft ? (
                        <div className="mt-2.5 space-y-2">
                          <textarea
                            rows={2}
                            value={editDraft.text}
                            onChange={(e) => setEditDraft({ ...editDraft, text: e.target.value })}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <div className="grid gap-1.5 sm:grid-cols-2">
                            {OPTION_KEYS.map((k) => (
                              <input
                                key={k}
                                type="text"
                                value={editDraft.options[k]}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    options: { ...editDraft.options, [k]: e.target.value },
                                  })
                                }
                                className="rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">Key:</span>
                            <select
                              value={editDraft.correctOption}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  correctOption: e.target.value as OptionKey,
                                })
                              }
                              className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-bold text-emerald-800"
                            >
                              {OPTION_KEYS.map((k) => (
                                <option key={k} value={k}>
                                  {k}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={editDraft.explanation}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, explanation: e.target.value })
                              }
                              placeholder="Explanation..."
                              className="flex-1 rounded border border-slate-300 px-2 py-0.5 text-xs"
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="mt-2 whitespace-pre-wrap font-medium text-slate-900">
                            {q.text}
                          </p>
                          <div className="mt-2 grid gap-1.5 text-[11px] sm:grid-cols-2">
                            {OPTION_KEYS.map((k) => (
                              <div
                                key={k}
                                className={`rounded border px-2 py-1 ${
                                  q.correctOption === k
                                    ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                                    : 'border-slate-100 bg-slate-50 text-slate-700'
                                }`}
                              >
                                <strong>{k})</strong> {q.options[k]}
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
