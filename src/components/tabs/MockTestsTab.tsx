import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  FilePlus2,
  FolderOpen,
  Layers,
  LayoutGrid,
  Link2,
  List,
  Plus,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ExamResult, OPTION_KEYS, OptionKey } from '../../types/exam';
import { ExamHead, PooledQuestion } from '../../types/examHead';
import { TopicBank } from '../../types/studyPlanner';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import {
  bulkLinkQuestionsToTopics,
  deleteExamHead,
  deletePaperBatchFromExamHead,
  deleteQuestionFromExamHead,
  renameExamHead,
  updateQuestionInExamHead,
} from '../../services/examHeadManager';
import { buildSharePackage, downloadShareFile } from '../../services/examShareService';
import { autoMatchPyqsToTopics } from '../../utils/syllabusLinker';

interface MockTestsTabProps {
  examHeads: ExamHead[];
  attempts: ExamResult[];
  onLaunchMock: (examHeadId: string) => void;
  onAddPaperToHead: (examHeadId?: string) => void;
  onImportToHead: (examHeadId: string) => void;
  onDataChanged: () => void;
}

type SortMode = 'recent' | 'questions' | 'name';
type ViewMode = 'grid' | 'list';
type PoolSortMode = 'pool' | 'syllabus';

function getLastAttemptForHead(head: ExamHead, attempts: ExamResult[]): ExamResult | null {
  const matching = attempts
    .filter(
      (a) =>
        a.examHeadId === head.id ||
        a.examTitle.trim().toLowerCase() === head.name.trim().toLowerCase()
    )
    .sort((a, b) => (Date.parse(b.completedAt) || 0) - (Date.parse(a.completedAt) || 0));
  return matching.length > 0 ? matching[0] : null;
}

export const MockTestsTab: React.FC<MockTestsTabProps> = ({
  examHeads,
  attempts,
  onLaunchMock,
  onAddPaperToHead,
  onImportToHead,
  onDataChanged,
}) => {
  const syllabusTopics = useStudyPlannerStore((s) => s.topics);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [confirmDeleteHeadId, setConfirmDeleteHeadId] = useState<string | null>(null);
  const [deletingHeadId, setDeletingHeadId] = useState<string | null>(null);
  const [renamingHeadId, setRenamingHeadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [savingRename, setSavingRename] = useState<boolean>(false);

  // Syllabus Scan & Link status
  const [scanningAll, setScanningAll] = useState<boolean>(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);

  // Manage Pool Slide-Over Drawer state
  const [managingHeadId, setManagingHeadId] = useState<string | null>(null);
  const [batchesExpanded, setBatchesExpanded] = useState<boolean>(true);
  const [confirmDeleteBatchId, setConfirmDeleteBatchId] = useState<string | null>(null);
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);
  const [poolSearch, setPoolSearch] = useState<string>('');
  const [paperFilter, setPaperFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [poolSortMode, setPoolSortMode] = useState<PoolSortMode>('pool');
  const [scanningDrawer, setScanningDrawer] = useState<boolean>(false);
  const [drawerScanMsg, setDrawerScanMsg] = useState<string | null>(null);

  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    text: string;
    options: Record<OptionKey, string>;
    correctOption: OptionKey;
    explanation: string;
    topicId: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const topicById = useMemo(() => {
    const map = new Map<string, TopicBank>();
    for (const t of syllabusTopics) map.set(t.id, t);
    return map;
  }, [syllabusTopics]);

  const filteredHeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = examHeads.filter((head) => {
      if (!q) return true;
      if (head.name.toLowerCase().includes(q)) return true;
      return head.importedPapers.some(
        (p) =>
          p.paperLabel.toLowerCase().includes(q) ||
          (p.examYear && p.examYear.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'questions') {
        return b.questions.length - a.questions.length;
      }
      if (sortMode === 'name') {
        return a.name.localeCompare(b.name);
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [examHeads, searchQuery, sortMode]);

  const managingHead = useMemo(
    () => examHeads.find((h) => h.id === managingHeadId) ?? null,
    [examHeads, managingHeadId]
  );

  // Topics eligible for the currently open Category (prefer category-matched or global topics)
  const drawerEligibleTopics = useMemo(() => {
    if (!managingHead) return syllabusTopics;
    return syllabusTopics.filter(
      (t) => !t.categoryId || t.categoryId === managingHead.id
    );
  }, [syllabusTopics, managingHead]);

  // Group eligible topics by Subject for clean <optgroup> dropdowns
  const drawerTopicsBySubject = useMemo(() => {
    const groups = new Map<string, TopicBank[]>();
    for (const t of drawerEligibleTopics) {
      const subj = (t.category || 'General').trim();
      const arr = groups.get(subj) ?? [];
      arr.push(t);
      groups.set(subj, arr);
    }
    return Array.from(groups.entries())
      .map(([subject, list]) => ({
        subject,
        topics: [...list].sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => a.subject.localeCompare(b.subject));
  }, [drawerEligibleTopics]);

  const drawerLinkedCount = useMemo(() => {
    if (!managingHead) return 0;
    return managingHead.questions.filter((q) => Boolean(q.topicId)).length;
  }, [managingHead]);

  const drawerQuestions = useMemo(() => {
    if (!managingHead) return [];
    const q = poolSearch.trim().toLowerCase();

    const filtered = managingHead.questions.filter((item) => {
      if (paperFilter !== 'all' && item.paperId !== paperFilter) return false;

      const linkedTopic = item.topicId ? topicById.get(item.topicId) : undefined;
      const itemSubject = linkedTopic ? linkedTopic.category || 'General' : '';

      if (subjectFilter === 'unlinked') {
        if (item.topicId) return false;
      } else if (subjectFilter !== 'all') {
        if (itemSubject.toLowerCase() !== subjectFilter.toLowerCase()) return false;
      }

      if (topicFilter === 'unlinked') {
        if (item.topicId) return false;
      } else if (topicFilter !== 'all') {
        if (item.topicId !== topicFilter) return false;
      }

      if (!q) return true;
      return (
        item.text.toLowerCase().includes(q) ||
        item.paperLabel.toLowerCase().includes(q) ||
        (item.topicName ? item.topicName.toLowerCase().includes(q) : false) ||
        itemSubject.toLowerCase().includes(q) ||
        `q${item.poolNumber}`.includes(q)
      );
    });

    if (poolSortMode === 'syllabus') {
      return [...filtered].sort((a, b) => {
        const tA = a.topicId ? topicById.get(a.topicId) : undefined;
        const tB = b.topicId ? topicById.get(b.topicId) : undefined;
        const subjA = tA ? tA.category || 'General' : 'zzzz_unlinked';
        const subjB = tB ? tB.category || 'General' : 'zzzz_unlinked';
        const subjCmp = subjA.localeCompare(subjB);
        if (subjCmp !== 0) return subjCmp;
        const nameA = tA ? tA.name : a.topicName || 'zzzz';
        const nameB = tB ? tB.name : b.topicName || 'zzzz';
        const topicCmp = nameA.localeCompare(nameB);
        if (topicCmp !== 0) return topicCmp;
        return a.poolNumber - b.poolNumber;
      });
    }

    return filtered;
  }, [
    managingHead,
    poolSearch,
    paperFilter,
    subjectFilter,
    topicFilter,
    poolSortMode,
    topicById,
  ]);

  const openManageDrawer = (headId: string) => {
    setManagingHeadId(headId);
    setBatchesExpanded(true);
    setConfirmDeleteBatchId(null);
    setPoolSearch('');
    setPaperFilter('all');
    setSubjectFilter('all');
    setTopicFilter('all');
    setPoolSortMode('pool');
    setDrawerScanMsg(null);
    setEditingQuestionId(null);
    setEditDraft(null);
  };

  const handleScanAllPyqs = async () => {
    if (syllabusTopics.length === 0) {
      setScanMessage(
        'No Syllabus Subjects/Topics found yet. Add your syllabus in the Syllabus QB tab first.'
      );
      return;
    }
    setScanningAll(true);
    setScanMessage(null);
    try {
      const suggestions = autoMatchPyqsToTopics(examHeads, syllabusTopics);
      let totalLinked = 0;
      for (const s of suggestions) {
        const res = await bulkLinkQuestionsToTopics(s.examHeadId, s.links);
        totalLinked += res.linkedCount;
      }
      if (totalLinked > 0) {
        onDataChanged();
        setScanMessage(
          `Scanned all PYQs and linked ${totalLinked} question${totalLinked === 1 ? '' : 's'} to matching Syllabus Topics!`
        );
      } else {
        setScanMessage(
          'Scan complete — no new matches found. Add keywords/notes in Syllabus QB or assign topics manually in Manage.'
        );
      }
    } finally {
      setScanningAll(false);
    }
  };

  const handleScanSingleHead = async (headId: string) => {
    if (syllabusTopics.length === 0) {
      setDrawerScanMsg('Add Syllabus Subjects & Topics in Syllabus QB first.');
      return;
    }
    setScanningDrawer(true);
    setDrawerScanMsg(null);
    try {
      const suggestions = autoMatchPyqsToTopics(examHeads, syllabusTopics, headId);
      let totalLinked = 0;
      for (const s of suggestions) {
        const res = await bulkLinkQuestionsToTopics(s.examHeadId, s.links);
        totalLinked += res.linkedCount;
      }
      if (totalLinked > 0) {
        onDataChanged();
        setPoolSortMode('syllabus');
        setDrawerScanMsg(
          `Linked ${totalLinked} PYQ question${totalLinked === 1 ? '' : 's'} and sorted by Syllabus Subject → Topic!`
        );
      } else {
        setDrawerScanMsg(
          'No new auto-matches found. You can assign any question to a Topic using its Edit button below.'
        );
      }
    } finally {
      setScanningDrawer(false);
    }
  };

  const startEditing = (question: PooledQuestion) => {
    setEditingQuestionId(question.id);
    setEditDraft({
      text: question.text,
      options: { ...question.options },
      correctOption: question.correctOption,
      explanation: question.explanation ?? '',
      topicId: question.topicId ?? '',
    });
  };

  const handleSaveEdit = async (headId: string, questionId: string) => {
    if (!editDraft || !editDraft.text.trim()) return;
    setBusyId(questionId);
    try {
      const chosenTopic = editDraft.topicId ? topicById.get(editDraft.topicId) : undefined;
      await updateQuestionInExamHead(headId, questionId, {
        text: editDraft.text.trim(),
        options: editDraft.options,
        correctOption: editDraft.correctOption,
        explanation: editDraft.explanation.trim() || undefined,
        topicId: chosenTopic ? chosenTopic.id : undefined,
        topicName: chosenTopic ? chosenTopic.name : undefined,
      });
      setEditingQuestionId(null);
      setEditDraft(null);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteQuestion = async (headId: string, questionId: string) => {
    setBusyId(questionId);
    try {
      await deleteQuestionFromExamHead(headId, questionId);
      if (editingQuestionId === questionId) {
        setEditingQuestionId(null);
        setEditDraft(null);
      }
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePaperBatch = async (headId: string, paperId: string) => {
    setDeletingBatchId(paperId);
    try {
      await deletePaperBatchFromExamHead(headId, paperId);
      setConfirmDeleteBatchId(null);
      if (paperFilter === paperId) {
        setPaperFilter('all');
      }
      onDataChanged();
    } finally {
      setDeletingBatchId(null);
    }
  };

  const handleRenameExamHead = async (headId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setSavingRename(true);
    try {
      await renameExamHead(headId, trimmed);
      setRenamingHeadId(null);
      setRenameDraft('');
      onDataChanged();
    } finally {
      setSavingRename(false);
    }
  };

  const handleDeleteExamHead = async (headId: string) => {
    setDeletingHeadId(headId);
    try {
      await deleteExamHead(headId);
      setConfirmDeleteHeadId(null);
      if (managingHeadId === headId) {
        setManagingHeadId(null);
      }
      onDataChanged();
    } finally {
      setDeletingHeadId(null);
    }
  };

  const handleExportHead = (head: ExamHead) => {
    if (head.questions.length === 0) return;
    const pkg = buildSharePackage(head, { mode: 'full' });
    downloadShareFile(pkg);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <div className="relative min-w-[200px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Categories, paper labels, or year..."
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="recent">Sort: Recently Updated</option>
              <option value="questions">Sort: Most Questions</option>
              <option value="name">Sort: Name (A–Z)</option>
            </select>

            {/* Layout / View Toggle */}
            <div
              className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold"
              role="group"
              aria-label="PYQ view mode"
            >
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                  viewMode === 'grid'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Grid Cards View"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Cards
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                  viewMode === 'list'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Compact List View"
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={scanningAll || examHeads.length === 0}
              onClick={() => void handleScanAllPyqs()}
              title="Scan all PYQ questions and auto-link them to Syllabus Subjects & Topics"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-amber-600" />
              {scanningAll ? 'Scanning...' : 'Scan & Link to Syllabus'}
            </button>

            <button
              type="button"
              onClick={() => onAddPaperToHead(undefined)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Add New Category / Paper
            </button>
          </div>
        </div>

        {scanMessage && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-medium text-amber-950">
            <span>{scanMessage}</span>
            <button
              type="button"
              onClick={() => setScanMessage(null)}
              className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {filteredHeads.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 text-sm font-bold text-slate-900">
            {examHeads.length === 0 ? 'No Categories created yet' : 'No matching Categories'}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {examHeads.length === 0
              ? 'Upload your first PDF paper or import a shared .json bank to start pooling questions.'
              : 'Try a different search keyword.'}
          </p>
          {examHeads.length === 0 && (
            <button
              type="button"
              onClick={() => onAddPaperToHead(undefined)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <FilePlus2 className="h-4 w-4" />
              Upload First Paper
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredHeads.map((head) => {
            const total = head.questions.length;
            let correctMastered = 0;
            let needsRevision = 0;
            let unattempted = 0;
            let linkedToSyllabus = 0;

            for (const q of head.questions) {
              if (q.topicId) linkedToSyllabus += 1;
              if (!q.stats || q.stats.timesAttempted === 0) {
                unattempted += 1;
              } else if (q.stats.lastResult === 'wrong') {
                needsRevision += 1;
              } else {
                correctMastered += 1;
              }
            }

            const correctPct = total > 0 ? (correctMastered / total) * 100 : 0;
            const wrongPct = total > 0 ? (needsRevision / total) * 100 : 0;
            const unattemptedPct = total > 0 ? Math.max(0, 100 - correctPct - wrongPct) : 100;

            const lastAttempt = getLastAttemptForHead(head, attempts);

            return (
              <div
                key={head.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-200 hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    {renamingHeadId === head.id ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleRenameExamHead(head.id);
                            } else if (e.key === 'Escape') {
                              setRenamingHeadId(null);
                              setRenameDraft('');
                            }
                          }}
                          autoFocus
                          className="w-full rounded-lg border border-indigo-400 px-2.5 py-1 text-sm font-bold text-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingRename || !renameDraft.trim()}
                          onClick={() => void handleRenameExamHead(head.id)}
                          title="Save Name"
                          className="rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700 disabled:bg-slate-300"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingHeadId(null);
                            setRenameDraft('');
                          }}
                          title="Cancel"
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <h3 className="truncate text-base font-bold text-slate-900 leading-snug">
                          {head.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingHeadId(head.id);
                            setRenameDraft(head.name);
                          }}
                          title="Rename Category"
                          className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    <span className="shrink-0 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                      {total} Qs
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5">
                      <Layers className="h-3 w-3 text-slate-500" />
                      {head.importedPapers.length} Batch
                      {head.importedPapers.length === 1 ? '' : 'es'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-2 py-0.5 text-purple-700">
                      <Link2 className="h-3 w-3" />
                      {linkedToSyllabus}/{total} Syllabus Linked
                    </span>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                      <span>Pool Mastery</span>
                      <span>
                        {correctMastered} ok • {needsRevision} wrong • {unattempted} new
                      </span>
                    </div>
                    <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="bg-emerald-500"
                        style={{ width: `${correctPct}%` }}
                        title={`Correct: ${correctMastered}`}
                      />
                      <div
                        className="bg-rose-500"
                        style={{ width: `${wrongPct}%` }}
                        title={`Needs Revision: ${needsRevision}`}
                      />
                      <div
                        className="bg-slate-300"
                        style={{ width: `${unattemptedPct}%` }}
                        title={`Unattempted: ${unattempted}`}
                      />
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {lastAttempt ? (
                      <div className="flex items-center justify-between">
                        <span>
                          Last test:{' '}
                          <strong className="text-slate-800">
                            {new Date(lastAttempt.completedAt).toLocaleDateString()}
                          </strong>
                        </span>
                        <span className="font-bold text-indigo-700">
                          {lastAttempt.finalScore}/{lastAttempt.totalMarks} (
                          {lastAttempt.percentage}%)
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-500">Not attempted yet</span>
                    )}
                  </div>
                </div>

                <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={total === 0}
                    onClick={() => onLaunchMock(head.id)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:bg-slate-300"
                  >
                    <Shuffle className="h-4 w-4" />
                    Launch Random Mock
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onImportToHead(head.id)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Upload className="h-3.5 w-3.5 text-indigo-600" />
                      Import Batch
                    </button>
                    <button
                      type="button"
                      disabled={total === 0}
                      onClick={() => handleExportHead(head)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-600" />
                      Export .json
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddPaperToHead(head.id)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="h-3.5 w-3.5 text-indigo-600" />
                      Add PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => openManageDrawer(head.id)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-slate-600" />
                      Manage
                    </button>
                  </div>

                  {confirmDeleteHeadId === head.id ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px]">
                      <span className="font-semibold text-rose-800">Delete this Category?</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingHeadId === head.id}
                          onClick={() => void handleDeleteExamHead(head.id)}
                          className="rounded-md bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700 disabled:bg-rose-300"
                        >
                          {deletingHeadId === head.id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteHeadId(null)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteHeadId(head.id)}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-rose-100 bg-rose-50/50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove Category
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Compact List View */
        <div className="space-y-2.5">
          {filteredHeads.map((head) => {
            const total = head.questions.length;
            let correctMastered = 0;
            let needsRevision = 0;
            let unattempted = 0;
            let linkedToSyllabus = 0;

            for (const q of head.questions) {
              if (q.topicId) linkedToSyllabus += 1;
              if (!q.stats || q.stats.timesAttempted === 0) {
                unattempted += 1;
              } else if (q.stats.lastResult === 'wrong') {
                needsRevision += 1;
              } else {
                correctMastered += 1;
              }
            }

            const correctPct = total > 0 ? (correctMastered / total) * 100 : 0;
            const wrongPct = total > 0 ? (needsRevision / total) * 100 : 0;
            const unattemptedPct = total > 0 ? Math.max(0, 100 - correctPct - wrongPct) : 100;
            const lastAttempt = getLastAttemptForHead(head, attempts);

            return (
              <div
                key={head.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm transition hover:border-indigo-200"
              >
                <div className="min-w-[220px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {renamingHeadId === head.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleRenameExamHead(head.id);
                            } else if (e.key === 'Escape') {
                              setRenamingHeadId(null);
                              setRenameDraft('');
                            }
                          }}
                          autoFocus
                          className="rounded-lg border border-indigo-400 px-2.5 py-0.5 text-sm font-bold text-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingRename || !renameDraft.trim()}
                          onClick={() => void handleRenameExamHead(head.id)}
                          className="rounded-lg bg-emerald-600 p-1 text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingHeadId(null);
                            setRenameDraft('');
                          }}
                          className="rounded-lg border border-slate-200 p-1 text-slate-500"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <h3 className="text-sm font-bold text-slate-900">{head.name}</h3>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingHeadId(head.id);
                            setRenameDraft(head.name);
                          }}
                          title="Rename Category"
                          className="rounded p-0.5 text-slate-400 hover:text-indigo-600"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                      {total} Qs
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      <Layers className="h-3 w-3 text-slate-500" />
                      {head.importedPapers.length} Batch
                      {head.importedPapers.length === 1 ? '' : 'es'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-700">
                      <Link2 className="h-3 w-3" />
                      {linkedToSyllabus}/{total} Linked
                    </span>
                    {lastAttempt && (
                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                        Last: {lastAttempt.percentage}%
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    <div className="flex h-1.5 w-32 overflow-hidden rounded-full bg-slate-200">
                      <div className="bg-emerald-500" style={{ width: `${correctPct}%` }} />
                      <div className="bg-rose-500" style={{ width: `${wrongPct}%` }} />
                      <div className="bg-slate-300" style={{ width: `${unattemptedPct}%` }} />
                    </div>
                    <span>
                      {correctMastered} ok • {needsRevision} wrong • {unattempted} new
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={total === 0}
                    onClick={() => onLaunchMock(head.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Mock
                  </button>
                  <button
                    type="button"
                    onClick={() => openManageDrawer(head.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Manage
                  </button>
                  <button
                    type="button"
                    onClick={() => onImportToHead(head.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    title="Import Batch (.json)"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import
                  </button>
                  <button
                    type="button"
                    disabled={total === 0}
                    onClick={() => handleExportHead(head)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    title="Export Category (.json)"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .json
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddPaperToHead(head.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="Add PDF Paper"
                  >
                    <Plus className="h-3.5 w-3.5 text-indigo-600" />
                    PDF
                  </button>

                  {confirmDeleteHeadId === head.id ? (
                    <div className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px]">
                      <button
                        type="button"
                        disabled={deletingHeadId === head.id}
                        onClick={() => void handleDeleteExamHead(head.id)}
                        className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white"
                      >
                        {deletingHeadId === head.id ? '...' : 'Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteHeadId(null)}
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteHeadId(head.id)}
                      className="rounded-lg border border-rose-100 bg-rose-50/50 p-1.5 text-rose-600 hover:bg-rose-100"
                      title="Remove Category"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manage Pool & Paper Batches Slide-Over Drawer */}
      {managingHead && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Manage Pool — {managingHead.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {managingHead.questions.length} stored Qs •{' '}
                  {managingHead.importedPapers.length} batch
                  {managingHead.importedPapers.length === 1 ? '' : 'es'} •{' '}
                  <span className="font-semibold text-purple-700">
                    {drawerLinkedCount} linked to Syllabus
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={scanningDrawer || managingHead.questions.length === 0}
                  onClick={() => void handleScanSingleHead(managingHead.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  title="Scan this Category's PYQs and auto-link them to Syllabus Topics"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  {scanningDrawer ? 'Scanning...' : 'Scan & Link Syllabus'}
                </button>
                <button
                  type="button"
                  onClick={() => setManagingHeadId(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {drawerScanMsg && (
              <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs font-medium text-amber-950">
                <span>{drawerScanMsg}</span>
                <button
                  type="button"
                  onClick={() => setDrawerScanMsg(null)}
                  className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Collapsible Saved Paper Batches + Syllabus Filter/Sort Controls */}
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setBatchesExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 hover:text-indigo-700"
                >
                  <Layers className="h-4 w-4 text-indigo-600" />
                  <span>Saved Paper Batches ({managingHead.importedPapers.length})</span>
                  {batchesExpanded ? (
                    <ChevronUp className="h-4 w-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setBatchesExpanded((prev) => !prev)}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                >
                  {batchesExpanded ? 'Minimize' : 'Expand'}
                </button>
              </div>

              {batchesExpanded && (
                <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                  <button
                    type="button"
                    onClick={() => setPaperFilter('all')}
                    className={`w-full rounded-lg border px-3 py-1.5 text-left text-xs font-semibold transition ${
                      paperFilter === 'all'
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Show All Batches ({managingHead.questions.length} questions)
                  </button>

                  {managingHead.importedPapers.map((p) => {
                    const liveCount = managingHead.questions.filter(
                      (q) => q.paperId === p.paperId
                    ).length;
                    const isSelected = paperFilter === p.paperId;
                    const isConfirming = confirmDeleteBatchId === p.paperId;

                    return (
                      <div
                        key={p.paperId}
                        className={`rounded-xl border p-2.5 text-xs transition ${
                          isSelected
                            ? 'border-indigo-400 bg-indigo-50/70'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setPaperFilter(p.paperId)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span className="truncate font-bold text-slate-900">
                              {p.paperLabel}
                            </span>
                            {p.examYear && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                                <Calendar className="h-2.5 w-2.5" />
                                {p.examYear}
                              </span>
                            )}
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {liveCount} Qs
                            </span>
                          </button>

                          {isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-rose-800">
                                Remove {liveCount} Qs?
                              </span>
                              <button
                                type="button"
                                disabled={deletingBatchId === p.paperId}
                                onClick={() =>
                                  void handleDeletePaperBatch(managingHead.id, p.paperId)
                                }
                                className="rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:bg-rose-300"
                              >
                                {deletingBatchId === p.paperId ? 'Removing...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBatchId(null)}
                                className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBatchId(p.paperId)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" />
                              Remove Batch
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Syllabus Subject / Topic Filter & Sort Row */}
              <div className="grid gap-2 sm:grid-cols-3">
                <select
                  value={subjectFilter}
                  onChange={(e) => {
                    setSubjectFilter(e.target.value);
                    setTopicFilter('all');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="all">Subject: All</option>
                  <option value="unlinked">Subject: Unlinked Only</option>
                  {drawerTopicsBySubject.map((g) => (
                    <option key={g.subject} value={g.subject}>
                      Subject: {g.subject}
                    </option>
                  ))}
                </select>

                <select
                  value={topicFilter}
                  onChange={(e) => setTopicFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="all">Topic: All</option>
                  <option value="unlinked">Topic: Unlinked Only</option>
                  {drawerTopicsBySubject
                    .filter(
                      (g) =>
                        subjectFilter === 'all' ||
                        subjectFilter === 'unlinked' ||
                        g.subject.toLowerCase() === subjectFilter.toLowerCase()
                    )
                    .map((g) => (
                      <optgroup key={g.subject} label={g.subject}>
                        {g.topics.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                </select>

                <select
                  value={poolSortMode}
                  onChange={(e) => setPoolSortMode(e.target.value as PoolSortMode)}
                  className="rounded-lg border border-purple-300 bg-purple-50/50 px-2.5 py-1.5 text-xs font-bold text-purple-900 focus:border-purple-500 focus:outline-none"
                >
                  <option value="pool">Sort: Question # Order</option>
                  <option value="syllabus">Sort: Syllabus (Subject → Topic)</option>
                </select>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder="Search questions by text, number, subject, or topic..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Scrollable Question List */}
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {drawerQuestions.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No questions match this filter.
                </p>
              ) : (
                drawerQuestions.map((q) => {
                  const isEditing = editingQuestionId === q.id && editDraft !== null;
                  const isBusy = busyId === q.id;
                  const linkedTopic = q.topicId ? topicById.get(q.topicId) : undefined;

                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                            Q{q.poolNumber}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {q.paperLabel}
                          </span>
                          <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            Key: {q.correctOption}
                          </span>
                          {linkedTopic ? (
                            <span className="inline-flex items-center gap-1 rounded bg-purple-50 px-2 py-0.5 text-[11px] font-bold text-purple-800">
                              <Link2 className="h-3 w-3" />
                              {linkedTopic.category} › {linkedTopic.name}
                            </span>
                          ) : q.topicName ? (
                            <span className="inline-flex items-center gap-1 rounded bg-purple-50 px-2 py-0.5 text-[11px] font-bold text-purple-800">
                              <Link2 className="h-3 w-3" />
                              {q.topicName}
                            </span>
                          ) : (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                              Unlinked
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveEdit(managingHead.id, q.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuestionId(null);
                                  setEditDraft(null);
                                }}
                                className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startEditing(q)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteQuestion(managingHead.id, q.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        </div>
                      </div>

                      {isEditing && editDraft ? (
                        <div className="mt-3 space-y-2.5">
                          {/* Syllabus Subject -> Topic Assignment Picker */}
                          <div className="rounded-lg border border-purple-200 bg-purple-50/50 p-2.5">
                            <label className="block text-[11px] font-bold text-purple-900">
                              Link to Syllabus Topic (grouped by Subject)
                            </label>
                            <select
                              value={editDraft.topicId}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, topicId: e.target.value })
                              }
                              className="mt-1 w-full rounded-lg border border-purple-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-purple-500 focus:outline-none"
                            >
                              <option value="">— Unlinked (No Syllabus Topic) —</option>
                              {drawerTopicsBySubject.map((g) => (
                                <optgroup key={g.subject} label={g.subject}>
                                  {g.topics.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {g.subject} › {t.name}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </div>

                          <textarea
                            rows={2}
                            value={editDraft.text}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, text: e.target.value })
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                          <div className="grid gap-2 sm:grid-cols-2">
                            {OPTION_KEYS.map((key) => (
                              <div key={key} className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-600">{key})</span>
                                <input
                                  type="text"
                                  value={editDraft.options[key]}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      options: { ...editDraft.options, [key]: e.target.value },
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
                                />
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-slate-700">Correct Option:</span>
                            <select
                              value={editDraft.correctOption}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  correctOption: e.target.value as OptionKey,
                                })
                              }
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800"
                            >
                              {OPTION_KEYS.map((key) => (
                                <option key={key} value={key}>
                                  {key}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600">
                              Explanation / Solution Note (Optional)
                            </label>
                            <textarea
                              rows={2}
                              value={editDraft.explanation}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, explanation: e.target.value })
                              }
                              placeholder="Add step-by-step math solution or study note..."
                              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="mt-2 whitespace-pre-wrap text-xs font-medium text-slate-900">
                            {q.text}
                          </p>
                          <div className="mt-2 grid gap-1.5 text-[11px] sm:grid-cols-2">
                            {OPTION_KEYS.map((key) => (
                              <div
                                key={key}
                                className={`rounded-lg border px-2.5 py-1 ${
                                  q.correctOption === key
                                    ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                                    : 'border-slate-100 bg-slate-50 text-slate-700'
                                }`}
                              >
                                <span className="font-bold">{key})</span> {q.options[key]}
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
