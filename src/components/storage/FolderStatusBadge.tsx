import React, { useEffect, useRef, useState } from 'react';
import {
  Folder,
  FolderCheck,
  FolderInput,
  FolderSync,
  HardDrive,
  ChevronDown,
  Download,
  Upload,
  RefreshCw,
} from 'lucide-react';
import {
  FullBackupBundle,
  localFolderStorage,
  StorageStatusSnapshot,
} from '../../services/localFolderStorage';
import { listExamHeads } from '../../services/examHeadManager';
import {
  analyzeImportAgainstExisting,
  commitFullBackupImport,
  commitImportedPackage,
  parseImportJsonFile,
} from '../../services/examImportService';

interface FolderStatusBadgeProps {
  onStatusToast?: (message: string) => void;
}

function isAppleMobileOrIpad(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isTouchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/i.test(ua) || isTouchMac;
}

export const FolderStatusBadge: React.FC<FolderStatusBadgeProps> = ({ onStatusToast }) => {
  const [snapshot, setSnapshot] = useState<StorageStatusSnapshot>(() =>
    localFolderStorage.getStatusSnapshot()
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const isIpadOrIos = isAppleMobileOrIpad();

  useEffect(() => {
    void localFolderStorage.checkStoredFolder().then(setSnapshot);
    const unsub = localFolderStorage.subscribe(() => {
      setSnapshot(localFolderStorage.getStatusSnapshot());
    });
    return unsub;
  }, []);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleConnect = async () => {
    setBusy(true);
    try {
      const next = await localFolderStorage.connectFolder();
      setSnapshot(next);
      setMenuOpen(false);
      if (next.status === 'connected' && onStatusToast) {
        onStatusToast(`Connected to folder "${next.folderName}" — Auto-Sync On.`);
      }
    } catch {
      // User cancelled directory picker
    } finally {
      setBusy(false);
    }
  };

  const handleReconnect = async () => {
    setBusy(true);
    try {
      const next = await localFolderStorage.reconnectFolder();
      setSnapshot(next);
      if (next.status === 'connected' && onStatusToast) {
        onStatusToast(`Reconnected folder "${next.folderName}".`);
      }
    } catch {
      // Permission denied or cancelled
    } finally {
      setBusy(false);
    }
  };

  const handleExportBackup = async () => {
    setMenuOpen(false);
    try {
      const bundle = await localFolderStorage.exportFullBackup();
      const filename = `exam-bank-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const jsonString = JSON.stringify(bundle, null, 2);

      // On iPadOS / iOS, open the native Share Sheet so user can tap "Save to Files" -> pick any folder
      if (
        isIpadOrIos &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function'
      ) {
        const file = new File([jsonString], filename, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({
              title: 'PSC Exam Studio Backup',
              files: [file],
            });
            if (onStatusToast) {
              onStatusToast(`Saved ${bundle.examHeads.length} Exam Head(s) backup.`);
            }
            return;
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
              return;
            }
          }
        }
      }

      const blob = new Blob([jsonString], {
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
      if (onStatusToast) {
        onStatusToast(`Exported ${bundle.examHeads.length} Exam Head(s) to ${filename}.`);
      }
    } catch {
      if (onStatusToast) {
        onStatusToast('Could not export backup JSON.');
      }
    }
  };

  const importSingleJsonFile = async (file: File): Promise<{ heads: number; addedQs: number }> => {
    const rawText = await file.text();
    const parsedObj = JSON.parse(rawText) as Record<string, unknown>;

    // Case 1: FullBackupBundle (includes Exam Heads + Attempt History)
    if (parsedObj.version === 1 && Array.isArray(parsedObj.examHeads)) {
      const count = await localFolderStorage.restoreFullBackup(
        parsedObj as unknown as FullBackupBundle
      );
      return { heads: count, addedQs: 0 };
    }

    // Case 2: Standard Export .json (mcq-full-backup-v1, mcq-exam-bank-v1, or raw ExamHead JSON)
    const parsed = await parseImportJsonFile(file);
    const existingHeads = await listExamHeads();
    if (parsed.kind === 'full-backup') {
      const res = await commitFullBackupImport(parsed.backupData, existingHeads);
      return { heads: res.importedHeadsCount, addedQs: res.totalAddedQuestions };
    }

    const preview = analyzeImportAgainstExisting(parsed.packageData, existingHeads);
    const res = await commitImportedPackage(preview, {
      targetMode: preview.existingExamHead ? 'merge-existing' : 'create-new',
      targetExamHeadId: preview.existingExamHead ? preview.existingExamHead.id : undefined,
      customExamName: parsed.packageData.examHeadName,
    });
    return { heads: 1, addedQs: res.addedCount };
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files ? e.target.files[0] : undefined;
    e.target.value = '';
    setMenuOpen(false);
    if (!file) return;

    try {
      const res = await importSingleJsonFile(file);
      if (onStatusToast) {
        onStatusToast(
          res.addedQs > 0
            ? `Imported ${res.heads} Exam Head(s) (+${res.addedQs} new questions).`
            : `Restored ${res.heads} Exam Head(s) from backup.`
        );
      }
    } catch {
      if (onStatusToast) {
        onStatusToast('Invalid backup JSON file.');
      }
    }
  };

  const handleImportFolder = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    setMenuOpen(false);
    if (fileList.length === 0) return;

    const jsonFiles = fileList.filter((f) => f.name.toLowerCase().endsWith('.json'));
    if (jsonFiles.length === 0) {
      if (onStatusToast) {
        onStatusToast('No .json exam files found inside the selected folder.');
      }
      return;
    }

    setBusy(true);
    let importedFiles = 0;
    let totalAddedQs = 0;

    try {
      for (const file of jsonFiles) {
        try {
          const res = await importSingleJsonFile(file);
          importedFiles += 1;
          totalAddedQs += res.addedQs;
        } catch {
          // Skip non-exam JSON files (e.g., results.json or unrelated files)
        }
      }

      if (onStatusToast) {
        if (importedFiles > 0) {
          onStatusToast(
            `Imported ${importedFiles} .json file(s) from folder${
              totalAddedQs > 0 ? ` (+${totalAddedQs} new questions)` : ''
            }.`
          );
        } else {
          onStatusToast('No valid exam bank .json files were found in that folder.');
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={menuRef} className="relative inline-flex items-center">
      <input
        ref={restoreInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handleRestoreBackup}
      />

      {/* iPadOS 18.4+ / 26+ & Desktop Folder Picker (reads all .json files in selected folder) */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        className="hidden"
        onChange={handleImportFolder}
      />

      {snapshot.status === 'disconnected' && (
        <button
          type="button"
          disabled={busy}
          onClick={handleConnect}
          className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
        >
          <Folder className="h-3.5 w-3.5" />
          Connect Local Folder
        </button>
      )}

      {snapshot.status === 'needs-permission' && (
        <button
          type="button"
          disabled={busy}
          onClick={handleReconnect}
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
        >
          <FolderSync className="h-3.5 w-3.5" />
          Reconnect {snapshot.folderName || 'Folder'}
        </button>
      )}

      {snapshot.status === 'connected' && (
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
        >
          <FolderCheck className="h-3.5 w-3.5 text-emerald-600" />
          <span>Folder: {snapshot.folderName} • Auto-Sync On</span>
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      )}

      {snapshot.status === 'fallback' && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
        >
          <HardDrive className="h-3.5 w-3.5 text-emerald-600" />
          <span>{isIpadOrIos ? 'iPad Files & Storage' : 'On-Device Storage'}</span>
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      )}

      {menuOpen && (snapshot.status === 'connected' || snapshot.status === 'fallback') && (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg">
          {snapshot.status === 'fallback' && isIpadOrIos && (
            <p className="border-b border-slate-100 px-3.5 py-2 text-[11px] leading-relaxed text-slate-500">
              Data auto-saves on your iPad. Use <strong>Import Folder</strong> to load all{' '}
              <code>.json</code> files from a folder in Files, or{' '}
              <strong>Save Backup to Files</strong> to pick any folder to save into.
            </p>
          )}
          {snapshot.status === 'connected' && (
            <button
              type="button"
              onClick={handleConnect}
              className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-indigo-600" />
              Switch Folder
            </button>
          )}
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FolderInput className="h-3.5 w-3.5 text-indigo-600" />
            {isIpadOrIos ? 'Import Folder from Files (.json)' : 'Import Folder (.json)'}
          </button>
          <button
            type="button"
            onClick={handleExportBackup}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" />
            {isIpadOrIos ? 'Save Backup to Files (.json)' : 'Export Full Backup (.json)'}
          </button>
          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5 text-amber-600" />
            {isIpadOrIos ? 'Import Single File from Files (.json)' : 'Restore Single File (.json)'}
          </button>
        </div>
      )}
    </div>
  );
};
