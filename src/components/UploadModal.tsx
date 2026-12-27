import { useRef, useState } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { api } from '../lib/api.ts';
import { addOfflineTextNote } from '../lib/offline.ts';
import type { NoteListItem } from '../types.ts';

interface UploadModalProps {
  isOffline?: boolean;
  onClose: () => void;
  onCreated: (note: NoteListItem) => void;
}

const MAX_PDF_BYTES = 10 * 1024 * 1024;

export function UploadModal({ isOffline = false, onClose, onCreated }: UploadModalProps) {
  const [mode, setMode] = useState<'pdf' | 'text'>(isOffline ? 'text' : 'pdf');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('General');
  const [content, setContent] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFilePick = (picked: File | undefined) => {
    setError(null);
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith('.pdf')) {
      setError('Only PDF files (.pdf) are supported.');
      return;
    }
    if (picked.size > MAX_PDF_BYTES) {
      setError('This PDF exceeds the 10 MB limit. Please upload a smaller file.');
      return;
    }
    setFile(picked);
    if (!title.trim()) {
      setTitle(picked.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim());
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'pdf') {
      if (isOffline) {
        setError('PDF upload requires internet. Switch to typed notes to save offline.');
        return;
      }
      if (!file) {
        setError('Please choose a PDF file to upload.');
        return;
      }
      setSubmitting(true);
      setStatusText('Validating and reading PDF pages...');
      try {
        const note = await api.uploadPdfNote(file, title, subject);
        onCreated(note);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to upload PDF.');
      } finally {
        setSubmitting(false);
        setStatusText(null);
      }
    } else {
      if (title.trim().length < 2) {
        setError('Please enter a short title for your notes.');
        return;
      }
      if (content.trim().length < 30) {
        setError('Please enter at least 30 characters of study notes.');
        return;
      }
      setSubmitting(true);
      setStatusText(isOffline ? 'Saving note offline...' : 'Saving notes...');
      try {
        if (isOffline) {
          const note = await addOfflineTextNote(
            title.trim(),
            subject.trim() || 'General',
            content.trim(),
          );
          onCreated(note);
          return;
        }
        try {
          const note = await api.createTextNote({
            title: title.trim(),
            subject: subject.trim() || 'General',
            content: content.trim(),
          });
          onCreated(note);
        } catch {
          const offlineNote = await addOfflineTextNote(
            title.trim(),
            subject.trim() || 'General',
            content.trim(),
          );
          onCreated(offlineNote);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save typed notes.');
      } finally {
        setSubmitting(false);
        setStatusText(null);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 id="upload-modal-title" className="font-display text-lg font-semibold text-slate-900">
            Add study notes
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {isOffline && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
              You are offline. PDF uploads need internet, but typed notes save right now and sync
              automatically when you reconnect.
            </p>
          )}

          {/* Segmented mode switch */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('pdf');
                setError(null);
              }}
              className={`min-h-[38px] text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'pdf'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upload PDF
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('text');
                setError(null);
              }}
              className={`min-h-[38px] text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'text'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Type or paste notes
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="note-title" className="block text-xs font-medium text-slate-700 mb-1">
                Title
              </label>
              <input
                id="note-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Chapter 4: Cell Biology"
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="note-subject" className="block text-xs font-medium text-slate-700 mb-1">
                Subject
              </label>
              <input
                id="note-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Biology"
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
          </div>

          {mode === 'pdf' ? (
            <div>
              <div
                onClick={() => !isOffline && inputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!isOffline) handleFilePick(e.dataTransfer.files?.[0]);
                }}
                className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors bg-slate-50/70 ${
                  isOffline
                    ? 'border-slate-200 opacity-60 cursor-not-allowed'
                    : 'border-slate-300 hover:border-blue-500 cursor-pointer'
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={isOffline}
                  className="hidden"
                  onChange={(e) => handleFilePick(e.target.files?.[0])}
                />
                <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 mx-auto flex items-center justify-center mb-3 text-blue-600">
                  {file ? <FileText className="w-5 h-5" /> : <Upload className="w-5 h-5" />}
                </div>
                {file ? (
                  <div>
                    <p className="text-sm font-medium text-slate-900 truncate">{file.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {(file.size / 1024 / 1024).toFixed(2)} MB · Click to change
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-medium text-slate-800">
                      {isOffline
                        ? 'Reconnect to upload PDFs'
                        : 'Click to pick a PDF or drag it here'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      PDF only · Max 10 MB · Up to 80 pages
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="note-content" className="block text-xs font-medium text-slate-700 mb-1">
                Notes text
              </label>
              <textarea
                id="note-content"
                rows={7}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Paste lecture notes or textbook highlights here..."
                className="w-full p-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 resize-y"
              />
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {content.trim().length} characters · Minimum 30
              </p>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}

          {statusText && (
            <p className="text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3.5 py-2.5">
              {statusText}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || (mode === 'pdf' && isOffline)}
              className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Saving...' : isOffline && mode === 'text' ? 'Save offline' : 'Save notes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
