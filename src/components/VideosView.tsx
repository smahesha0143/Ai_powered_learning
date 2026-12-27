import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Play,
  Search,
  Sparkles,
  Trash2,
  Youtube,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type { AppUser, DashboardData, NoteListItem, VideoRecommendation } from '../types.ts';

interface VideosViewProps {
  user: AppUser | null;
  dashboard: DashboardData | null;
  notes: NoteListItem[];
  isOffline: boolean;
  initialTopic?: string;
  onInitialTopicConsumed?: () => void;
}

const SAVED_KEY = 'notescholar_saved_videos_v1';
const CACHE_KEY = 'notescholar_last_video_search_v1';

const LEVEL_OPTIONS: Array<{ value: 'beginner' | 'exam_prep' | 'deep_dive'; label: string }> = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'exam_prep', label: 'Exam revision' },
  { value: 'deep_dive', label: 'Deep dive' },
];

const LANGUAGE_OPTIONS = ['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Any'];

function loadSavedVideos(): VideoRecommendation[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveVideosList(list: VideoRecommendation[]) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

function loadLastSearch(): { topic: string; summary: string; videos: VideoRecommendation[] } | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.videos)) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function VideosView({
  user,
  dashboard,
  notes,
  isOffline,
  initialTopic = '',
  onInitialTopicConsumed,
}: VideosViewProps) {
  const cachedLast = useMemo(() => loadLastSearch(), []);
  const [tab, setTab] = useState<'discover' | 'saved'>('discover');
  const [topic, setTopic] = useState(initialTopic || cachedLast?.topic || '');
  const [level, setLevel] = useState<'beginner' | 'exam_prep' | 'deep_dive'>('beginner');
  const [language, setLanguage] = useState('English');

  const [results, setResults] = useState<VideoRecommendation[]>(cachedLast?.videos ?? []);
  const [summaryTip, setSummaryTip] = useState(cachedLast?.summary ?? '');
  const [lastSearchedTopic, setLastSearchedTopic] = useState(cachedLast?.topic ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [savedVideos, setSavedVideos] = useState<VideoRecommendation[]>(() => loadSavedVideos());

  // Build smart topic chips from weak topics, notes, and profile
  const suggestedTopics = useMemo(() => {
    const chips: Array<{ label: string; kind: 'weak' | 'note' | 'profile' }> = [];
    const seen = new Set<string>();
    const add = (label: string | undefined, kind: 'weak' | 'note' | 'profile') => {
      const clean = (label || '').trim();
      if (!clean || clean.length < 2) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      chips.push({ label: clean, kind });
    };

    for (const w of (dashboard?.weakTopics ?? []).slice(0, 4)) {
      add(w.topic, 'weak');
    }
    for (const n of notes.slice(0, 4)) {
      add(n.title, 'note');
    }
    add(user?.favoriteSubject, 'profile');
    add(user?.interestedField, 'profile');
    return chips.slice(0, 8);
  }, [dashboard, notes, user]);

  const fetchRecommendations = async (targetTopic: string) => {
    const clean = targetTopic.trim();
    if (!clean) {
      setError('Please type a study topic first.');
      return;
    }
    if (isOffline) {
      setError('Reconnect to search for new YouTube videos. You can still view your Saved videos offline.');
      return;
    }
    setTab('discover');
    setTopic(clean);
    setLoading(true);
    setError(null);
    try {
      const data = await api.recommendVideos({ topic: clean, level, language });
      setResults(data.videos);
      setSummaryTip(data.summary);
      setLastSearchedTopic(clean);
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ topic: clean, summary: data.summary, videos: data.videos }),
        );
      } catch {
        // ignore quota errors
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch video recommendations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialTopic && initialTopic.trim()) {
      const t = initialTopic.trim();
      onInitialTopicConsumed?.();
      fetchRecommendations(t);
    }
  }, [initialTopic]);

  const isSaved = (video: VideoRecommendation) =>
    savedVideos.some((v) => v.url === video.url);

  const toggleSave = (video: VideoRecommendation) => {
    setSavedVideos((prev) => {
      const exists = prev.some((v) => v.url === video.url);
      const next = exists
        ? prev.filter((v) => v.url !== video.url)
        : [{ ...video, savedAt: new Date().toISOString() }, ...prev];
      saveVideosList(next);
      return next;
    });
  };

  const removeSaved = (url: string) => {
    setSavedVideos((prev) => {
      const next = prev.filter((v) => v.url !== url);
      saveVideosList(next);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Video picks
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Get real YouTube video lessons matched to any study topic, note, or weak area.
          </p>
        </div>

        <div className="inline-flex bg-slate-200/70 p-1 rounded-xl w-full sm:w-auto shrink-0">
          <button
            onClick={() => setTab('discover')}
            className={`flex-1 sm:flex-initial min-h-[38px] px-4 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              tab === 'discover'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Find videos
          </button>
          <button
            onClick={() => setTab('saved')}
            className={`flex-1 sm:flex-initial min-h-[38px] px-4 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              tab === 'saved'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Saved ({savedVideos.length})
          </button>
        </div>
      </div>

      {tab === 'discover' ? (
        <div className="space-y-6">
          {/* Search Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchRecommendations(topic);
            }}
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Enter any topic (e.g. Binary Trees, Photosynthesis, Integration)"
                  maxLength={120}
                  className="w-full min-h-[44px] pl-10 pr-4 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <button
                type="submit"
                disabled={loading || isOffline}
                className="min-h-[44px] px-5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer shrink-0"
              >
                <Youtube className="w-4 h-4" />
                {loading ? 'Finding videos...' : 'Recommend videos'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 font-medium mr-1">Style:</span>
                {LEVEL_OPTIONS.map((opt) => (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => setLevel(opt.value)}
                    className={`min-h-[30px] px-2.5 rounded-lg border font-medium cursor-pointer ${
                      level === opt.value
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-2">
                <span className="text-slate-500 font-medium">Language:</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="min-h-[30px] px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {suggestedTopics.length > 0 && (
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500 font-medium">Quick picks:</span>
                {suggestedTopics.map((chip) => (
                  <button
                    type="button"
                    key={`${chip.kind}-${chip.label}`}
                    onClick={() => fetchRecommendations(chip.label)}
                    disabled={loading || isOffline}
                    className={`min-h-[30px] px-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                      chip.kind === 'weak'
                        ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                        : 'bg-blue-50/70 text-blue-800 border-blue-200/80 hover:bg-blue-100/70'
                    }`}
                  >
                    {chip.kind === 'weak' ? `Weak: ${chip.label}` : chip.label}
                  </button>
                ))}
              </div>
            )}
          </form>

          {isOffline && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm">
              You&apos;re offline. Showing your last searched recommendations below — reconnect to
              search new topics.
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
              {error}
            </div>
          )}

          {/* Study Tip */}
          {summaryTip && !loading && (
            <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl px-4 py-3 flex items-start gap-3">
              <Sparkles className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-blue-950 leading-relaxed">
                <span className="font-semibold">Tip for {lastSearchedTopic}:</span> {summaryTip}
              </p>
            </div>
          )}

          {/* Results Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden animate-pulse"
                >
                  <div className="aspect-video bg-slate-200/70" />
                  <div className="p-4 space-y-2.5">
                    <div className="h-4 bg-slate-200/70 rounded w-4/5" />
                    <div className="h-3 bg-slate-200/70 rounded w-1/3" />
                    <div className="h-10 bg-slate-100 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 mx-auto flex items-center justify-center">
                <Play className="w-6 h-6" />
              </div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Learn any topic visually
              </h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Type a chapter or tap one of your weak topics above. NoteScholar finds trustworthy
                YouTube tutorials matched to your level and language.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {results.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  saved={isSaved(video)}
                  onToggleSave={() => toggleSave(video)}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Saved Videos Tab */
        <div className="space-y-4">
          {savedVideos.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
              <Bookmark className="w-8 h-8 text-slate-400 mx-auto" />
              <h2 className="font-display text-lg font-semibold text-slate-900">
                No saved videos yet
              </h2>
              <p className="text-sm text-slate-600">
                Tap <strong>Save</strong> on any recommended video to keep it here for quick exam
                revision.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {savedVideos.map((video) => (
                <VideoCard
                  key={video.url}
                  video={video}
                  saved
                  onToggleSave={() => removeSaved(video.url)}
                  showRemoveLabel
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function VideoCard({
  video,
  saved,
  onToggleSave,
  showRemoveLabel = false,
}: {
  video: VideoRecommendation;
  saved: boolean;
  onToggleSave: () => void;
  showRemoveLabel?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const thumbUrl =
    video.youtubeId && !imgFailed
      ? `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`
      : null;

  return (
    <article className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
      <a
        href={video.url}
        target="_blank"
        rel="noopener noreferrer"
        className="relative aspect-video bg-slate-900 flex items-center justify-center group overflow-hidden"
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={video.title}
            onError={() => setImgFailed(true)}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-900 flex flex-col items-center justify-center px-4 text-center">
            <Youtube className="w-10 h-10 text-red-500 mb-1.5" />
            <span className="text-xs font-medium text-slate-300 line-clamp-2">{video.topic}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-slate-900/20 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center">
          <div className="w-12 h-9 rounded-lg bg-red-600/95 text-white flex items-center justify-center shadow-sm">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>
      </a>

      <div className="p-4 flex-1 flex flex-col gap-2">
        <div className="space-y-1">
          <a
            href={video.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-display text-sm font-semibold text-slate-900 hover:text-blue-700 line-clamp-2 leading-snug block"
          >
            {video.title}
          </a>
          <p className="text-xs font-medium text-slate-500 truncate">{video.channel}</p>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed line-clamp-3 flex-1">
          {video.reason}
        </p>

        <div className="pt-3 mt-auto border-t border-slate-100 flex items-center justify-between gap-2">
          <a
            href={video.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:text-red-900 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {video.isDirectVideo ? 'Watch on YouTube' : 'Find on YouTube'}
          </a>

          <button
            onClick={onToggleSave}
            className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
              saved ? 'text-blue-700 hover:text-red-700' : 'text-slate-600 hover:text-blue-700'
            }`}
          >
            {showRemoveLabel ? (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </>
            ) : saved ? (
              <>
                <BookmarkCheck className="w-3.5 h-3.5" />
                Saved
              </>
            ) : (
              <>
                <Bookmark className="w-3.5 h-3.5" />
                Save
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
