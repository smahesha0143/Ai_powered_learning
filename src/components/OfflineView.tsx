import { useEffect, useState } from 'react';
import { Download, Loader2, MessageSquare, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  clearQueuedSyncEvents,
  getQueuedSyncEvents,
  loadOfflineBundle,
  saveOfflineBundle,
} from '../lib/offline.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { OfflineBundle } from '../types.ts';

interface OfflineViewProps {
  isOffline: boolean;
  onOpenNote?: (noteId: number) => void;
}

export function OfflineView({ isOffline, onOpenNote }: OfflineViewProps) {
  const [bundle, setBundle] = useState<OfflineBundle | null>(null);
  const [queueCount, setQueueCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openNoteId, setOpenNoteId] = useState<number | null>(null);

  const refreshLocal = async () => {
    const [b, q] = await Promise.all([loadOfflineBundle(), getQueuedSyncEvents()]);
    setBundle(b);
    setQueueCount(q.length);
  };

  useEffect(() => {
    refreshLocal();
  }, []);

  const handleDownloadBundle = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const fresh = await api.getOfflineBundle();
      await saveOfflineBundle(fresh);
      setBundle(fresh);
      setNotice(`Saved ${fresh.notes.length} notes for offline study.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download offline pack.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const queued = await getQueuedSyncEvents();
      if (queued.length === 0) {
        setNotice('Everything is already synced.');
        return;
      }
      const syncedCount = await api.syncOfflineEvents(
        queued.map((e) => ({
          clientEventId: e.clientEventId,
          eventType: e.eventType,
          payload: e.payload,
        })),
      );
      await clearQueuedSyncEvents(queued.map((e) => e.clientEventId));
      setQueueCount(0);
      setNotice(`Synced ${syncedCount} offline progress update${syncedCount === 1 ? '' : 's'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync offline progress.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Offline library
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Use speaking chat, summaries, flashcards, quizzes, profile edits, and typed notes even
            without internet.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <PWAInstallButton compact />
          <button
            onClick={handleSyncNow}
            disabled={isOffline || syncing}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            {syncing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            Sync queue ({queueCount})
          </button>
          <button
            onClick={handleDownloadBundle}
            disabled={isOffline || saving}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Save latest offline
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4 text-sm">
        <div className="flex items-center gap-3">
          {isOffline ? (
            <WifiOff className="w-5 h-5 text-amber-600" />
          ) : (
            <Wifi className="w-5 h-5 text-emerald-600" />
          )}
          <div>
            <p className="font-medium text-slate-900">
              {isOffline ? 'Currently offline' : 'Connected online'}
            </p>
            <p className="text-xs text-slate-500">
              {bundle
                ? `Last saved ${new Date(bundle.syncedAt).toLocaleString()} · ${bundle.notes.length} notes cached`
                : 'No offline pack saved yet'}
            </p>
          </div>
        </div>
        <span className="font-mono text-xs text-slate-600 tabular-nums">
          {queueCount} pending
        </span>
      </div>

      {error && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {notice}
        </p>
      )}

      {!bundle || bundle.notes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Click <strong>Save latest offline</strong> while connected to store your pages, summaries,
          flashcards, quizzes, and speaking chat right on this device.
        </div>
      ) : (
        <div className="space-y-4">
          {bundle.notes.map((n) => {
            const expanded = openNoteId === n.id;
            return (
              <div key={n.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50">
                  <button
                    onClick={() => setOpenNoteId(expanded ? null : n.id)}
                    className="flex-1 text-left cursor-pointer min-w-0"
                  >
                    <p className="font-display text-base font-semibold text-slate-900 truncate">
                      {n.title}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                      {n.subject} · {n.summary ? 'Summary saved' : 'No summary'} ·{' '}
                      {n.flashcards.length} flashcards · {n.quizzes.length} quizzes
                      {n.id < 0 && ' · Created offline'}
                    </p>
                  </button>
                  <div className="flex items-center gap-3 shrink-0">
                    {onOpenNote && (
                      <button
                        onClick={() => onOpenNote(n.id)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-3 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Study &amp; chat
                      </button>
                    )}
                    <button
                      onClick={() => setOpenNoteId(expanded ? null : n.id)}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      {expanded ? 'Hide' : 'Preview'}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="px-5 pb-5 pt-2 border-t border-slate-100 space-y-5">
                    {n.summary && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-slate-500">Summary</h3>
                        <p className="text-sm text-slate-800">{n.summary.overview}</p>
                        <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700">
                          {n.summary.keyPoints.map((pt, i) => (
                            <li key={i}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {n.flashcards.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-slate-500">Saved flashcards</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {n.flashcards.map((c) => (
                            <div key={c.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 text-sm">
                              <p className="font-medium text-slate-900">{c.front}</p>
                              <p className="mt-1 text-xs text-slate-600">{c.back}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {n.quizzes.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-slate-500">
                          Saved quiz answers &amp; explanations
                        </h3>
                        {n.quizzes.map((q) => (
                          <div key={q.id} className="space-y-2">
                            <p className="text-sm font-medium text-slate-900">{q.title}</p>
                            {q.questions.map((qq, idx) => (
                              <div key={qq.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                                <p className="font-semibold text-slate-900">
                                  {idx + 1}. {qq.prompt}
                                </p>
                                <p className="text-emerald-700">Answer: {qq.correctAnswer}</p>
                                <p className="text-slate-600">{qq.explanation}</p>
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
