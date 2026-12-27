import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { loadOfflineBundle } from '../lib/offline.ts';
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  stopSpeaking,
} from '../lib/offlineChat.ts';
import type { AppUser, DashboardData, EasyChatMessage, TimetableEntry } from '../types.ts';

interface EasyChatViewProps {
  user: AppUser | null;
  dashboard: DashboardData | null;
  isOffline: boolean;
}

const STARTER_PROMPTS = [
  'What is my timetable today?',
  'How much time did I spend on social media?',
  'Which weak topics should I revise first?',
  'Give me a simple 1-hour study plan for today.',
];

function getTodayName(): TimetableEntry['dayOfWeek'] {
  const days: TimetableEntry['dayOfWeek'][] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days[new Date().getDay()] ?? 'Mon';
}

function readCachedTimetable(): TimetableEntry[] {
  try {
    const raw = localStorage.getItem('notescholar_timetable_cache_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function answerOfflineLocally(
  question: string,
  user: AppUser | null,
  dashboard: DashboardData | null,
): Promise<string> {
  const lower = question.toLowerCase();
  const name = user?.fullName?.split(' ')[0] || 'there';

  if (/(timetable|class|schedule|today)/.test(lower)) {
    const slots = readCachedTimetable();
    const today = getTodayName();
    const todaySlots = slots
      .filter((s) => s.dayOfWeek === today)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (todaySlots.length === 0) {
      return `Hi ${name}! You have no classes or study blocks saved for ${today} yet. Open Timetable to add your semester schedule.`;
    }
    const list = todaySlots
      .map((s) => `• ${s.startTime}–${s.endTime}: ${s.subject} (${s.scheduleType})`)
      .join('\n');
    return `Here is your plan for ${today}:\n${list}`;
  }

  if (/(social|instagram|youtube|phone|mobile|screen|waste|distraction|usage)/.test(lower)) {
    const todayMin = dashboard?.usageSummary?.todayDistractionMinutes ?? 0;
    const weekMin = dashboard?.usageSummary?.weekDistractionMinutes ?? 0;
    const studyMin = dashboard?.usageSummary?.weekStudyMinutes ?? dashboard?.totalStudyMinutes ?? 0;
    return `In the last 7 days, you logged ${weekMin} min on social media/mobile apps (${todayMin} min today) and ${studyMin} min studying. Try keeping phone apps muted during your next study block!`;
  }

  if (/(weak|score|quiz|mark|progress|revise|topic)/.test(lower)) {
    const weak = dashboard?.weakTopics ?? [];
    if (weak.length === 0) {
      return `You don't have quiz results yet, ${name}. Take a quick practice quiz from any note to spot your weak topics easily.`;
    }
    const list = weak.slice(0, 3).map((w) => `• ${w.topic} (${w.accuracy}%)`).join('\n');
    return `Your average quiz score is ${dashboard?.averageScorePercent ?? 0}%. Focus on these topics first:\n${list}`;
  }

  if (/(who am i|my name|profile|course|year|subject|detail)/.test(lower)) {
    return `You are ${user?.fullName || 'a student'}${user?.course ? `, studying ${user.course}` : ''}${user?.studyYear ? ` (${user.studyYear})` : ''}${user?.favoriteSubject ? `. Favorite subject: ${user.favoriteSubject}.` : '.'}`;
  }

  // Search saved offline notes as a fallback
  const bundle = await loadOfflineBundle();
  if (bundle && bundle.notes.length > 0) {
    const words = lower.split(/\s+/).filter((w) => w.length >= 4);
    for (const note of bundle.notes) {
      if (words.some((w) => note.title.toLowerCase().includes(w) || note.subject.toLowerCase().includes(w))) {
        const overview = note.summary?.overview || 'Open this note in My notes to read its pages offline.';
        return `From your saved note "${note.title}": ${overview}`;
      }
    }
  }

  return `I'm currently offline, ${name}. I can quickly answer questions about your timetable, social media usage, quiz scores, weak topics, and profile right now—and explain any topic easily once you're back online.`;
}

export function EasyChatView({ user, dashboard, isOffline }: EasyChatViewProps) {
  const firstName = user?.fullName?.split(' ')[0] || 'there';
  const [messages, setMessages] = useState<EasyChatMessage[]>([
    {
      id: 1,
      role: 'assistant',
      content: `Hi ${firstName}! Ask me anything in simple words — your timetable today, social media usage, weak topics, parent updates, or an easy explanation of any study question.`,
      mode: isOffline ? 'offline' : 'online',
      createdAt: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [listening, setListening] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const speechReady = isSpeechSynthesisSupported();
  const micReady = isSpeechRecognitionSupported();

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      recognitionRef.current?.stop();
    };
  }, []);

  const handleSpeak = (msg: EasyChatMessage) => {
    if (!speechReady) return;
    if (speakingId === msg.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(msg.id);
    speakText(msg.content, () => setSpeakingId(null));
  };

  const toggleMic = () => {
    if (!micReady) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) return;

    const rec = new Rec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim() || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendQuestion = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    const userMsg: EasyChatMessage = {
      id: Date.now(),
      role: 'user',
      content: text,
      mode: isOffline ? 'offline' : 'online',
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    let replyText = '';
    let replyMode: 'online' | 'offline' = 'online';

    if (isOffline) {
      replyText = await answerOfflineLocally(text, user, dashboard);
      replyMode = 'offline';
    } else {
      try {
        const history = messages
          .slice(-8)
          .map((m) => ({ role: m.role, content: m.content }));
        replyText = await api.askEasyAssistant(text, history);
      } catch {
        replyText = await answerOfflineLocally(text, user, dashboard);
        replyMode = 'offline';
      }
    }

    const botMsg: EasyChatMessage = {
      id: Date.now() + 1,
      role: 'assistant',
      content: replyText,
      mode: replyMode,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, botMsg]);
    setSending(false);

    if (autoSpeak && speechReady) {
      setSpeakingId(botMsg.id);
      speakText(botMsg.content, () => setSpeakingId(null));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Easy AI helper
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Simple, beginner-friendly answers about your timetable, usage, weak topics, and study
            questions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isOffline && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg">
              <WifiOff className="w-3.5 h-3.5" />
              Offline mode
            </span>
          )}
          {speechReady && (
            <button
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-medium rounded-lg border cursor-pointer ${
                autoSpeak
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {autoSpeak ? 'Auto-speak ON' : 'Auto-speak OFF'}
            </button>
          )}
        </div>
      </div>

      {/* Quick Starter Prompts */}
      <div className="flex flex-wrap gap-2">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            onClick={() => sendQuestion(prompt)}
            disabled={sending}
            className="min-h-[34px] px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50/60 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Chat Surface */}
      <div className="bg-white border border-slate-200 rounded-2xl flex flex-col h-[58vh] min-h-[380px] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-1.5 ${
                    isUser
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-900 border border-slate-200/70'
                  }`}
                >
                  {!isUser && (
                    <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                        <Sparkles className="w-3 h-3" />
                        Easy Helper {msg.mode === 'offline' ? '(Offline)' : ''}
                      </span>
                      {speechReady && (
                        <button
                          onClick={() => handleSpeak(msg)}
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-700 cursor-pointer"
                        >
                          {speakingId === msg.id ? (
                            <>
                              <Square className="w-3 h-3" /> Stop
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3" /> Speak
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                </div>
              </div>
            );
          })}
          {sending && (
            <div className="flex justify-start">
              <div className="bg-slate-100 border border-slate-200/70 rounded-2xl px-4 py-3 text-sm text-slate-500">
                Thinking in simple steps...
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="border-t border-slate-200 p-3 flex items-center gap-2 bg-slate-50/70"
        >
          {micReady && (
            <button
              type="button"
              onClick={toggleMic}
              aria-label={listening ? 'Stop voice input' : 'Speak question'}
              className={`min-h-[42px] min-w-[42px] rounded-lg flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                listening
                  ? 'bg-red-600 text-white border-red-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask in easy words (e.g. What's my class today?)"
            className="flex-1 min-h-[42px] px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="min-h-[42px] px-4 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
}
