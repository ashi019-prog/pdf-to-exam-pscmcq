import React, { useEffect, useMemo, useState } from 'react';
import { Info, Plus, Search, X } from 'lucide-react';
import { ExamQuestion, OPTION_KEYS, OptionKey } from '../../types/exam';
import { ExamHead } from '../../types/examHead';
import { TopicBank, TopicQuestion } from '../../types/studyPlanner';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import { getLinkedPyqsForTopic } from '../../utils/syllabusLinker';
import { QuestionInfoModal, QuestionInfoTarget } from '../common/QuestionInfoModal';

export type DrawerTabMode = 'questions' | 'notes' | 'pyqs';

interface SyllabusTopicDrawerProps {
  topic: TopicBank;
  examHeads: ExamHead[];
  initialTab: DrawerTabMode;
  onClose: () => void;
  onPracticeRelated?: (title: string, questions: ExamQuestion[]) => void;
  onStatusToast?: (message: string) => void;
}

export const SyllabusTopicDrawer: React.FC<SyllabusTopicDrawerProps> = ({
  topic,
  examHeads,
  initialTab,
  onClose,
  onPracticeRelated,
  onStatusToast,
}) => {
  const updateTopicDetails = useStudyPlannerStore((s) => s.updateTopicDetails);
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

  const handleSaveTopicNotes = (e: React.FormEvent) => {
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
    if (onStatusToast) onStatusToast(`Saved study notes & keywords for "${topic.name}".`);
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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">{topic.name}</h3>
            <p className="text-xs text-slate-500">
              {topic.category} • {topic.questions.length} Syllabus Qs • {linkedPyqs.length} Linked
              PYQs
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
            Study Notes &amp; Keywords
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
          <form
            onSubmit={handleSaveTopicNotes}
            className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
          >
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
                Used by <strong>Auto-Link PYQs</strong> to match untagged PYQ questions to this
                topic.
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
                Topic Background &amp; Syllabus Notes (shown in &apos;i&apos; popup)
              </label>
              <textarea
                rows={6}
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
                Save Notes &amp; Keywords
              </button>
            </div>
          </form>
        )}

        {drawerTab === 'pyqs' && (
          <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
            {linkedPyqs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
                No PYQs linked to this topic yet. Add keywords in{' '}
                <strong>Study Notes &amp; Keywords</strong> and click{' '}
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
