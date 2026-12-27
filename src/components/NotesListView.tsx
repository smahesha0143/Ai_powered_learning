import { useMemo, useState } from 'react';
import { ArrowRight, FileText, Plus, Search, Trash2 } from 'lucide-react';
import type { NoteListItem } from '../types.ts';

interface NotesListViewProps {
  notes: NoteListItem[];
  loading: boolean;
  onAddNotes: () => void;
  onOpenNote: (noteId: number) => void;
  onDeleteNote: (noteId: number) => Promise<void>;
}

export function NotesListView({
  notes,
  loading,
  onAddNotes,
  onOpenNote,
  onDeleteNote,
}: NotesListViewProps) {
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const safeNotes = useMemo(
    () =>
      Array.isArray(notes)
        ? notes.filter((n): n is NoteListItem => Boolean(n && typeof n.id === 'number'))
        : [],
    [notes],
  );

  const subjects = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const n of safeNotes) {
      set.add(n.subject || 'General');
    }
    return Array.from(set);
  }, [safeNotes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return safeNotes.filter((n) => {
      const sub = n.subject || 'General';
      const title = n.title || '';
      if (subjectFilter !== 'All' && sub !== subjectFilter) return false;
      if (!q) return true;
      return title.toLowerCase().includes(q) || sub.toLowerCase().includes(q);
    });
  }, [safeNotes, query, subjectFilter]);

  const handleConfirmDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await onDeleteNote(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            My notes
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Open any note to summarize, take a quiz, chat with citations, or review flashcards.
          </p>
        </div>
        <button
          onClick={onAddNotes}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add notes
        </button>
      </div>

      {/* Search + Subject filter */}
      {safeNotes.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by title or subject..."
              className="w-full min-h-[42px] pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
            />
          </div>
          {subjects.length > 2 && (
            <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
              {subjects.map((sub) => (
                <button
                  key={sub}
                  onClick={() => setSubjectFilter(sub)}
                  className={`min-h-[36px] px-3 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    subjectFilter === sub
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : safeNotes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-xl">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center mb-3">
            <FileText className="w-5 h-5" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900">No notes yet</h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Upload a lecture PDF or paste your class notes to begin studying.
          </p>
          <button
            onClick={onAddNotes}
            className="mt-5 inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add your first note
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 text-center bg-white border border-slate-200 rounded-xl">
          No notes matched your search.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((note) => (
            <div
              key={note.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <button
                    onClick={() => onOpenNote(note.id)}
                    className="text-left font-display text-base font-semibold text-slate-900 hover:text-blue-700 transition-colors cursor-pointer line-clamp-2"
                  >
                    {note.title}
                  </button>
                  {confirmDeleteId === note.id ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleConfirmDelete(note.id)}
                        disabled={deletingId === note.id}
                        className="px-2.5 py-1 text-xs font-medium text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                      >
                        {deletingId === note.id ? '...' : 'Delete'}
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(note.id)}
                      aria-label={`Delete ${note.title}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Unboxed metadata per zero-pill discipline */}
                <p className="mt-1.5 text-xs text-slate-500">
                  {note.subject || 'General'} · {note.sourceType === 'pdf' ? 'PDF' : 'Typed'} ·{' '}
                  <span className="tabular-nums">
                    {note.pageCount ?? 1} {(note.pageCount ?? 1) === 1 ? 'page' : 'pages'}
                  </span>{' '}
                  · {note.createdAt ? new Date(note.createdAt).toLocaleDateString() : ''}
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
                <p className="text-xs text-slate-600 tabular-nums">
                  {note.hasSummary ? 'Summary ready' : 'No summary'} · {note.quizCount}{' '}
                  {note.quizCount === 1 ? 'quiz' : 'quizzes'} · {note.dueFlashcards} due
                </p>
                <button
                  onClick={() => onOpenNote(note.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 whitespace-nowrap cursor-pointer"
                >
                  Open
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
