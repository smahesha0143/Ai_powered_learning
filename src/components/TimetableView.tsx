import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Circle, Clock, Plus, Trash2, X } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { TimetableDay, TimetableEntry } from '../types.ts';

interface TimetableViewProps {
  isOffline: boolean;
  defaultTerm?: string;
}

const DAYS: TimetableDay[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CACHE_KEY = 'notescholar_timetable_cache_v1';

function getTodayDay(): TimetableDay {
  const map: TimetableDay[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return map[new Date().getDay()] ?? 'Mon';
}

function readCachedTimetable(): TimetableEntry[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCachedTimetable(entries: TimetableEntry[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota issues
  }
}

export function TimetableView({ isOffline, defaultTerm = 'Current Semester' }: TimetableViewProps) {
  const [entries, setEntries] = useState<TimetableEntry[]>(() => readCachedTimetable());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'class' | 'study'>('class');
  const [dayFilter, setDayFilter] = useState<'all' | TimetableDay>('all');
  const [showAdd, setShowAdd] = useState(false);

  const [termLabel, setTermLabel] = useState(defaultTerm);
  const [dayOfWeek, setDayOfWeek] = useState<TimetableDay>(getTodayDay());
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [saving, setSaving] = useState(false);

  const today = getTodayDay();

  const loadTimetable = async () => {
    setLoading(true);
    setError(null);
    if (isOffline) {
      setEntries(readCachedTimetable());
      setLoading(false);
      return;
    }
    try {
      const list = await api.getTimetable();
      setEntries(list);
      saveCachedTimetable(list);
    } catch (err) {
      const cached = readCachedTimetable();
      if (cached.length > 0) {
        setEntries(cached);
      } else {
        setError(err instanceof Error ? err.message : 'Could not load timetable.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTimetable();
  }, [isOffline]);

  const tabEntries = useMemo(() => {
    return entries
      .filter((e) => e.scheduleType === tab)
      .filter((e) => (dayFilter === 'all' ? true : e.dayOfWeek === dayFilter))
      .sort((a, b) => {
        const dDiff = DAYS.indexOf(a.dayOfWeek) - DAYS.indexOf(b.dayOfWeek);
        if (dDiff !== 0) return dDiff;
        return a.startTime.localeCompare(b.startTime);
      });
  }, [entries, tab, dayFilter]);

  const groupedByDay = useMemo(() => {
    const map = new Map<TimetableDay, TimetableEntry[]>();
    for (const e of tabEntries) {
      const list = map.get(e.dayOfWeek) ?? [];
      list.push(e);
      map.set(e.dayOfWeek, list);
    }
    return DAYS.filter((d) => map.has(d)).map((d) => ({ day: d, items: map.get(d)! }));
  }, [tabEntries]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    if (endTime <= startTime) {
      setError('End time must be after start time.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.createTimetableEntry({
        scheduleType: tab,
        termLabel: termLabel.trim() || defaultTerm,
        dayOfWeek,
        startTime,
        endTime,
        subject: subject.trim(),
        details: details.trim(),
      });
      setEntries((prev) => {
        const next = [...prev, created];
        saveCachedTimetable(next);
        return next;
      });
      setSubject('');
      setDetails('');
      setShowAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add timetable slot.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDone = async (entry: TimetableEntry) => {
    if (isOffline) return;
    try {
      const updated = await api.updateTimetableEntry(entry.id, { completed: !entry.completed });
      setEntries((prev) => {
        const next = prev.map((e) => (e.id === entry.id ? updated : e));
        saveCachedTimetable(next);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update slot.');
    }
  };

  const handleDelete = async (id: number) => {
    if (isOffline) return;
    try {
      await api.deleteTimetableEntry(id);
      setEntries((prev) => {
        const next = prev.filter((e) => e.id !== id);
        saveCachedTimetable(next);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove slot.');
    }
  };

  const classCount = entries.filter((e) => e.scheduleType === 'class').length;
  const studyCount = entries.filter((e) => e.scheduleType === 'study').length;
  const studyDone = entries.filter((e) => e.scheduleType === 'study' && e.completed).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Timetable
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Organize your current semester classes and personal daily study plan.
          </p>
        </div>
        <button
          onClick={() => {
            setError(null);
            setShowAdd((v) => !v);
          }}
          disabled={isOffline}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add {tab === 'class' ? 'class' : 'study block'}
        </button>
      </div>

      {/* Summary Bar + Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="inline-flex bg-slate-200/70 p-1 rounded-xl w-full sm:w-auto">
          <button
            onClick={() => setTab('class')}
            className={`flex-1 sm:flex-initial min-h-[38px] px-4 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              tab === 'class'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Class timetable ({classCount})
          </button>
          <button
            onClick={() => setTab('study')}
            className={`flex-1 sm:flex-initial min-h-[38px] px-4 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              tab === 'study'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Study plan ({studyCount})
          </button>
        </div>

        {tab === 'study' && studyCount > 0 && (
          <p className="text-xs font-medium text-slate-600 tabular-nums">
            {studyDone} of {studyCount} study blocks completed
          </p>
        )}
      </div>

      {isOffline && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm">
          Viewing saved timetable offline. Reconnect to add, check off, or delete slots.
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Add Slot Form */}
      {showAdd && !isOffline && (
        <form
          onSubmit={handleAdd}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {tab === 'class' ? 'Add class / semester lecture' : 'Add personal study block'}
            </h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Subject / Topic</span>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={tab === 'class' ? 'e.g. Data Structures' : 'e.g. Revise Unit 2 Notes'}
                maxLength={100}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Year / Semester label</span>
              <input
                type="text"
                value={termLabel}
                onChange={(e) => setTermLabel(e.target.value)}
                placeholder="e.g. 2nd Year · Sem 4"
                maxLength={60}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Day</span>
              <select
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value as TimetableDay)}
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Start time</span>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">End time</span>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">
              {tab === 'class' ? 'Room / teacher (optional)' : 'Goal (optional)'}
            </span>
            <input
              type="text"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder={tab === 'class' ? 'e.g. Room 204 · Prof. Rao' : 'e.g. Solve 10 MCQs'}
              maxLength={200}
              className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="min-h-[40px] px-4 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save slot'}
            </button>
          </div>
        </form>
      )}

      {/* Day Filter */}
      <div className="flex flex-wrap gap-1.5">
        <button
          onClick={() => setDayFilter('all')}
          className={`min-h-[34px] px-3 text-xs font-medium rounded-lg border cursor-pointer ${
            dayFilter === 'all'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All week
        </button>
        {DAYS.map((d) => (
          <button
            key={d}
            onClick={() => setDayFilter(d)}
            className={`min-h-[34px] px-3 text-xs font-medium rounded-lg border cursor-pointer ${
              dayFilter === d
                ? 'bg-blue-600 text-white border-blue-600'
                : d === today
                  ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {d}
            {d === today ? ' (Today)' : ''}
          </button>
        ))}
      </div>

      {/* Entries */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : groupedByDay.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 mx-auto flex items-center justify-center">
            <CalendarDays className="w-6 h-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            No {tab === 'class' ? 'classes' : 'study blocks'} scheduled yet
          </h2>
          <p className="text-sm text-slate-600 max-w-sm mx-auto">
            {tab === 'class'
              ? 'Add your current semester lectures so you can check them anytime or ask the Easy AI helper.'
              : 'Plan focused study hours around your classes and tick them off as you finish.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByDay.map(({ day, items }) => (
            <section key={day} className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                <span>{day}</span>
                {day === today && (
                  <span className="text-[11px] font-medium normal-case text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                    Today
                  </span>
                )}
              </h2>
              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {tab === 'study' && (
                        <button
                          onClick={() => handleToggleDone(item)}
                          disabled={isOffline}
                          className="mt-0.5 text-slate-400 hover:text-emerald-600 cursor-pointer disabled:opacity-50"
                          aria-label={item.completed ? 'Mark not done' : 'Mark done'}
                        >
                          {item.completed ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                          ) : (
                            <Circle className="w-5 h-5" />
                          )}
                        </button>
                      )}
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold truncate ${
                            item.completed && tab === 'study'
                              ? 'line-through text-slate-400'
                              : 'text-slate-900'
                          }`}
                        >
                          {item.subject}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="w-3 h-3" />
                            {item.startTime}–{item.endTime}
                          </span>
                          <span>·</span>
                          <span>{item.termLabel}</span>
                          {item.details && (
                            <>
                              <span>·</span>
                              <span className="truncate">{item.details}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {!isOffline && (
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="p-2 text-slate-400 hover:text-red-700 rounded-lg cursor-pointer shrink-0"
                        aria-label="Delete slot"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
