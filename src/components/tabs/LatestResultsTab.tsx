import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  History,
  Info,
  ListChecks,
  MinusCircle,
  RotateCcw,
  Shuffle,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  ExamQuestion,
  ExamResult,
  ExamScorecard,
  OPTION_KEYS,
  QuestionReviewItem,
} from '../../types/exam';
import { ExamHead } from '../../types/examHead';
import {
  buildResultsCsv,
  formatDurationReadable,
  formatTimerMMSS,
  roundScore,
  WRONG_MARK,
} from '../../utils/scoring';
import { QuestionInfoModal, QuestionInfoTarget } from '../common/QuestionInfoModal';

interface LatestResultsTabProps {
  attempts: ExamResult[];
  examHeads: ExamHead[];
  onLaunchMock: (examHeadId?: string) => void;
  onStartTargetedPractice: (
    title: string,
    questions: ExamQuestion[],
    examHeadId?: string
  ) => void;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

type ReviewFilter = 'all' | 'correct' | 'wrong' | 'skipped' | 'overtime';

function convertReviewItemToQuestion(item: QuestionReviewItem, index: number): ExamQuestion {
  return {
    number: index + 1,
    text: item.questionText,
    options: { ...item.options },
    correctOption: item.correctOption,
    explanation: item.explanation,
    background: item.background,
    conceptTags: item.conceptTags,
    categoryId: item.categoryId,
    topicId: item.topicId,
    topicName: item.topicName,
    imageDataUrl: item.imageDataUrl,
    table: item.table,
    paperLabel: item.paperLabel,
    sourceQuestionId: item.sourceQuestionId,
    warnings: [],
  };
}

export const LatestResultsTab: React.FC<LatestResultsTabProps> = ({
  attempts,
  examHeads,
  onLaunchMock,
  onStartTargetedPractice,
  onDeleteAttempt,
  onClearHistory,
}) => {
  const [selectedAttemptId, setSelectedAttemptId] = useState<string>(
    attempts.length > 0 ? attempts[0].id : ''
  );
  const [filter, setFilter] = useState<ReviewFilter>('all');

  // Minimize / Expand controls (section-level)
  const [historyExpanded, setHistoryExpanded] = useState<boolean>(false);
  const [scorecardExpanded, setScorecardExpanded] = useState<boolean>(true);
  const [questionsExpanded, setQuestionsExpanded] = useState<boolean>(true);

  // 'i' Info Popup state
  const [infoTarget, setInfoTarget] = useState<QuestionInfoTarget | null>(null);

  // Delete / Clear confirmation state
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);
  const [clearingAll, setClearingAll] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (attempts.length === 0) {
      setSelectedAttemptId('');
      return;
    }
    if (!attempts.some((a) => a.id === selectedAttemptId)) {
      setSelectedAttemptId(attempts[0].id);
    }
  }, [attempts, selectedAttemptId]);

  const activeAttempt = useMemo(
    () => attempts.find((a) => a.id === selectedAttemptId) ?? attempts[0] ?? null,
    [attempts, selectedAttemptId]
  );

  const reviewItems = activeAttempt && Array.isArray(activeAttempt.items) ? activeAttempt.items : [];

  const filteredItems = useMemo(() => {
    return reviewItems.filter((item) => {
      if (filter === 'correct') return item.outcome === 'correct';
      if (filter === 'wrong') return item.outcome === 'wrong';
      if (filter === 'skipped') return item.outcome === 'skipped';
      if (filter === 'overtime') return item.isOvertime;
      return true;
    });
  }, [reviewItems, filter]);

  if (!activeAttempt) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <Award className="mx-auto h-10 w-10 text-slate-300" />
        <h3 className="mt-3 text-base font-bold text-slate-900">No Exam History Yet</h3>
        <p className="mt-1 text-xs text-slate-500">
          Finish a mock test to view your scorecard, overtime breakdown, and review wrong or skipped
          questions anytime here.
        </p>
        <button
          type="button"
          onClick={() => onLaunchMock(undefined)}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          <Shuffle className="h-4 w-4" />
          Launch Random Mock
        </button>
      </div>
    );
  }

  const totalQs =
    activeAttempt.totalQuestions ??
    activeAttempt.correctCount + activeAttempt.wrongCount + activeAttempt.skippedCount;
  const negativeDeducted =
    activeAttempt.negativeMarksDeducted !== undefined
      ? activeAttempt.negativeMarksDeducted
      : roundScore(activeAttempt.wrongCount * Math.abs(WRONG_MARK));
  const avgSec =
    activeAttempt.averageTimePerQuestionSeconds !== undefined
      ? activeAttempt.averageTimePerQuestionSeconds
      : totalQs > 0
      ? Math.round(activeAttempt.totalTimeUsedSeconds / totalQs)
      : 0;
  const missedItems = reviewItems.filter(
    (item) => item.outcome === 'wrong' || item.outcome === 'skipped'
  );

  const performanceBadge =
    activeAttempt.percentage >= 75
      ? { label: 'Strong Performance', cls: 'bg-emerald-100 text-emerald-800' }
      : activeAttempt.percentage >= 50
      ? { label: 'Good Progress', cls: 'bg-indigo-100 text-indigo-800' }
      : { label: 'Needs Revision', cls: 'bg-amber-100 text-amber-800' };

  const handleSelectAttempt = (attemptId: string, nextFilter: ReviewFilter = 'all') => {
    setSelectedAttemptId(attemptId);
    setFilter(nextFilter);
    setConfirmDeleteId(null);
  };

  const handleDeleteSingle = async (attemptId: string) => {
    setDeletingId(attemptId);
    try {
      await onDeleteAttempt(attemptId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAllHistory = async () => {
    setClearingAll(true);
    try {
      await onClearHistory();
      setConfirmClearAll(false);
      setHistoryExpanded(false);
    } finally {
      setClearingAll(false);
    }
  };

  const handlePracticeMissed = () => {
    if (missedItems.length === 0) return;
    const questions = missedItems.map((item, idx) => convertReviewItemToQuestion(item, idx));
    onStartTargetedPractice(
      `${activeAttempt.examTitle} (Wrong & Skipped Revision)`,
      questions,
      activeAttempt.examHeadId
    );
  };

  const handleRetakeSame = () => {
    if (reviewItems.length === 0) return;
    const questions = reviewItems.map((item, idx) => convertReviewItemToQuestion(item, idx));
    onStartTargetedPractice(activeAttempt.examTitle, questions, activeAttempt.examHeadId);
  };

  const handleExportCsv = () => {
    const scorecard: ExamScorecard = {
      finalScore: activeAttempt.finalScore,
      totalMarks: activeAttempt.totalMarks,
      percentage: activeAttempt.percentage,
      accuracy: activeAttempt.accuracy,
      totalQuestions: totalQs,
      attemptedCount: activeAttempt.correctCount + activeAttempt.wrongCount,
      correctCount: activeAttempt.correctCount,
      wrongCount: activeAttempt.wrongCount,
      skippedCount: activeAttempt.skippedCount,
      negativeMarksDeducted: negativeDeducted,
      overtimeCount: activeAttempt.overtimeCount,
      totalTimeUsedSeconds: activeAttempt.totalTimeUsedSeconds,
      averageTimePerQuestionSeconds: avgSec,
      items: reviewItems,
    };

    const csv = buildResultsCsv(scorecard, activeAttempt.examTitle);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeAttempt.examTitle.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-scorecard.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const filterTabs: Array<{ id: ReviewFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: reviewItems.length },
    { id: 'wrong', label: 'Wrong (-0.33)', count: activeAttempt.wrongCount },
    { id: 'skipped', label: 'Skipped (0)', count: activeAttempt.skippedCount },
    { id: 'correct', label: 'Correct (+1)', count: activeAttempt.correctCount },
    { id: 'overtime', label: 'Overtime (> 01:30)', count: activeAttempt.overtimeCount },
  ];

  return (
    <div className="space-y-5">
      {/* A. Collapsible Exam History Panel with Individual & Full Clear */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <History className="h-4 w-4 text-indigo-600" />
            <span>Exam History ({attempts.length} Attempts)</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeAttempt.id}
              onChange={(e) => handleSelectAttempt(e.target.value, 'all')}
              className="max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none sm:min-w-[240px]"
            >
              {attempts.map((a, idx) => (
                <option key={a.id} value={a.id}>
                  {idx === 0 ? '[Latest] ' : ''}
                  {a.examTitle} — {a.finalScore}/{a.totalMarks} ({a.percentage}%) •{' '}
                  {new Date(a.completedAt).toLocaleDateString()}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setHistoryExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {historyExpanded ? (
                <>
                  Minimize History
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Browse History
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>

            {confirmClearAll ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs">
                <span className="font-semibold text-rose-800">Clear all?</span>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => void handleClearAllHistory()}
                  className="rounded-lg bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:bg-rose-300"
                >
                  {clearingAll ? 'Clearing...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear All
              </button>
            )}
          </div>
        </div>

        {historyExpanded && (
          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
            {attempts.map((a, idx) => {
              const isSelected = a.id === activeAttempt.id;
              const isConfirmingDelete = confirmDeleteId === a.id;

              return (
                <div
                  key={a.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs ${
                    isSelected ? 'bg-indigo-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {idx === 0 && (
                        <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          LATEST
                        </span>
                      )}
                      <span className="truncate font-bold text-slate-900">{a.examTitle}</span>
                      <span className="text-[11px] text-slate-500">
                        {new Date(a.completedAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                      <span className="text-indigo-700">
                        Score: {a.finalScore}/{a.totalMarks} ({a.percentage}%)
                      </span>
                      <span className="text-emerald-700">Correct: {a.correctCount}</span>
                      <span className="text-rose-700">Wrong: {a.wrongCount}</span>
                      <span className="text-slate-500">Skipped: {a.skippedCount}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {a.wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectAttempt(a.id, 'wrong');
                          setQuestionsExpanded(true);
                          setHistoryExpanded(false);
                        }}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Review Wrong ({a.wrongCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectAttempt(a.id, 'all');
                        setHistoryExpanded(false);
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Open
                    </button>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5">
                        <button
                          type="button"
                          disabled={deletingId === a.id}
                          onClick={() => void handleDeleteSingle(a.id)}
                          className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:bg-rose-300"
                        >
                          {deletingId === a.id ? 'Deleting...' : 'Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-600"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(a.id)}
                        title="Delete this exam from history"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* B. Collapsible Scorecard Hero Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 sm:text-xl">
                {activeAttempt.examTitle}
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${performanceBadge.cls}`}
              >
                {performanceBadge.label}
              </span>
              {!scorecardExpanded && (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                  {activeAttempt.finalScore.toFixed(2)} / {activeAttempt.totalMarks} (
                  {activeAttempt.percentage.toFixed(1)}%)
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Completed {new Date(activeAttempt.completedAt).toLocaleString()} • Time Used:{' '}
              <strong className="text-slate-700">
                {formatDurationReadable(activeAttempt.totalTimeUsedSeconds)}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScorecardExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {scorecardExpanded ? (
                <>
                  Minimize Scorecard
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Expand Scorecard
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {scorecardExpanded && (
          <>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-700">
                  Final Net Score
                </p>
                <p className="mt-1 text-2xl font-extrabold text-indigo-950">
                  {activeAttempt.finalScore.toFixed(2)}
                  <span className="text-sm font-semibold text-indigo-600">
                    {' '}
                    / {activeAttempt.totalMarks}
                  </span>
                </p>
                <p className="mt-0.5 text-xs font-semibold text-indigo-700">
                  {activeAttempt.percentage.toFixed(2)}%
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                  Correct (+1)
                </p>
                <p className="mt-1 text-2xl font-extrabold text-emerald-900">
                  {activeAttempt.correctCount}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-emerald-700">
                  +{activeAttempt.correctCount.toFixed(2)} marks
                </p>
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700">
                  Wrong (-0.33)
                </p>
                <p className="mt-1 text-2xl font-extrabold text-rose-900">
                  {activeAttempt.wrongCount}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-rose-700">
                  -{negativeDeducted.toFixed(2)} penalty
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  Skipped (0)
                </p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900">
                  {activeAttempt.skippedCount}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-slate-500">0.00 marks</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  Accuracy &amp; Speed
                </p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900">
                  {activeAttempt.accuracy.toFixed(1)}%
                </p>
                <p className="mt-0.5 text-xs font-semibold text-slate-600">
                  {formatTimerMMSS(avgSec)}/Q •{' '}
                  <span className={activeAttempt.overtimeCount > 0 ? 'text-rose-600' : ''}>
                    {activeAttempt.overtimeCount} OT
                  </span>
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={missedItems.length === 0}
                onClick={handlePracticeMissed}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400"
              >
                <Target className="h-4 w-4" />
                Practice Wrong &amp; Skipped Only ({missedItems.length})
              </button>

              <button
                type="button"
                onClick={() => onLaunchMock(activeAttempt.examHeadId)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                <Shuffle className="h-4 w-4" />
                Launch New Random Mock
              </button>

              <button
                type="button"
                disabled={reviewItems.length === 0}
                onClick={handleRetakeSame}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                Retake Exact Same Test
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" />
                Export Scorecard (CSV)
              </button>
            </div>
          </>
        )}
      </div>

      {/* C. Collapsible Whole Question-by-Question Review Section */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <ListChecks className="h-4 w-4 text-indigo-600" />
            <span>Attempted Questions Review ({reviewItems.length} Questions)</span>
            {!questionsExpanded && activeAttempt.wrongCount > 0 && (
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                {activeAttempt.wrongCount} Wrong
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setQuestionsExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {questionsExpanded ? (
              <>
                Minimize Questions
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Expand Questions
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>

        {questionsExpanded && (
          <div className="space-y-4 border-t border-slate-100 p-5">
            <div className="flex flex-wrap items-center gap-2">
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    filter === tab.id
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            {reviewItems.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Detailed question-by-question breakdown is available for exams completed after this
                update.
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                No questions match this filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredItems.map((item) => {
                  const marksLabel =
                    item.marksAwarded > 0
                      ? '+1.00'
                      : item.marksAwarded < 0
                      ? item.marksAwarded.toFixed(2)
                      : '0.00';

                  return (
                    <div
                      key={item.questionNumber}
                      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-7 min-w-[2.4rem] items-center justify-center rounded-lg bg-slate-900 px-2 text-xs font-bold text-white">
                            Q{item.questionNumber}
                          </span>
                          {item.paperLabel && (
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                              {item.paperLabel}
                            </span>
                          )}
                          {item.topicName && (
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                              {item.topicName}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-xs font-bold">
                          <button
                            type="button"
                            onClick={() =>
                              setInfoTarget({
                                id: item.sourceQuestionId,
                                text: item.questionText,
                                options: item.options,
                                correctOption: item.correctOption,
                                explanation: item.explanation,
                                background: item.background,
                                conceptTags: item.conceptTags,
                                selectedOption: item.confirmedOption ?? item.selectedOption,
                                outcome: item.outcome,
                                topicId: item.topicId,
                                topicName: item.topicName,
                                sourceLabel: item.paperLabel,
                              })
                            }
                            title="View Explanation, Topic Background Notes & Related Questions"
                            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                          >
                            <Info className="h-3.5 w-3.5" />
                            Info
                          </button>

                          {item.outcome === 'correct' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Correct ({marksLabel})
                            </span>
                          )}
                          {item.outcome === 'wrong' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-800">
                              <XCircle className="h-3.5 w-3.5" />
                              Wrong ({marksLabel})
                            </span>
                          )}
                          {item.outcome === 'skipped' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                              <MinusCircle className="h-3.5 w-3.5" />
                              Skipped ({marksLabel})
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="mt-3 whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-900">
                        {item.questionText}
                      </p>

                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {OPTION_KEYS.map((key) => {
                          const isCorrectKey = item.correctOption === key;
                          const isWrongSelection =
                            item.outcome === 'wrong' && item.confirmedOption === key;

                          let boxCls = 'border-slate-200 bg-slate-50 text-slate-700';
                          if (isCorrectKey) {
                            boxCls =
                              'border-emerald-400 bg-emerald-50 font-semibold text-emerald-950 ring-1 ring-emerald-200';
                          } else if (isWrongSelection) {
                            boxCls =
                              'border-rose-400 bg-rose-50 font-semibold text-rose-950 ring-1 ring-rose-200';
                          }

                          return (
                            <div
                              key={key}
                              className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${boxCls}`}
                            >
                              <div>
                                <span className="font-bold">{key})</span> {item.options[key] || '—'}
                              </div>
                              {isCorrectKey && (
                                <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  Answer Key
                                </span>
                              )}
                              {isWrongSelection && (
                                <span className="shrink-0 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  Your Pick
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {item.explanation && item.explanation.trim() && (
                        <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-xs text-indigo-950">
                          <span className="font-bold text-indigo-800">Explanation: </span>
                          <span className="whitespace-pre-wrap">{item.explanation.trim()}</span>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
                        <div className="flex flex-wrap items-center gap-4">
                          <span>
                            Your Answer:{' '}
                            <strong className="text-slate-900">
                              {item.confirmedOption ?? 'Skipped'}
                            </strong>
                          </span>
                          <span>
                            Correct Answer:{' '}
                            <strong className="text-emerald-700">
                              {item.correctOption ?? 'N/A'}
                            </strong>
                          </span>
                          <span>
                            Marks:{' '}
                            <strong
                              className={
                                item.marksAwarded > 0
                                  ? 'text-emerald-700'
                                  : item.marksAwarded < 0
                                  ? 'text-rose-700'
                                  : 'text-slate-700'
                              }
                            >
                              {marksLabel}
                            </strong>
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {formatTimerMMSS(item.timeSpentSeconds)}
                          </span>
                          {item.isOvertime && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                              OVERTIME +{formatTimerMMSS(item.overtimeSeconds)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 'i' Info Popup Modal */}
      <QuestionInfoModal
        question={infoTarget}
        examHeads={examHeads}
        onClose={() => setInfoTarget(null)}
        onPracticeRelated={(title, relatedQs) => onStartTargetedPractice(title, relatedQs)}
      />
    </div>
  );
};
