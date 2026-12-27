import { useEffect, useState } from 'react';
import { ArrowLeft, BellRing, CheckCircle2, Clock, ShieldCheck, Smartphone } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { ParentPortalSnapshot } from '../types.ts';

interface ParentPortalViewProps {
  initialCode?: string;
  onBack: () => void;
  standalone?: boolean;
}

export function ParentPortalView({
  initialCode = '',
  onBack,
  standalone = false,
}: ParentPortalViewProps) {
  const [codeInput, setCodeInput] = useState(initialCode.toUpperCase());
  const [activeCode, setActiveCode] = useState(initialCode.toUpperCase());
  const [snapshot, setSnapshot] = useState<ParentPortalSnapshot | null>(null);
  const [loading, setLoading] = useState(Boolean(initialCode));
  const [error, setError] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<number | null>(null);

  const fetchPortal = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getParentPortal(clean);
      setSnapshot(data);
      setActiveCode(clean);
    } catch (err) {
      setSnapshot(null);
      setError(err instanceof Error ? err.message : 'Invalid or expired parent tracking code.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode) {
      fetchPortal(initialCode);
    }
  }, [initialCode]);

  const handleSubmitCode = (e: React.FormEvent) => {
    e.preventDefault();
    fetchPortal(codeInput);
  };

  const handleMarkRead = async (reminderId: number) => {
    setMarkingId(reminderId);
    try {
      await api.markParentReminderRead(activeCode, reminderId);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              reminders: prev.reminders.map((r) =>
                r.id === reminderId ? { ...r, status: 'read' } : r,
              ),
            }
          : prev,
      );
    } catch {
      // non-blocking
    } finally {
      setMarkingId(null);
    }
  };

  return (
    <div className={standalone ? 'min-h-screen bg-slate-50 py-8 px-4 sm:px-6' : 'space-y-6'}>
      <div className={standalone ? 'max-w-4xl mx-auto space-y-6' : 'space-y-6'}>
        <div className="flex items-center justify-between gap-4">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {standalone ? 'Back to NoteScholar' : 'Back to Parent settings'}
          </button>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
            <ShieldCheck className="w-3.5 h-3.5" />
            Read-only view
          </span>
        </div>

        {/* Code Entry Box */}
        {!snapshot && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 max-w-lg mx-auto space-y-4">
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Parent Progress Portal
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Enter the tracking code shared by your student (example: <span className="font-mono">PAR-A1B2C3D4</span>) to view their study progress, screen time balance, timetable, and reminders.
            </p>
            <form onSubmit={handleSubmitCode} className="space-y-3">
              <input
                type="text"
                required
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="PAR-XXXXXXXX"
                className="w-full min-h-[46px] px-4 font-mono text-base tracking-wider uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {error && <p className="text-xs text-red-700">{error}</p>}
              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Loading progress...' : 'View student progress'}
              </button>
            </form>
          </div>
        )}

        {/* Portal Snapshot */}
        {snapshot && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6">
              <p className="text-xs font-medium text-blue-700">
                Hello, {snapshot.parentName}
              </p>
              <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900">
                {snapshot.student.fullName}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {[snapshot.student.course, snapshot.student.studyYear, snapshot.student.favoriteSubject]
                  .filter(Boolean)
                  .join(' · ') || 'Student progress overview'}
              </p>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Quiz average</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {snapshot.stats.totalQuizzesTaken > 0
                    ? `${snapshot.stats.averageScorePercent}%`
                    : '—'}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {snapshot.stats.totalQuizzesTaken} attempts
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                  Study (7 days)
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-blue-700 tabular-nums">
                  {snapshot.stats.weekStudyMinutes} min
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {snapshot.stats.totalNotes} notes saved
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
                  <Smartphone className="w-3.5 h-3.5 text-amber-600" />
                  Social media (7d)
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-amber-700 tabular-nums">
                  {snapshot.stats.weekDistractionMinutes} min
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Logged phone usage</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Social media today</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {snapshot.stats.todayDistractionMinutes} min
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Logged today</p>
              </div>
            </div>

            {/* Reminders */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                <BellRing className="w-4 h-4 text-blue-600" />
                Reminders from student ({snapshot.reminders.length})
              </h2>
              {snapshot.reminders.length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">No reminders yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {snapshot.reminders.map((r) => (
                    <div
                      key={r.id}
                      className="border border-slate-200/80 bg-slate-50 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-semibold text-slate-700 capitalize">
                            {r.category}
                          </span>
                          <span>·</span>
                          <span>{new Date(r.createdAt).toLocaleDateString()}</span>
                        </div>
                        <p className="text-sm text-slate-800 whitespace-pre-wrap">{r.message}</p>
                      </div>
                      {r.status === 'read' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                          Read
                        </span>
                      ) : (
                        <button
                          onClick={() => handleMarkRead(r.id)}
                          disabled={markingId === r.id}
                          className="min-h-[36px] px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {markingId === r.id ? 'Saving...' : 'Mark as read'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Weak Topics + Recent Attempts */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Topics needing attention
                </h2>
                {snapshot.weakTopics.length === 0 ? (
                  <p className="text-sm text-slate-500">No quiz topics recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {snapshot.weakTopics.map((t) => (
                      <div key={t.topic} className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-slate-800 truncate pr-2">
                            {t.topic}
                          </span>
                          <span className="font-mono text-xs text-slate-600 tabular-nums">
                            {t.accuracy}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              t.accuracy < 60
                                ? 'bg-red-500'
                                : t.accuracy < 80
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-600'
                            }`}
                            style={{ width: `${Math.max(4, t.accuracy)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Recent quiz results
                </h2>
                {snapshot.recentAttempts.length === 0 ? (
                  <p className="text-sm text-slate-500">No quizzes completed yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {snapshot.recentAttempts.map((a, idx) => (
                      <div key={idx} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-medium text-slate-800">{a.noteTitle}</span>
                        <span className="font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                          {a.percent}% ({a.score}/{a.total})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Timetable Preview */}
            {snapshot.upcomingTimetable.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Student timetable overview
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {snapshot.upcomingTimetable.slice(0, 8).map((slot) => (
                    <div
                      key={slot.id}
                      className="border border-slate-100 bg-slate-50 rounded-lg px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold text-slate-800">
                        <span>{slot.subject}</span>
                        <span className="text-blue-700 capitalize">{slot.scheduleType}</span>
                      </div>
                      <p className="text-slate-500 mt-0.5 font-mono tabular-nums">
                        {slot.dayOfWeek} · {slot.startTime}–{slot.endTime}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
