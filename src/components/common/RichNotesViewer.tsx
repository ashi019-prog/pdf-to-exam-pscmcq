import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Edit3,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Maximize2,
  PenTool,
  Plus,
  RotateCcw,
  Shuffle,
  Table2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { NoteBlock, TopicBank } from '../../types/studyPlanner';

interface RichNotesViewerProps {
  blocks?: NoteBlock[];
  onDeleteBlock?: (blockId: string) => void;
  compact?: boolean;
  expanded?: boolean;
}

/**
 * Renders rich topic notes: formatted words/text blocks, structured tables,
 * uploaded photos/diagrams, and saved hand-drawn sketches (with tap-to-zoom).
 */
export const RichNotesViewer: React.FC<RichNotesViewerProps> = ({
  blocks,
  onDeleteBlock,
  compact = false,
  expanded = false,
}) => {
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [zoomTitle, setZoomTitle] = useState<string>('');

  if (!blocks || blocks.length === 0) return null;

  return (
    <div className="space-y-3">
      {blocks.map((block) => (
        <div
          key={block.id}
          className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm text-xs"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div className="flex min-w-0 items-center gap-1.5 font-bold text-slate-800">
              {block.type === 'text' && <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-600" />}
              {block.type === 'image' && <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
              {block.type === 'table' && <Table2 className="h-3.5 w-3.5 shrink-0 text-amber-600" />}
              {block.type === 'drawing' && <PenTool className="h-3.5 w-3.5 shrink-0 text-purple-600" />}
              {block.type === 'html' && <FileCode2 className="h-3.5 w-3.5 shrink-0 text-teal-600" />}
              <span className="truncate">
                {block.title ||
                  (block.type === 'image'
                    ? 'Picture Note'
                    : block.type === 'table'
                    ? 'Table Note'
                    : block.type === 'drawing'
                    ? 'Sketch / Diagram'
                    : block.type === 'html'
                    ? 'Rich HTML Note'
                    : 'Text Note')}
              </span>
              {block.sourceFileName && (
                <span className="hidden sm:inline rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                  {block.sourceFileName}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {(block.type === 'image' || block.type === 'drawing') && block.imageDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setZoomImageUrl(block.imageDataUrl ?? null);
                    setZoomTitle(block.title || 'Note Image');
                  }}
                  title="Zoom Image"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              )}
              {onDeleteBlock && (
                <button
                  type="button"
                  onClick={() => onDeleteBlock(block.id)}
                  title="Remove this note block"
                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>


          {/* SELF-CONTAINED HTML RICH NOTE BLOCK (Exact PDF-like layout & Malayalam fonts) */}
          {block.type === 'html' && block.htmlContent && (
            <div className="mt-2 overflow-hidden rounded-lg border border-slate-200 bg-white">
              <iframe
                title={block.title || 'Rich HTML Study Note'}
                srcDoc={block.htmlContent}
                sandbox="allow-same-origin"
                className={`w-full border-0 bg-white ${
                  expanded ? 'h-[72vh]' : compact ? 'h-64' : 'h-96'
                }`}
              />
            </div>
          )}

          {/* TEXT BLOCK */}
          {block.type === 'text' && block.content && (
            <p
              className={`mt-2 whitespace-pre-wrap leading-relaxed text-slate-700 ${
                expanded
                  ? 'text-sm leading-7'
                  : compact
                  ? 'max-h-40 overflow-y-auto'
                  : 'max-h-72 overflow-y-auto'
              }`}
            >
              {block.content}
            </p>
          )}

          {/* IMAGE OR DRAWING BLOCK */}
          {(block.type === 'image' || block.type === 'drawing') && block.imageDataUrl && (
            <div className="mt-2 space-y-2">
              <img
                src={block.imageDataUrl}
                alt={block.title || 'Topic note visual'}
                onClick={() => {
                  setZoomImageUrl(block.imageDataUrl ?? null);
                  setZoomTitle(block.title || 'Note Image');
                }}
                className={`w-full cursor-zoom-in rounded-lg border border-slate-200 object-contain bg-slate-50 ${
                  expanded ? 'max-h-[540px]' : compact ? 'max-h-48' : 'max-h-72'
                }`}
              />
              {block.extractedText && (
                <details
                  open={expanded}
                  className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600"
                >
                  <summary className="cursor-pointer font-semibold text-indigo-700">
                    Extracted OCR Text ({block.extractedText.length} chars)
                  </summary>
                  <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-700">
                    {block.extractedText}
                  </p>
                </details>
              )}
            </div>
          )}

          {/* TABLE BLOCK */}
          {block.type === 'table' && block.headers && block.rows && (
            <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
              <table className={`w-full border-collapse text-left ${expanded ? 'text-xs' : 'text-[11px]'}`}>
                <thead>
                  <tr className="bg-indigo-50/70 text-indigo-950">
                    {block.headers.map((h, idx) => (
                      <th
                        key={idx}
                        className="border-b border-slate-200 px-3 py-2 font-bold"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2 text-slate-700">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}

      {/* Zoom Lightbox Modal */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          onClick={() => setZoomImageUrl(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-auto rounded-2xl bg-white p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">{zoomTitle}</span>
              <button
                type="button"
                onClick={() => setZoomImageUrl(null)}
                className="rounded-lg bg-slate-100 p-1 text-slate-600 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomImageUrl}
              alt={zoomTitle}
              className="max-h-[78vh] w-auto rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface FullNotesReaderModalProps {
  topic: TopicBank;
  categoryName?: string;
  questionCount: number;
  onClose: () => void;
  onEditNotes: () => void;
  onPracticeTopic?: () => void;
}

/**
 * Full-screen / distraction-free Topic Notes Reader showing complete Study Notes,
 * Key Facts, Pictures, Tables, Drawings, and Keywords (ideal for reading on PC & iPad).
 */
export const FullNotesReaderModal: React.FC<FullNotesReaderModalProps> = ({
  topic,
  categoryName,
  questionCount,
  onClose,
  onEditNotes,
  onPracticeTopic,
}) => {
  const autoExtracted =
    !topic.studyNotes?.trim()
      ? topic.questions
          .map((q) => (q.explanation || q.background || '').trim())
          .filter((txt, idx, arr) => Boolean(txt) && arr.indexOf(txt) === idx)
      : [];

  const hasAnyNotes =
    Boolean(topic.studyNotes && topic.studyNotes.trim()) ||
    Boolean(topic.keyFacts && topic.keyFacts.length > 0) ||
    Boolean(topic.noteBlocks && topic.noteBlocks.length > 0) ||
    autoExtracted.length > 0;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Reader Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-indigo-700">
              {categoryName && <span>{categoryName}</span>}
              {categoryName && <span className="text-slate-400">›</span>}
              <span>{topic.category}</span>
            </div>
            <h2 className="mt-0.5 flex items-center gap-2 text-lg font-extrabold text-slate-900">
              <BookOpen className="h-5 w-5 shrink-0 text-indigo-600" />
              <span className="truncate">{topic.name}</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onEditNotes}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit / Upload Notes
            </button>
            {onPracticeTopic && (
              <button
                type="button"
                disabled={questionCount === 0}
                onClick={onPracticeTopic}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Practice ({questionCount} Qs)
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              title="Close Full Notes"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Full Notes Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-7">
          {!hasAnyNotes ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
              <FileText className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 font-bold text-slate-800">No notes added for this topic yet</p>
              <p className="mt-1 text-xs">
                Click <strong>Edit / Upload Notes</strong> to write notes, add a table or drawing,
                or upload a Photo, PDF, or Word (.docx) file.
              </p>
            </div>
          ) : (
            <>
              {/* Full Study Notes Text */}
              {topic.studyNotes && topic.studyNotes.trim() && (
                <section className="rounded-2xl border border-indigo-100 bg-indigo-50/30 p-5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-indigo-900">
                    Study Notes &amp; Background
                  </h3>
                  <p className="mt-2.5 whitespace-pre-wrap text-sm leading-7 text-slate-800">
                    {topic.studyNotes.trim()}
                  </p>
                </section>
              )}

              {/* Auto-summarized highlights if manual studyNotes are empty */}
              {autoExtracted.length > 0 && (
                <section className="rounded-2xl border border-indigo-100 bg-indigo-50/30 p-5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-indigo-900">
                    Key Explanations from Question Bank
                  </h3>
                  <ul className="mt-2.5 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-800">
                    {autoExtracted.map((txt, idx) => (
                      <li key={idx}>{txt}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Quick Key Facts */}
              {topic.keyFacts && topic.keyFacts.length > 0 && (
                <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
                    Quick Key Facts ({topic.keyFacts.length})
                  </h3>
                  <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-800">
                    {topic.keyFacts.map((fact, idx) => (
                      <li key={idx}>{fact}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Full-Size Rich Note Blocks (Pictures, Tables, Drawings, Extracted Docs) */}
              {topic.noteBlocks && topic.noteBlocks.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                    Attached Visuals, Tables, Drawings &amp; Documents ({topic.noteBlocks.length})
                  </h3>
                  <RichNotesViewer blocks={topic.noteBlocks} expanded />
                </section>
              )}

              {/* Keywords */}
              {topic.keywords && topic.keywords.length > 0 && (
                <section className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
                    <Tag className="h-3.5 w-3.5" />
                    Keywords:
                  </span>
                  {topic.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700"
                    >
                      {kw}
                    </span>
                  ))}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

interface DrawingPadModalProps {
  onSave: (title: string, imageDataUrl: string) => void;
  onClose: () => void;
}

const PEN_COLORS = [
  { label: 'Black', value: '#0f172a' },
  { label: 'Indigo', value: '#4f46e5' },
  { label: 'Red', value: '#e11d48' },
  { label: 'Green', value: '#059669' },
];

/**
 * Touch, Apple Pencil & Mouse Sketch Pad for drawing diagrams, mind-maps, or math notes.
 */
export const DrawingPadModal: React.FC<DrawingPadModalProps> = ({ onSave, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [title, setTitle] = useState('Diagram / Sketch');
  const [color, setColor] = useState('#0f172a');
  const [lineWidth, setLineWidth] = useState(3);

  const resetCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };

  useEffect(() => {
    resetCanvas();
  }, []);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    drawingRef.current = true;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    onSave(title.trim() || 'Diagram / Sketch', dataUrl);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-4 shadow-2xl space-y-3 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
          <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
            <PenTool className="h-4 w-4 text-purple-600" />
            Draw Note / Diagram (Touch, Apple Pencil &amp; Mouse)
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Sketch title..."
            className="min-w-[160px] flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
          />

          <div className="flex items-center gap-1.5">
            {PEN_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setColor(c.value)}
                title={c.label}
                className={`h-6 w-6 rounded-full border-2 ${
                  color === c.value ? 'border-indigo-500 scale-110' : 'border-slate-200'
                }`}
                style={{ backgroundColor: c.value }}
              />
            ))}

            <select
              value={lineWidth}
              onChange={(e) => setLineWidth(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
            >
              <option value={2}>Thin</option>
              <option value={4}>Medium</option>
              <option value={7}>Thick</option>
            </select>

            <button
              type="button"
              onClick={resetCanvas}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-white">
          <canvas
            ref={canvasRef}
            width={900}
            height={480}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="h-[300px] w-full touch-none cursor-crosshair bg-white sm:h-[360px]"
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-xl bg-purple-600 px-4 py-2 font-semibold text-white hover:bg-purple-700"
          >
            Save Drawing to Notes
          </button>
        </div>
      </div>
    </div>
  );
};

interface TableBuilderModalProps {
  onSave: (title: string, headers: string[], rows: string[][]) => void;
  onClose: () => void;
}

/**
 * Interactive Table Builder so users can create structured tables inside topic notes
 * (tables also power high-accuracy MCQ generation!).
 */
export const TableBuilderModal: React.FC<TableBuilderModalProps> = ({ onSave, onClose }) => {
  const [title, setTitle] = useState('Comparison / Key Facts Table');
  const [headers, setHeaders] = useState<string[]>(['Event / Term', 'Year / Person', 'Key Detail']);
  const [rows, setRows] = useState<string[][]>([
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
  ]);

  const addColumn = () => {
    if (headers.length >= 5) return;
    setHeaders((prev) => [...prev, `Column ${prev.length + 1}`]);
    setRows((prev) => prev.map((r) => [...r, '']));
  };

  const addRow = () => {
    setRows((prev) => [...prev, headers.map(() => '')]);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHeaders = headers.map((h, i) => h.trim() || `Col ${i + 1}`);
    const cleanRows = rows
      .map((r) => r.map((c) => c.trim()))
      .filter((r) => r.some((c) => c.length > 0));
    if (cleanRows.length === 0) return;
    onSave(title.trim() || 'Notes Table', cleanHeaders, cleanRows);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSave}
        className="w-full max-w-2xl rounded-2xl bg-white p-4 shadow-2xl space-y-3 text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
          <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
            <Table2 className="h-4 w-4 text-amber-600" />
            Add Table to Topic Notes
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Table title..."
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
          />
          <button
            type="button"
            onClick={addColumn}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Column
          </button>
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Row
          </button>
        </div>

        <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-indigo-50/70">
                {headers.map((h, colIdx) => (
                  <th key={colIdx} className="border border-slate-200 p-1.5">
                    <input
                      type="text"
                      value={h}
                      onChange={(e) =>
                        setHeaders((prev) =>
                          prev.map((val, idx) => (idx === colIdx ? e.target.value : val))
                        )
                      }
                      className="w-full rounded border border-indigo-200 bg-white px-2 py-1 font-bold text-indigo-950"
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {row.map((cell, colIdx) => (
                    <td key={colIdx} className="border border-slate-200 p-1">
                      <input
                        type="text"
                        value={cell}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, rI) =>
                              rI === rowIdx
                                ? r.map((c, cI) => (cI === colIdx ? e.target.value : c))
                                : r
                            )
                          )
                        }
                        placeholder="..."
                        className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-slate-500">
          Tip: Tables with 4+ rows automatically generate super-accurate MCQs where wrong options come
          from the exact same column!
        </p>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-xl bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700"
          >
            Save Table to Notes
          </button>
        </div>
      </form>
    </div>
  );
};
