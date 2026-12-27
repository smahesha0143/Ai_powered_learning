import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, Trash2 } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { NoteListItem, SpeakingSession } from '../types.ts';

interface SpeakingCoachViewProps {
  myNotes: NoteListItem[];
  isOffline: boolean;
  onSessionSaved: () => void;
}

export function SpeakingCoachView({
  myNotes,
  isOffline,
  onSessionSaved,
}: SpeakingCoachViewProps) {
  const [sessions, setSessions] = useState<SpeakingSession[]>([]);
  const [selectedSession, setSelectedSession] = useState<SpeakingSession | null>(null);
  const [topic, setTopic] = useState('');
  const [noteId, setNoteId] = useState<string>('');
  const [transcript, setTranscript] = useState('');
  const [durationSeconds, setDurationSeconds] = useState(45);

  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .getSpeakingSessions()
      .then((list) => {
        setSessions(list);
        if (list.length > 0) setSelectedSession(list[0]);
      })
      .catch(() => {
        // silent initial error if offline
      });
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Microphone recording is not supported in this browser. You can paste your script below instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) chunksRef.current.push(evt.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 1000) {
          setError('Recording was too short. Please speak for a few seconds and try again.');
          return;
        }
        setTranscribing(true);
        try {
          const text = await api.transcribeAudio(blob, 'explanation.webm');
          if (!text) {
            setError('Could not hear speech clearly. Please try again closer to your microphone.');
          } else {
            setTranscript(text);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordElapsed(0);
      timerRef.current = window.setInterval(() => {
        setRecordElapsed((prev) => prev + 1);
      }, 1000);
    } catch {
      setError('Microphone access was blocked. Allow microphone permission or type your explanation below.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    setDurationSeconds(Math.max(5, recordElapsed));
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!topic.trim()) {
      setError('Enter the topic you are explaining.');
      return;
    }
    if (transcript.trim().length < 15) {
      setError('Please record or type at least a few sentences first.');
      return;
    }
    setAnalyzing(true);
    try {
      const session = await api.analyzeSpeaking({
        topic: topic.trim(),
        transcript: transcript.trim(),
        durationSeconds: Math.max(5, durationSeconds),
        noteId: noteId ? Number(noteId) : null,
      });
      setSessions([session, ...sessions]);
      setSelectedSession(session);
      onSessionSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze your explanation.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDeleteSession = async (id: number) => {
    try {
      await api.deleteSpeakingSession(id);
      const next = sessions.filter((s) => s.id !== id);
      setSessions(next);
      if (selectedSession?.id === id) {
        setSelectedSession(next[0] ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete session.');
    }
  };

  const fillerTotal = selectedSession
    ? Object.values(selectedSession.fillerWordCounts).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Speaking coach
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Explain a topic aloud to get feedback on clarity, grammar, speaking pace, and filler words.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Practice Recorder */}
        <form
          onSubmit={handleAnalyze}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Practice explaining aloud
          </h2>

          <div>
            <label htmlFor="speak-topic" className="block text-xs font-medium text-slate-700 mb-1">
              Topic
            </label>
            <input
              id="speak-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. How photosynthesis works"
              className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="speak-note" className="block text-xs font-medium text-slate-700 mb-1">
              Check accuracy against a note (optional)
            </label>
            <select
              id="speak-note"
              value={noteId}
              onChange={(e) => setNoteId(e.target.value)}
              className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">No reference note (clarity &amp; grammar only)</option>
              {myNotes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
            </select>
          </div>

          {/* Recorder control */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-slate-900">
                {recording
                  ? 'Recording...'
                  : transcribing
                    ? 'Transcribing audio...'
                    : 'Voice recorder'}
              </p>
              <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                {recording
                  ? `${recordElapsed}s elapsed`
                  : `Duration: ${durationSeconds}s`}
              </p>
            </div>
            {recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                disabled={isOffline || transcribing}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {transcribing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                Record
              </button>
            )}
          </div>

          <div>
            <label htmlFor="speak-transcript" className="block text-xs font-medium text-slate-700 mb-1">
              Transcript (auto-filled after recording, or edit/type)
            </label>
            <textarea
              id="speak-transcript"
              rows={5}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Your spoken words appear here so you can review and analyze..."
              className="w-full p-3 text-sm border border-slate-300 rounded-lg resize-y"
            />
          </div>

          <button
            type="submit"
            disabled={isOffline || analyzing || transcribing}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
          >
            {analyzing && <Loader2 className="w-4 h-4 animate-spin" />}
            {analyzing ? 'Analyzing explanation...' : 'Get feedback'}
          </button>
        </form>

        {/* Feedback Panel */}
        <div className="lg:col-span-7 space-y-6">
          {!selectedSession ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Record or enter an explanation on the left to see your pace, filler words, grammar
              suggestions, and notes accuracy feedback.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    {selectedSession.topic}
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {selectedSession.durationSeconds}s ·{' '}
                    {new Date(selectedSession.createdAt).toLocaleDateString()}
                    {selectedSession.noteTitle ? ` · Checked vs. ${selectedSession.noteTitle}` : ''}
                  </p>
                </div>
                <button
                  onClick={() => handleDeleteSession(selectedSession.id)}
                  aria-label="Delete session"
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-xs text-slate-500">Clarity</p>
                  <p className="font-display text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                    {selectedSession.clarityScore}/100
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-xs text-slate-500">Pace</p>
                  <p className="font-display text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                    {selectedSession.wordsPerMinute} wpm
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {selectedSession.wordsPerMinute < 110
                      ? 'Slow'
                      : selectedSession.wordsPerMinute > 165
                        ? 'Fast'
                        : 'Ideal (120–160)'}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-xs text-slate-500">Filler words</p>
                  <p className="font-display text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                    {fillerTotal}
                  </p>
                </div>
              </div>

              {fillerTotal > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2">Filler word count</h3>
                  <p className="text-sm text-slate-800">
                    {Object.entries(selectedSession.fillerWordCounts)
                      .map(([word, count]) => `“${word}” (${count})`)
                      .join(' · ')}
                  </p>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">Accuracy check</h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {selectedSession.accuracyFeedback}
                </p>
              </div>

              {selectedSession.grammarFeedback.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2">
                    Grammar &amp; phrasing improvements
                  </h3>
                  <div className="divide-y divide-slate-100">
                    {selectedSession.grammarFeedback.map((fix, idx) => (
                      <div key={idx} className="py-2.5 text-sm space-y-0.5">
                        <p className="text-slate-500 line-through">{fix.original}</p>
                        <p className="text-slate-900 font-medium">{fix.suggestion}</p>
                        <p className="text-xs text-slate-500">{fix.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">Tips for next try</h3>
                <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                  {selectedSession.overallTips.map((tip, idx) => (
                    <li key={idx}>{tip}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {sessions.length > 1 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-3">
                Recent sessions
              </h3>
              <div className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSelectedSession(s)}
                    className={`w-full py-2.5 flex items-center justify-between text-left text-sm cursor-pointer hover:text-blue-700 ${
                      selectedSession?.id === s.id ? 'font-semibold text-blue-700' : 'text-slate-800'
                    }`}
                  >
                    <span className="truncate pr-3">{s.topic}</span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                      {s.clarityScore}/100 · {s.wordsPerMinute} wpm
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
