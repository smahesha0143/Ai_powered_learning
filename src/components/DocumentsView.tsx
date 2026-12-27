import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderLock,
  Image as ImageIcon,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type { DocumentCategory, StudentDocumentDetail, StudentDocumentMeta } from '../types.ts';

interface DocumentsViewProps {
  isOffline: boolean;
}

const CATEGORY_OPTIONS: Array<{ value: DocumentCategory; label: string }> = [
  { value: 'marks_card', label: 'Marks Card' },
  { value: 'aadhaar', label: 'Aadhaar Card' },
  { value: 'id_card', label: 'Student ID Card' },
  { value: 'certificate', label: 'Certificate' },
  { value: 'other', label: 'Other Document' },
];

const CATEGORY_LABEL = Object.fromEntries(
  CATEGORY_OPTIONS.map((c) => [c.value, c.label]),
) as Record<DocumentCategory, string>;

const MAX_SIZE_BYTES = 5 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentsView({ isOffline }: DocumentsViewProps) {
  const [docs, setDocs] = useState<StudentDocumentMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterCat, setFilterCat] = useState<'all' | DocumentCategory>('all');

  const [showUpload, setShowUpload] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('marks_card');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [activeDoc, setActiveDoc] = useState<StudentDocumentDetail | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [blurPreview, setBlurPreview] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadDocs = async () => {
    setLoading(true);
    setError(null);
    if (isOffline) {
      setLoading(false);
      return;
    }
    try {
      const list = await api.getDocuments();
      setDocs(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your documents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, [isOffline]);

  const filtered = useMemo(() => {
    if (filterCat === 'all') return docs;
    return docs.filter((d) => d.category === filterCat);
  }, [docs, filterCat]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const selected = e.target.files?.[0] ?? null;
    if (!selected) {
      setFile(null);
      return;
    }
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(selected.type)) {
      setFormError('Please select a JPG, PNG, WEBP photo or a PDF file.');
      setFile(null);
      return;
    }
    if (selected.size > MAX_SIZE_BYTES) {
      setFormError('File is larger than 5 MB. Please upload a smaller scan or photo.');
      setFile(null);
      return;
    }
    setFile(selected);
    if (!title.trim()) {
      setTitle(selected.name.replace(/\.[^.]+$/, '').slice(0, 80));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setFormError('Please choose a photo or PDF file first.');
      return;
    }
    setUploading(true);
    setFormError(null);
    try {
      const created = await api.uploadDocument(file, title.trim(), category, notes.trim());
      setDocs((prev) => [created, ...prev]);
      setFile(null);
      setTitle('');
      setNotes('');
      setCategory('marks_card');
      setShowUpload(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenDoc = async (doc: StudentDocumentMeta) => {
    setOpeningId(doc.id);
    setError(null);
    try {
      const full = await api.getDocument(doc.id);
      setBlurPreview(full.category === 'aadhaar');
      setActiveDoc(full);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open document.');
    } finally {
      setOpeningId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await api.deleteDocument(id);
      setDocs((prev) => prev.filter((d) => d.id !== id));
      if (activeDoc?.id === id) setActiveDoc(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete document.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Personal documents
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Private vault for your marks cards, Aadhaar card, student ID, and certificates.
          </p>
        </div>
        <button
          onClick={() => {
            setFormError(null);
            setShowUpload((v) => !v);
          }}
          disabled={isOffline}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Upload document
        </button>
      </div>

      {/* Privacy Notice */}
      <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl px-4 py-3 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
        <p className="text-xs sm:text-sm text-blue-950 leading-relaxed">
          Only your signed-in account can view these files. They are never shared in study groups,
          never visible in the Parent Portal, and never sent to the AI assistant.
        </p>
      </div>

      {isOffline && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm">
          Reconnect to the internet to upload or view private documents. For security, ID photos are
          not cached offline on shared devices.
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Upload Form */}
      {showUpload && !isOffline && (
        <form
          onSubmit={handleUpload}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Add a personal document
            </h2>
            <button
              type="button"
              onClick={() => setShowUpload(false)}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              aria-label="Close upload form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Document title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Semester 3 Marks Card"
                maxLength={100}
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">Short note (optional)</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Keep ready for scholarship renewal"
              maxLength={200}
              className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700 block mb-1.5">
              Photo or PDF file (JPG, PNG, WEBP, PDF · max 5 MB)
            </span>
            <div className="border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-xl p-5 text-center transition-colors cursor-pointer bg-slate-50/70">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
              <Upload className="w-6 h-6 text-slate-500 mx-auto mb-2" />
              {file ? (
                <p className="text-sm font-medium text-slate-900">
                  {file.name}{' '}
                  <span className="text-xs text-slate-500 font-normal">
                    ({formatBytes(file.size)})
                  </span>
                </p>
              ) : (
                <p className="text-sm text-slate-600">
                  Click to pick a clear photo or scanned PDF
                </p>
              )}
            </div>
          </label>

          {formError && <p className="text-xs text-red-700">{formError}</p>}

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowUpload(false)}
              className="min-h-[42px] px-4 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !file}
              className="min-h-[42px] px-5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {uploading ? 'Saving...' : 'Save privately'}
            </button>
          </div>
        </form>
      )}

      {/* Category Filter */}
      {!isOffline && docs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setFilterCat('all')}
            className={`min-h-[34px] px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              filterCat === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            All ({docs.length})
          </button>
          {CATEGORY_OPTIONS.map((opt) => {
            const count = docs.filter((d) => d.category === opt.value).length;
            if (count === 0) return null;
            return (
              <button
                key={opt.value}
                onClick={() => setFilterCat(opt.value)}
                className={`min-h-[34px] px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  filterCat === opt.value
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Document Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-36 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : !isOffline && filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 mx-auto flex items-center justify-center">
            <FolderLock className="w-6 h-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            No documents saved yet
          </h2>
          <p className="text-sm text-slate-600 max-w-sm mx-auto">
            Store copies of your marks cards, Aadhaar card, college ID, and certificates safely in
            one place.
          </p>
          <button
            onClick={() => setShowUpload(true)}
            className="mt-2 inline-flex items-center gap-2 min-h-[42px] px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Upload first document
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((doc) => {
            const isPdf = doc.mimeType === 'application/pdf';
            return (
              <div
                key={doc.id}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    {isPdf ? <FileText className="w-5 h-5" /> : <ImageIcon className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">{doc.title}</h3>
                    <p className="text-xs text-blue-700 font-medium mt-0.5">
                      {CATEGORY_LABEL[doc.category] || 'Document'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {formatBytes(doc.fileSizeBytes)} ·{' '}
                      {new Date(doc.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                {doc.notes && (
                  <p className="text-xs text-slate-600 line-clamp-2">{doc.notes}</p>
                )}

                <div className="mt-auto pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    onClick={() => handleOpenDoc(doc)}
                    disabled={openingId === doc.id}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer disabled:opacity-50"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {openingId === doc.id ? 'Opening...' : 'View safely'}
                  </button>

                  {confirmDeleteId === doc.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleDelete(doc.id)}
                        disabled={deletingId === doc.id}
                        className="text-xs font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                      >
                        {deletingId === doc.id ? 'Deleting...' : 'Confirm'}
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(doc.id)}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Modal */}
      {activeDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 p-4 flex items-center justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={activeDoc.title}
        >
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-base font-semibold text-slate-900 truncate">
                  {activeDoc.title}
                </h3>
                <p className="text-xs text-slate-500">
                  {CATEGORY_LABEL[activeDoc.category]} · {formatBytes(activeDoc.fileSizeBytes)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setBlurPreview((b) => !b)}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  {blurPreview ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  {blurPreview ? 'Reveal' : 'Hide'}
                </button>
                <a
                  href={activeDoc.fileDataUrl}
                  download={activeDoc.originalFilename || `${activeDoc.title}.file`}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
                <button
                  onClick={() => setActiveDoc(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center relative min-h-[320px]">
              {activeDoc.mimeType === 'application/pdf' ? (
                <object
                  data={activeDoc.fileDataUrl}
                  type="application/pdf"
                  className={`w-full h-[60vh] rounded-lg bg-white transition-all ${
                    blurPreview ? 'blur-lg select-none pointer-events-none' : ''
                  }`}
                >
                  <p className="text-sm text-slate-600 p-6 text-center">
                    PDF preview is not supported in this browser. Click Download above to open it.
                  </p>
                </object>
              ) : (
                <img
                  src={activeDoc.fileDataUrl}
                  alt={activeDoc.title}
                  className={`max-h-[65vh] max-w-full rounded-lg object-contain transition-all ${
                    blurPreview ? 'blur-xl select-none' : ''
                  }`}
                />
              )}
              {blurPreview && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span className="bg-slate-900/80 text-white text-xs font-medium px-3 py-1.5 rounded-lg">
                    Preview hidden for privacy — tap Reveal to view
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
