import { OptionKey, QuestionTableData } from './exam';
import { DuplicateMatch, ExamHead, ImportedPaperMeta } from './examHead';
import { StudyPlannerSnapshot } from './studyPlanner';

export interface ShareableQuestion {
  id: string;
  paperId: string;
  paperLabel: string;
  text: string;
  normalizedText: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
  explanation?: string;
  background?: string;
  conceptTags?: string[];
  subject?: string;
  topic?: string;
  topicId?: string;
  imageDataUrl?: string;
  table?: QuestionTableData;
  addedAt: string;
}

export interface ExamSharePackage {
  schema: 'mcq-exam-bank-v1';
  exportType: 'full' | 'update';
  exportedAt: string;
  examHeadId: string;
  examHeadName: string;
  includedPapers: ImportedPaperMeta[];
  questionCount: number;
  questions: ShareableQuestion[];
}

export interface FullBackupPackage {
  schema: 'mcq-full-backup-v1' | 'mcq-full-backup-v2';
  exportedAt: string;
  examHeadCount: number;
  totalQuestions: number;
  examHeads: ExamSharePackage[];
  studyPlanner?: StudyPlannerSnapshot;
}

export type ParsedImportFile =
  | { kind: 'single'; packageData: ExamSharePackage }
  | { kind: 'full-backup'; backupData: FullBackupPackage };

export interface ImportAnalysisPreview {
  packageData: ExamSharePackage;
  existingExamHead: ExamHead | null;
  totalIncoming: number;
  exactDuplicateCount: number;
  nearDuplicateMatches: Record<string, DuplicateMatch>;
  netNewQuestions: ShareableQuestion[];
}
