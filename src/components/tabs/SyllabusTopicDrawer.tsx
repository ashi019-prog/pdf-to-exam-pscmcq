import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileUp,
  Info,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ExamQuestion, OPTION_KEYS, OptionKey } from '../../types/exam';
import { ExamHead } from '../../types/examHead';
import { TopicBank, TopicQuestion } from '../../types/studyPlanner';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import { bulkLinkQuestionsToTopics } from '../../services/examHeadManager';
import { extractRichNoteFromFile } from '../../services/noteExtractorService';
import {
  exportTopicNotesJson,
  importAnySyllabusJsonFile,
} from '../../services/syllabusJsonService';
import {
  GeneratedMcqCandidate,
  generateMcqsFromTopicNotes,
} from '../../utils/noteMcqGenerator';
import { autoMatchPyqsToTopics, getLinkedPyqsForTopic } from '../../utils/syllabusLinker';
import { QuestionInfoModal, QuestionInfoTarget } from '../common/QuestionInfoModal';
import {
  DrawingPadModal,
  RichNotesViewer,
  TableBuilderModal,
} from '../common/RichNotesViewer';

export type DrawerTabMode = 'questions' | 'notes' | 'pyqs';

interface SyllabusTopicDrawerProps {
  topic: TopicBank;
  examHeads: ExamHead[];
  initialTab: DrawerTabMode;
  onClose: () => void;
  onPracticeRelated?: (title: string, questions: ExamQuestion[]) => void;
  onDataChanged?: () => void;
  onStatusToast?: (message: string) => void;
}

export const SyllabusTopicDrawer: React.FC<SyllabusTopicDrawerProps> = ({
  topic,
  examHeads,
  initialTab,
  onClose,
  onPracticeRelated,
  onDataChanged,
  onStatusToast,
}) => {
  const updateTopicDetails = useStudyPlannerStore((s) => s.updateTopicDetails);
  const addNoteBlocksToTopic = useStudyPlannerStore((s) => s.addNoteBlocksToTopic);
  const deleteNoteBlockFromTopic = useStudyPlannerStore((s) => s.deleteNoteBlockFromTopic);
  const clearTopicNotes = useStudyPlannerStore((s) => s.clearTopicNotes);
  const appendQuestionsToTopic = useStudyPlannerStore((s) => s.appendQuestionsToTopic);
  const updateTopicQuestion = useStudyPlannerStore((s) => s.updateTopicQuestion);
  const deleteTopicQuestion = useStudyPlannerStore((s) => s.deleteTopicQuestion);

  const [drawerTab, setDrawerTab] = useState<DrawerTabMode>(initialTab);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [infoTarget, setInfoTarget] = useState<QuestionInfoTarget | null>(null);

  // Manual question form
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
  const [manualBg, setManualBg] = useState('');
  const [manualTags, setManualTags] = useState('');

  // Notes & Keywords drafts
  const [notesDraft, setNotesDraft] = useState(topic.studyNotes ?? '');
  const [factsDraft, setFactsDraft] = useState((topic.keyFacts ?? []).join('\n'));
  const [keywordsDraft, setKeywordsDraft] = useState((topic.keywords ?? []).join(', '));
  const [catLinkDraft, setCatLinkDraft] = useState(topic.categoryId ?? '');
  const [confirmClearNotes, setConfirmClearNotes] = useState(false);

  // Rich Notes Modals & Upload state
  const noteFileInputRef = useRef<HTMLInputElement | null>(null);
  const notesJsonInputRef = useRef<HTMLInputElement | null>(null);
  const [extractingNote, setExtractingNote] = useState(false);
  const [extractProgress, setExtractProgress] = useState('');
  const [showDrawingPad, setShowDrawingPad] = useState(false);
  const [showTableBuilder, setShowTableBuilder] = useState(false);

  // Inbuilt MCQ Generator state
  const [generatedMcqs, setGeneratedMcqs] = useState<GeneratedMcqCandidate[]>([]);
  const [selectedGenIds, setSelectedGenIds] = useState<Record<string, boolean>>({});
  const [showGenPanel, setShowGenPanel] = useState(false);

  // Inline edit state
  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    text: string;
    options: Record<OptionKey, string>;
    correctOption: OptionKey;
    explanation: string;
    background: string;
    conceptTagsText: string;
  } | null>(null);

  useEffect(() => {
    setDrawerTab(initialTab);
    setNotesDraft(topic.studyNotes ?? '');
    setFactsDraft((topic.keyFacts ?? []).join('\n'));
    setKeywordsDraft((topic.keywords ?? []).join(', '));
    setCatLinkDraft(topic.categoryId ?? '');
  }, [topic.id, initialTab, topic.studyNotes, topic.keyFacts, topic.keywords, topic.categoryId]);

  const linkedPyqs = useMemo(
    () => getLinkedPyqsForTopic(topic.id, examHeads),
    [topic.id, examHeads]
  );

  const drawerQuestions = useMemo(() => {
    const q = drawerSearch.trim().toLowerCase();
    if (!q) return topic.questions;
    return topic.questions.filter((item) => item.text.toLowerCase().includes(q));
  }, [topic.questions, drawerSearch]);

  const runAutoLinkAfterNoteUpdate = async () => {
    if (examHeads.length === 0) return 0;
    const latestTopics = useStudyPlannerStore.getState().topics;
    const suggestions = autoMatchPyqsToTopics(examHeads, latestTopics, topic.categoryId);
    let totalLinked = 0;
    for (const s of suggestions) {
      const res = await bulkLinkQuestionsToTopics(s.examHeadId, s.links);
      totalLinked += res.linkedCount;
    }
    if (totalLinked > 0 && onDataChanged) {
      onDataChanged();
    }
    return totalLinked;
  };

  const handleSaveTopicNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyFacts = factsDraft
      .split('\n')
      .map((line) => line.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);
    const keywords = keywordsDraft
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    updateTopicDetails(topic.id, {
      categoryId: catLinkDraft || undefined,
      studyNotes: notesDraft.trim() || undefined,
      keyFacts: keyFacts.length > 0 ? keyFacts : undefined,
      keywords: keywords.length > 0 ? keywords : undefined,
    });

    const newlyLinked = await runAutoLinkAfterNoteUpdate();
    if (onStatusToast) {
      onStatusToast(
        newlyLinked > 0
          ? `Saved notes & auto-linked ${newlyLinked} matching PYQ${newlyLinked === 1 ? '' : 's'}!`
          : `Saved study notes & keywords for "${topic.name}".`
      );
    }
  };

  const handleUploadRichNoteFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files ? e.target.files[0] : undefined;
    e.target.value = '';
    if (!file) return;

    setExtractingNote(true);
    setExtractProgress('Reading note file...');
    try {
      const extracted = await extractRichNoteFromFile(file, (msg) => setExtractProgress(msg));

      if (extracted.blocks.length > 0) {
        addNoteBlocksToTopic(topic.id, extracted.blocks);
      }

      const mergedKeywords = Array.from(
        new Set([...(topic.keywords ?? []), ...extracted.suggestedKeywords])
      );
      const mergedKeyFacts = Array.from(
        new Set([...(topic.keyFacts ?? []), ...extracted.suggestedKeyFacts])
      );

      updateTopicDetails(topic.id, {
        keywords: mergedKeywords.length > 0 ? mergedKeywords : topic.keywords,
        keyFacts: mergedKeyFacts.length > 0 ? mergedKeyFacts : topic.keyFacts,
      });

      setExtractProgress('Linking note details with PYQ questions...');
      const newlyLinked = await runAutoLinkAfterNoteUpdate();

      if (onStatusToast) {
        onStatusToast(
          newlyLinked > 0
            ? `${extracted.summary} Auto-linked ${newlyLinked} existing PYQ${newlyLinked === 1 ? '' : 's'}!`
            : extracted.summary
        );
      }
    } catch (err) {
      if (onStatusToast) {
        onStatusToast(err instanceof Error ? err.message : 'Failed to extract note file.');
      }
    } finally {
      setExtractingNote(false);
      setExtractProgress('');
    }
  };

  const handleImportNotesJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files ? e.target.files[0] : undefined;
    e.target.value = '';
    if (!file) return;
    try {
      const summary = await importAnySyllabusJsonFile(file, {
        activeCategoryId: topic.categoryId,
        activeSubjectName: topic.category,
        activeTopicId: topic.id,
      });
      const newlyLinked = await runAutoLinkAfterNoteUpdate();
      if (onStatusToast) {
        onStatusToast(
          newlyLinked > 0
            ? `${summary.message} Auto-linked ${newlyLinked} PYQs!`
            : summary.message
        );
      }
    } catch (err) {
      if (onStatusToast) {
        onStatusToast(err instanceof Error ? err.message : 'Failed to import notes .json.');
      }
    }
  };

  const handleGenerateMcqs = () => {
    const latestTopic =
      useStudyPlannerStore.getState().topics.find((t) => t.id === topic.id) ?? topic;
    const latestAll = useStudyPlannerStore.getState().topics;
    const candidates = generateMcqsFromTopicNotes(latestTopic, latestAll, 15);
    setGeneratedMcqs(candidates);
    const nextSel: Record<string, boolean> = {};
    for (const c of candidates) nextSel[c.id] = true;
    setSelectedGenIds(nextSel);
    setShowGenPanel(true);

    if (candidates.length === 0 && onStatusToast) {
      onStatusToast(
        'Not enough structured facts in notes yet. Add Study Notes, Key Facts, a Table, or upload a PDF/Word/Photo note first.'
      );
    }
  };

  const handleSaveGeneratedMcqs = () => {
    const chosen = generatedMcqs.filter((c) => selectedGenIds[c.id]);
    if (chosen.length === 0) return;

    const res = appendQuestionsToTopic(
      topic.id,
      chosen.map((c) => ({
        text: c.text,
        options: c.options,
        correctOption: c.correctOption,
        explanation: c.explanation,
        conceptTags: c.conceptTags,
      }))
    );

    setShowGenPanel(false);
    setGeneratedMcqs([]);
    setDrawerTab('questions');
    if (onStatusToast) {
      onStatusToast(
        `Saved ${res.addedCount} generated MCQ${res.addedCount === 1 ? '' : 's'} to "${topic.name}" (ready for Daily/Weekly/Monthly Planner mocks!).`
      );
    }
  };

  const handleAddManualQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    if (OPTION_KEYS.some((k) => !manualOpts[k].trim())) return;
    const tags = manualTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    appendQuestionsToTopic(topic.id, [
      {
        text: manualText.trim(),
        options: { ...manualOpts },
        correctOption: manualCorrect,
        explanation: manualExp.trim() || undefined,
        background: manualBg.trim() || undefined,
        conceptTags: tags.length > 0 ? tags : undefined,
      },
    ]);
    setManualText('');
    setManualOpts({ A: '', B: '', C: '', D: '' });
    setManualExp('');
    setManualBg('');
    setManualTags('');
    setAddingManual(false);
  };

  const startEditQuestion = (q: TopicQuestion) => {
    setEditingQId(q.id);
    setEditDraft({
      text: q.text,
      options: { ...q.options },
      correctOption: q.correctOption,
      explanation: q.explanation ?? '',
      background: q.background ?? '',
      conceptTagsText: (q.conceptTags ?? []).join(', '),
    });
  };

  const saveEditQuestion = (qId: string) => {
    if (!editDraft || !editDraft.text.trim()) return;
    const tags = editDraft.conceptTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    updateTopicQuestion(topic.id, qId, {
      text: editDraft.text.trim(),
      options: editDraft.options,
      correctOption: editDraft.correctOption,
      explanation: editDraft.explanation.trim() || undefined,
      background: editDraft.background.trim() || undefined,
      conceptTags: tags.length > 0 ? tags : undefined,
    });
    setEditingQId(null);
    setEditDraft(null);
  };

  const selectedGenCount = generatedMcqs.filter((c) => selectedGenIds[c.id]).length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
      <input
        ref={noteFileInputRef}
        type="file"
        accept=".html,.htm,.pdf,.docx,.png,.jpg,.jpeg,.webp,.txt,.md,text/html,image/*,application/pdf"
        className="hidden"
        onChange={handleUploadRichNoteFile}
      />
      <input
        ref={notesJsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportNotesJson}
      />

      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">{topic.name}</h3>
            <p className="text-xs text-slate-500">
              {topic.category} • {topic.questions.length} Syllabus Qs • {linkedPyqs.length} Linked
              PYQs • {(topic.noteBlocks ?? []).length} Rich Note Blocks
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Sub-Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-5 pt-2 text-xs font-bold">
          <button
            type="button"
            onClick={() => setDrawerTab('questions')}
            className={`border-b-2 px-3 py-2 transition ${
              drawerTab === 'questions'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Syllabus MCQs ({topic.questions.length})
          </button>
          <button
            type="button"
            onClick={() => setDrawerTab('notes')}
            className={`border-b-2 px-3 py-2 transition ${
              drawerTab === 'notes'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Rich Notes &amp; MCQ Builder
          </button>
          <button
            type="button"
            onClick={() => setDrawerTab('pyqs')}
            className={`border-b-2 px-3 py-2 transition ${
              drawerTab === 'pyqs'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Linked PYQs ({linkedPyqs.length})
          </button>
        </div>

        {drawerTab === 'notes' && (
          <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
            {/* Rich Media & File Upload Action Bar */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-indigo-950">
                  Add Rich Notes (HTML, PDF, Word, Photo, Table, Sketch, .json)
                </span>
                <button
                  type="button"
                  onClick={handleGenerateMcqs}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate MCQs from Notes
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={extractingNote}
                  onClick={() => noteFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  {extractingNote ? extractProgress || 'Extracting...' : 'Upload HTML / PDF / Word / Photo'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowTableBuilder(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Add Table
                </button>
                <button
                  type="button"
                  onClick={() => setShowDrawingPad(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-purple-300 bg-purple-50 px-2.5 py-1.5 font-semibold text-purple-900 hover:bg-purple-100"
                >
                  <PenTool className="h-3.5 w-3.5" />
                  Draw Sketch
                </button>
                <button
                  type="button"
                  onClick={() => notesJsonInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import Notes .json
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fname = exportTopicNotesJson(topic);
                    if (onStatusToast) onStatusToast(`Exported notes: ${fname}`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Notes .json
                </button>

                {confirmClearNotes ? (
                  <div className="flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1">
                    <span className="font-bold text-rose-800">Clear all notes?</span>
                    <button
                      type="button"
                      onClick={() => {
                        clearTopicNotes(topic.id);
                        setNotesDraft('');
                        setFactsDraft('');
                        setConfirmClearNotes(false);
                        if (onStatusToast) onStatusToast(`Cleared all notes for "${topic.name}".`);
                      }}
                      className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearNotes(false)}
                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearNotes(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Notes
                  </button>
                )}
              </div>
            </div>

            {/* Inbuilt MCQ Generator Preview & Save Panel */}
            {showGenPanel && (
              <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50/50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-extrabold text-emerald-950">
                      Generated MCQs from Notes ({generatedMcqs.length} created)
                    </h4>
                    <p className="text-[11px] text-emerald-800">
                      Review &amp; save to store inside &quot;{topic.name}&quot; (automatically used
                      in Daily, Weekly &amp; Monthly Planner exams).
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedGenCount === 0}
                      onClick={handleSaveGeneratedMcqs}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save {selectedGenCount} to Topic QB
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGenPanel(false)}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold text-slate-600"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {generatedMcqs.length === 0 ? (
                  <p className="rounded-lg bg-white p-3 text-slate-600">
                    No new MCQs could be generated from current notes. Try adding structured facts
                    with years, Constitutional Articles, Key : Value lines, or a 4+ row Table.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                    {generatedMcqs.map((cand, idx) => (
                      <div
                        key={cand.id}
                        className="rounded-xl border border-emerald-200 bg-white p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <label className="flex items-start gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedGenIds[cand.id])}
                              onChange={(e) =>
                                setSelectedGenIds((prev) => ({
                                  ...prev,
                                  [cand.id]: e.target.checked,
                                }))
                              }
                              className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                            />
                            <span className="whitespace-pre-wrap font-bold text-slate-900">
                              Q{idx + 1}. {cand.text}
                            </span>
                          </label>
                          <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                            {cand.sourceKind}
                          </span>
                        </div>
                        <div className="grid gap-1 sm:grid-cols-2 pl-5 text-[11px]">
                          {OPTION_KEYS.map((k) => (
                            <div
                              key={k}
                              className={`rounded border px-2 py-0.5 ${
                                cand.correctOption === k
                                  ? 'border-emerald-300 bg-emerald-50 font-bold text-emerald-900'
                                  : 'border-slate-100 bg-slate-50 text-slate-700'
                              }`}
                            >
                              <strong>{k})</strong> {cand.options[k]}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Uploaded Rich Note Blocks (Pictures, Tables, Drawings, Extracted PDF/Word Text) */}
            {topic.noteBlocks && topic.noteBlocks.length > 0 && (
              <div className="space-y-2">
                <p className="font-bold text-slate-800">
                  Attached Pictures, Tables, Drawings &amp; Documents ({topic.noteBlocks.length})
                </p>
                <RichNotesViewer
                  blocks={topic.noteBlocks}
                  onDeleteBlock={(blockId) => deleteNoteBlockFromTopic(topic.id, blockId)}
                />
              </div>
            )}

            {/* Text Study Notes, Key Facts & Keywords Form */}
            <form onSubmit={handleSaveTopicNotes} className="space-y-3.5 border-t border-slate-200 pt-3.5">
              <div>
                <label className="block font-bold text-slate-800">Linked Category</label>
                <select
                  value={catLinkDraft}
                  onChange={(e) => setCatLinkDraft(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  <option value="">All Categories (Global Syllabus Topic)</option>
                  {examHeads.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-800">
                  Auto-Link Keywords (comma-separated)
                </label>
                <p className="text-[11px] text-slate-500">
                  Auto-updated when you upload Photo/PDF/Word notes; links existing &amp; future PYQs.
                </p>
                <input
                  type="text"
                  value={keywordsDraft}
                  onChange={(e) => setKeywordsDraft(e.target.value)}
                  placeholder="e.g., Vaikom Satyagraha, T.K. Madhavan, 1924, Temple Entry"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800">
                  Topic Background &amp; Syllabus Notes (shown in Side Preview &amp; &apos;i&apos; popup)
                </label>
                <textarea
                  rows={5}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Write detailed background, historical context, constitutional articles, or formulas for this topic..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs leading-relaxed"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800">
                  Quick Key Facts (one bullet per line)
                </label>
                <textarea
                  rows={4}
                  value={factsDraft}
                  onChange={(e) => setFactsDraft(e.target.value)}
                  placeholder={
                    'Started on March 30, 1924\nLed by T.K. Madhavan, K. Kelappan, K.P. Kesava Menon\nEnded on November 23, 1925'
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs leading-relaxed"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Save Notes &amp; Auto-Link PYQs
                </button>
              </div>
            </form>
          </div>
        )}

        {drawerTab === 'pyqs' && (
          <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
            {linkedPyqs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
                No PYQs linked to this topic yet. Upload notes or add keywords in{' '}
                <strong>Rich Notes &amp; MCQ Builder</strong> and click{' '}
                <strong>Auto-Link PYQs</strong>.
              </div>
            ) : (
              linkedPyqs.map((item, idx) => (
                <div
                  key={item.question.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                      PYQ • {item.examHeadName} #{idx + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setInfoTarget({
                            id: item.question.id,
                            text: item.question.text,
                            options: item.question.options,
                            correctOption: item.question.correctOption,
                            explanation: item.question.explanation,
                            background: item.question.background,
                            conceptTags: item.question.conceptTags,
                            topicId: topic.id,
                            topicName: topic.name,
                            sourceLabel: `PYQ • ${item.examHeadName}`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                      >
                        <Info className="h-3 w-3" />
                        Info
                      </button>
                      <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        Key: {item.question.correctOption}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap font-medium text-slate-900">
                    {item.question.text}
                  </p>
                  <div className="mt-2 grid gap-1 text-[11px] sm:grid-cols-2">
                    {OPTION_KEYS.map((k) => (
                      <div
                        key={k}
                        className={`rounded border px-2 py-1 ${
                          item.question.correctOption === k
                            ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <strong>{k})</strong> {item.question.options[k]}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {drawerTab === 'questions' && (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
              <div className="relative flex-1 min-w-[160px]">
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
                onClick={() => {
                  setDrawerTab('notes');
                  handleGenerateMcqs();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generate from Notes
              </button>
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
                  <p className="font-bold text-indigo-900">New Syllabus Question</p>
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
                  <div className="flex flex-wrap items-center gap-2">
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
                      placeholder="Answer explanation..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={manualBg}
                    onChange={(e) => setManualBg(e.target.value)}
                    placeholder="Optional detailed background context (shown in 'i' popup)..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={manualTags}
                    onChange={(e) => setManualTags(e.target.value)}
                    placeholder="Concept tags (comma separated, e.g., vaikom, travancore)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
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
                  No questions yet. Click <strong>Generate from Notes</strong>,{' '}
                  <strong>Import</strong>, or <strong>Add Question</strong>.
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
                          <button
                            type="button"
                            onClick={() =>
                              setInfoTarget({
                                id: q.id,
                                text: q.text,
                                options: q.options,
                                correctOption: q.correctOption,
                                explanation: q.explanation,
                                background: q.background,
                                conceptTags: q.conceptTags,
                                topicId: topic.id,
                                topicName: topic.name,
                                sourceLabel: `Syllabus • ${topic.name}`,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                          >
                            <Info className="h-3 w-3" />
                            Info
                          </button>
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => saveEditQuestion(q.id)}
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
                            onClick={() => deleteTopicQuestion(topic.id, q.id)}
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
                          <textarea
                            rows={2}
                            value={editDraft.background}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, background: e.target.value })
                            }
                            placeholder="Background details..."
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <input
                            type="text"
                            value={editDraft.conceptTagsText}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, conceptTagsText: e.target.value })
                            }
                            placeholder="Concept tags (comma separated)..."
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                          />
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
                          {(q.explanation || q.background) && (
                            <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                              <strong>Note:</strong> {q.explanation || q.background}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* Drawing Pad Modal */}
      {showDrawingPad && (
        <DrawingPadModal
          onClose={() => setShowDrawingPad(false)}
          onSave={(title, imageDataUrl) => {
            addNoteBlocksToTopic(topic.id, [
              {
                type: 'drawing',
                title,
                imageDataUrl,
              },
            ]);
            setShowDrawingPad(false);
            if (onStatusToast) onStatusToast(`Saved drawing "${title}" to notes.`);
          }}
        />
      )}

      {/* Table Builder Modal */}
      {showTableBuilder && (
        <TableBuilderModal
          onClose={() => setShowTableBuilder(false)}
          onSave={(title, headers, rows) => {
            addNoteBlocksToTopic(topic.id, [
              {
                type: 'table',
                title,
                headers,
                rows,
              },
            ]);
            setShowTableBuilder(false);
            if (onStatusToast) onStatusToast(`Saved table "${title}" to notes.`);
          }}
        />
      )}

      {/* 'i' Info Popup Modal */}
      <QuestionInfoModal
        question={infoTarget}
        examHeads={examHeads}
        onClose={() => setInfoTarget(null)}
        onPracticeRelated={
          onPracticeRelated
            ? (title, qs) => {
                onClose();
                onPracticeRelated(title, qs);
              }
            : undefined
        }
      />
    </div>
  );
};
