import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Plus, Upload, Youtube } from 'lucide-react';
import type { AppUser, DashboardData } from '../types.ts';
import { UsageTrackerCard } from './UsageTrackerCard.tsx';

interface DashboardViewProps {
  data: DashboardData | null;
  user?: AppUser | null;
  loading: boolean;
  error: string | null;
  isOffline?: boolean;
  onAddNotes: () => void;
  onOpenNote: (noteId: number) => void;
  onRetry: () => void;
  onUsageChanged?: () => void;
  onFindVideos?: (topic: string) => void;
}

export function DashboardView({
  data,
  user,
  loading,
  error,
  isOffline = false,
  onAddNotes,
  onOpenNote,
  onRetry,
  onUsageChanged,
  onFindVideos,
}: DashboardViewProps) {
  const firstName = user?.fullName?.trim().split(/\s+/)[0] || '';
  const profileMeta = [user?.course, user?.studyYear, user?.favoriteSubject]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' · ');

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-52 bg-slate-200/70 rounded animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-center space-y-3">
        <p className="text-sm font-medium text-red-700">{error}</p>
        <button
          onClick={onRetry}
          className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!data || data.totalNotes === 0) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {firstName ? `Welcome, ${firstName}` : 'Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {profileMeta
              ? `${profileMeta} — track your quiz scores, study time, and weak topics.`
              : 'Track your quiz scores, study time, and topics that need more review.'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center max-w-2xl">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center mb-4">
            <Upload className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Upload your first note to get started
          </h2>
          <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
            Add a lecture PDF or paste typed class notes. NoteScholar will summarize key points,
            generate practice quizzes, and begin tracking your progress here.
          </p>
          <button
            onClick={onAddNotes}
            className="mt-6 inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add notes
          </button>
        </div>

        <UsageTrackerCard
          usageSummary={data?.usageSummary}
          isOffline={isOffline}
          onUsageChanged={() => onUsageChanged?.()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {firstName ? `Welcome back, ${firstName}` : 'Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {profileMeta ? `${profileMeta} · ` : ''}
            {data.totalNotes} {data.totalNotes === 1 ? 'note' : 'notes'} ·{' '}
            {data.totalQuizzesTaken} quizzes completed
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

      {/* KPI Row — Single elevation, tabular figures */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard
          label="Average score"
          value={data.totalQuizzesTaken > 0 ? `${data.averageScorePercent}%` : '—'}
          detail={`${data.totalQuizzesTaken} attempts`}
        />
        <MetricCard
          label="Study time"
          value={`${data.totalStudyMinutes} min`}
          detail="Quizzes & practice"
        />
        <MetricCard
          label="Social media (7d)"
          value={`${data.usageSummary?.weekDistractionMinutes ?? 0} min`}
          detail={`${data.usageSummary?.todayDistractionMinutes ?? 0} min today`}
        />
        <MetricCard
          label="Saved notes"
          value={String(data.totalNotes)}
          detail="PDFs & typed"
        />
        <MetricCard
          label="Cards due"
          value={String(data.dueFlashcards)}
          detail={data.dueFlashcards > 0 ? 'Ready to review' : 'All caught up'}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Study time (last 7 days)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Minutes logged per day</p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.dailyStudy} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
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
                  formatter={(value: unknown) => [`${value} min`, 'Study time']}
                  contentStyle={{
                    borderRadius: 8,
                    borderColor: '#e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="minutes" fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Quiz score trend
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Percentage across recent attempts</p>
          </div>
          {data.scoreTrend.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-slate-500 text-center px-6">
              Take your first practice quiz to see your score trend over time.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.scoreTrend} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#64748b', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: '#64748b', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: unknown) => [`${value}%`, 'Score']}
                    contentStyle={{
                      borderRadius: 8,
                      borderColor: '#e2e8f0',
                      fontSize: 12,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="percent"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#2563eb' }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Mobile & Social Media Usage Tracker */}
      <UsageTrackerCard
        usageSummary={data.usageSummary}
        isOffline={isOffline}
        onUsageChanged={() => onUsageChanged?.()}
      />

      {/* Weak Topics + Recent Quiz Attempts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Topics to review
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Lowest accuracy topics appear first
          </p>

          {data.weakTopics.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Complete a quiz to identify your weak topics.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.weakTopics.map((topic) => {
                const status =
                  topic.accuracy < 60
                    ? { label: 'Needs review', color: 'text-red-700', bar: 'bg-red-500' }
                    : topic.accuracy < 80
                      ? { label: 'Improving', color: 'text-amber-700', bar: 'bg-amber-500' }
                      : { label: 'Strong', color: 'text-emerald-700', bar: 'bg-emerald-600' };
                return (
                  <div key={topic.topic} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {topic.topic}
                      </span>
                      <span className={`text-xs font-medium whitespace-nowrap ${status.color}`}>
                        {status.label} ·{' '}
                        <span className="font-mono tabular-nums">{topic.accuracy}%</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${status.bar}`}
                        style={{ width: `${Math.max(4, topic.accuracy)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                      <span>
                        {topic.correct} / {topic.total} correct
                      </span>
                      {onFindVideos && (
                        <button
                          onClick={() => onFindVideos(topic.topic)}
                          className="inline-flex items-center gap-1 font-medium text-red-700 hover:text-red-900 cursor-pointer"
                        >
                          <Youtube className="w-3.5 h-3.5" />
                          Watch videos
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Recent quiz attempts
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Click a note to keep practicing</p>

          {data.recentAttempts.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No quizzes attempted yet. Open a note to generate one.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="pb-2.5 pr-3">Note</th>
                    <th className="pb-2.5 pr-3">Score</th>
                    <th className="pb-2.5 pr-3">Date</th>
                    <th className="pb-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentAttempts.map((attempt) => (
                    <tr key={attempt.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 pr-3 font-medium text-slate-900 max-w-[200px] truncate">
                        {attempt.noteTitle}
                      </td>
                      <td className="py-3 pr-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {attempt.percent}% ({attempt.score}/{attempt.total})
                      </td>
                      <td className="py-3 pr-3 text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(attempt.completedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => onOpenNote(attempt.noteId)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap cursor-pointer"
                        >
                          Open
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
        {value}
      </p>
      <p className="mt-0.5 text-xs text-slate-500">{detail}</p>
    </div>
  );
}
