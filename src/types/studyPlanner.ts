import { OptionKey, QuestionTableData } from './exam';
import { QuestionAttemptStats } from './examHead';

export interface TopicQuestion {
  id: string;
  topicId: string;
  topicName: string;
  text: string;
  normalizedText: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
  explanation?: string;
  imageDataUrl?: string;
  table?: QuestionTableData;
  addedAt: string;
  stats: QuestionAttemptStats;
}

export interface TopicBank {
  id: string;
  name: string;
  category: string; // e.g., "History", "Polity", "Maths", "Malayalam", "English", "Science", "Current Affairs"
  targetQuestions: number; // Optional study target for completeness %
  createdAt: string;
  updatedAt: string;
  questions: TopicQuestion[];
}

export interface ExamCountdown {
  id: string;
  examName: string;
  examDate: string; // YYYY-MM-DD
  targetScore?: number;
  notes?: string;
  createdAt: string;
}

export type PlannerScope = 'daily' | 'weekly' | 'monthly';

export type WeekdayKey = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export interface PlannerTask {
  id: string;
  scope: PlannerScope;
  title: string;
  completed: boolean;
  dateKey?: string; // YYYY-MM-DD for daily
  weekday?: WeekdayKey; // Mon..Sun for weekly
  monthKey?: string; // YYYY-MM for monthly
  topicId?: string;
  createdAt: string;
}
