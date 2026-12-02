import { OptionKey, QuestionTableData } from './exam';
import { QuestionAttemptStats } from './examHead';

export interface SyllabusSubject {
  id: string;
  name: string;
  categoryId?: string; // Optional link to a PYQ Category (ExamHead.id)
  createdAt: string;
}

export type NoteBlockType = 'text' | 'image' | 'table' | 'drawing' | 'html';

export interface NoteBlock {
  id: string;
  type: NoteBlockType;
  title?: string;
  content?: string; // Formatted text / words / bullets
  htmlContent?: string; // Self-contained HTML rich note (exact PDF-like layout & Malayalam fonts)
  imageDataUrl?: string; // Uploaded photo or saved drawing PNG/JPEG data URL
  headers?: string[]; // Table headers
  rows?: string[][]; // Table rows
  sourceFileName?: string; // Original PDF / Word / Photo filename
  extractedText?: string; // OCR / PDF / Word / HTML extracted text used for Auto-Linker & MCQ Generator
  createdAt: string;
}

export interface TopicQuestion {
  id: string;
  topicId: string;
  topicName: string;
  text: string;
  normalizedText: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
  explanation?: string;
  background?: string;
  conceptTags?: string[];
  imageDataUrl?: string;
  table?: QuestionTableData;
  addedAt: string;
  stats: QuestionAttemptStats;
}

export interface TopicBank {
  id: string;
  name: string;
  category: string; // Subject / Unit name (e.g., "Kerala History & Renaissance", "Indian Polity")
  categoryId?: string; // Optional link to a PYQ Category (ExamHead.id)
  studyNotes?: string; // Rich background / syllabus notes displayed in side preview & 'i' popup
  keyFacts?: string[]; // Concise bullet facts for quick revision
  keywords?: string[]; // Keywords used by Smart Auto-Linker to link PYQs to this topic
  noteBlocks?: NoteBlock[]; // Rich media notes: HTML, words, pictures, tables, drawings, visual PDF pages
  targetQuestions: number; // Study target for completeness %
  createdAt: string;
  updatedAt: string;
  questions: TopicQuestion[];
}

export interface ExamCountdown {
  id: string;
  examName: string;
  examDate: string; // YYYY-MM-DD
  categoryId?: string; // Optional link to a PYQ Category (ExamHead.id)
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
  topicId?: string; // Primary linked syllabus topic
  topicIds?: string[]; // Optional multiple linked syllabus topics
  createdAt: string;
}

export interface StudyPlannerSnapshot {
  subjects?: SyllabusSubject[];
  topics: TopicBank[];
  countdowns: ExamCountdown[];
  plannerTasks: PlannerTask[];
}
