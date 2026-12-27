import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BellRing,
  CalendarDays,
  FileText,
  FolderLock,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Plus,
  Sparkles,
  Users,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import { auth, logOut } from './lib/firebase.ts';
import { api } from './lib/api.ts';
import {
  clearCachedUserSummary,
  clearQueuedSyncEvents,
  enqueueSyncEvent,
  getOfflineNotesList,
  getQueuedSyncEvents,
  loadCachedUserSummary,
  loadOfflineDashboard,
  loadOfflineProfile,
  saveOfflineBundle,
  saveOfflineDashboard,
  saveOfflineProfile,
} from './lib/offline.ts';
import { WelcomeView } from './components/WelcomeView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { NotesListView } from './components/NotesListView.tsx';
import { NoteWorkspace } from './components/NoteWorkspace.tsx';
import { StudyGroupsView } from './components/StudyGroupsView.tsx';
import { SpeakingCoachView } from './components/SpeakingCoachView.tsx';
import { OfflineView } from './components/OfflineView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { TimetableView } from './components/TimetableView.tsx';
import { ParentsView } from './components/ParentsView.tsx';
import { ParentPortalView } from './components/ParentPortalView.tsx';
import { EasyChatView } from './components/EasyChatView.tsx';
import { VideosView } from './components/VideosView.tsx';
import { UploadModal } from './components/UploadModal.tsx';
import { StudentProfileModal } from './components/StudentProfileModal.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import type { AppUser, DashboardData, NoteListItem, StudentProfileInput } from './types.ts';

type NavView =
  | 'dashboard'
  | 'notes'
  | 'easy_chat'
  | 'videos'
  | 'timetable'
  | 'documents'
  | 'parents'
  | 'groups'
  | 'speaking'
  | 'offline';

const PROFILE_PROMPT_KEY = 'notescholar_profile_prompted';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(() => loadCachedUserSummary());
  const [authReady, setAuthReady] = useState(false);

  const [view, setView] = useState<NavView>('dashboard');
  const [activeNoteId, setActiveNoteId] = useState<number | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileIsFirstTime, setProfileIsFirstTime] = useState(false);
  const [showMobileMore, setShowMobileMore] = useState(false);

  const [standaloneParentOpen, setStandaloneParentOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('parent'));
  });
  const [standaloneParentCode, setStandaloneParentCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('parent')?.toUpperCase() ?? '';
  });
  const [previewParentCode, setPreviewParentCode] = useState<string | null>(null);
  const [videoInitialTopic, setVideoInitialTopic] = useState('');

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [notes, setNotes] = useState<NoteListItem[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);

  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const refreshOfflineBundleSilently = async () => {
    if (!auth.currentUser || !navigator.onLine) return;
    try {
      const bundle = await api.getOfflineBundle();
      await saveOfflineBundle(bundle);
    } catch {
      // Non-blocking background cache update
    }
  };

  const loadProfile = async () => {
    if (!navigator.onLine || !auth.currentUser) {
      const cached = await loadOfflineProfile();
      if (cached) setAppUser(cached);
      return;
    }
    try {
      const me = await api.getMe();
      setAppUser(me);
      await saveOfflineProfile(me);
      if (!me.profileCompleted) {
        const prompted = sessionStorage.getItem(PROFILE_PROMPT_KEY);
        if (!prompted) {
          sessionStorage.setItem(PROFILE_PROMPT_KEY, '1');
          setProfileIsFirstTime(true);
          setShowProfileModal(true);
        }
      }
    } catch {
      const cached = await loadOfflineProfile();
      if (cached) setAppUser(cached);
    }
  };

  const loadDashboard = async () => {
    setDashboardLoading(true);
    setDashboardError(null);
    if (!navigator.onLine || !auth.currentUser) {
      const cached = await loadOfflineDashboard();
      if (cached) {
        setDashboard(cached);
      } else {
        const offlineNotes = await getOfflineNotesList();
        if (offlineNotes.length > 0) {
          setDashboard({
            totalNotes: offlineNotes.length,
            totalQuizzesTaken: 0,
            averageScorePercent: 0,
            totalStudyMinutes: 0,
            dueFlashcards: offlineNotes.reduce((sum, n) => sum + n.dueFlashcards, 0),
            weakTopics: [],
            recentAttempts: [],
            dailyStudy: [],
            scoreTrend: [],
          });
        }
      }
      setDashboardLoading(false);
      return;
    }

    try {
      const d = await api.getDashboard();
      setDashboard(d);
      saveOfflineDashboard(d).catch(() => {});
    } catch (err) {
      const cached = await loadOfflineDashboard();
      if (cached) {
        setDashboard(cached);
      } else {
        setDashboardError(err instanceof Error ? err.message : 'Unable to load dashboard.');
      }
    } finally {
      setDashboardLoading(false);
    }
  };

  const loadNotes = async () => {
    setNotesLoading(true);
    if (!navigator.onLine || !auth.currentUser) {
      const cached = await getOfflineNotesList();
      setNotes(cached);
      setNotesLoading(false);
      return;
    }

    try {
      const list = await api.getNotes();
      const safe = Array.isArray(list)
        ? list.filter((n): n is NoteListItem => Boolean(n && typeof n.id === 'number'))
        : [];
      setNotes(safe);
    } catch {
      const cached = await getOfflineNotesList();
      setNotes(cached);
    } finally {
      setNotesLoading(false);
    }
  };

  const refreshAll = () => {
    loadDashboard();
    loadNotes();
    if (auth.currentUser && navigator.onLine) {
      refreshOfflineBundleSilently();
    }
  };

  useEffect(() => {
    const handleOnline = async () => {
      setIsOffline(false);
      // Automatically flush offline queue when connection returns
      try {
        const queued = await getQueuedSyncEvents();
        if (queued.length > 0 && auth.currentUser) {
          const synced = await api.syncOfflineEvents(
            queued.map((e) => ({
              clientEventId: e.clientEventId,
              eventType: e.eventType,
              payload: e.payload,
            })),
          );
          await clearQueuedSyncEvents(queued.map((e) => e.clientEventId));
          setSyncNotice(`Back online — synced ${synced} saved update${synced === 1 ? '' : 's'}.`);
          window.setTimeout(() => setSyncNotice(null), 4000);
        }
      } catch {
        // User can also manually sync in Offline library
      }
      if (auth.currentUser) {
        loadProfile();
        refreshAll();
      }
    };
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      loadProfile();
      loadDashboard();
      loadNotes();
      if (navigator.onLine) {
        refreshOfflineBundleSilently();
      }
    } else if (authReady && isOffline && appUser) {
      // Allow cold offline boot using cached student profile & IndexedDB
      loadDashboard();
      loadNotes();
    }
  }, [firebaseUser, authReady, isOffline]);

  const handleSaveProfile = async (input: StudentProfileInput) => {
    const baseUser: AppUser = appUser ?? {
      id: 0,
      uid: firebaseUser?.uid ?? 'offline',
      email: firebaseUser?.email ?? '',
      fullName: input.fullName,
      age: null,
      course: '',
      studyYear: '',
      interestedField: '',
      favoriteSubject: '',
      profileCompleted: false,
    };

    if (isOffline || !auth.currentUser) {
      const updatedLocal: AppUser = {
        ...baseUser,
        ...input,
        profileCompleted: true,
      };
      setAppUser(updatedLocal);
      await saveOfflineProfile(updatedLocal);
      await enqueueSyncEvent('profile_update', { ...input });
      setShowProfileModal(false);
      setProfileIsFirstTime(false);
      setSyncNotice('Details saved offline — will sync when back online.');
      window.setTimeout(() => setSyncNotice(null), 3500);
      return;
    }

    try {
      const saved = await api.updateProfile(input);
      setAppUser(saved);
      await saveOfflineProfile(saved);
      setShowProfileModal(false);
      setProfileIsFirstTime(false);
      setSyncNotice('Student details saved.');
      window.setTimeout(() => setSyncNotice(null), 3000);
    } catch {
      const updatedLocal: AppUser = {
        ...baseUser,
        ...input,
        profileCompleted: true,
      };
      setAppUser(updatedLocal);
      await saveOfflineProfile(updatedLocal);
      await enqueueSyncEvent('profile_update', { ...input });
      setShowProfileModal(false);
      setProfileIsFirstTime(false);
      setSyncNotice('Details saved offline — will sync when back online.');
      window.setTimeout(() => setSyncNotice(null), 3500);
    }
  };

  const handleOpenNote = (noteId: number) => {
    setActiveNoteId(noteId);
    setView('notes');
  };

  const handleNoteCreated = (created: NoteListItem) => {
    setShowUpload(false);
    if (!created || typeof created.id !== 'number') {
      refreshAll();
      setView('notes');
      return;
    }
    setNotes((prev) => [
      created,
      ...prev.filter((n): n is NoteListItem => Boolean(n && typeof n.id === 'number' && n.id !== created.id)),
    ]);
    setActiveNoteId(created.id);
    setView('notes');
    if (created.id > 0 && navigator.onLine) {
      loadDashboard();
      refreshOfflineBundleSilently();
    } else {
      setSyncNotice('Note saved offline — will sync automatically when online.');
      window.setTimeout(() => setSyncNotice(null), 3500);
    }
  };

  const handleDeleteNote = async (noteId: number) => {
    if (noteId < 0 || isOffline) {
      setSyncNotice('Reconnect to delete synced notes.');
      window.setTimeout(() => setSyncNotice(null), 3000);
      return;
    }
    await api.deleteNote(noteId);
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (activeNoteId === noteId) setActiveNoteId(null);
    loadDashboard();
    refreshOfflineBundleSilently();
  };

  const handleSignOut = async () => {
    await logOut();
    clearCachedUserSummary();
    sessionStorage.removeItem(PROFILE_PROMPT_KEY);
    setAppUser(null);
    setDashboard(null);
    setNotes([]);
    setActiveNoteId(null);
    setView('dashboard');
  };

  if (standaloneParentOpen) {
    return (
      <ParentPortalView
        standalone
        initialCode={standaloneParentCode}
        onBack={() => {
          setStandaloneParentOpen(false);
          setStandaloneParentCode('');
          if (typeof window !== 'undefined' && window.location.search.includes('parent=')) {
            const url = new URL(window.location.href);
            url.searchParams.delete('parent');
            window.history.replaceState({}, '', url.pathname + url.search);
          }
        }}
      />
    );
  }

  if (!authReady && !appUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm text-slate-500">Loading NoteScholar...</p>
      </div>
    );
  }

  const canEnterApp = Boolean(firebaseUser || (isOffline && appUser));
  if (!canEnterApp) {
    return (
      <WelcomeView
        onOpenParentPortal={() => {
          setStandaloneParentCode('');
          setStandaloneParentOpen(true);
        }}
      />
    );
  }

  const activeDisplayName =
    appUser?.fullName || firebaseUser?.displayName || 'Student';
  const activeEmail = appUser?.email || firebaseUser?.email || '';
  const activeSubtitle = [appUser?.course, appUser?.studyYear].filter(Boolean).join(' · ');

  const navItems: Array<{ id: NavView; label: string; shortLabel: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'notes', label: 'My notes', shortLabel: 'Notes', icon: <FileText className="w-4 h-4" /> },
    { id: 'easy_chat', label: 'Easy AI helper', shortLabel: 'Easy AI', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'videos', label: 'Video picks', shortLabel: 'Videos', icon: <Youtube className="w-4 h-4" /> },
    { id: 'timetable', label: 'Timetable', shortLabel: 'Plan', icon: <CalendarDays className="w-4 h-4" /> },
    { id: 'documents', label: 'Documents', shortLabel: 'Docs', icon: <FolderLock className="w-4 h-4" /> },
    { id: 'parents', label: 'Parents', shortLabel: 'Parents', icon: <BellRing className="w-4 h-4" /> },
    { id: 'groups', label: 'Study groups', shortLabel: 'Groups', icon: <Users className="w-4 h-4" /> },
    { id: 'speaking', label: 'Speaking coach', shortLabel: 'Speak', icon: <Mic className="w-4 h-4" /> },
    { id: 'offline', label: 'Offline library', shortLabel: 'Offline', icon: <WifiOff className="w-4 h-4" /> },
  ];

  const primaryMobileIds: NavView[] = ['dashboard', 'notes', 'easy_chat', 'timetable'];
  const primaryMobileNav = navItems.filter((item) => primaryMobileIds.includes(item.id));
  const secondaryMobileNav = navItems.filter((item) => !primaryMobileIds.includes(item.id));
  const isSecondaryActive = secondaryMobileNav.some((item) => item.id === view);

  const navigateTo = (nextView: NavView) => {
    setActiveNoteId(null);
    setPreviewParentCode(null);
    setView(nextView);
    setShowMobileMore(false);
  };

  const handleFindVideos = (topic: string) => {
    setActiveNoteId(null);
    setPreviewParentCode(null);
    setVideoInitialTopic(topic);
    setView('videos');
    setShowMobileMore(false);
  };

  const openProfileEditor = () => {
    setProfileIsFirstTime(false);
    setShowProfileModal(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-60 md:fixed md:inset-y-0 bg-white border-r border-slate-200 px-4 py-5">
        <button
          onClick={() => {
            setActiveNoteId(null);
            setView('dashboard');
          }}
          className="text-left font-display text-lg font-bold tracking-tight text-slate-900 px-2.5 mb-6 cursor-pointer"
        >
          NoteScholar
        </button>

        <button
          onClick={() => setShowUpload(true)}
          className="mb-5 w-full min-h-[42px] px-3 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add notes
        </button>

        <nav className="flex-1 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigateTo(item.id)}
                className={`w-full min-h-[40px] px-3 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <PWAInstallButton />
          <div className="px-2">
            <p className="text-xs font-semibold text-slate-900 truncate">{activeDisplayName}</p>
            <p className="text-xs text-slate-500 truncate">{activeSubtitle || activeEmail}</p>
          </div>
          <button
            onClick={openProfileEditor}
            className="w-full min-h-[38px] px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-2 cursor-pointer"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            Student details
          </button>
          <button
            onClick={handleSignOut}
            className="w-full min-h-[38px] px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Top Header (compact, single line) */}
      <header className="md:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 h-14 flex items-center justify-between gap-2">
        <button
          onClick={() => {
            setActiveNoteId(null);
            setView('dashboard');
          }}
          className="font-display text-base font-bold text-slate-900 whitespace-nowrap"
        >
          NoteScholar
        </button>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowUpload(true)}
            className="min-h-[36px] px-3 text-xs font-semibold text-white bg-blue-600 rounded-lg whitespace-nowrap"
          >
            Add notes
          </button>
          <button
            onClick={openProfileEditor}
            aria-label="Student details"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-600 rounded-lg hover:bg-slate-100"
          >
            <GraduationCap className="w-4 h-4" />
          </button>
          <button
            onClick={handleSignOut}
            aria-label="Sign out"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 rounded-lg hover:bg-slate-100"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 md:pl-60 pb-20 md:pb-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {isOffline && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3">
              <span>
                Offline mode active — speaking chat, saved notes, flashcards, quizzes, and typed
                notes all work locally.
              </span>
              <button
                onClick={() => {
                  setActiveNoteId(null);
                  setView('offline');
                }}
                className="text-xs font-semibold underline whitespace-nowrap cursor-pointer"
              >
                Library
              </button>
            </div>
          )}

          {syncNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-2.5 text-sm">
              {syncNotice}
            </div>
          )}

          {previewParentCode !== null ? (
            <ParentPortalView
              initialCode={previewParentCode}
              onBack={() => setPreviewParentCode(null)}
            />
          ) : activeNoteId !== null ? (
            <NoteWorkspace
              noteId={activeNoteId}
              isOffline={isOffline}
              profile={appUser}
              onBack={() => {
                setActiveNoteId(null);
                refreshAll();
              }}
              onNoteChanged={refreshAll}
              onFindVideos={handleFindVideos}
            />
          ) : view === 'dashboard' ? (
            <DashboardView
              data={dashboard}
              user={appUser}
              loading={dashboardLoading}
              error={dashboardError}
              isOffline={isOffline}
              onAddNotes={() => setShowUpload(true)}
              onOpenNote={handleOpenNote}
              onRetry={loadDashboard}
              onUsageChanged={loadDashboard}
              onFindVideos={handleFindVideos}
            />
          ) : view === 'notes' ? (
            <NotesListView
              notes={notes}
              loading={notesLoading}
              onAddNotes={() => setShowUpload(true)}
              onOpenNote={handleOpenNote}
              onDeleteNote={handleDeleteNote}
            />
          ) : view === 'easy_chat' ? (
            <EasyChatView user={appUser} dashboard={dashboard} isOffline={isOffline} />
          ) : view === 'videos' ? (
            <VideosView
              user={appUser}
              dashboard={dashboard}
              notes={notes}
              isOffline={isOffline}
              initialTopic={videoInitialTopic}
              onInitialTopicConsumed={() => setVideoInitialTopic('')}
            />
          ) : view === 'timetable' ? (
            <TimetableView
              isOffline={isOffline}
              defaultTerm={appUser?.studyYear || 'Current Semester'}
            />
          ) : view === 'documents' ? (
            <DocumentsView isOffline={isOffline} />
          ) : view === 'parents' ? (
            <ParentsView
              user={appUser}
              dashboard={dashboard}
              isOffline={isOffline}
              onOpenPortalPreview={(code) => setPreviewParentCode(code)}
            />
          ) : view === 'groups' ? (
            <StudyGroupsView
              myNotes={notes}
              currentUserId={appUser?.id ?? 0}
              isOffline={isOffline}
              onOpenNote={handleOpenNote}
            />
          ) : view === 'speaking' ? (
            <SpeakingCoachView
              myNotes={notes}
              isOffline={isOffline}
              onSessionSaved={loadDashboard}
            />
          ) : (
            <OfflineView isOffline={isOffline} onOpenNote={handleOpenNote} />
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Navigation (≤ 15% viewport height, 5 tabs) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-16">
        {primaryMobileNav.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => navigateTo(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          onClick={() => setShowMobileMore((v) => !v)}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            showMobileMore || isSecondaryActive ? 'text-blue-700' : 'text-slate-500'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Drawer Sheet */}
      {showMobileMore && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-slate-900/40 flex items-end"
          onClick={() => setShowMobileMore(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl p-5 pb-8 space-y-3 border-t border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1">
              <p className="font-display text-base font-semibold text-slate-900">More tools</p>
              <button
                onClick={() => setShowMobileMore(false)}
                className="p-1.5 text-slate-500 rounded-lg"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {secondaryMobileNav.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigateTo(item.id)}
                    className={`min-h-[46px] px-3.5 rounded-xl border text-sm font-medium flex items-center gap-2.5 ${
                      active
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-slate-50 text-slate-800 border-slate-200'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showUpload && (
        <UploadModal
          isOffline={isOffline}
          onClose={() => setShowUpload(false)}
          onCreated={handleNoteCreated}
        />
      )}

      {showProfileModal && (
        <StudentProfileModal
          user={
            appUser ?? {
              id: 0,
              uid: firebaseUser?.uid ?? 'offline',
              email: firebaseUser?.email ?? '',
              fullName: firebaseUser?.displayName ?? '',
              age: null,
              course: '',
              studyYear: '',
              interestedField: '',
              favoriteSubject: '',
              profileCompleted: false,
            }
          }
          isFirstTime={profileIsFirstTime}
          onSave={handleSaveProfile}
          onClose={() => {
            setShowProfileModal(false);
            setProfileIsFirstTime(false);
          }}
        />
      )}
    </div>
  );
}
