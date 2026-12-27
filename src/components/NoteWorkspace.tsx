import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  XCircle,
  Youtube,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  appendOfflineChatMessages,
  enqueueSyncEvent,
  getOfflineNoteDetail,
  loadOfflineBundle,
  saveOfflineNoteDetail,
} from '../lib/offline.ts';
import {
  answerOfflineFromNotes,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  stopSpeaking,
} from '../lib/offlineChat.ts';
import type {
  AppUser,
  ChatMessage,
  Flashcard,
  NoteDetail,
  QuizAttemptResult,
  QuizQuestion,
} from '../types.ts';

interface NoteWorkspaceProps {
  noteId: number;
  isOffline: boolean;
  profile: AppUser | null;
  onBack: () => void;
  onNoteChanged: () => void;
  onFindVideos?: (topic: string) => void;
}

type WorkspaceTab = 'summary' | 'quiz' | 'chat' | 'flashcards' | 'pages';

type BrowserSpeechRecognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function NoteWorkspace({
  noteId,
  isOffline,
  profile,
  onBack,
  onNoteChanged,
  onFindVideos,
}: NoteWorkspaceProps) {
  const [note, setNote] = useState<NoteDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<WorkspaceTab>('summary');
  const [highlightPage, setHighlightPage] = useState<number | null>(null);

  // Study timer state
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerNotice, setTimerNotice] = useState<string | null>(null);

  // Summary state
  const [genSummaryLoading, setGenSummaryLoading] = useState(false);

  // Quiz state
  const [mcqCount, setMcqCount] = useState(4);
  const [shortCount, setShortCount] = useState(2);
  const [genQuizLoading, setGenQuizLoading] = useState(false);
  const [activeQuiz, setActiveQuiz] = useState<{
    id: number;
    title: string;
    questions: QuizQuestion[];
  } | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [quizStartTime, setQuizStartTime] = useState<number>(0);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [quizResult, setQuizResult] = useState<QuizAttemptResult | null>(null);

  // Chat & Voice state
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(() => isSpeechSynthesisSupported());
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Flashcards state
  const [genCardsLoading, setGenCardsLoading] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [showAddCard, setShowAddCard] = useState(false);

  const loadNote = async () => {
    setLoading(true);
    setError(null);
    if (isOffline || noteId < 0) {
      const cached = await getOfflineNoteDetail(noteId);
      if (cached) {
        setNote(cached);
      } else {
        setError('This note is not saved offline on this device yet.');
      }
      setLoading(false);
      return;
    }

    try {
      const detail = await api.getNote(noteId);
      setNote(detail);
      saveOfflineNoteDetail(detail).catch(() => {});
    } catch (err) {
      const cached = await getOfflineNoteDetail(noteId);
      if (cached) {
        setNote(cached);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load this note.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNote();
    return () => {
      stopSpeaking();
      recognitionRef.current?.stop();
    };
  }, [noteId]);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  useEffect(() => {
    if (tab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [tab, note?.chatMessages.length]);

  const jumpToPage = (pageNum: number) => {
    setHighlightPage(pageNum);
    setTab('pages');
  };

  const handleSaveTimer = async () => {
    setTimerRunning(false);
    if (elapsedSeconds < 10) {
      setElapsedSeconds(0);
      setTimerNotice('Study at least 10 seconds to save a session.');
      window.setTimeout(() => setTimerNotice(null), 3000);
      return;
    }
    const duration = elapsedSeconds;
    setElapsedSeconds(0);
    try {
      if (isOffline || noteId < 0) {
        await enqueueSyncEvent('study_session', {
          topic: note?.title || 'Offline Study',
          durationSeconds: duration,
        });
        setTimerNotice('Saved offline — will sync when online.');
      } else {
        await api.logStudySession({
          noteId,
          topic: note?.title || 'Note Study',
          durationSeconds: duration,
        });
        setTimerNotice(`Logged ${Math.max(1, Math.round(duration / 60))} min to dashboard.`);
        onNoteChanged();
      }
      window.setTimeout(() => setTimerNotice(null), 3500);
    } catch {
      await enqueueSyncEvent('study_session', {
        topic: note?.title || 'Offline Study',
        durationSeconds: duration,
      });
      setTimerNotice('Saved offline — will sync when online.');
      window.setTimeout(() => setTimerNotice(null), 3500);
    }
  };

  const handleGenerateSummary = async () => {
    if (!note) return;
    setGenSummaryLoading(true);
    setError(null);
    try {
      const summary = await api.generateSummary(note.id);
      const updated = { ...note, summary };
      setNote(updated);
      saveOfflineNoteDetail(updated).catch(() => {});
      onNoteChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate summary.');
    } finally {
      setGenSummaryLoading(false);
    }
  };

  const handleGenerateQuiz = async () => {
    if (!note) return;
    setGenQuizLoading(true);
    setError(null);
    setQuizResult(null);
    try {
      const res = await api.generateQuiz(note.id, mcqCount, shortCount);
      setActiveQuiz({ id: res.quiz.id, title: res.quiz.title, questions: res.questions });
      setQuizAnswers({});
      setQuizStartTime(Date.now());
      const updated = { ...note, quizzes: [res.quiz, ...note.quizzes] };
      setNote(updated);
      onNoteChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate quiz.');
    } finally {
      setGenQuizLoading(false);
    }
  };

  const loadQuizFromOffline = async (quizId: number) => {
    const bundle = await loadOfflineBundle();
    const cachedNote = bundle?.notes.find((n) => n.id === noteId);
    const cachedQuiz = cachedNote?.quizzes.find((q) => q.id === quizId);
    if (!cachedQuiz) return null;
    return {
      id: cachedQuiz.id,
      title: cachedQuiz.title,
      questions: cachedQuiz.questions,
    };
  };

  const handleOpenExistingQuiz = async (quizId: number) => {
    setError(null);
    setQuizResult(null);
    if (isOffline || noteId < 0) {
      const offlineQuiz = await loadQuizFromOffline(quizId);
      if (offlineQuiz) {
        setActiveQuiz(offlineQuiz);
        setQuizAnswers({});
        setQuizStartTime(Date.now());
      } else {
        setError('This quiz is not cached offline yet. Open Offline library while online to save it.');
      }
      return;
    }

    try {
      const res = await api.getQuiz(quizId);
      setActiveQuiz({ id: res.quiz.id, title: res.quiz.title, questions: res.questions });
      setQuizAnswers({});
      setQuizStartTime(Date.now());
    } catch (err) {
      const offlineQuiz = await loadQuizFromOffline(quizId);
      if (offlineQuiz) {
        setActiveQuiz(offlineQuiz);
        setQuizAnswers({});
        setQuizStartTime(Date.now());
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load quiz.');
      }
    }
  };

  const gradeQuizLocally = async (duration: number): Promise<QuizAttemptResult> => {
    const offlineQuiz = activeQuiz ? await loadQuizFromOffline(activeQuiz.id) : null;
    const fullQuestions = (offlineQuiz?.questions ?? activeQuiz?.questions ?? []).map((q) => ({
      ...q,
      correctAnswer: q.correctAnswer ?? '',
      explanation: q.explanation ?? 'Review this section in your saved pages.',
    }));

    const topicMap = new Map<string, { correct: number; total: number }>();
    const gradedAnswers = fullQuestions.map((q) => {
      const rawUser = (quizAnswers[String(q.id)] ?? '').trim();
      const target = (q.correctAnswer ?? '').trim();
      let isCorrect = false;
      let feedback = q.explanation;

      if (q.questionType === 'mcq') {
        isCorrect = Boolean(rawUser) && rawUser.toLowerCase() === target.toLowerCase();
      } else {
        // Offline keyword overlap check for short answers
        const targetWords = target
          .toLowerCase()
          .split(/\W+/)
          .filter((w) => w.length >= 4);
        const userLower = rawUser.toLowerCase();
        const hits = targetWords.filter((w) => userLower.includes(w)).length;
        isCorrect = Boolean(rawUser) && (targetWords.length === 0 || hits / targetWords.length >= 0.35);
        feedback = `Sample answer: ${target || 'See your notes.'} ${q.explanation}`;
      }

      const prev = topicMap.get(q.topic) ?? { correct: 0, total: 0 };
      topicMap.set(q.topic, {
        correct: prev.correct + (isCorrect ? 1 : 0),
        total: prev.total + 1,
      });

      return {
        questionId: q.id,
        userAnswer: rawUser,
        isCorrect,
        feedback,
      };
    });

    const score = gradedAnswers.filter((a) => a.isCorrect).length;
    const total = Math.max(1, fullQuestions.length);
    const percent = Math.round((score / total) * 100);

    await enqueueSyncEvent('study_session', {
      topic: `${note?.title || 'Offline Quiz'} (offline quiz)`,
      durationSeconds: duration,
    });

    return {
      id: -Date.now(),
      quizId: activeQuiz?.id ?? 0,
      score,
      total: fullQuestions.length,
      percent,
      topicResults: Array.from(topicMap.entries()).map(([topic, v]) => ({
        topic,
        correct: v.correct,
        total: v.total,
      })),
      answers: gradedAnswers,
      durationSeconds: duration,
      completedAt: new Date().toISOString(),
      questions: fullQuestions,
    };
  };

  const handleSubmitQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuiz) return;
    setSubmittingQuiz(true);
    setError(null);
    const duration = Math.max(5, Math.round((Date.now() - quizStartTime) / 1000));
    try {
      if (isOffline || noteId < 0) {
        const localResult = await gradeQuizLocally(duration);
        setQuizResult(localResult);
      } else {
        const result = await api.submitQuiz(activeQuiz.id, quizAnswers, duration);
        setQuizResult(result);
        onNoteChanged();
        await loadNote();
      }
    } catch (err) {
      if (activeQuiz) {
        try {
          const localResult = await gradeQuizLocally(duration);
          setQuizResult(localResult);
          return;
        } catch {
          // fall through to show original error
        }
      }
      setError(err instanceof Error ? err.message : 'Failed to submit quiz.');
    } finally {
      setSubmittingQuiz(false);
    }
  };

  const handleSpeakMessage = (msg: ChatMessage) => {
    if (!isSpeechSynthesisSupported()) {
      setVoiceNotice('Voice playback is not supported in this browser.');
      window.setTimeout(() => setVoiceNotice(null), 3000);
      return;
    }
    if (speakingMsgId === msg.id) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msg.id);
    speakText(msg.content, () => setSpeakingMsgId(null));
  };

  const handleToggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setVoiceNotice('Voice input is not supported in this browser. Type your question instead.');
      window.setTimeout(() => setVoiceNotice(null), 3500);
      return;
    }
    const w = window as unknown as Record<string, new () => BrowserSpeechRecognition>;
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setChatInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNotice('Could not hear speech. Check microphone access or try typing.');
        window.setTimeout(() => setVoiceNotice(null), 3500);
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNotice('Microphone could not start. Check permissions or type your question.');
      window.setTimeout(() => setVoiceNotice(null), 3500);
    }
  };

  const deliverChatReply = async (
    currentNote: NoteDetail,
    userMessage: ChatMessage,
    assistantMessage: ChatMessage,
  ) => {
    const updatedMessages = [...currentNote.chatMessages, userMessage, assistantMessage];
    const updatedNote = { ...currentNote, chatMessages: updatedMessages };
    setNote(updatedNote);
    await appendOfflineChatMessages(currentNote.id, [userMessage, assistantMessage]).catch(() => {});
    if (autoSpeak && isSpeechSynthesisSupported()) {
      setSpeakingMsgId(assistantMessage.id);
      speakText(assistantMessage.content, () => setSpeakingMsgId(null));
    }
  };

  const runOfflineChat = async (currentNote: NoteDetail, text: string) => {
    const reply = answerOfflineFromNotes(
      currentNote.title,
      currentNote.pages,
      currentNote.summary,
      profile,
      text,
    );
    const now = Date.now();
    const userMessage: ChatMessage = {
      id: -now,
      noteId: currentNote.id,
      role: 'user',
      content: text,
      citedPages: [],
      notFoundInNotes: false,
      createdAt: new Date(now).toISOString(),
    };
    const assistantMessage: ChatMessage = {
      id: -(now + 1),
      noteId: currentNote.id,
      role: 'assistant',
      content: reply.answer,
      citedPages: reply.citedPages,
      notFoundInNotes: reply.notFoundInNotes,
      createdAt: new Date(now + 1).toISOString(),
    };
    await deliverChatReply(currentNote, userMessage, assistantMessage);
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note || !chatInput.trim() || sendingChat) return;
    const text = chatInput.trim();
    setChatInput('');
    setSendingChat(true);
    setError(null);
    stopSpeaking();
    setSpeakingMsgId(null);

    try {
      if (isOffline || note.id < 0) {
        await runOfflineChat(note, text);
      } else {
        try {
          const res = await api.sendChat(note.id, text);
          await deliverChatReply(note, res.userMessage, res.assistantMessage);
        } catch {
          // Graceful offline fallback if connection drops mid-chat
          await runOfflineChat(note, text);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to answer question.');
    } finally {
      setSendingChat(false);
    }
  };

  const handleClearChat = async () => {
    if (!note) return;
    stopSpeaking();
    setSpeakingMsgId(null);
    try {
      if (!isOffline && note.id > 0) {
        await api.clearChat(note.id);
      }
      const updated = { ...note, chatMessages: [] };
      setNote(updated);
      saveOfflineNoteDetail(updated).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear chat.');
    }
  };

  const handleGenerateCards = async () => {
    if (!note) return;
    setGenCardsLoading(true);
    setError(null);
    try {
      const newCards = await api.generateFlashcards(note.id, 8);
      const updated = { ...note, flashcards: [...note.flashcards, ...newCards] };
      setNote(updated);
      saveOfflineNoteDetail(updated).catch(() => {});
      onNoteChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate flashcards.');
    } finally {
      setGenCardsLoading(false);
    }
  };

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note || !newFront.trim() || !newBack.trim()) return;
    const front = newFront.trim();
    const back = newBack.trim();
    try {
      let card: Flashcard;
      if (isOffline || note.id < 0) {
        card = {
          id: -Date.now(),
          noteId: note.id,
          front,
          back,
          sourcePage: null,
          easeFactor: 2.5,
          intervalDays: 0,
          repetitions: 0,
          nextReviewAt: new Date().toISOString(),
        };
      } else {
        card = await api.createFlashcard(note.id, front, back, null);
        onNoteChanged();
      }
      const updated = { ...note, flashcards: [...note.flashcards, card] };
      setNote(updated);
      saveOfflineNoteDetail(updated).catch(() => {});
      setNewFront('');
      setNewBack('');
      setShowAddCard(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add card.');
    }
  };

  const handleRateCard = async (card: Flashcard, rating: 'again' | 'hard' | 'good' | 'easy') => {
    if (!note) return;
    setFlipped(false);
    try {
      if (isOffline || card.id < 0) {
        if (card.id > 0) {
          await enqueueSyncEvent('flashcard_review', { cardId: card.id, rating });
        }
        const nextDays =
          rating === 'again' ? 0 : rating === 'hard' ? 1 : rating === 'good' ? Math.max(1, card.intervalDays * 2 || 2) : Math.max(4, card.intervalDays * 3 || 4);
        const nextReviewAt = new Date(Date.now() + nextDays * 86400000).toISOString();
        const updatedNote = {
          ...note,
          flashcards: note.flashcards.map((c) =>
            c.id === card.id ? { ...c, intervalDays: nextDays, nextReviewAt } : c,
          ),
        };
        setNote(updatedNote);
        saveOfflineNoteDetail(updatedNote).catch(() => {});
        setReviewNotice(
          card.id > 0
            ? 'Saved offline — will sync when back online.'
            : 'Progress saved locally on this device.',
        );
      } else {
        const updated = await api.reviewFlashcard(card.id, rating);
        const updatedNote = {
          ...note,
          flashcards: note.flashcards.map((c) => (c.id === updated.id ? updated : c)),
        };
        setNote(updatedNote);
        saveOfflineNoteDetail(updatedNote).catch(() => {});
        setReviewNotice(
          rating === 'again'
            ? 'Scheduled to review again soon.'
            : `Next review in ${updated.intervalDays} ${updated.intervalDays === 1 ? 'day' : 'days'}.`,
        );
        onNoteChanged();
      }
      setCardIndex((prev) => (prev + 1) % note.flashcards.length);
      window.setTimeout(() => setReviewNotice(null), 2600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save review.');
    }
  };

  const handleDeleteCard = async (cardId: number) => {
    if (!note) return;
    try {
      if (!isOffline && cardId > 0) {
        await api.deleteFlashcard(cardId);
        onNoteChanged();
      }
      const nextCards = note.flashcards.filter((c) => c.id !== cardId);
      const updated = { ...note, flashcards: nextCards };
      setNote(updated);
      saveOfflineNoteDetail(updated).catch(() => {});
      setCardIndex(0);
      setFlipped(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete card.');
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-6 w-24 bg-slate-200 rounded animate-pulse" />
        <div className="h-10 w-80 bg-slate-200 rounded animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!note) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
        <p className="text-sm text-red-700">{error || 'Note not found.'}</p>
        <button
          onClick={onBack}
          className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg cursor-pointer"
        >
          Back to notes
        </button>
      </div>
    );
  }

  const currentCard = note.flashcards[cardIndex % Math.max(1, note.flashcards.length)];

  return (
    <div className="space-y-6">
      {/* Header + study timer */}
      <div className="space-y-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {note.title}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {note.subject} · {note.sourceType === 'pdf' ? 'PDF' : 'Typed'} ·{' '}
              <span className="tabular-nums">
                {note.pageCount} {note.pageCount === 1 ? 'page' : 'pages'}
              </span>
              {note.id < 0 && ' · Saved offline (waiting to sync)'}
              {!note.isOwner && ' · Shared group note (read-only)'}
            </p>
          </div>

          {/* Quiet study timer + Video picks */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {onFindVideos && (
              <button
                onClick={() => onFindVideos(note.title)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:border-red-200 hover:bg-red-50/60 rounded-lg text-xs font-semibold text-red-700 cursor-pointer whitespace-nowrap"
              >
                <Youtube className="w-3.5 h-3.5" />
                Videos
              </button>
            )}
            <div className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-700">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span className="font-mono tabular-nums font-medium">
                {formatTimer(elapsedSeconds)}
              </span>
              <button
                onClick={() => setTimerRunning((r) => !r)}
                className="font-semibold text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap"
              >
                {timerRunning ? 'Pause' : elapsedSeconds > 0 ? 'Resume' : 'Start timer'}
              </button>
              {elapsedSeconds > 0 && (
                <button
                  onClick={handleSaveTimer}
                  className="font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer whitespace-nowrap"
                >
                  Save
                </button>
              )}
            </div>
          </div>
        </div>

        {timerNotice && (
          <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 w-fit">
            {timerNotice}
          </p>
        )}

        {error && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
            {error}
          </p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {(
          [
            { id: 'summary', label: 'Summary', icon: BookOpen },
            { id: 'quiz', label: 'Quiz', icon: CheckCircle2 },
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'flashcards', label: 'Flashcards', icon: Layers },
            { id: 'pages', label: 'Pages', icon: FileText },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* SUMMARY TAB */}
      {tab === 'summary' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Key points &amp; important terms
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generated strictly from this note’s uploaded pages
              </p>
            </div>
            <button
              onClick={handleGenerateSummary}
              disabled={genSummaryLoading || isOffline || note.id < 0}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {genSummaryLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              {note.summary ? 'Regenerate summary' : 'Generate summary'}
            </button>
          </div>

          {!note.summary ? (
            <div className="py-10 text-center space-y-2 border-t border-slate-100">
              <p className="text-sm text-slate-600">
                {isOffline || note.id < 0
                  ? 'Summaries require an internet connection to generate. You can still read your pages and chat offline right now.'
                  : 'No summary saved yet. Click Generate summary to extract key points and definitions from your notes.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6 pt-4 border-t border-slate-100">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">Overview</h3>
                <p className="text-sm sm:text-base text-slate-800 leading-relaxed max-w-3xl">
                  {note.summary.overview}
                </p>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-3">Key points</h3>
                <ul className="space-y-2.5 max-w-3xl">
                  {note.summary.keyPoints.map((pt, idx) => (
                    <li key={idx} className="flex items-start gap-3 text-sm text-slate-800">
                      <span className="font-mono text-xs font-semibold text-blue-600 mt-0.5 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-relaxed">{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-3">Important terms</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {note.summary.importantTerms.map((item, idx) => (
                    <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-semibold text-slate-900">
                          {item.term}
                        </span>
                        {item.page && (
                          <button
                            onClick={() => jumpToPage(item.page!)}
                            className="font-mono text-xs text-blue-600 hover:underline cursor-pointer tabular-nums"
                          >
                            p. {item.page}
                          </button>
                        )}
                      </div>
                      <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                        {item.definition}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* QUIZ TAB */}
      {tab === 'quiz' && (
        <div className="space-y-6">
          {/* Quiz generator controls */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    Practice quizzes
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Multiple-choice &amp; short-answer questions with explanations from your notes
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="text-xs font-medium text-slate-700 flex items-center gap-2">
                    MCQs
                    <select
                      value={mcqCount}
                      onChange={(e) => setMcqCount(Number(e.target.value))}
                      className="min-h-[38px] px-2.5 bg-white border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                    >
                      {[2, 4, 6, 8].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-slate-700 flex items-center gap-2">
                    Short answer
                    <select
                      value={shortCount}
                      onChange={(e) => setShortCount(Number(e.target.value))}
                      className="min-h-[38px] px-2.5 bg-white border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                    >
                      {[0, 1, 2, 3, 4].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <button
                onClick={handleGenerateQuiz}
                disabled={genQuizLoading || isOffline || note.id < 0}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {genQuizLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Generate new quiz
              </button>
            </div>

            {note.quizzes.length > 0 && !activeQuiz && (
              <div className="pt-4 border-t border-slate-100 divide-y divide-slate-100">
                {note.quizzes.map((q) => (
                  <div key={q.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{q.title}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {q.questionCount} questions
                        {!isOffline && ` · ${q.attemptCount} attempts`}
                        {q.bestScore !== null ? ` · Best ${q.bestScore}%` : ''}
                      </p>
                    </div>
                    <button
                      onClick={() => handleOpenExistingQuiz(q.id)}
                      className="min-h-[38px] px-4 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      Take quiz
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Quiz Runner */}
          {activeQuiz && !quizResult && (
            <form
              onSubmit={handleSubmitQuiz}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
            >
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {activeQuiz.title}
                  </h3>
                  {isOffline && (
                    <p className="text-xs text-amber-700 mt-0.5">
                      Offline mode: answers are checked locally on this device
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveQuiz(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>

              {activeQuiz.questions.map((q, idx) => (
                <div key={q.id} className="space-y-3 pb-5 border-b border-slate-100 last:border-b-0">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      Question {idx + 1} · {q.questionType === 'mcq' ? 'Multiple choice' : 'Short answer'} · {q.topic}
                    </span>
                    {q.sourcePage && <span className="font-mono tabular-nums">p. {q.sourcePage}</span>}
                  </div>
                  <p className="text-sm sm:text-base font-medium text-slate-900 leading-relaxed">
                    {q.prompt}
                  </p>

                  {q.questionType === 'mcq' && q.options ? (
                    <div className="space-y-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = quizAnswers[String(q.id)] === opt;
                        return (
                          <label
                            key={optIdx}
                            className={`flex items-start gap-3 p-3 rounded-lg border text-sm cursor-pointer transition-colors ${
                              selected
                                ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                                : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`q-${q.id}`}
                              value={opt}
                              checked={selected}
                              onChange={() =>
                                setQuizAnswers((prev) => ({ ...prev, [String(q.id)]: opt }))
                              }
                              className="mt-0.5 accent-blue-600"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <textarea
                      rows={3}
                      value={quizAnswers[String(q.id)] ?? ''}
                      onChange={(e) =>
                        setQuizAnswers((prev) => ({ ...prev, [String(q.id)]: e.target.value }))
                      }
                      placeholder="Write your answer in your own words..."
                      className="w-full p-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    />
                  )}
                </div>
              ))}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingQuiz}
                  className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {submittingQuiz && <Loader2 className="w-4 h-4 animate-spin" />}
                  {submittingQuiz ? 'Grading answers...' : 'Submit quiz'}
                </button>
              </div>
            </form>
          )}

          {/* Quiz Result Review */}
          {quizResult && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {isOffline ? 'Quiz completed offline' : 'Quiz completed'}
                  </p>
                  <h3 className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
                    {quizResult.percent}% ({quizResult.score} / {quizResult.total})
                  </h3>
                </div>
                <button
                  onClick={() => {
                    setQuizResult(null);
                    setActiveQuiz(null);
                  }}
                  className="min-h-[40px] px-4 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Done
                </button>
              </div>

              <div className="space-y-4">
                {quizResult.questions.map((q, idx) => {
                  const ans = quizResult.answers.find((a) => a.questionId === q.id);
                  const ok = Boolean(ans?.isCorrect);
                  return (
                    <div
                      key={q.id}
                      className={`p-4 rounded-xl border ${
                        ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-red-200 bg-red-50/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-semibold text-slate-900">
                          {idx + 1}. {q.prompt}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                            ok ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {ok ? (
                            <>
                              <CheckCircle2 className="w-4 h-4" /> Correct
                            </>
                          ) : (
                            <>
                              <XCircle className="w-4 h-4" /> Review
                            </>
                          )}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-700">
                        <strong>Your answer:</strong> {ans?.userAnswer || '(blank)'}
                      </p>
                      <p className="mt-1 text-xs text-slate-700">
                        <strong>Explanation:</strong> {ans?.feedback || q.explanation}
                      </p>
                      {q.sourcePage && (
                        <button
                          onClick={() => jumpToPage(q.sourcePage!)}
                          className="mt-2 font-mono text-xs text-blue-700 hover:underline cursor-pointer tabular-nums"
                        >
                          View page {q.sourcePage}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CHAT TAB (ONLINE + OFFLINE INTERACTIVE SPEAKING CHAT) */}
      {tab === 'chat' && (
        <div className="bg-white border border-slate-200 rounded-xl flex flex-col h-[580px]">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Speaking chat with this note
              </h2>
              <p className="text-xs text-slate-500">
                {isOffline || note.id < 0
                  ? 'Offline voice mode · answers strictly from your saved pages & profile'
                  : 'Cites exact page numbers · works online & offline with voice'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isSpeechSynthesisSupported() && (
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak) {
                      stopSpeaking();
                      setSpeakingMsgId(null);
                    }
                    setAutoSpeak((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    autoSpeak
                      ? 'border-blue-200 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  {autoSpeak ? 'Auto-speak on' : 'Auto-speak off'}
                </button>
              )}
              {note.chatMessages.length > 0 && (
                <button
                  onClick={handleClearChat}
                  className="text-xs font-medium text-slate-500 hover:text-red-600 px-2 py-1 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {note.chatMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <MessageSquare className="w-8 h-8 text-slate-300 mb-3" />
                <p className="text-sm font-medium text-slate-700">
                  Talk or type about “{note.title}”
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed">
                  Tap the microphone to ask aloud or type a question. Answers are grounded in this
                  note and read aloud automatically — even offline.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {[
                    'Summarize the key points',
                    'What is on page 1?',
                    'Tell me my student details',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setChatInput(prompt)}
                      className="text-xs text-blue-700 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              note.chatMessages.map((msg: ChatMessage) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-blue-600 text-white'
                        : msg.notFoundInNotes
                          ? 'bg-amber-50 border border-amber-200 text-amber-900'
                          : 'bg-slate-100 text-slate-900'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                    {msg.role === 'assistant' && (
                      <div className="mt-2 pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          {msg.citedPages.length > 0 && (
                            <>
                              <span className="text-slate-500">Sources:</span>
                              {msg.citedPages.map((p) => (
                                <button
                                  key={p}
                                  onClick={() => jumpToPage(p)}
                                  className="font-mono font-medium text-blue-700 hover:underline cursor-pointer tabular-nums"
                                >
                                  p. {p}
                                </button>
                              ))}
                            </>
                          )}
                        </div>
                        {isSpeechSynthesisSupported() && (
                          <button
                            type="button"
                            onClick={() => handleSpeakMessage(msg)}
                            className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
                          >
                            {speakingMsgId === msg.id ? (
                              <>
                                <Square className="w-3 h-3 fill-current" />
                                Stop
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" />
                                Speak
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {voiceNotice && (
            <p className="mx-4 mb-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {voiceNotice}
            </p>
          )}

          <form
            onSubmit={handleSendChat}
            className="p-3 sm:p-4 border-t border-slate-200 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={handleToggleMic}
              aria-label={listening ? 'Stop listening' : 'Ask with voice'}
              className={`min-h-[44px] min-w-[44px] rounded-lg border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                listening
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={sendingChat}
              placeholder={
                listening
                  ? 'Listening... speak your question'
                  : isOffline || note.id < 0
                    ? 'Ask aloud or type (offline mode)...'
                    : 'Ask aloud or type a question...'
              }
              className="flex-1 min-h-[44px] px-4 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 focus:bg-white"
            />
            <button
              type="submit"
              disabled={sendingChat || !chatInput.trim()}
              aria-label="Send message"
              className="min-h-[44px] px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5 text-sm font-medium shrink-0 cursor-pointer"
            >
              {sendingChat ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">Ask</span>
            </button>
          </form>
        </div>
      )}

      {/* FLASHCARDS TAB (PHASE 2: SM-2 SPACED REPETITION) */}
      {tab === 'flashcards' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Spaced-repetition flashcards
              </h2>
              <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                {note.flashcards.length} cards in deck · Rate recall to schedule your next review
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setShowAddCard((s) => !s)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add card
              </button>
              <button
                onClick={handleGenerateCards}
                disabled={genCardsLoading || isOffline || note.id < 0}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {genCardsLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Generate 8 cards
              </button>
            </div>
          </div>

          {showAddCard && (
            <form
              onSubmit={handleAddCard}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <input
                type="text"
                value={newFront}
                onChange={(e) => setNewFront(e.target.value)}
                placeholder="Front (question or term)"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
              />
              <textarea
                rows={2}
                value={newBack}
                onChange={(e) => setNewBack(e.target.value)}
                placeholder="Back (answer from your notes)"
                className="w-full p-3 text-sm border border-slate-300 rounded-lg"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCard(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                >
                  Save card
                </button>
              </div>
            </form>
          )}

          {reviewNotice && (
            <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2 w-fit">
              {reviewNotice}
            </p>
          )}

          {!currentCard ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm text-slate-600">
                No flashcards yet. Generate a deck from this note or add your own card.
              </p>
            </div>
          ) : (
            <div className="max-w-xl mx-auto space-y-5">
              <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                <span>
                  Card {(cardIndex % note.flashcards.length) + 1} of {note.flashcards.length}
                </span>
                <div className="flex items-center gap-3">
                  {currentCard.sourcePage && (
                    <button
                      onClick={() => jumpToPage(currentCard.sourcePage!)}
                      className="font-mono text-blue-600 hover:underline cursor-pointer"
                    >
                      p. {currentCard.sourcePage}
                    </button>
                  )}
                  <button
                    onClick={() => handleDeleteCard(currentCard.id)}
                    aria-label="Delete flashcard"
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Flip card */}
              <div
                onClick={() => setFlipped((f) => !f)}
                className="perspective-1000 cursor-pointer select-none"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFlipped((f) => !f);
                  }
                }}
              >
                <div
                  className={`relative min-h-[240px] w-full preserve-3d ${
                    flipped ? 'rotate-y-180' : ''
                  }`}
                >
                  {/* Front */}
                  <div className="absolute inset-0 backface-hidden bg-white border border-slate-200 rounded-2xl p-8 flex flex-col items-center justify-center text-center">
                    <span className="text-xs font-medium text-slate-400 mb-3">Question</span>
                    <p className="font-display text-lg sm:text-xl font-semibold text-slate-900 leading-snug">
                      {currentCard.front}
                    </p>
                    <span className="mt-6 text-xs text-slate-400 inline-flex items-center gap-1">
                      <RotateCcw className="w-3 h-3" /> Tap to reveal answer
                    </span>
                  </div>
                  {/* Back */}
                  <div className="absolute inset-0 backface-hidden rotate-y-180 bg-slate-900 text-white rounded-2xl p-8 flex flex-col items-center justify-center text-center">
                    <span className="text-xs font-medium text-slate-400 mb-3">Answer</span>
                    <p className="text-base sm:text-lg leading-relaxed">{currentCard.back}</p>
                    <span className="mt-6 text-xs text-slate-400">Rate your recall below</span>
                  </div>
                </div>
              </div>

              {/* SM-2 Rating Controls */}
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 'again', label: 'Again', sub: 'Soon', cls: 'border-red-200 text-red-700 hover:bg-red-50' },
                    { id: 'hard', label: 'Hard', sub: 'Shorter', cls: 'border-amber-200 text-amber-700 hover:bg-amber-50' },
                    { id: 'good', label: 'Good', sub: 'Normal', cls: 'border-blue-200 text-blue-700 hover:bg-blue-50' },
                    { id: 'easy', label: 'Easy', sub: 'Longer', cls: 'border-emerald-200 text-emerald-700 hover:bg-emerald-50' },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.id}
                    onClick={() => handleRateCard(currentCard, btn.id)}
                    className={`min-h-[52px] rounded-xl bg-white border text-center transition-colors cursor-pointer ${btn.cls}`}
                  >
                    <span className="block text-sm font-semibold">{btn.label}</span>
                    <span className="block text-[11px] opacity-80">{btn.sub}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PAGES TAB */}
      {tab === 'pages' && (
        <div className="space-y-4">
          {note.pages.map((p) => {
            const isHighlighted = highlightPage === p.pageNumber;
            return (
              <div
                key={p.id}
                className={`bg-white rounded-xl p-5 border ${
                  isHighlighted ? 'border-blue-600 ring-2 ring-blue-500/20' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                  <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    Page {p.pageNumber}
                  </span>
                  {isHighlighted && (
                    <span className="text-xs font-medium text-blue-700">Cited page</span>
                  )}
                </div>
                <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                  {p.content}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
