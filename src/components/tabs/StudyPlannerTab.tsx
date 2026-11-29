import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Flame,
  Plus,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Target,
  Trash2,
} from 'lucide-react';
import { ExamQuestion } from '../../types/exam';
import { ExamHead } from '../../types/examHead';
import { PlannerScope, WeekdayKey } from '../../types/studyPlanner';
import { useStudyPlannerStore } from '../../store/useStudyPlannerStore';
import {
  buildMixedMockExam,
  buildTopicWiseExam,
  buildWeeklyRevisionExam,
} from '../../utils/mixedExamGenerator';

interface StudyPlannerTabProps {
  examHeads: ExamHead[];
  onStartExam: (title: string, questions: ExamQuestion[]) => void;
  onStatusToast?: (message: string) => void;
}

const WEEKDAYS: WeekdayKey[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentMonthKey(): string {
  return getTodayKey().slice(0, 7);
}

function getCurrentWeekday(): WeekdayKey {
  const jsDay = new Date().getDay(); // 0=Sun..6=Sat
  const map: WeekdayKey[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return map[jsDay];
}

function computeCountdown(examDateStr: string, nowMs: number): {
  days: number;
  hours: number;
  minutes: number;
  isPast: boolean;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
} {
  const target = new Date(`${examDateStr}T09:00:00`).getTime();
  if (Number.isNaN(target)) {
    return { days: 0, hours: 0, minutes: 0, isPast: true, tone: 'slate' };
  }
  const diff = target - nowMs;
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, isPast: true, tone: 'slate' };
  }
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const tone = days <= 7 ? 'rose' : days <= 30 ? 'amber' : 'emerald';
  return { days, hours, minutes, isPast: false, tone };
}

export const StudyPlannerTab: React.FC<StudyPlannerTabProps> = ({
  examHeads,
  onStartExam,
  onStatusToast,
}) => {
  const topics = useStudyPlannerStore((s) => s.topics);
  const countdowns = useStudyPlannerStore((s) => s.countdowns);
  const plannerTasks = useStudyPlannerStore((s) => s.plannerTasks);
  const addCountdown = useStudyPlannerStore((s) => s.addCountdown);
  const deleteCountdown = useStudyPlannerStore((s) => s.deleteCountdown);
  const addPlannerTask = useStudyPlannerStore((s) => s.addPlannerTask);
  const togglePlannerTask = useStudyPlannerStore((s) => s.togglePlannerTask);
  const deletePlannerTask = useStudyPlannerStore((s) => s.deletePlannerTask);
  const clearCompletedTasks = useStudyPlannerStore((s) => s.clearCompletedTasks);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [countdownsExpanded, setCountdownsExpanded] = useState(true);
  const [showAddCountdown, setShowAddCountdown] = useState(false);
  const [cdName, setCdName] = useState('');
  const [cdDate, setCdDate] = useState('');
  const [cdTarget, setCdTarget] = useState('');

  // Mixed Exam Generator Config
  const [showMixConfig, setShowMixConfig] = useState(false);
  const [dailyCount, setDailyCount] = useState(25);
  const [weeklyCount, setWeeklyCount] = useState(100);
  const [revisionCount, setRevisionCount] = useState(50);
  const [pyqPercent, setPyqPercent] = useState(60); // 60% PYQs + 40% Topic-Wise

  // Planner Tabs (Daily / Weekly / Monthly)
  const [plannerScope, setPlannerScope] = useState<PlannerScope>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayKey());
  const [selectedWeekday, setSelectedWeekday] = useState<WeekdayKey>(getCurrentWeekday());
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTopicId, setTaskTopicId] = useState('');

  // Topic Completeness collapsible
  const [completenessExpanded, setCompletenessExpanded] = useState(true);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);

  const totalPyqCount = useMemo(
    () => examHeads.reduce((sum, h) => sum + h.questions.length, 0),
    [examHeads]
  );

  const totalTopicQCount = useMemo(
    () => topics.reduce((sum, t) => sum + t.questions.length, 0),
    [topics]
  );

  const totalCombinedPool = totalPyqCount + totalTopicQCount;

  const weakQuestionCount = useMemo(() => {
    let count = 0;
    for (const h of examHeads) {
      for (const q of h.questions) {
        if (q.stats && (q.stats.lastResult === 'wrong' || q.stats.lastResult === 'skipped')) {
          count += 1;
        }
      }
    }
    for (const t of topics) {
      for (const q of t.questions) {
        if (q.stats && (q.stats.lastResult === 'wrong' || q.stats.lastResult === 'skipped')) {
          count += 1;
        }
      }
    }
    return count;
  }, [examHeads, topics]);

  const scopedTasks = useMemo(() => {
    return plannerTasks.filter((t) => {
      if (t.scope !== plannerScope) return false;
      if (plannerScope === 'daily') return t.dateKey === selectedDate;
      if (plannerScope === 'weekly') return t.weekday === selectedWeekday;
      return t.monthKey === selectedMonth;
    });
  }, [plannerTasks, plannerScope, selectedDate, selectedWeekday, selectedMonth]);

  const completedInScope = scopedTasks.filter((t) => t.completed).length;
  const scopePct =
    scopedTasks.length > 0 ? Math.round((completedInScope / scopedTasks.length) * 100) : 0;

  const topicCompletenessRows = useMemo(() => {
    return topics.map((t) => {
      const total = t.questions.length;
      let mastered = 0;
      let wrong = 0;
      for (const q of t.questions) {
        if (q.stats && q.stats.lastResult === 'correct') mastered += 1;
        else if (q.stats && q.stats.lastResult === 'wrong') wrong += 1;
      }
      const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;
      return { topic: t, total, mastered, wrong, pct };
    });
  }, [topics]);

  const overallTopicCompleteness = useMemo(() => {
    if (totalTopicQCount === 0) return 0;
    const totalMastered = topicCompletenessRows.reduce((s, r) => s + r.mastered, 0);
    return Math.round((totalMastered / totalTopicQCount) * 100);
  }, [topicCompletenessRows, totalTopicQCount]);

  const handleAddCountdown = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cdName.trim() || !cdDate) return;
    addCountdown(cdName.trim(), cdDate, cdTarget ? Number(cdTarget) : undefined);
    setCdName('');
    setCdDate('');
    setCdTarget('');
    setShowAddCountdown(false);
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    addPlannerTask({
      scope: plannerScope,
      title: taskTitle.trim(),
      dateKey: plannerScope === 'daily' ? selectedDate : undefined,
      weekday: plannerScope === 'weekly' ? selectedWeekday : undefined,
      monthKey: plannerScope === 'monthly' ? selectedMonth : undefined,
      topicId: taskTopicId || undefined,
    });
    setTaskTitle('');
    setTaskTopicId('');
  };

  const handleStartDailyMock = () => {
    const res = buildMixedMockExam(examHeads, topics, {
      totalCount: dailyCount,
      pyqSharePercent: pyqPercent,
      prioritizeUnattempted: true,
      shuffleOptions: true,
    });
    if (res.questions.length === 0) {
      if (onStatusToast) onStatusToast('Add PYQ Exam Heads or Topic-Wise questions first.');
      return;
    }
    onStartExam(
      `Daily Mock (${res.pyqCount} PYQ + ${res.topicCount} Topic)`,
      res.questions
    );
  };

  const handleStartWeeklyMock = () => {
    const res = buildMixedMockExam(examHeads, topics, {
      totalCount: weeklyCount,
      pyqSharePercent: pyqPercent,
      prioritizeUnattempted: false,
      shuffleOptions: true,
    });
    if (res.questions.length === 0) {
      if (onStatusToast) onStatusToast('Add PYQ Exam Heads or Topic-Wise questions first.');
      return;
    }
    onStartExam(
      `Weekly Mock (${res.pyqCount} PYQ + ${res.topicCount} Topic)`,
      res.questions
    );
  };

  const handleStartWeeklyRevision = () => {
    const res = buildWeeklyRevisionExam(examHeads, topics, revisionCount, true);
    if (res.questions.length === 0) {
      if (onStatusToast) onStatusToast('Add PYQ Exam Heads or Topic-Wise questions first.');
      return;
    }
    onStartExam(
      `Weekly Revision (${res.weakCount} Wrong/Skipped + Review)`,
      res.questions
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. Multiple Exam Countdown Timers */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Clock className="h-4 w-4 text-indigo-600" />
            <span>Exam Countdowns ({countdowns.length})</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCountdownsExpanded(true);
                setShowAddCountdown((prev) => !prev);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Exam Date
            </button>
            <button
              type="button"
              onClick={() => setCountdownsExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {countdownsExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {countdownsExpanded && (
          <div className="space-y-3 border-t border-slate-100 p-4">
            {showAddCountdown && (
              <form
                onSubmit={handleAddCountdown}
                className="grid gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 sm:grid-cols-12"
              >
                <input
                  type="text"
                  required
                  value={cdName}
                  onChange={(e) => setCdName(e.target.value)}
                  placeholder="Exam name (e.g., LDC 2026, Degree Prelims)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:col-span-5"
                />
                <input
                  type="date"
                  required
                  value={cdDate}
                  onChange={(e) => setCdDate(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-3"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={cdTarget}
                  onChange={(e) => setCdTarget(e.target.value)}
                  placeholder="Target % (opt)"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 sm:col-span-2"
                >
                  Save
                </button>
              </form>
            )}

            {countdowns.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-500">
                No exam dates added yet. Click <strong>+ Add Exam Date</strong> to track multiple
                upcoming exams.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {countdowns.map((cd) => {
                  const stat = computeCountdown(cd.examDate, nowMs);
                  const toneCls =
                    stat.tone === 'rose'
                      ? 'border-rose-200 bg-rose-50/60'
                      : stat.tone === 'amber'
                      ? 'border-amber-200 bg-amber-50/60'
                      : stat.tone === 'emerald'
                      ? 'border-emerald-200 bg-emerald-50/60'
                      : 'border-slate-200 bg-slate-50';

                  return (
                    <div key={cd.id} className={`rounded-xl border p-3.5 ${toneCls}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-extrabold text-slate-900">
                            {cd.examName}
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                            {new Date(`${cd.examDate}T00:00:00`).toLocaleDateString()}
                            {cd.targetScore ? ` • Target: ${cd.targetScore}%` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteCountdown(cd.id)}
                          className="rounded p-1 text-slate-400 hover:bg-white/70 hover:text-rose-600"
                          title="Remove countdown"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {stat.isPast ? (
                        <p className="mt-2.5 text-xs font-bold text-slate-500">Exam Date Reached</p>
                      ) : (
                        <div className="mt-2.5 flex items-baseline gap-2.5">
                          <span className="text-xl font-extrabold text-slate-900">
                            {stat.days}
                            <span className="ml-0.5 text-[10px] font-semibold text-slate-500">
                              d
                            </span>
                          </span>
                          <span className="text-sm font-bold text-slate-700">
                            {stat.hours}
                            <span className="ml-0.5 text-[10px] font-semibold text-slate-500">
                              h
                            </span>
                          </span>
                          <span className="text-sm font-bold text-slate-700">
                            {stat.minutes}
                            <span className="ml-0.5 text-[10px] font-semibold text-slate-500">
                              m
                            </span>
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Scheduled Smart Mock Exams (PYQ + Topic-Wise Mix) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Flame className="h-4 w-4 text-amber-500" />
              Daily, Weekly &amp; Revision Exams (PYQ + Topic Mix)
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Pool ready: <strong>{totalPyqCount}</strong> PYQs +{' '}
              <strong>{totalTopicQCount}</strong> Topic-Wise Qs •{' '}
              <strong>{weakQuestionCount}</strong> Wrong/Skipped to revise
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowMixConfig((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {showMixConfig ? 'Hide Mix Settings' : 'Customize Mix'}
          </button>
        </div>

        {showMixConfig && (
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-4">
            <label className="font-semibold text-slate-700">
              PYQ vs Topic Mix ({pyqPercent}% PYQ / {100 - pyqPercent}% Topic)
              <input
                type="range"
                min={0}
                max={100}
                step={10}
                value={pyqPercent}
                onChange={(e) => setPyqPercent(Number(e.target.value))}
                className="mt-1.5 w-full accent-indigo-600"
              />
            </label>
            <label className="font-semibold text-slate-700">
              Daily Mock Qs
              <input
                type="number"
                min={5}
                max={100}
                value={dailyCount}
                onChange={(e) => setDailyCount(Math.max(5, Number(e.target.value) || 25))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
            </label>
            <label className="font-semibold text-slate-700">
              Weekly Mock Qs
              <input
                type="number"
                min={10}
                max={200}
                value={weeklyCount}
                onChange={(e) => setWeeklyCount(Math.max(10, Number(e.target.value) || 100))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
            </label>
            <label className="font-semibold text-slate-700">
              Weekly Revision Qs
              <input
                type="number"
                min={10}
                max={150}
                value={revisionCount}
                onChange={(e) => setRevisionCount(Math.max(10, Number(e.target.value) || 50))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
            </label>
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-3">
          <div className="flex flex-col justify-between rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
            <div>
              <p className="text-xs font-extrabold text-indigo-950">Daily Mock Exam</p>
              <p className="mt-1 text-[11px] text-indigo-800">
                Fresh {dailyCount}-Q mix ({pyqPercent}% PYQs + {100 - pyqPercent}% Topic-Wise),
                prioritizing unattempted questions.
              </p>
            </div>
            <button
              type="button"
              disabled={totalCombinedPool === 0}
              onClick={handleStartDailyMock}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Start Daily Mock
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <div>
              <p className="text-xs font-extrabold text-emerald-950">Weekly Mock Exam</p>
              <p className="mt-1 text-[11px] text-emerald-800">
                Full {weeklyCount}-Q mixed test combining Previous Year Papers and Topic-Wise MCQ
                banks.
              </p>
            </div>
            <button
              type="button"
              disabled={totalCombinedPool === 0}
              onClick={handleStartWeeklyMock}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
            >
              <Target className="h-3.5 w-3.5" />
              Start Weekly Mock
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <div>
              <p className="text-xs font-extrabold text-amber-950">Weekly Revision Exam</p>
              <p className="mt-1 text-[11px] text-amber-900">
                Smart {revisionCount}-Q revision pulling wrong &amp; skipped questions across PYQs
                and Topics ({weakQuestionCount} weak ready).
              </p>
            </div>
            <button
              type="button"
              disabled={totalCombinedPool === 0}
              onClick={handleStartWeeklyRevision}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-600 disabled:bg-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Start Weekly Revision
            </button>
          </div>
        </div>
      </div>

      {/* 3. Daily / Weekly / Monthly Study Planner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            {(['daily', 'weekly', 'monthly'] as PlannerScope[]).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => setPlannerScope(scope)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold capitalize transition ${
                  plannerScope === scope
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {scope === 'daily' ? (
                  <Calendar className="h-3.5 w-3.5" />
                ) : (
                  <CalendarDays className="h-3.5 w-3.5" />
                )}
                {scope}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {plannerScope === 'daily' && (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              />
            )}
            {plannerScope === 'monthly' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              />
            )}
            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700">
              {completedInScope}/{scopedTasks.length} done ({scopePct}%)
            </span>
          </div>
        </div>

        {plannerScope === 'weekly' && (
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((day) => {
              const countForDay = plannerTasks.filter(
                (t) => t.scope === 'weekly' && t.weekday === day
              ).length;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedWeekday(day)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    selectedWeekday === day
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {day}
                  {countForDay > 0 ? ` (${countForDay})` : ''}
                </button>
              );
            })}
          </div>
        )}

        {/* Add Task Form */}
        <form onSubmit={handleAddTask} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder={
              plannerScope === 'daily'
                ? 'Add daily study task (e.g., Revise Constitution Articles 12-51 + Daily Mock)...'
                : plannerScope === 'weekly'
                ? `Add ${selectedWeekday} study goal...`
                : 'Add monthly milestone (e.g., Complete Kerala History 500 MCQs)...'
            }
            className="min-w-[200px] flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          {topics.length > 0 && (
            <select
              value={taskTopicId}
              onChange={(e) => setTaskTopicId(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="">Link Topic (opt)</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </form>

        {/* Task List */}
        {scopedTasks.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            No {plannerScope} tasks planned for this slot yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            {scopedTasks.map((task) => {
              const linkedTopic = task.topicId
                ? topics.find((t) => t.id === task.topicId)
                : null;
              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => togglePlannerTask(task.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {task.completed ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <span
                      className={`truncate font-medium ${
                        task.completed ? 'text-slate-400 line-through' : 'text-slate-900'
                      }`}
                    >
                      {task.title}
                    </span>
                    {linkedTopic && (
                      <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                        {linkedTopic.name}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePlannerTask(task.id)}
                    className="rounded p-1 text-slate-400 hover:text-rose-600"
                    title="Delete task"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {completedInScope > 0 && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => clearCompletedTasks(plannerScope)}
                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                >
                  Clear Completed
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. Topic-Wise Completeness Dashboard */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Target className="h-4 w-4 text-emerald-600" />
            <span>
              Topic-Wise Completeness ({overallTopicCompleteness}% Overall)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCompletenessExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {completenessExpanded ? (
              <>
                Minimize
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Expand
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>

        {completenessExpanded && (
          <div className="border-t border-slate-100 p-4">
            {topicCompletenessRows.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-500">
                Create topics in the <strong>Topics</strong> tab to track topic-wise syllabus
                completeness here.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {topicCompletenessRows.map((row) => (
                  <div
                    key={row.topic.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-slate-900">{row.topic.name}</span>
                      <span className="shrink-0 font-bold text-emerald-700">{row.pct}%</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${row.pct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                      <span>
                        {row.mastered}/{row.total} mastered • {row.wrong} wrong
                      </span>
                      {row.total > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const qs = buildTopicWiseExam(
                              [row.topic],
                              Math.min(25, row.total),
                              row.wrong > 0 ? 'previously-wrong' : 'all',
                              true
                            );
                            if (qs.length > 0) {
                              onStartExam(`Topic Revision: ${row.topic.name}`, qs);
                            }
                          }}
                          className="font-semibold text-indigo-600 hover:underline"
                        >
                          {row.wrong > 0 ? `Revise Wrong (${row.wrong})` : 'Practice'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
