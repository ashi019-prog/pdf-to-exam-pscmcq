import React, { useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Download,
  Edit3,
  FileText,
  FolderPlus,
  Layers,
  LayoutGrid,
  Link2,
  List,
  Maximize2,
  Plus,
  Search,
  Share2,
  Shuffle,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ExamQuestion } from '../../types/exam';
import { ExamHead } from '../../types/examHead';
import { SyllabusSubject, TopicBank } from '../../types/studyPlanner';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import {
  bulkLinkQuestionsToTopics,
  createExamHead,
  deleteExamHead,
} from '../../services/examHeadManager';
import {
  exportCategorySyllabusJson,
  exportMasterJsonForDevice,
  exportSubjectSyllabusJson,
  exportTopicNotesJson,
  exportTopicSyllabusJson,
  importAnySyllabusJsonFile,
} from '../../services/syllabusJsonService';
import { buildTopicWiseExam, TopicFilterMode } from '../../utils/mixedExamGenerator';
import { autoMatchPyqsToTopics, computeTopicCombinedStats } from '../../utils/syllabusLinker';
import { FullNotesReaderModal, RichNotesViewer } from '../common/RichNotesViewer';
import { DrawerTabMode, SyllabusTopicDrawer } from './SyllabusTopicDrawer';

interface TopicWiseTabProps {
  examHeads: ExamHead[];
  onStartTopicExam: (title: string, questions: ExamQuestion[]) => void;
  onDataChanged?: () => void;
  onStatusToast?: (message: string) => void;
}

type SyllabusLayoutMode = 'split' | 'grid' | 'list';

export const TopicWiseTab: React.FC<TopicWiseTabProps> = ({
  examHeads,
  onStartTopicExam,
  onDataChanged,
  onStatusToast,
}) => {
  const subjects = useStudyPlannerStore((s) => s.subjects);
  const topics = useStudyPlannerStore((s) => s.topics);
  const createSubject = useStudyPlannerStore((s) => s.createSubject);
  const renameSubject = useStudyPlannerStore((s) => s.renameSubject);
  const deleteSubject = useStudyPlannerStore((s) => s.deleteSubject);
  const deleteCategorySyllabusData = useStudyPlannerStore((s) => s.deleteCategorySyllabusData);
  const createTopic = useStudyPlannerStore((s) => s.createTopic);
  const renameTopic = useStudyPlannerStore((s) => s.renameTopic);
  const deleteTopic = useStudyPlannerStore((s) => s.deleteTopic);
  const clearTopicNotes = useStudyPlannerStore((s) => s.clearTopicNotes);

  // Category, search & layout mode
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [layoutMode, setLayoutMode] = useState<SyllabusLayoutMode>('split');

  // Inline creation & deletion states
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);
  const [confirmDeleteCat, setConfirmDeleteCat] = useState(false);
  const [deletingCat, setDeletingCat] = useState(false);

  const [showNewSubject, setShowNewSubject] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');

  const [addingTopicForSubject, setAddingTopicForSubject] = useState<string | null>(null);
  const [newTopicName, setNewTopicName] = useState('');
  const [newTopicKeywords, setNewTopicKeywords] = useState('');

  // Subject accordion, rename & delete states
  const [collapsedSubjects, setCollapsedSubjects] = useState<Record<string, boolean>>({});
  const [renamingSubjId, setRenamingSubjId] = useState<string | null>(null);
  const [renameSubjDraft, setRenameSubjDraft] = useState('');
  const [confirmDeleteSubjId, setConfirmDeleteSubjId] = useState<string | null>(null);

  // Active Topic for Side Preview Pane / Drawer / Full Notes Reader
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null);
  const [renamingTopicId, setRenamingTopicId] = useState<string | null>(null);
  const [renameTopicDraft, setRenameTopicDraft] = useState('');
  const [confirmDeleteTopicId, setConfirmDeleteTopicId] = useState<string | null>(null);
  const [confirmClearNotes, setConfirmClearNotes] = useState(false);

  // Multi-topic practice bar
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [practiceCount, setPracticeCount] = useState<number>(25);
  const [practiceFilter, setPracticeFilter] = useState<TopicFilterMode>('all');

  // Drawer & Full Notes Reader modal state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fullNotesOpen, setFullNotesOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<DrawerTabMode>('questions');

  // Async action states
  const [autoLinking, setAutoLinking] = useState(false);
  const [exportingMaster, setExportingMaster] = useState(false);

  // Unified JSON upload input
  const jsonUploadRef = useRef<HTMLInputElement | null>(null);
  const [uploadTargetTopicId, setUploadTargetTopicId] = useState<string | undefined>(undefined);
  const [uploadTargetSubject, setUploadTargetSubject] = useState<string | undefined>(undefined);

  const activeCategoryObj = useMemo(
    () => examHeads.find((h) => h.id === selectedCategoryId) ?? null,
    [examHeads, selectedCategoryId]
  );

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of examHeads) map.set(h.id, h.name);
    return map;
  }, [examHeads]);

  // Filter topics for the selected Category + search query
  const filteredTopics = useMemo(() => {
    const q = search.trim().toLowerCase();
    return topics.filter((t) => {
      if (selectedCategoryId !== 'all') {
        if (t.categoryId && t.categoryId !== selectedCategoryId) return false;
      }
      if (!q) return true;
      const kwText = (t.keywords ?? []).join(' ').toLowerCase();
      return (
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        kwText.includes(q)
      );
    });
  }, [topics, selectedCategoryId, search]);

  // Build ordered Subject groups combining custom Subjects + any Subject referenced by Topics
  const subjectGroups = useMemo(() => {
    const byLower = new Map<
      string,
      { name: string; subjectRecord?: SyllabusSubject; topics: TopicBank[] }
    >();

    for (const s of subjects) {
      if (selectedCategoryId !== 'all' && s.categoryId && s.categoryId !== selectedCategoryId) {
        continue;
      }
      const key = s.name.trim().toLowerCase();
      if (!byLower.has(key)) {
        byLower.set(key, { name: s.name, subjectRecord: s, topics: [] });
      }
    }

    for (const t of filteredTopics) {
      const subjName = t.category || 'General';
      const key = subjName.trim().toLowerCase();
      const existing = byLower.get(key);
      if (existing) {
        existing.topics.push(t);
      } else {
        byLower.set(key, { name: subjName, topics: [t] });
      }
    }

    const q = search.trim().toLowerCase();
    return Array.from(byLower.values())
      .filter((g) => !q || g.topics.length > 0 || g.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [subjects, filteredTopics, selectedCategoryId, search]);

  // Active topic for right-hand Side Preview or Drawer
  const activeTopic = useMemo(() => {
    if (activeTopicId) {
      const found = topics.find((t) => t.id === activeTopicId);
      if (found) return found;
    }
    return filteredTopics.length > 0 ? filteredTopics[0] : null;
  }, [topics, activeTopicId, filteredTopics]);

  const activeTopicStats = useMemo(
    () => (activeTopic ? computeTopicCombinedStats(activeTopic, examHeads) : null),
    [activeTopic, examHeads]
  );

  // Auto-extracted key takeaways from question explanations if manual studyNotes are empty
  const autoExtractedNotes = useMemo(() => {
    if (!activeTopic || (activeTopic.studyNotes && activeTopic.studyNotes.trim())) return [];
    const notes: string[] = [];
    for (const q of activeTopic.questions) {
      const txt = (q.explanation || q.background || '').trim();
      if (txt && !notes.includes(txt)) {
        notes.push(txt);
        if (notes.length >= 6) break;
      }
    }
    return notes;
  }, [activeTopic]);

  const selectedTopics = useMemo(
    () =>
      topics.filter((t) => {
        if (!selectedIds[t.id]) return false;
        return computeTopicCombinedStats(t, examHeads).totalCount > 0;
      }),
    [topics, selectedIds, examHeads]
  );

  const openTopicDrawer = (topicId: string, tab: DrawerTabMode) => {
    setActiveTopicId(topicId);
    setDrawerInitialTab(tab);
    setDrawerOpen(true);
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setCreatingCat(true);
    try {
      const created = await createExamHead(newCategoryName.trim());
      setSelectedCategoryId(created.id);
      setNewCategoryName('');
      setShowNewCategory(false);
      if (onDataChanged) onDataChanged();
      if (onStatusToast) onStatusToast(`Created Category "${created.name}".`);
    } catch (err) {
      if (onStatusToast) {
        onStatusToast(err instanceof Error ? err.message : 'Could not create Category.');
      }
    } finally {
      setCreatingCat(false);
    }
  };

  const handleDeleteActiveCategory = async () => {
    if (!activeCategoryObj) return;
    setDeletingCat(true);
    try {
      await deleteExamHead(activeCategoryObj.id);
      deleteCategorySyllabusData(activeCategoryObj.id);
      setSelectedCategoryId('all');
      setActiveTopicId(null);
      setConfirmDeleteCat(false);
      if (onDataChanged) onDataChanged();
      if (onStatusToast) {
        onStatusToast(`Deleted Category "${activeCategoryObj.name}" and its syllabus data.`);
      }
    } finally {
      setDeletingCat(false);
    }
  };

  const handleCreateSubject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectName.trim()) return;
    const catId = selectedCategoryId !== 'all' ? selectedCategoryId : undefined;
    createSubject(newSubjectName.trim(), catId);
    setNewSubjectName('');
    setShowNewSubject(false);
    if (onStatusToast) onStatusToast(`Added Subject "${newSubjectName.trim()}".`);
  };

  const handleCreateTopicUnderSubject = (e: React.FormEvent, subjectName: string) => {
    e.preventDefault();
    if (!newTopicName.trim()) return;
    const catId = selectedCategoryId !== 'all' ? selectedCategoryId : undefined;
    const kwList = newTopicKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const created = createTopic(newTopicName.trim(), subjectName, 50, {
      categoryId: catId,
      keywords: kwList.length > 0 ? kwList : undefined,
    });
    setActiveTopicId(created.id);
    setNewTopicName('');
    setNewTopicKeywords('');
    setAddingTopicForSubject(null);
    if (onStatusToast) onStatusToast(`Added Topic "${created.name}" under ${subjectName}.`);
  };

  const triggerJsonUpload = (opts?: { topicId?: string; subjectName?: string }) => {
    setUploadTargetTopicId(opts ? opts.topicId : undefined);
    setUploadTargetSubject(opts ? opts.subjectName : undefined);
    jsonUploadRef.current?.click();
  };

  const handleJsonUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files ? e.target.files[0] : undefined;
    e.target.value = '';
    if (!file) return;

    try {
      const summary = await importAnySyllabusJsonFile(file, {
        activeCategoryId: selectedCategoryId !== 'all' ? selectedCategoryId : undefined,
        activeSubjectName: uploadTargetSubject,
        activeTopicId: uploadTargetTopicId,
      });
      if (
        (summary.categoriesCreated > 0 || summary.kind === 'master-backup') &&
        onDataChanged
      ) {
        onDataChanged();
      }
      if (onStatusToast) onStatusToast(summary.message);
    } catch (err) {
      if (onStatusToast) {
        onStatusToast(err instanceof Error ? err.message : 'Failed to import .json file.');
      }
    } finally {
      setUploadTargetTopicId(undefined);
      setUploadTargetSubject(undefined);
    }
  };

  const handleExportMaster = async () => {
    setExportingMaster(true);
    try {
      const filename = await exportMasterJsonForDevice(examHeads);
      if (onStatusToast) onStatusToast(`Master Backup ready: ${filename}`);
    } catch (err) {
      if (onStatusToast) {
        onStatusToast(err instanceof Error ? err.message : 'Nothing to export yet.');
      }
    } finally {
      setExportingMaster(false);
    }
  };

  const handleAutoLinkPyqs = async () => {
    if (topics.length === 0 || examHeads.length === 0) {
      if (onStatusToast) onStatusToast('Create Syllabus Topics and PYQ Categories first.');
      return;
    }
    setAutoLinking(true);
    try {
      const catFilter = selectedCategoryId !== 'all' ? selectedCategoryId : undefined;
      const suggestions = autoMatchPyqsToTopics(examHeads, topics, catFilter);
      let totalLinked = 0;
      for (const s of suggestions) {
        const res = await bulkLinkQuestionsToTopics(s.examHeadId, s.links);
        totalLinked += res.linkedCount;
      }
      if (totalLinked > 0 && onDataChanged) onDataChanged();
      if (onStatusToast) {
        onStatusToast(
          totalLinked > 0
            ? `Auto-linked ${totalLinked} PYQ question${totalLinked === 1 ? '' : 's'} using topic names, keywords, tables & study notes!`
            : 'No new PYQ matches found. Upload notes or add keywords to improve matching.'
        );
      }
    } finally {
      setAutoLinking(false);
    }
  };

  const handlePracticeTopic = (topic: TopicBank) => {
    const stats = computeTopicCombinedStats(topic, examHeads);
    const qs = buildTopicWiseExam(
      [topic],
      Math.min(stats.totalCount, practiceCount || 25),
      practiceFilter,
      true,
      examHeads
    );
    if (qs.length === 0) {
      if (onStatusToast) onStatusToast('No questions match this filter in that topic.');
      return;
    }
    onStartTopicExam(`Syllabus QB: ${topic.name}`, qs);
  };

  const handleLaunchMultiTopic = () => {
    if (selectedTopics.length === 0) return;
    const qs = buildTopicWiseExam(selectedTopics, practiceCount, practiceFilter, true, examHeads);
    if (qs.length === 0) {
      if (onStatusToast) onStatusToast('No questions match the selected filter.');
      return;
    }
    const label =
      selectedTopics.length === 1
        ? `Syllabus QB: ${selectedTopics[0].name}`
        : `Syllabus Mix (${selectedTopics.length} Topics)`;
    onStartTopicExam(label, qs);
  };

  return (
    <div className="space-y-4">
      <input
        ref={jsonUploadRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleJsonUploadChange}
      />

      {/* 1. Top Category, Layout Switcher & Master JSON Action Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCategoryId}
              onChange={(e) => {
                setSelectedCategoryId(e.target.value);
                setActiveTopicId(null);
                setConfirmDeleteCat(false);
              }}
              className="rounded-xl border border-indigo-300 bg-indigo-50/50 px-3 py-2 text-xs font-bold text-indigo-950 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Categories ({examHeads.length})</option>
              {examHeads.map((h) => (
                <option key={h.id} value={h.id}>
                  Category: {h.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowNewCategory((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FolderPlus className="h-3.5 w-3.5 text-indigo-600" />
              New Category
            </button>

            {activeCategoryObj &&
              (confirmDeleteCat ? (
                <div className="flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs">
                  <span className="font-semibold text-rose-800">Delete Category?</span>
                  <button
                    type="button"
                    disabled={deletingCat}
                    onClick={() => void handleDeleteActiveCategory()}
                    className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white"
                  >
                    {deletingCat ? '...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCat(false)}
                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCat(true)}
                  title="Delete selected Category & its syllabus"
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50/60 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Category
                </button>
              ))}

            {/* Layout / View Switcher */}
            <div
              className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold"
              role="group"
              aria-label="Syllabus QB layout mode"
            >
              <button
                type="button"
                onClick={() => setLayoutMode('split')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                  layoutMode === 'split'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Split View (Subjects Tree + Side Notes Preview)"
              >
                <Columns2 className="h-3.5 w-3.5" />
                Split
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('grid')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                  layoutMode === 'grid'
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
                onClick={() => setLayoutMode('list')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                  layoutMode === 'list'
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

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => triggerJsonUpload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
              title="Upload Category, Subject, Topic, Notes, Question Bank, or Master Backup .json"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload .json
            </button>

            {activeCategoryObj && (
              <button
                type="button"
                onClick={() => {
                  const fname = exportCategorySyllabusJson(activeCategoryObj, subjects, topics);
                  if (onStatusToast) onStatusToast(`Exported syllabus: ${fname}`);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                title="Export this Category's Subjects, Topics, Rich Notes & MCQs as .json"
              >
                <Download className="h-3.5 w-3.5" />
                Category .json
              </button>
            )}

            <button
              type="button"
              disabled={exportingMaster}
              onClick={handleExportMaster}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              title="Export complete Master .json (AirDrop / iPad Files / PC transfer)"
            >
              <Share2 className="h-3.5 w-3.5 text-indigo-600" />
              {exportingMaster ? 'Preparing...' : 'Master .json'}
            </button>

            <button
              type="button"
              disabled={autoLinking || topics.length === 0 || examHeads.length === 0}
              onClick={handleAutoLinkPyqs}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              title="Match untagged PYQs to Syllabus Topics using names, keywords, tables & study notes"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              {autoLinking ? 'Linking...' : 'Auto-Link PYQs'}
            </button>
          </div>
        </div>

        {/* Inline New Category Form */}
        {showNewCategory && (
          <form
            onSubmit={handleCreateCategory}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 text-xs"
          >
            <input
              type="text"
              required
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="New Category name (e.g., Degree Level Prelims, LDC 2026)"
              className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={creatingCat}
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {creatingCat ? 'Creating...' : 'Create Category'}
            </button>
            <button
              type="button"
              onClick={() => setShowNewCategory(false)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-600"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Multi-Topic Mixed Practice Bar */}
        {selectedTopics.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
            <span className="font-bold text-emerald-900">
              {selectedTopics.length} Topic{selectedTopics.length === 1 ? '' : 's'} Selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={practiceFilter}
                onChange={(e) => setPracticeFilter(e.target.value as TopicFilterMode)}
                className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold"
              >
                <option value="all">All Questions</option>
                <option value="unattempted">Unattempted Only</option>
                <option value="previously-wrong">Wrong Only</option>
              </select>
              <select
                value={practiceCount}
                onChange={(e) => setPracticeCount(Number(e.target.value))}
                className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold"
              >
                <option value={10}>10 Qs</option>
                <option value={25}>25 Qs</option>
                <option value={50}>50 Qs</option>
                <option value={100}>100 Qs</option>
              </select>
              <button
                type="button"
                onClick={handleLaunchMultiTopic}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Start Syllabus Exam
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 2. Workspace Content by Layout Mode */}
      {layoutMode === 'split' ? (
        /* SPLIT VIEW: Master-Detail Workspace (iPad & Desktop Side-by-Side) */
        <div className="grid gap-4 lg:grid-cols-12">
          {/* LEFT PANE: Subjects -> Topics Tree */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search subjects or topics..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowNewSubject((prev) => !prev)}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Subject
              </button>
            </div>

            {showNewSubject && (
              <form
                onSubmit={handleCreateSubject}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs"
              >
                <input
                  type="text"
                  required
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="Subject name (e.g., Kerala History)"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white"
                >
                  Add
                </button>
              </form>
            )}

            {subjectGroups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                <BookMarked className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 font-semibold text-slate-700">No Syllabus Subjects Yet</p>
                <p className="mt-1">
                  Click <strong>+ Subject</strong> to add manually, or click{' '}
                  <strong>Upload .json</strong> to import a Category, Subject, Topic, or Notes file.
                </p>
              </div>
            ) : (
              <div className="max-h-[68vh] space-y-2 overflow-y-auto pr-0.5">
                {subjectGroups.map((group) => {
                  const isCollapsed = Boolean(collapsedSubjects[group.name]);
                  const subjRec = group.subjectRecord;

                  return (
                    <div
                      key={group.name}
                      className="rounded-xl border border-slate-200 bg-slate-50/50"
                    >
                      {/* Subject Header */}
                      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedSubjects((prev) => ({
                              ...prev,
                              [group.name]: !prev[group.name],
                            }))
                          }
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-extrabold text-slate-800"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                          )}
                          {subjRec && renamingSubjId === subjRec.id ? (
                            <span
                              className="flex items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="text"
                                value={renameSubjDraft}
                                onChange={(e) => setRenameSubjDraft(e.target.value)}
                                autoFocus
                                className="w-28 rounded border border-indigo-400 bg-white px-1.5 py-0.5 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  renameSubject(subjRec.id, renameSubjDraft);
                                  setRenamingSubjId(null);
                                }}
                                className="rounded bg-emerald-600 p-0.5 text-white"
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingSubjId(null)}
                                className="rounded border border-slate-300 bg-white p-0.5 text-slate-500"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ) : (
                            <span className="truncate">{group.name}</span>
                          )}
                          <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {group.topics.length}
                          </span>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setCollapsedSubjects((prev) => ({ ...prev, [group.name]: false }));
                              setAddingTopicForSubject(
                                addingTopicForSubject === group.name ? null : group.name
                              );
                            }}
                            title="Add Topic to this Subject"
                            className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                          >
                            + Topic
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const fname = exportSubjectSyllabusJson(group.name, group.topics);
                              if (onStatusToast) onStatusToast(`Exported subject: ${fname}`);
                            }}
                            title="Export Subject as .json"
                            className="rounded p-1 text-slate-400 hover:text-emerald-600"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                          {subjRec && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingSubjId(subjRec.id);
                                  setRenameSubjDraft(subjRec.name);
                                }}
                                title="Rename Subject"
                                className="rounded p-1 text-slate-400 hover:text-indigo-600"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              {confirmDeleteSubjId === subjRec.id ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteSubject(subjRec.id, true);
                                    setConfirmDeleteSubjId(null);
                                    if (onStatusToast) {
                                      onStatusToast(`Deleted Subject "${subjRec.name}" & its topics.`);
                                    }
                                  }}
                                  className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSubjId(subjRec.id)}
                                  title="Delete Subject & Topics"
                                  className="rounded p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Inline Add Topic form under this Subject */}
                      {addingTopicForSubject === group.name && (
                        <form
                          onSubmit={(e) => handleCreateTopicUnderSubject(e, group.name)}
                          className="space-y-1.5 border-t border-slate-200 bg-white p-2.5 text-xs"
                        >
                          <input
                            type="text"
                            required
                            value={newTopicName}
                            onChange={(e) => setNewTopicName(e.target.value)}
                            placeholder="Topic name (e.g., Vaikom Satyagraha)"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                          />
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={newTopicKeywords}
                              onChange={(e) => setNewTopicKeywords(e.target.value)}
                              placeholder="Keywords (opt, comma separated)"
                              className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                            />
                            <button
                              type="submit"
                              className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Topic Rows */}
                      {!isCollapsed && (
                        <div className="divide-y divide-slate-100 border-t border-slate-200 bg-white rounded-b-xl">
                          {group.topics.length === 0 ? (
                            <p className="px-3 py-2 text-[11px] text-slate-400">
                              No topics yet. Click <strong>+ Topic</strong>.
                            </p>
                          ) : (
                            group.topics.map((topic) => {
                              const stats = computeTopicCombinedStats(topic, examHeads);
                              const isSelected = activeTopic?.id === topic.id;
                              const isChecked = Boolean(selectedIds[topic.id]);

                              return (
                                <div
                                  key={topic.id}
                                  onClick={() => {
                                    setActiveTopicId(topic.id);
                                    setConfirmClearNotes(false);
                                  }}
                                  className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs transition ${
                                    isSelected
                                      ? 'bg-indigo-50/90 text-indigo-950'
                                      : 'hover:bg-slate-50 text-slate-800'
                                  }`}
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      disabled={stats.totalCount === 0}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) =>
                                        setSelectedIds((prev) => ({
                                          ...prev,
                                          [topic.id]: e.target.checked,
                                        }))
                                      }
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                                    />
                                    <span className="truncate font-semibold">{topic.name}</span>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold">
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                                      {stats.totalCount} Q
                                    </span>
                                    <span className="text-emerald-700">
                                      {stats.completenessPct}%
                                    </span>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT PANE: Topic Side Notes Preview (Words, Pictures, Tables, Drawings) + Open Question Bank */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
            {!activeTopic || !activeTopicStats ? (
              <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center text-xs text-slate-500">
                <BookOpen className="h-10 w-10 text-slate-300" />
                <p className="mt-3 text-sm font-bold text-slate-800">
                  Select a Syllabus Topic to Preview Rich Notes
                </p>
                <p className="mt-1 max-w-sm">
                  Pick any topic on the left to read its study notes, pictures, tables, drawings,
                  and linked PYQs, or generate MCQs directly from your uploaded notes.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Topic Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div className="min-w-0 flex-1">
                    {renamingTopicId === activeTopic.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameTopicDraft}
                          onChange={(e) => setRenameTopicDraft(e.target.value)}
                          autoFocus
                          className="rounded-lg border border-indigo-400 px-2.5 py-1 text-sm font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            renameTopic(activeTopic.id, renameTopicDraft);
                            setRenamingTopicId(null);
                          }}
                          className="rounded-lg bg-emerald-600 p-1.5 text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingTopicId(null)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-500"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <h2 className="truncate text-base font-extrabold text-slate-900">
                          {activeTopic.name}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingTopicId(activeTopic.id);
                            setRenameTopicDraft(activeTopic.name);
                          }}
                          className="rounded p-1 text-slate-400 hover:text-indigo-600"
                          title="Rename Topic"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                        {activeTopic.category}
                      </span>
                      {activeTopic.categoryId && categoryNameById.get(activeTopic.categoryId) && (
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-indigo-700">
                          {categoryNameById.get(activeTopic.categoryId)}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-900">
                        <Link2 className="h-3 w-3" />
                        {activeTopicStats.linkedPyqCount} Linked PYQs
                      </span>
                    </div>
                  </div>

                  {/* Primary Open Question Bank CTA */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openTopicDrawer(activeTopic.id, 'questions')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                    >
                      <Layers className="h-4 w-4" />
                      Open Question Bank ({activeTopicStats.totalCount} Qs)
                    </button>
                  </div>
                </div>

                {/* Combined Mastery Bar */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-700">
                    <span>Combined Syllabus + PYQ Mastery</span>
                    <span className="text-emerald-700">{activeTopicStats.completenessPct}%</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${activeTopicStats.completenessPct}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {activeTopicStats.syllabusCount} Syllabus Bank +{' '}
                    {activeTopicStats.linkedPyqCount} Linked PYQ • {activeTopicStats.masteredCount}{' '}
                    mastered • {activeTopicStats.wrongCount} wrong
                  </p>
                </div>

                {/* Rich Study Notes Preview (Words, Tables, Pictures, Drawings) */}
                <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                      <FileText className="h-4 w-4 text-indigo-600" />
                      Rich Study Notes, Tables &amp; Visuals
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setFullNotesOpen(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-50"
                        title="Open Full-Screen Notes Reader"
                      >
                        <Maximize2 className="h-3 w-3" />
                        Full Notes
                      </button>
                      <button
                        type="button"
                        onClick={() => openTopicDrawer(activeTopic.id, 'notes')}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        <Edit3 className="h-3 w-3" />
                        Upload / Draw / Generate MCQs
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const fname = exportTopicNotesJson(activeTopic);
                          if (onStatusToast) onStatusToast(`Exported notes: ${fname}`);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                        title="Export Topic Notes as .json"
                      >
                        <Download className="h-3 w-3" />
                        Notes .json
                      </button>
                      {confirmClearNotes ? (
                        <button
                          type="button"
                          onClick={() => {
                            clearTopicNotes(activeTopic.id);
                            setConfirmClearNotes(false);
                            if (onStatusToast) {
                              onStatusToast(`Cleared notes for "${activeTopic.name}".`);
                            }
                          }}
                          className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-bold text-white"
                        >
                          Confirm Clear
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClearNotes(true)}
                          className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                          title="Delete all notes in this topic"
                        >
                          Clear Notes
                        </button>
                      )}
                    </div>
                  </div>

                  {activeTopic.studyNotes && activeTopic.studyNotes.trim() ? (
                    <p className="whitespace-pre-wrap leading-relaxed text-slate-800">
                      {activeTopic.studyNotes.trim()}
                    </p>
                  ) : autoExtractedNotes.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-indigo-700">
                        Auto-summarized from this topic&apos;s Question Bank explanations:
                      </p>
                      <ul className="list-disc space-y-1 pl-4 text-slate-700">
                        {autoExtractedNotes.map((n, idx) => (
                          <li key={idx}>{n}</li>
                        ))}
                      </ul>
                    </div>
                  ) : !activeTopic.noteBlocks || activeTopic.noteBlocks.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No notes yet. Click <strong>Upload / Draw / Generate MCQs</strong> to upload a
                      Photo, PDF, Word (.docx), Table, Sketch, or Notes `.json`.
                    </p>
                  ) : null}

                  {activeTopic.keyFacts && activeTopic.keyFacts.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">
                        Quick Key Facts
                      </p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-800">
                        {activeTopic.keyFacts.map((fact, idx) => (
                          <li key={idx}>{fact}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Rich Visual Blocks (Pictures, Tables, Drawings, Extracted PDF/Word Notes) */}
                  <RichNotesViewer blocks={activeTopic.noteBlocks} compact />

                  {activeTopic.keywords && activeTopic.keywords.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Tag className="h-3 w-3 text-slate-400" />
                      {activeTopic.keywords.map((kw) => (
                        <span
                          key={kw}
                          className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Topic Action Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={activeTopicStats.totalCount === 0}
                      onClick={() => handlePracticeTopic(activeTopic)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Practice Topic
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerJsonUpload({
                          topicId: activeTopic.id,
                          subjectName: activeTopic.category,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import .json
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const fname = exportTopicSyllabusJson(activeTopic);
                        if (onStatusToast) onStatusToast(`Exported topic: ${fname}`);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Topic .json
                    </button>
                  </div>

                  {confirmDeleteTopicId === activeTopic.id ? (
                    <div className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs">
                      <span className="font-semibold text-rose-800">Delete topic?</span>
                      <button
                        type="button"
                        onClick={() => {
                          deleteTopic(activeTopic.id);
                          setConfirmDeleteTopicId(null);
                          setActiveTopicId(null);
                        }}
                        className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTopicId(null)}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTopicId(activeTopic.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50/50 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Topic
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* GRID CARDS OR COMPACT LIST VIEW */
        <div className="space-y-4">
          {/* Search & Add Subject Toolbar */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <div className="relative min-w-[200px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search subjects, topics, or keywords..."
                className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowNewSubject((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Subject
            </button>

            {showNewSubject && (
              <form
                onSubmit={handleCreateSubject}
                className="flex w-full flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs sm:w-auto sm:flex-1"
              >
                <input
                  type="text"
                  required
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="Subject name (e.g., Kerala History)"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white"
                >
                  Save Subject
                </button>
              </form>
            )}
          </div>

          {subjectGroups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
              <BookMarked className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-800">No Syllabus Subjects Yet</p>
              <p className="mt-1">
                Click <strong>+ Add Subject</strong> or <strong>Upload .json</strong> to load your
                Category Syllabus.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {subjectGroups.map((group) => (
                <div
                  key={group.name}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900">{group.name}</h3>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                        {group.topics.length} Topic{group.topics.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const fname = exportSubjectSyllabusJson(group.name, group.topics);
                          if (onStatusToast) onStatusToast(`Exported subject: ${fname}`);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        <Download className="h-3 w-3" />
                        Subject .json
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAddingTopicForSubject(
                            addingTopicForSubject === group.name ? null : group.name
                          )
                        }
                        className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                      >
                        + Add Topic
                      </button>
                    </div>
                  </div>

                  {addingTopicForSubject === group.name && (
                    <form
                      onSubmit={(e) => handleCreateTopicUnderSubject(e, group.name)}
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-2.5 text-xs"
                    >
                      <input
                        type="text"
                        required
                        value={newTopicName}
                        onChange={(e) => setNewTopicName(e.target.value)}
                        placeholder="Topic name"
                        className="min-w-[160px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                      />
                      <input
                        type="text"
                        value={newTopicKeywords}
                        onChange={(e) => setNewTopicKeywords(e.target.value)}
                        placeholder="Keywords (comma separated)"
                        className="min-w-[160px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white"
                      >
                        Save Topic
                      </button>
                    </form>
                  )}

                  {group.topics.length === 0 ? (
                    <p className="py-2 text-xs text-slate-400">
                      No topics yet. Click <strong>+ Add Topic</strong>.
                    </p>
                  ) : layoutMode === 'grid' ? (
                    /* GRID CARDS VIEW */
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {group.topics.map((topic) => {
                        const stats = computeTopicCombinedStats(topic, examHeads);
                        const isChecked = Boolean(selectedIds[topic.id]);
                        const noteSnippet = topic.studyNotes?.trim();

                        return (
                          <div
                            key={topic.id}
                            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 transition hover:border-indigo-300 hover:bg-white hover:shadow-sm"
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <label className="flex min-w-0 items-start gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={stats.totalCount === 0}
                                    onChange={(e) =>
                                      setSelectedIds((prev) => ({
                                        ...prev,
                                        [topic.id]: e.target.checked,
                                      }))
                                    }
                                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                                  />
                                  <span className="text-xs font-extrabold text-slate-900 leading-snug">
                                    {topic.name}
                                  </span>
                                </label>
                                <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                  {stats.totalCount} Qs
                                </span>
                              </div>

                              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                                  {stats.linkedPyqCount} PYQ
                                </span>
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                                  {stats.completenessPct}% mastery
                                </span>
                                {(topic.noteBlocks ?? []).length > 0 && (
                                  <span className="rounded bg-purple-50 px-1.5 py-0.5 text-purple-700">
                                    {(topic.noteBlocks ?? []).length} Rich Notes
                                  </span>
                                )}
                              </div>

                              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${stats.completenessPct}%` }}
                                />
                              </div>

                              {noteSnippet && (
                                <p className="mt-2 line-clamp-2 text-[11px] text-slate-600">
                                  {noteSnippet}
                                </p>
                              )}
                            </div>

                            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTopicId(topic.id);
                                  setFullNotesOpen(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-50"
                                title="Read Full Notes"
                              >
                                <Maximize2 className="h-3 w-3" />
                                Full Notes
                              </button>
                              <button
                                type="button"
                                onClick={() => openTopicDrawer(topic.id, 'notes')}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <FileText className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => openTopicDrawer(topic.id, 'questions')}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                              >
                                <Layers className="h-3 w-3" />
                                QB
                              </button>
                              <button
                                type="button"
                                disabled={stats.totalCount === 0}
                                onClick={() => handlePracticeTopic(topic)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                              >
                                <Shuffle className="h-3 w-3" />
                                Practice
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* COMPACT LIST VIEW */
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {group.topics.map((topic) => {
                        const stats = computeTopicCombinedStats(topic, examHeads);
                        const isChecked = Boolean(selectedIds[topic.id]);

                        return (
                          <div
                            key={topic.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50"
                          >
                            <div className="flex min-w-[180px] flex-1 items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={stats.totalCount === 0}
                                onChange={(e) =>
                                  setSelectedIds((prev) => ({
                                    ...prev,
                                    [topic.id]: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                              />
                              <span className="font-bold text-slate-900">{topic.name}</span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                {stats.totalCount} Qs
                              </span>
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                {stats.linkedPyqCount} PYQ
                              </span>
                              <span className="text-[11px] font-bold text-emerald-700">
                                {stats.completenessPct}%
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTopicId(topic.id);
                                  setFullNotesOpen(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-50"
                                title="Read Full Notes"
                              >
                                <Maximize2 className="h-3 w-3" />
                                Full Notes
                              </button>
                              <button
                                type="button"
                                onClick={() => openTopicDrawer(topic.id, 'notes')}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <FileText className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => openTopicDrawer(topic.id, 'questions')}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                              >
                                <Layers className="h-3 w-3" />
                                QB
                              </button>
                              <button
                                type="button"
                                disabled={stats.totalCount === 0}
                                onClick={() => handlePracticeTopic(topic)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                              >
                                <Shuffle className="h-3 w-3" />
                                Practice
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTopicId(topic.id);
                                  setLayoutMode('split');
                                }}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                                title="Open in Split View"
                              >
                                Split
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Topic Notes Reader Modal */}
      {fullNotesOpen && activeTopic && activeTopicStats && (
        <FullNotesReaderModal
          topic={activeTopic}
          categoryName={
            activeTopic.categoryId ? categoryNameById.get(activeTopic.categoryId) : undefined
          }
          questionCount={activeTopicStats.totalCount}
          onClose={() => setFullNotesOpen(false)}
          onEditNotes={() => {
            setFullNotesOpen(false);
            openTopicDrawer(activeTopic.id, 'notes');
          }}
          onPracticeTopic={() => {
            setFullNotesOpen(false);
            handlePracticeTopic(activeTopic);
          }}
        />
      )}

      {/* Topic Question Bank / Rich Notes / Linked PYQs Drawer */}
      {drawerOpen && activeTopic && (
        <SyllabusTopicDrawer
          topic={activeTopic}
          examHeads={examHeads}
          initialTab={drawerInitialTab}
          onClose={() => setDrawerOpen(false)}
          onPracticeRelated={(title, relatedQs) => onStartTopicExam(title, relatedQs)}
          onDataChanged={onDataChanged}
          onStatusToast={onStatusToast}
        />
      )}
    </div>
  );
};
