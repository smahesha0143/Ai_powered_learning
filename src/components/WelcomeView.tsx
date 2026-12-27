import { useState } from 'react';
import { BookOpen, CheckCircle2, FileText, Mic, Users, WifiOff } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase.ts';

interface WelcomeViewProps {
  onSignedIn?: () => void;
  onOpenParentPortal?: () => void;
}

export function WelcomeView({ onSignedIn, onOpenParentPortal }: WelcomeViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
      onSignedIn?.();
    } catch (err) {
      console.error('Sign-in failed:', err);
      setError('Sign-in was canceled or blocked. Please allow popups and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8 border-b border-slate-200/80">
        <a
          href="/"
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          NoteScholar
        </a>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Summaries
          </a>
          <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Quizzes
          </a>
          <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Flashcards
          </a>
          <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
            Study Groups
          </a>
        </nav>
        <button
          onClick={handleSignIn}
          disabled={loading}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {loading ? 'Signing in...' : 'Sign in'}
        </button>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left editorial column */}
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-medium text-blue-700 mb-3">
              Student Study Workspace
            </p>
            <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] [text-wrap:balance]">
              Study strictly from your own class notes
            </h1>
            <p className="mt-5 text-base lg:text-lg text-slate-600 leading-relaxed max-w-xl">
              Upload PDFs or paste lecture notes to create key-point summaries, practice quizzes
              with explanations, page-cited Q&amp;A, flashcards, and speaking feedback—without
              invented facts.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                onClick={handleSignIn}
                disabled={loading}
                className="min-h-[46px] px-6 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {loading ? 'Opening Google Sign-In...' : 'Continue with Google'}
              </button>
              <a
                href="#features"
                className="min-h-[46px] px-5 py-3 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors text-center whitespace-nowrap flex items-center justify-center"
              >
                Explore features
              </a>
            </div>

            {onOpenParentPortal && (
              <div className="mt-4">
                <button
                  onClick={onOpenParentPortal}
                  className="text-sm font-medium text-blue-700 hover:text-blue-900 underline underline-offset-4 cursor-pointer"
                >
                  Parent? Track student progress with a code
                </button>
              </div>
            )}

            {error && (
              <p className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
                {error}
              </p>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span>Notes-only answers</span>
              <span aria-hidden="true">·</span>
              <span>PDF &amp; typed notes</span>
              <span aria-hidden="true">·</span>
              <span>Works on phone &amp; desktop</span>
            </div>
          </div>

          {/* Right visual anchor */}
          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[300px] lg:min-h-[420px]">
            <img
              src="/src/assets/images/hero_study_desk_1798343887889.jpg"
              alt="Sunlit student study desk with an open notebook, pen, and textbook"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-900/75 via-slate-900/20 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
              <p className="font-display text-lg font-semibold leading-snug">
                Grounded citations on every answer
              </p>
              <p className="mt-1 text-sm text-slate-200">
                If a topic isn’t inside your uploaded PDF, NoteScholar tells you directly instead
                of guessing.
              </p>
            </div>
          </div>
        </div>

        {/* Full-width capabilities row below the split */}
        <section id="features" className="mt-16 pt-12 border-t border-slate-200">
          <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Everything built for exam preparation
          </h2>
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            <FeatureItem
              icon={<FileText className="w-5 h-5 text-blue-600" />}
              title="Notes & summaries"
              description="Upload PDFs up to 10 MB or paste typed notes to extract clear key points and important terms."
            />
            <FeatureItem
              icon={<CheckCircle2 className="w-5 h-5 text-blue-600" />}
              title="Practice quizzes"
              description="Generate multiple-choice and short-answer quizzes with instant grading and page-referenced explanations."
            />
            <FeatureItem
              icon={<BookOpen className="w-5 h-5 text-blue-600" />}
              title="Cited chat & flashcards"
              description="Ask follow-up questions with exact page citations, and review spaced-repetition decks scheduled automatically."
            />
            <FeatureItem
              icon={<Users className="w-5 h-5 text-blue-600" />}
              title="Private study groups"
              description="Share selected notes with invite codes. Only group members can read, and only uploaders can remove."
            />
            <FeatureItem
              icon={<Mic className="w-5 h-5 text-blue-600" />}
              title="Speaking coach"
              description="Explain a topic aloud and receive feedback on clarity, grammar, speaking pace, and filler words."
            />
            <FeatureItem
              icon={<WifiOff className="w-5 h-5 text-blue-600" />}
              title="Offline study sync"
              description="Save summaries, flashcards, and quizzes to study without internet and sync your progress when back online."
            />
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 py-6 px-6 text-center text-xs text-slate-500">
        NoteScholar · Focused study grounded in your course materials
      </footer>
    </div>
  );
}

function FeatureItem({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-2">
      <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center">
        {icon}
      </div>
      <h3 className="font-display text-base font-semibold text-slate-900">{title}</h3>
      <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
    </div>
  );
}
