import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Info,
  Link2,
  Shuffle,
  Tag,
  X,
} from 'lucide-react';
import { ExamQuestion, OPTION_KEYS, OptionKey, ReviewOutcome } from '../../types/exam';
import { ExamHead } from '../../types/examHead';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import { findRelatedQuestions, relatedToExamQuestions } from '../../utils/syllabusLinker';

export interface QuestionInfoTarget {
  id?: string;
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey | null;
  selectedOption?: OptionKey | null;
  outcome?: ReviewOutcome;
  explanation?: string;
  background?: string;
  conceptTags?: string[];
  topicId?: string;
  topicName?: string;
  sourceLabel?: string;
}

interface QuestionInfoModalProps {
  question: QuestionInfoTarget | null;
  examHeads: ExamHead[];
  onClose: () => void;
  onPracticeRelated?: (title: string, questions: ExamQuestion[]) => void;
}

export const QuestionInfoModal: React.FC<QuestionInfoModalProps> = ({
  question,
  examHeads,
  onClose,
  onPracticeRelated,
}) => {
  const topics = useStudyPlannerStore((s) => s.topics);
  const [expandedRelatedId, setExpandedRelatedId] = useState<string | null>(null);

  const linkedTopic = useMemo(() => {
    if (!question) return null;
    if (question.topicId) {
      const byId = topics.find((t) => t.id === question.topicId);
      if (byId) return byId;
    }
    if (question.topicName) {
      const lower = question.topicName.trim().toLowerCase();
      return topics.find((t) => t.name.trim().toLowerCase() === lower) ?? null;
    }
    return null;
  }, [question, topics]);

  const linkedCategoryName = useMemo(() => {
    if (!linkedTopic || !linkedTopic.categoryId) return null;
    const found = examHeads.find((h) => h.id === linkedTopic.categoryId);
    return found ? found.name : null;
  }, [linkedTopic, examHeads]);

  const autoNotes = useMemo(() => {
    if (!linkedTopic || (linkedTopic.studyNotes && linkedTopic.studyNotes.trim())) return [];
    const list: string[] = [];
    for (const q of linkedTopic.questions) {
      const txt = (q.explanation || q.background || '').trim();
      if (txt && !list.includes(txt)) {
        list.push(txt);
        if (list.length >= 4) break;
      }
    }
    return list;
  }, [linkedTopic]);

  const relatedQuestions = useMemo(() => {
    if (!question) return [];
    return findRelatedQuestions(
      {
        id: question.id,
        text: question.text,
        topicId: linkedTopic ? linkedTopic.id : question.topicId,
        conceptTags: question.conceptTags,
      },
      examHeads,
      topics,
      15
    );
  }, [question, linkedTopic, examHeads, topics]);

  if (!question) return null;

  const correctText =
    question.correctOption && question.options[question.correctOption]
      ? `${question.correctOption}) ${question.options[question.correctOption]}`
      : question.correctOption ?? 'Not specified';

  const pickedText =
    question.selectedOption && question.options[question.selectedOption]
      ? `${question.selectedOption}) ${question.options[question.selectedOption]}`
      : question.selectedOption ?? null;

  const hasTopicNotes = Boolean(
    (question.background && question.background.trim()) ||
      (linkedTopic && linkedTopic.studyNotes && linkedTopic.studyNotes.trim()) ||
      (linkedTopic && linkedTopic.keyFacts && linkedTopic.keyFacts.length > 0) ||
      autoNotes.length > 0
  );

  const breadcrumbParts = [
    linkedCategoryName,
    linkedTopic ? linkedTopic.category : null,
    linkedTopic ? linkedTopic.name : question.topicName ?? null,
  ].filter((x): x is string => Boolean(x));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-5">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-indigo-50/60 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                <Info className="h-3 w-3" />
                Answer Key &amp; Syllabus Hint
              </span>
              {breadcrumbParts.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                  <BookOpen className="h-3 w-3" />
                  {breadcrumbParts.join(' → ')}
                </span>
              )}
            </div>
            <p className="mt-2 line-clamp-2 text-xs font-semibold text-slate-900">
              {question.text}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* 0. Wrong-Answer Comparison Banner (when opened from Results / Revision) */}
          {question.outcome === 'wrong' && pickedText && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 font-extrabold text-rose-900">
                <AlertCircle className="h-4 w-4 text-rose-600" />
                <span>Why Your Pick Was Incorrect</span>
              </div>
              <p className="text-[11px] text-rose-950">
                You chose <strong>{pickedText}</strong>, whereas the official answer is{' '}
                <strong className="text-emerald-800">{correctText}</strong>. Check the explanation
                and linked Syllabus Notes below before your next revision.
              </p>
            </div>
          )}

          {/* 1. Correct Answer & Explanation */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>Correct Answer: {correctText}</span>
            </div>
            {question.explanation && question.explanation.trim() ? (
              <p className="mt-2 whitespace-pre-wrap leading-relaxed text-emerald-950">
                {question.explanation.trim()}
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-emerald-800/80">
                No direct question explanation saved yet — see the linked Syllabus Topic Notes
                below for context.
              </p>
            )}
          </div>

          {/* 2. Topic Background & Syllabus Study Notes */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                <FileText className="h-4 w-4 text-indigo-600" />
                <span>
                  Syllabus Context &amp; Study Notes
                  {linkedTopic ? ` — ${linkedTopic.name}` : ''}
                </span>
              </h4>
              {linkedTopic && (
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                  {linkedTopic.category}
                </span>
              )}
            </div>

            {!hasTopicNotes ? (
              <p className="text-[11px] text-slate-500">
                No syllabus background notes attached yet. Add notes in{' '}
                <strong>Syllabus QB → Edit Notes &amp; Keywords</strong> to see instant study
                hints here whenever you miss a question.
              </p>
            ) : (
              <>
                {question.background && question.background.trim() && (
                  <div className="rounded-lg border border-indigo-100 bg-white p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                      Question Background
                    </p>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-800">
                      {question.background.trim()}
                    </p>
                  </div>
                )}

                {linkedTopic && linkedTopic.studyNotes && linkedTopic.studyNotes.trim() && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      Topic Study Notes
                    </p>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-800">
                      {linkedTopic.studyNotes.trim()}
                    </p>
                  </div>
                )}

                {autoNotes.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                      Topic Highlights (From Linked Bank)
                    </p>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-800">
                      {autoNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {linkedTopic && linkedTopic.keyFacts && linkedTopic.keyFacts.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">
                      Quick Key Facts
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-800">
                      {linkedTopic.keyFacts.map((fact, idx) => (
                        <li key={idx}>{fact}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}

            {question.conceptTags && question.conceptTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <Tag className="h-3 w-3 text-slate-400" />
                {question.conceptTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 3. Related Questions across PYQ & Syllabus Bank */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                <Link2 className="h-4 w-4 text-amber-600" />
                <span>Related Questions ({relatedQuestions.length})</span>
              </h4>

              {relatedQuestions.length > 0 && onPracticeRelated && (
                <button
                  type="button"
                  onClick={() => {
                    const drillQs = relatedToExamQuestions(relatedQuestions);
                    const label = linkedTopic
                      ? `Related Drill: ${linkedTopic.name}`
                      : 'Related Questions Drill';
                    onClose();
                    onPracticeRelated(label, drillQs);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  <Shuffle className="h-3 w-3" />
                  Practice All {relatedQuestions.length} Related
                </button>
              )}
            </div>

            {relatedQuestions.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                No other questions linked to this topic or concept tags yet. Run{' '}
                <strong>Auto-Link PYQs</strong> in Syllabus QB to connect related PYQs.
              </p>
            ) : (
              <div className="space-y-2">
                {relatedQuestions.map((rel, idx) => {
                  const isOpen = expandedRelatedId === rel.id;
                  return (
                    <div
                      key={rel.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedRelatedId(isOpen ? null : rel.id)}
                        className="flex w-full items-start justify-between gap-2 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              rel.sourceType === 'pyq'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {rel.sourceLabel}
                          </span>
                          <p className="mt-1 font-medium text-slate-900">
                            {idx + 1}. {rel.text}
                          </p>
                        </div>
                        <span className="shrink-0 text-slate-400">
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="mt-2.5 space-y-1.5 border-t border-slate-200 pt-2">
                          <div className="grid gap-1 text-[11px] sm:grid-cols-2">
                            {OPTION_KEYS.map((k) => (
                              <div
                                key={k}
                                className={`rounded border px-2 py-1 ${
                                  rel.correctOption === k
                                    ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                                    : 'border-slate-200 bg-white text-slate-700'
                                }`}
                              >
                                <strong>{k})</strong> {rel.options[k]}
                              </div>
                            ))}
                          </div>
                          {rel.explanation && (
                            <p className="text-[11px] text-slate-600">
                              <strong>Explanation:</strong> {rel.explanation}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
