import { OPTION_KEYS, OptionKey } from '../types/exam';
import { ExamHead } from '../types/examHead';
import { NoteBlock, NoteBlockType, SyllabusSubject, TopicBank } from '../types/studyPlanner';
import {
  NewTopicQuestionInput,
  useStudyPlannerStore,
} from '../store/useStudyPlannerStore';
import { createExamHead, listExamHeads } from './examHeadManager';
import {
  commitFullBackupImport,
  parseImportJsonFile,
} from './examImportService';
import {
  buildFullBackupPackage,
  canUseNativeFileShare,
  generateFullBackupFilename,
} from './examShareService';

interface RawTopicInput {
  name?: unknown;
  studyNotes?: unknown;
  notes?: unknown;
  keyFacts?: unknown;
  keywords?: unknown;
  noteBlocks?: unknown;
  targetQuestions?: unknown;
  questions?: unknown;
}

interface RawSubjectInput {
  name?: unknown;
  topics?: unknown;
}

export interface SyllabusImportSummary {
  kind:
    | 'master-backup'
    | 'category-syllabus'
    | 'subject-syllabus'
    | 'topic-syllabus'
    | 'topic-notes'
    | 'question-bank';
  categoriesCreated: number;
  subjectsAdded: number;
  topicsCreated: number;
  topicsUpdated: number;
  questionsAdded: number;
  duplicatesSkipped: number;
  message: string;
}

function parseStringArray(val: unknown): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const cleaned = val
    .filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
    .map((x) => x.trim());
  return cleaned.length > 0 ? cleaned : undefined;
}

function parseRawNoteBlocks(rawList: unknown): NoteBlock[] | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const validTypes: NoteBlockType[] = ['text', 'image', 'table', 'drawing'];
  const out: NoteBlock[] = [];
  const now = new Date().toISOString();

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawType = typeof rec.type === 'string' ? (rec.type as NoteBlockType) : 'text';
    const type: NoteBlockType = validTypes.includes(rawType) ? rawType : 'text';

    const headers = Array.isArray(rec.headers)
      ? rec.headers.filter((h): h is string => typeof h === 'string')
      : undefined;
    const rows = Array.isArray(rec.rows)
      ? rec.rows
          .filter((r): r is unknown[] => Array.isArray(r))
          .map((r) => r.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? ''))))
      : undefined;

    out.push({
      id:
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim()
          : `nb-imp-${Date.now()}-${i + 1}`,
      type,
      title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : undefined,
      content: typeof rec.content === 'string' ? rec.content : undefined,
      imageDataUrl: typeof rec.imageDataUrl === 'string' ? rec.imageDataUrl : undefined,
      headers: headers && headers.length > 0 ? headers : undefined,
      rows: rows && rows.length > 0 ? rows : undefined,
      sourceFileName:
        typeof rec.sourceFileName === 'string' && rec.sourceFileName.trim()
          ? rec.sourceFileName.trim()
          : undefined,
      extractedText:
        typeof rec.extractedText === 'string' && rec.extractedText.trim()
          ? rec.extractedText.trim()
          : undefined,
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
    });
  }

  return out.length > 0 ? out : undefined;
}

function parseRawQuestions(rawList: unknown): NewTopicQuestionInput[] {
  if (!Array.isArray(rawList)) return [];
  const valid: NewTopicQuestionInput[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    const opts = rec.options as Record<string, unknown> | undefined;
    const correct = rec.correctOption;
    if (!text || !opts || typeof opts !== 'object') continue;
    if (typeof correct !== 'string' || !OPTION_KEYS.includes(correct as OptionKey)) continue;

    const cleanOpts: Record<OptionKey, string> = { A: '', B: '', C: '', D: '' };
    let missingOpt = false;
    for (const k of OPTION_KEYS) {
      const v = opts[k];
      if (typeof v !== 'string' || !v.trim()) {
        missingOpt = true;
        break;
      }
      cleanOpts[k] = v.trim();
    }
    if (missingOpt) continue;

    valid.push({
      text,
      options: cleanOpts,
      correctOption: correct as OptionKey,
      explanation: typeof rec.explanation === 'string' ? rec.explanation.trim() : undefined,
      background: typeof rec.background === 'string' ? rec.background.trim() : undefined,
      conceptTags: parseStringArray(rec.conceptTags ?? rec.tags),
    });
  }

  return valid;
}

function mergeNoteBlocks(existing?: NoteBlock[], incoming?: NoteBlock[]): NoteBlock[] | undefined {
  if (!incoming || incoming.length === 0) return existing;
  const out = [...(existing ?? [])];
  const seenIds = new Set(out.map((b) => b.id));
  for (const nb of incoming) {
    if (!seenIds.has(nb.id)) {
      out.push(nb);
      seenIds.add(nb.id);
    }
  }
  return out.length > 0 ? out : undefined;
}

function upsertTopicFromRaw(
  rawTopic: RawTopicInput,
  subjectName: string,
  categoryId?: string
): { created: boolean; addedQ: number; skippedQ: number } {
  const store = useStudyPlannerStore.getState();
  const name = typeof rawTopic.name === 'string' && rawTopic.name.trim() ? rawTopic.name.trim() : '';
  if (!name) return { created: false, addedQ: 0, skippedQ: 0 };

  const studyNotes =
    typeof rawTopic.studyNotes === 'string' && rawTopic.studyNotes.trim()
      ? rawTopic.studyNotes.trim()
      : typeof rawTopic.notes === 'string' && rawTopic.notes.trim()
      ? rawTopic.notes.trim()
      : undefined;
  const keyFacts = parseStringArray(rawTopic.keyFacts);
  const keywords = parseStringArray(rawTopic.keywords);
  const noteBlocks = parseRawNoteBlocks(rawTopic.noteBlocks);
  const targetQuestions =
    typeof rawTopic.targetQuestions === 'number' && rawTopic.targetQuestions >= 10
      ? rawTopic.targetQuestions
      : 50;
  const incomingQuestions = parseRawQuestions(rawTopic.questions);

  const existing = store.topics.find(
    (t) =>
      t.name.trim().toLowerCase() === name.toLowerCase() &&
      t.category.trim().toLowerCase() === subjectName.trim().toLowerCase() &&
      (!categoryId || !t.categoryId || t.categoryId === categoryId)
  );

  let targetTopicId: string;
  let created = false;

  if (!existing) {
    const newTopic = store.createTopic(name, subjectName, targetQuestions, {
      categoryId,
      studyNotes,
      keyFacts,
      keywords,
      noteBlocks,
    });
    targetTopicId = newTopic.id;
    created = true;
  } else {
    targetTopicId = existing.id;
    store.updateTopicDetails(existing.id, {
      categoryId: existing.categoryId || categoryId,
      studyNotes: studyNotes ?? existing.studyNotes,
      keyFacts:
        keyFacts && keyFacts.length > 0
          ? Array.from(new Set([...(existing.keyFacts ?? []), ...keyFacts]))
          : existing.keyFacts,
      keywords:
        keywords && keywords.length > 0
          ? Array.from(new Set([...(existing.keywords ?? []), ...keywords]))
          : existing.keywords,
      noteBlocks: mergeNoteBlocks(existing.noteBlocks, noteBlocks),
    });
  }

  let addedQ = 0;
  let skippedQ = 0;
  if (incomingQuestions.length > 0) {
    const res = useStudyPlannerStore
      .getState()
      .appendQuestionsToTopic(targetTopicId, incomingQuestions);
    addedQ = res.addedCount;
    skippedQ = res.skippedDuplicates;
  }

  return { created, addedQ, skippedQ };
}

function downloadJsonBlob(payload: unknown, filename: string): string {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}

function sanitizeFilePart(raw: string, fallback: string): string {
  return raw.replace(/[^a-zA-Z0-9\u0D00-\u0D7F]+/g, '_').replace(/^_+|_+$/g, '') || fallback;
}

/**
 * Unified smart importer for Syllabus QB:
 * Auto-detects Category Syllabus, Subject Syllabus, Topic Syllabus, Standalone Topic Notes,
 * Master Backup v2, or standard Question Bank .json.
 */
export async function importAnySyllabusJsonFile(
  file: File,
  context: {
    activeCategoryId?: string;
    activeSubjectName?: string;
    activeTopicId?: string;
  }
): Promise<SyllabusImportSummary> {
  const rawText = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid .json file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Unsupported JSON format.');
  }

  const obj = parsed as Record<string, unknown>;
  const schema = typeof obj.schema === 'string' ? obj.schema : '';

  // 0. Standalone Topic Notes JSON ('syllabus-notes-v1')
  if (schema === 'syllabus-notes-v1') {
    const store = useStudyPlannerStore.getState();
    const targetTopic =
      (context.activeTopicId
        ? store.topics.find((t) => t.id === context.activeTopicId)
        : undefined) ??
      (typeof obj.topicName === 'string'
        ? store.topics.find(
            (t) => t.name.trim().toLowerCase() === (obj.topicName as string).trim().toLowerCase()
          )
        : undefined);

    const studyNotes =
      typeof obj.studyNotes === 'string' && obj.studyNotes.trim()
        ? obj.studyNotes.trim()
        : typeof obj.notes === 'string' && obj.notes.trim()
        ? obj.notes.trim()
        : undefined;
    const keyFacts = parseStringArray(obj.keyFacts);
    const keywords = parseStringArray(obj.keywords);
    const noteBlocks = parseRawNoteBlocks(obj.noteBlocks);

    if (targetTopic) {
      store.updateTopicDetails(targetTopic.id, {
        studyNotes: studyNotes
          ? targetTopic.studyNotes
            ? `${targetTopic.studyNotes}\n\n${studyNotes}`
            : studyNotes
          : targetTopic.studyNotes,
        keyFacts:
          keyFacts && keyFacts.length > 0
            ? Array.from(new Set([...(targetTopic.keyFacts ?? []), ...keyFacts]))
            : targetTopic.keyFacts,
        keywords:
          keywords && keywords.length > 0
            ? Array.from(new Set([...(targetTopic.keywords ?? []), ...keywords]))
            : targetTopic.keywords,
        noteBlocks: mergeNoteBlocks(targetTopic.noteBlocks, noteBlocks),
      });
      return {
        kind: 'topic-notes',
        categoriesCreated: 0,
        subjectsAdded: 0,
        topicsCreated: 0,
        topicsUpdated: 1,
        questionsAdded: 0,
        duplicatesSkipped: 0,
        message: `Imported Notes into "${targetTopic.name}" (${noteBlocks ? noteBlocks.length : 0} rich blocks synced).`,
      };
    }

    // Create a new topic if no active topic was selected
    const tName =
      typeof obj.topicName === 'string' && obj.topicName.trim()
        ? obj.topicName.trim()
        : file.name.replace(/\.json$/i, '');
    const subjName =
      typeof obj.subject === 'string' && obj.subject.trim()
        ? obj.subject.trim()
        : context.activeSubjectName || 'General';
    store.createTopic(tName, subjName, 50, {
      categoryId: context.activeCategoryId,
      studyNotes,
      keyFacts,
      keywords,
      noteBlocks,
    });
    return {
      kind: 'topic-notes',
      categoriesCreated: 0,
      subjectsAdded: 0,
      topicsCreated: 1,
      topicsUpdated: 0,
      questionsAdded: 0,
      duplicatesSkipped: 0,
      message: `Created Topic "${tName}" with imported Notes (${noteBlocks ? noteBlocks.length : 0} rich blocks).`,
    };
  }

  // 1. Category Syllabus JSON ('syllabus-category-v1')
  if (
    schema === 'syllabus-category-v1' ||
    (typeof obj.categoryName === 'string' && Array.isArray(obj.subjects))
  ) {
    const catName =
      typeof obj.categoryName === 'string' && obj.categoryName.trim()
        ? obj.categoryName.trim()
        : 'Imported Category';
    const existingHeads = await listExamHeads();
    let matchedHead = existingHeads.find(
      (h) => h.name.trim().toLowerCase() === catName.toLowerCase()
    );
    let categoriesCreated = 0;
    if (!matchedHead) {
      matchedHead = await createExamHead(catName);
      categoriesCreated = 1;
    }

    const rawSubjects = Array.isArray(obj.subjects) ? (obj.subjects as RawSubjectInput[]) : [];
    let subjectsAdded = 0;
    let topicsCreated = 0;
    let topicsUpdated = 0;
    let questionsAdded = 0;
    let duplicatesSkipped = 0;

    for (const rawSubj of rawSubjects) {
      const subjName =
        typeof rawSubj.name === 'string' && rawSubj.name.trim()
          ? rawSubj.name.trim()
          : 'General';
      useStudyPlannerStore.getState().createSubject(subjName, matchedHead.id);
      subjectsAdded += 1;

      const rawTopics = Array.isArray(rawSubj.topics) ? (rawSubj.topics as RawTopicInput[]) : [];
      for (const rt of rawTopics) {
        const res = upsertTopicFromRaw(rt, subjName, matchedHead.id);
        if (res.created) topicsCreated += 1;
        else topicsUpdated += 1;
        questionsAdded += res.addedQ;
        duplicatesSkipped += res.skippedQ;
      }
    }

    return {
      kind: 'category-syllabus',
      categoriesCreated,
      subjectsAdded,
      topicsCreated,
      topicsUpdated,
      questionsAdded,
      duplicatesSkipped,
      message: `Imported "${catName}": ${subjectsAdded} subjects, ${topicsCreated} new topics (${topicsUpdated} updated), ${questionsAdded} Qs added (${duplicatesSkipped} duplicates skipped).`,
    };
  }

  // 2. Subject Syllabus JSON ('syllabus-subject-v1')
  if (
    schema === 'syllabus-subject-v1' ||
    (typeof obj.subjectName === 'string' && Array.isArray(obj.topics))
  ) {
    const subjName =
      typeof obj.subjectName === 'string' && obj.subjectName.trim()
        ? obj.subjectName.trim()
        : context.activeSubjectName || 'General';
    const catId = context.activeCategoryId;
    useStudyPlannerStore.getState().createSubject(subjName, catId);

    const rawTopics = Array.isArray(obj.topics) ? (obj.topics as RawTopicInput[]) : [];
    let topicsCreated = 0;
    let topicsUpdated = 0;
    let questionsAdded = 0;
    let duplicatesSkipped = 0;

    for (const rt of rawTopics) {
      const res = upsertTopicFromRaw(rt, subjName, catId);
      if (res.created) topicsCreated += 1;
      else topicsUpdated += 1;
      questionsAdded += res.addedQ;
      duplicatesSkipped += res.skippedQ;
    }

    return {
      kind: 'subject-syllabus',
      categoriesCreated: 0,
      subjectsAdded: 1,
      topicsCreated,
      topicsUpdated,
      questionsAdded,
      duplicatesSkipped,
      message: `Imported Subject "${subjName}": ${topicsCreated} new topics (${topicsUpdated} updated), ${questionsAdded} Qs added (${duplicatesSkipped} duplicates skipped).`,
    };
  }

  // 3. Single Topic Syllabus JSON ('syllabus-topic-v1')
  if (schema === 'syllabus-topic-v1') {
    const subjName =
      typeof obj.subject === 'string' && obj.subject.trim()
        ? obj.subject.trim()
        : context.activeSubjectName || 'General';
    const res = upsertTopicFromRaw(obj as RawTopicInput, subjName, context.activeCategoryId);
    return {
      kind: 'topic-syllabus',
      categoriesCreated: 0,
      subjectsAdded: 0,
      topicsCreated: res.created ? 1 : 0,
      topicsUpdated: res.created ? 0 : 1,
      questionsAdded: res.addedQ,
      duplicatesSkipped: res.skippedQ,
      message: `Imported Topic: ${res.addedQ} Qs added (${res.skippedQ} duplicates skipped) + rich notes synced.`,
    };
  }

  // 4. Master Backup (.json) or standard Question Bank (.json)
  const standard = await parseImportJsonFile(file);

  if (standard.kind === 'full-backup') {
    const existingHeads = await listExamHeads();
    const res = await commitFullBackupImport(standard.backupData, existingHeads);
    return {
      kind: 'master-backup',
      categoriesCreated: res.importedHeadsCount,
      subjectsAdded: 0,
      topicsCreated: 0,
      topicsUpdated: 0,
      questionsAdded: res.totalAddedQuestions,
      duplicatesSkipped: res.totalSkippedDuplicates,
      message: `Master Backup restored: ${res.importedHeadsCount} Categories + Syllabus & Planner synced (${res.totalAddedQuestions} new Qs, ${res.totalSkippedDuplicates} duplicates skipped).`,
    };
  }

  // Standard single question-bank .json -> import into activeTopicId or auto-group by q.topic
  const incoming = standard.packageData.questions;
  let topicsCreated = 0;
  let topicsUpdated = 0;
  let questionsAdded = 0;
  let duplicatesSkipped = 0;

  if (context.activeTopicId) {
    const res = useStudyPlannerStore.getState().appendQuestionsToTopic(
      context.activeTopicId,
      incoming.map((q) => ({
        text: q.text,
        options: q.options,
        correctOption: q.correctOption,
        explanation: q.explanation,
        background: q.background,
        conceptTags: q.conceptTags,
      }))
    );
    questionsAdded = res.addedCount;
    duplicatesSkipped = res.skippedDuplicates;
    topicsUpdated = 1;
  } else {
    const grouped = new Map<string, { subject: string; items: typeof incoming }>();
    for (const q of incoming) {
      const tName = (q.topic && q.topic.trim()) || standard.packageData.examHeadName;
      const subj = (q.subject && q.subject.trim()) || context.activeSubjectName || 'General';
      const bucket = grouped.get(tName) ?? { subject: subj, items: [] };
      bucket.items.push(q);
      grouped.set(tName, bucket);
    }

    for (const [tName, bucket] of grouped.entries()) {
      const res = upsertTopicFromRaw(
        { name: tName, questions: bucket.items },
        bucket.subject,
        context.activeCategoryId
      );
      if (res.created) topicsCreated += 1;
      else topicsUpdated += 1;
      questionsAdded += res.addedQ;
      duplicatesSkipped += res.skippedQ;
    }
  }

  return {
    kind: 'question-bank',
    categoriesCreated: 0,
    subjectsAdded: 0,
    topicsCreated,
    topicsUpdated,
    questionsAdded,
    duplicatesSkipped,
    message: `Imported ${questionsAdded} Qs (${duplicatesSkipped} duplicates skipped).`,
  };
}

/**
 * Exports a single Category's full Syllabus (Subjects + Topics + Rich Notes + Key Facts + MCQs) as .json.
 */
export function exportCategorySyllabusJson(
  category: ExamHead,
  subjects: SyllabusSubject[],
  topics: TopicBank[]
): string {
  const catTopics = topics.filter((t) => t.categoryId === category.id);
  const subjectNames = Array.from(
    new Set([
      ...subjects.filter((s) => s.categoryId === category.id).map((s) => s.name),
      ...catTopics.map((t) => t.category || 'General'),
    ])
  );

  const payload = {
    schema: 'syllabus-category-v1',
    exportedAt: new Date().toISOString(),
    categoryName: category.name,
    subjects: subjectNames.map((subjName) => ({
      name: subjName,
      topics: catTopics
        .filter((t) => (t.category || 'General').toLowerCase() === subjName.toLowerCase())
        .map((t) => ({
          name: t.name,
          targetQuestions: t.targetQuestions,
          keywords: t.keywords ?? [],
          studyNotes: t.studyNotes ?? '',
          keyFacts: t.keyFacts ?? [],
          noteBlocks: t.noteBlocks ?? [],
          questions: t.questions.map((q) => ({
            text: q.text,
            options: q.options,
            correctOption: q.correctOption,
            explanation: q.explanation,
            background: q.background,
            conceptTags: q.conceptTags,
          })),
        })),
    })),
  };

  const safe = sanitizeFilePart(category.name, 'Category');
  return downloadJsonBlob(payload, `${safe}_Syllabus_${new Date().toISOString().slice(0, 10)}.json`);
}

/**
 * Exports a single Subject (all its Topics, Rich Notes & MCQs) as a .json file.
 */
export function exportSubjectSyllabusJson(subjectName: string, subjectTopics: TopicBank[]): string {
  const payload = {
    schema: 'syllabus-subject-v1',
    exportedAt: new Date().toISOString(),
    subjectName,
    topics: subjectTopics.map((t) => ({
      name: t.name,
      targetQuestions: t.targetQuestions,
      keywords: t.keywords ?? [],
      studyNotes: t.studyNotes ?? '',
      keyFacts: t.keyFacts ?? [],
      noteBlocks: t.noteBlocks ?? [],
      questions: t.questions.map((q) => ({
        text: q.text,
        options: q.options,
        correctOption: q.correctOption,
        explanation: q.explanation,
        background: q.background,
        conceptTags: q.conceptTags,
      })),
    })),
  };

  const safe = sanitizeFilePart(subjectName, 'Subject');
  return downloadJsonBlob(payload, `${safe}_Subject_${new Date().toISOString().slice(0, 10)}.json`);
}

/**
 * Exports a single Topic (Notes + Rich NoteBlocks + MCQs) as a .json file.
 */
export function exportTopicSyllabusJson(topic: TopicBank): string {
  const payload = {
    schema: 'syllabus-topic-v1',
    exportedAt: new Date().toISOString(),
    subject: topic.category,
    name: topic.name,
    targetQuestions: topic.targetQuestions,
    keywords: topic.keywords ?? [],
    studyNotes: topic.studyNotes ?? '',
    keyFacts: topic.keyFacts ?? [],
    noteBlocks: topic.noteBlocks ?? [],
    questions: topic.questions.map((q) => ({
      text: q.text,
      options: q.options,
      correctOption: q.correctOption,
      explanation: q.explanation,
      background: q.background,
      conceptTags: q.conceptTags,
    })),
  };

  const safe = sanitizeFilePart(topic.name, 'Topic');
  return downloadJsonBlob(payload, `${safe}_Topic_${new Date().toISOString().slice(0, 10)}.json`);
}

/**
 * Exports ONLY a Topic's Notes (words, key facts, keywords, pictures, tables, drawings) as a .json file.
 */
export function exportTopicNotesJson(topic: TopicBank): string {
  const payload = {
    schema: 'syllabus-notes-v1',
    exportedAt: new Date().toISOString(),
    subject: topic.category,
    topicName: topic.name,
    keywords: topic.keywords ?? [],
    studyNotes: topic.studyNotes ?? '',
    keyFacts: topic.keyFacts ?? [],
    noteBlocks: topic.noteBlocks ?? [],
  };

  const safe = sanitizeFilePart(topic.name, 'Topic');
  return downloadJsonBlob(payload, `${safe}_Notes_${new Date().toISOString().slice(0, 10)}.json`);
}

/**
 * Exports the complete Master .json (all Categories, PYQs, Subjects, Topics, Notes, Planner & Countdowns).
 * Uses iPadOS/iOS native Share Sheet (AirDrop / Save to Files) when supported, with automatic download fallback.
 */
export async function exportMasterJsonForDevice(examHeads: ExamHead[]): Promise<string> {
  const backup = buildFullBackupPackage(examHeads);
  const filename = generateFullBackupFilename(backup);
  const jsonText = JSON.stringify(backup, null, 2);
  const file = new File([jsonText], filename, { type: 'application/json' });

  if (canUseNativeFileShare(file)) {
    try {
      await navigator.share({
        title: 'PSC Exam Studio — Master Backup (.json)',
        files: [file],
      });
      return filename;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return filename;
      }
    }
  }

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}
