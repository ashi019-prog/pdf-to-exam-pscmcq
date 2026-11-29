import React, { useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Check,
  Download,
  Edit3,
  FileText,
  Link2,
  Plus,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ExamQuestion } from '../../types/exam';
import { ExamHead } from '../../types/examHead';
import { TopicBank } from '../../types/studyPlanner';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import { bulkLinkQuestionsToTopics } from '../../services/examHeadManager';
import { parseImportJsonFile } from '../../services/examImportService';
import { downloadShareFile } from '../../services/examShareService';
import { ExamSharePackage } from '../../types/sharePackage';
import { buildTopicWiseExam, TopicFilterMode } from '../../utils/mixedExamGenerator';
import { autoMatchPyqsToTopics, computeTopicCombinedStats } from '../../utils/syllabusLinker';
import { DrawerTabMode, SyllabusTopicDrawer } from './SyllabusTopicDrawer';

interface TopicWiseTabProps {
  examHeads: ExamHead[];
  onStartTopicExam: (title: string, questions: ExamQuestion[]) => void;
  onDataChanged?: () => void;
  onStatusToast?: (message: string) => void;
}

const SUBJECT_UNITS = [
  'All',
  'Kerala History & Renaissance',
  'Indian History',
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
  examHeads,
  onStartTopicExam,
  onDataChanged,
  onStatusToast,
}) => {
  const topics = useStudyPlannerStore((s) => s.topics);
  const createTopic = useStudyPlannerStore((s) => s.createTopic);
  const renameTopic = useStudyPlannerStore((s) => s.renameTopic);
  const deleteTopic = useStudyPlannerStore((s) => s.deleteTopic);
  const appendQuestionsToTopic = useStudyPlannerStore((s) => s.appendQuestionsToTopic);

  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState('All');

  // New Topic form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSubject, setNewSubject] = useState('Kerala History & Renaissance');
  const [newCategoryId, setNewCategoryId] = useState('');
  const [newTarget, setNewTarget] = useState('50');
  const [newKeywords, setNewKeywords] = useState('');
  const [newStudyNotes, setNewStudyNotes] = useState('');

  // Multi-topic practice bar
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [practiceCount, setPracticeCount] = useState<number>(25);
  const [practiceFilter, setPracticeFilter] = useState<TopicFilterMode>('all');

  // Auto-linking busy state
  const [autoLinking, setAutoLinking] = useState(false);

  // Delete / Rename topic states
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Import JSON refs
  const topicJsonInputRef = useRef<HTMLInputElement | null>(null);
  const smartJsonInputRef = useRef<HTMLInputElement | null>(null);
  const [importTargetTopicId, setImportTargetTopicId] = useState<string | null>(null);

  // Manage drawer
  const [managingTopicId, setManagingTopicId] = useState<string | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<DrawerTabMode>('questions');

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of examHeads) {
      map.set(h.id, h.name);
    }
    return map;
  }, [examHeads]);

  const filteredTopics = useMemo(() => {
    const q = search.trim().toLowerCase();
    return topics.filter((t) => {
      if (selectedCategoryId !== 'all') {
        if (selectedCategoryId === 'unassigned') {
          if (t.categoryId) return false;
        } else if (t.categoryId && t.categoryId !== selectedCategoryId) {
          return false;
        }
      }
      if (subjectFilter !== 'All' && t.category !== subjectFilter) return false;
      if (!q) return true;
      const kwText = (t.keywords ?? []).join(' ').toLowerCase();
      return (
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        kwText.includes(q)
      );
    });
  }, [topics, search, selectedCategoryId, subjectFilter]);

  const groupedBySubject = useMemo(() => {
    const map = new Map<string, TopicBank[]>();
    for (const t of filteredTopics) {
      const key = t.category || 'General';
      const list = map.get(key) ?? [];
      list.push(t);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredTopics]);

  const selectedTopics = useMemo(
    () =>
      topics.filter((t) => {
        if (!selectedIds[t.id]) return false;
        const stats = computeTopicCombinedStats(t, examHeads);
        return stats.totalCount > 0;
      }),
    [topics, selectedIds, examHeads]
  );

  const managingTopic = useMemo(
    () => topics.find((t) => t.id === managingTopicId) ?? null,
    [topics, managingTopicId]
  );

  const handleCreateTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const kwList = newKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    createTopic(newName.trim(), newSubject, Number(newTarget) || 50, {
      categoryId:
        newCategoryId ||
        (selectedCategoryId !== 'all' && selectedCategoryId !== 'unassigned'
          ? selectedCategoryId
          : undefined),
      studyNotes: newStudyNotes.trim() || undefined,
      keywords: kwList.length > 0 ? kwList : undefined,
    });
    setNewName('');
    setNewTarget('50');
    setNewKeywords('');
    setNewStudyNotes('');
    setShowNewForm(false);
    if (onStatusToast) onStatusToast(`Created syllabus topic "${newName.trim()}".`);
  };

  const handleAutoLinkPyqs = async () => {
    if (topics.length === 0 || examHeads.length === 0) {
      if (onStatusToast) onStatusToast('Create Syllabus Topics and PYQ Categories first.');
      return;
    }
    setAutoLinking(true);
    try {
      const catFilter =
        selectedCategoryId !== 'all' && selectedCategoryId !== 'unassigned'
          ? selectedCategoryId
          : undefined;
      const suggestions = autoMatchPyqsToTopics(examHeads, topics, catFilter);
      let totalLinked = 0;
      for (const s of suggestions) {
        const res = await bulkLinkQuestionsToTopics(s.examHeadId, s.links);
        totalLinked += res.linkedCount;
      }
      if (totalLinked > 0 && onDataChanged) {
        onDataChanged();
      }
      if (onStatusToast) {
        onStatusToast(
          totalLinked > 0
            ? `Auto-linked ${totalLinked} PYQ question${totalLinked === 1 ? '' : 's'} to matching Syllabus Topics!`
            : 'No new PYQ matches found. Add keywords to your topics for better matching.'
        );
      }
    } finally {
      setAutoLinking(false);
    }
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
        background: q.background,
        conceptTags: q.conceptTags,
        subject: topic.category,
        topic: topic.name,
        topicId: topic.id,
        imageDataUrl: q.imageDataUrl,
        table: q.table,
        addedAt: q.addedAt,
      })),
    };
    const filename = downloadShareFile(pkg);
    if (onStatusToast) onStatusToast(`Exported "${topic.name}" to ${filename}.`);
  };

  const handleTopicJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
          background: q.background,
          conceptTags: q.conceptTags,
        }))
      );
      if (onStatusToast) {
        onStatusToast(
          `Added ${res.addedCount} syllabus questions (${res.skippedDuplicates} duplicates skipped).`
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

  const handleSmartSyllabusImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files ? e.target.files[0] : undefined;
    e.target.value = '';
    if (!file) return;

    try {
      const parsed = await parseImportJsonFile(file);
      const incoming =
        parsed.kind === 'full-backup'
          ? parsed.backupData.examHeads.flatMap((h) => h.questions)
          : parsed.packageData.questions;

      const defaultTopicName =
        parsed.kind === 'single' ? parsed.packageData.examHeadName : 'Imported Syllabus Pack';

      const grouped = new Map<string, { subject: string; items: typeof incoming }>();

      for (const q of incoming) {
        const tName = (q.topic && q.topic.trim()) || defaultTopicName;
        const subj = (q.subject && q.subject.trim()) || 'General';
        const bucket = grouped.get(tName) ?? { subject: subj, items: [] };
        bucket.items.push(q);
        grouped.set(tName, bucket);
      }

      let totalAdded = 0;
      let totalSkipped = 0;
      let createdTopics = 0;
      const activeCatId =
        selectedCategoryId !== 'all' && selectedCategoryId !== 'unassigned'
          ? selectedCategoryId
          : undefined;

      for (const [topicName, bucket] of grouped.entries()) {
        const existing = useStudyPlannerStore
          .getState()
          .topics.find((t) => t.name.trim().toLowerCase() === topicName.trim().toLowerCase());
        const target =
          existing ??
          createTopic(topicName, bucket.subject, Math.max(50, bucket.items.length), {
            categoryId: activeCatId,
          });
        if (!existing) createdTopics += 1;

        const res = appendQuestionsToTopic(
          target.id,
          bucket.items.map((q) => ({
            text: q.text,
            options: q.options,
            correctOption: q.correctOption,
            explanation: q.explanation,
            background: q.background,
            conceptTags: q.conceptTags,
          }))
        );
        totalAdded += res.addedCount;
        totalSkipped += res.skippedDuplicates;
      }

      if (onStatusToast) {
        onStatusToast(
          `Smart Import: ${totalAdded} Qs added across ${grouped.size} topic(s) (${createdTopics} new, ${totalSkipped} duplicates skipped).`
        );
      }
    } catch (err) {
      if (onStatusToast) {
        onStatusToast(err instanceof Error ? err.message : 'Invalid .json file.');
      }
    }
  };

  const handleLaunchSingleTopic = (topic: TopicBank, mode: TopicFilterMode = 'all') => {
    const stats = computeTopicCombinedStats(topic, examHeads);
    const qs = buildTopicWiseExam(
      [topic],
      Math.min(stats.totalCount, practiceCount || 25),
      mode,
      true,
      examHeads
    );
    if (qs.length === 0) {
      if (onStatusToast) onStatusToast('No questions match this filter in that topic.');
      return;
    }
    onStartTopicExam(`Syllabus: ${topic.name}`, qs);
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
        ? `Syllabus: ${selectedTopics[0].name}`
        : `Syllabus Mix (${selectedTopics.length} Topics)`;
    onStartTopicExam(label, qs);
  };

  return (
    <div className="space-y-5">
      <input
        ref={topicJsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleTopicJsonImport}
      />
      <input
        ref={smartJsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleSmartSyllabusImport}
      />

      {/* Top Compact Syllabus Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search topics, subjects, keywords..."
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <select
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Categories</option>
              {examHeads.map((h) => (
                <option key={h.id} value={h.id}>
                  Category: {h.name}
                </option>
              ))}
              <option value="unassigned">General (No Category)</option>
            </select>

            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              {SUBJECT_UNITS.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Subjects' : cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={autoLinking || topics.length === 0 || examHeads.length === 0}
              onClick={handleAutoLinkPyqs}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              title="Automatically link untagged PYQs to matching Syllabus Topics using topic names & keywords"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              {autoLinking ? 'Linking...' : 'Auto-Link PYQs'}
            </button>
            <button
              type="button"
              onClick={() => smartJsonInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              title="Import .json and auto-group questions into Syllabus Topics"
            >
              <Upload className="h-3.5 w-3.5" />
              Smart Import .json
            </button>
            <button
              type="button"
              onClick={() => setShowNewForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              New Topic
            </button>
          </div>
        </div>

        {/* Inline New Syllabus Topic Form */}
        {showNewForm && (
          <form
            onSubmit={handleCreateTopic}
            className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs"
          >
            <div className="grid gap-2.5 sm:grid-cols-12">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Topic name (e.g., Vaikom Satyagraha, Fundamental Rights)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 sm:col-span-4 focus:border-indigo-500 focus:outline-none"
              />
              <select
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 sm:col-span-3"
              >
                {SUBJECT_UNITS.filter((c) => c !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                value={newCategoryId}
                onChange={(e) => setNewCategoryId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 sm:col-span-3"
              >
                <option value="">All Categories (Global)</option>
                {examHeads.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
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
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 sm:col-span-2"
              />
            </div>

            <div className="grid gap-2.5 sm:grid-cols-12">
              <input
                type="text"
                value={newKeywords}
                onChange={(e) => setNewKeywords(e.target.value)}
                placeholder="Auto-link keywords (comma separated, e.g., T.K. Madhavan, 1924, Temple Entry)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 sm:col-span-5"
              />
              <input
                type="text"
                value={newStudyNotes}
                onChange={(e) => setNewStudyNotes(e.target.value)}
                placeholder="Optional short background / study note (editable anytime in Notes tab)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 sm:col-span-5"
              />
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 sm:col-span-2"
              >
                Create Topic
              </button>
            </div>
          </form>
        )}

        {/* Multi-Topic Mixed Practice Bar */}
        {selectedTopics.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
            <span className="font-bold text-emerald-900">
              {selectedTopics.length} Topic{selectedTopics.length === 1 ? '' : 's'} Selected (Syllabus + Linked PYQs)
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
                Start Syllabus Exam
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Grouped Subject -> Topic Cards */}
      {groupedBySubject.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <BookMarked className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 text-sm font-bold text-slate-900">
            {topics.length === 0 ? 'No Syllabus Topics Yet' : 'No Matching Syllabus Topics'}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Create syllabus topics under your Categories, add <strong>Study Notes &amp; Keywords</strong>,
            import <code className="rounded bg-slate-100 px-1">.json</code> question banks, and click{' '}
            <strong>Auto-Link PYQs</strong> to connect Previous Year Questions automatically.
          </p>
          {topics.length === 0 && (
            <button
              type="button"
              onClick={() => setShowNewForm(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Create First Syllabus Topic
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedBySubject.map(([subjectName, subjectTopics]) => (
            <div key={subjectName} className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
                  {subjectName}
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                    {subjectTopics.length}
                  </span>
                </h2>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {subjectTopics.map((topic) => {
                  const stats = computeTopicCombinedStats(topic, examHeads);
                  const isChecked = Boolean(selectedIds[topic.id]);
                  const linkedCatName = topic.categoryId
                    ? categoryNameById.get(topic.categoryId)
                    : undefined;
                  const hasNotes = Boolean(
                    (topic.studyNotes && topic.studyNotes.trim()) ||
                      (topic.keyFacts && topic.keyFacts.length > 0)
                  );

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
                              disabled={stats.totalCount === 0}
                              onChange={(e) =>
                                setSelectedIds((prev) => ({
                                  ...prev,
                                  [topic.id]: e.target.checked,
                                }))
                              }
                              title="Select for multi-topic syllabus exam"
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
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                  {linkedCatName && (
                                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                      {linkedCatName}
                                    </span>
                                  )}
                                  {hasNotes && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                      <FileText className="h-2.5 w-2.5" />
                                      Notes
                                    </span>
                                  )}
                                  {stats.linkedPyqCount > 0 && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                      <Link2 className="h-2.5 w-2.5" />
                                      {stats.linkedPyqCount} PYQ
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>

                          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-800">
                            {stats.totalCount} Qs
                          </span>
                        </div>

                        {/* Combined Completeness Bar */}
                        <div className="mt-3">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                            <span>Syllabus Mastery</span>
                            <span className="text-emerald-700">{stats.completenessPct}%</span>
                          </div>
                          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all"
                              style={{ width: `${stats.completenessPct}%` }}
                            />
                          </div>
                          <p className="mt-1 text-[10px] text-slate-500">
                            {stats.syllabusCount} Bank + {stats.linkedPyqCount} PYQ •{' '}
                            {stats.masteredCount} mastered • {stats.wrongCount} wrong
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          disabled={stats.totalCount === 0}
                          onClick={() => handleLaunchSingleTopic(topic, 'all')}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300"
                        >
                          <Shuffle className="h-3.5 w-3.5" />
                          Practice Topic ({Math.min(stats.totalCount, practiceCount)} Qs)
                        </button>

                        <div className="grid grid-cols-4 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setImportTargetTopicId(topic.id);
                              topicJsonInputRef.current?.click();
                            }}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-1.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <Upload className="h-3 w-3" />
                            Import
                          </button>
                          <button
                            type="button"
                            disabled={topic.questions.length === 0}
                            onClick={() => handleExportTopic(topic)}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-1.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            <Download className="h-3 w-3" />
                            Export
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setManagingTopicId(topic.id);
                              setDrawerInitialTab('notes');
                            }}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-200 bg-amber-50/70 px-1.5 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            <FileText className="h-3 w-3" />
                            Notes
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setManagingTopicId(topic.id);
                              setDrawerInitialTab('questions');
                            }}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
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
            </div>
          ))}
        </div>
      )}

      {managingTopic && (
        <SyllabusTopicDrawer
          topic={managingTopic}
          examHeads={examHeads}
          initialTab={drawerInitialTab}
          onClose={() => setManagingTopicId(null)}
          onStatusToast={onStatusToast}
        />
      )}
    </div>
  );
};
