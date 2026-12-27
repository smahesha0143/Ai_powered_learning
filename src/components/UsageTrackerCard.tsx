import { useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, Plus, Smartphone, Square, Trash2, X } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { AppUsageLog, DashboardData, UsageCategory } from '../types.ts';

interface UsageTrackerCardProps {
  usageSummary: DashboardData['usageSummary'];
  isOffline: boolean;
  onUsageChanged: () => void;
}

const QUICK_PRESETS: Array<{ appName: string; category: UsageCategory; minutes: number }> = [
  { appName: 'Instagram', category: 'social', minutes: 30 },
  { appName: 'YouTube', category: 'entertainment', minutes: 45 },
  { appName: 'WhatsApp', category: 'messaging', minutes: 20 },
  { appName: 'Gaming', category: 'gaming', minutes: 60 },
];

const CATEGORIES: Array<{ value: UsageCategory; label: string }> = [
  { value: 'social', label: 'Social media' },
  { value: 'entertainment', label: 'Videos / Reels' },
  { value: 'gaming', label: 'Gaming' },
  { value: 'messaging', label: 'Messaging' },
  { value: 'other', label: 'Other app' },
];

export function UsageTrackerCard({
  usageSummary,
  isOffline,
  onUsageChanged,
}: UsageTrackerCardProps) {
  const [logs, setLogs] = useState<AppUsageLog[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [appName, setAppName] = useState('Instagram');
  const [category, setCategory] = useState<UsageCategory>('social');
  const [minutes, setMinutes] = useState('30');
  const [usageDate, setUsageDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Optional live timer to track phone break / distraction session
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const timerRef = useRef<number | null>(null);

  const loadLogs = async () => {
    if (isOffline) return;
    try {
      const data = await api.getUsageLogs();
      setLogs(data.slice(0, 8));
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    loadLogs();
  }, [isOffline]);

  useEffect(() => {
    if (timerRunning) {
      timerRef.current = window.setInterval(() => {
        setTimerSeconds((s) => s + 1);
      }, 1000);
    } else if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, [timerRunning]);

  const stopAndPrefillTimer = () => {
    setTimerRunning(false);
    const loggedMins = Math.max(1, Math.round(timerSeconds / 60));
    setMinutes(String(loggedMins));
    setTimerSeconds(0);
    setShowForm(true);
  };

  const saveEntry = async (payload: {
    appName: string;
    category: UsageCategory;
    minutes: number;
    usageDate: string;
  }) => {
    setSaving(true);
    setError(null);
    try {
      await api.createUsageLog(payload);
      setShowForm(false);
      await loadLogs();
      onUsageChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log screen time.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(minutes);
    if (!appName.trim() || !Number.isFinite(mins) || mins < 1) {
      setError('Enter an app name and at least 1 minute.');
      return;
    }
    await saveEntry({
      appName: appName.trim(),
      category,
      minutes: Math.round(mins),
      usageDate,
    });
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteUsageLog(id);
      setLogs((prev) => prev.filter((l) => l.id !== id));
      onUsageChanged();
    } catch {
      setError('Could not delete log.');
    }
  };

  const todayDistraction = usageSummary?.todayDistractionMinutes ?? 0;
  const weekDistraction = usageSummary?.weekDistractionMinutes ?? 0;
  const weekStudy = usageSummary?.weekStudyMinutes ?? 0;
  const comparison = usageSummary?.dailyComparison ?? [];
  const byApp = usageSummary?.byApp ?? [];
  const maxAppMin = Math.max(1, ...byApp.map((a) => a.minutes));

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-amber-600" />
            Mobile &amp; social media usage
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track time spent on distracting apps vs. studying. (Browsers can&apos;t read other mobile
            apps automatically, so log time quickly or use the timer.)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isOffline && (
            <>
              {timerRunning ? (
                <button
                  onClick={stopAndPrefillTimer}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg font-mono tabular-nums cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop {formatTimer(timerSeconds)}
                </button>
              ) : (
                <button
                  onClick={() => {
                    setTimerSeconds(0);
                    setTimerRunning(true);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Start break timer
                </button>
              )}
              <button
                onClick={() => setShowForm((v) => !v)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Log screen time
              </button>
            </>
          )}
        </div>
      </div>

      {/* Insight banner when distraction exceeds study */}
      {weekDistraction > 0 && weekDistraction > weekStudy && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 text-xs text-amber-950">
          Heads up: you logged <span className="font-semibold tabular-nums">{weekDistraction} min</span> on social media/mobile apps vs.{' '}
          <span className="font-semibold tabular-nums">{weekStudy} min</span> studying in the last 7 days. Try muting apps during your next timetable study block.
        </div>
      )}

      {/* Quick Presets */}
      {!isOffline && !showForm && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Quick add today:</span>
          {QUICK_PRESETS.map((p) => (
            <button
              key={p.appName}
              disabled={saving}
              onClick={() =>
                saveEntry({
                  ...p,
                  usageDate: new Date().toISOString().slice(0, 10),
                })
              }
              className="min-h-[30px] px-2.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-amber-50 hover:border-amber-300 rounded-md cursor-pointer disabled:opacity-50"
            >
              +{p.minutes}m {p.appName}
            </button>
          ))}
        </div>
      )}

      {/* Log Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-800">Log mobile / social media time</p>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              placeholder="App (e.g. Instagram)"
              className="min-h-[38px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as UsageCategory)}
              className="min-h-[38px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={1440}
              required
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              placeholder="Minutes"
              className="min-h-[38px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
            />
            <input
              type="date"
              value={usageDate}
              onChange={(e) => setUsageDate(e.target.value)}
              className="min-h-[38px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[38px] px-4 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save usage'}
            </button>
          </div>
        </form>
      )}

      {/* Study vs. Distraction Summary + Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-1">
        <div className="lg:col-span-7 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium text-slate-800">Study vs. distraction (7 days)</span>
            <span className="tabular-nums">
              Today social: <strong className="text-amber-700">{todayDistraction} min</strong> · 7d:{' '}
              <strong className="text-amber-700">{weekDistraction} min</strong>
            </span>
          </div>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparison} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `${value} min`,
                    name === 'studyMinutes' ? 'Study' : 'Distraction',
                  ]}
                  contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                />
                <Legend
                  formatter={(value) => (value === 'studyMinutes' ? 'Study (min)' : 'Social/Mobile (min)')}
                  wrapperStyle={{ fontSize: 11 }}
                />
                <Bar dataKey="studyMinutes" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Bar
                  dataKey="distractionMinutes"
                  fill="#f59e0b"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-3">
          <h3 className="text-xs font-semibold text-slate-800">Top apps (last 7 days)</h3>
          {byApp.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
              No mobile app usage logged yet. Tap a quick-add button above to start tracking.
            </p>
          ) : (
            <div className="space-y-2.5">
              {byApp.map((item) => (
                <div key={item.appName} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 truncate">{item.appName}</span>
                    <span className="font-mono text-amber-800 tabular-nums">{item.minutes} min</span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full"
                      style={{ width: `${Math.max(5, Math.round((item.minutes / maxAppMin) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {logs.length > 0 && !isOffline && (
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500">Recent entries</p>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {logs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between text-xs text-slate-600"
                  >
                    <span className="truncate">
                      {log.appName} · {log.minutes}m ({log.usageDate})
                    </span>
                    <button
                      onClick={() => handleDelete(log.id)}
                      className="p-0.5 text-slate-400 hover:text-red-700 cursor-pointer"
                      aria-label="Remove log"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
