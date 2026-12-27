import type { AppUser, NotePage, NoteSummary } from '../types.ts';

const STOP_WORDS = new Set([
  'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'a', 'an', 'and', 'or', 'but',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'into', 'about', 'like', 'that',
  'this', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you', 'your', 'i',
  'my', 'me', 'what', 'which', 'who', 'whom', 'when', 'where', 'why', 'how', 'can', 'could', 'will',
  'would', 'should', 'do', 'does', 'did', 'have', 'has', 'had', 'tell', 'explain', 'give', 'please',
  'show', 'list', 'define', 'mean', 'means', 'does', 'say', 'says', 'note', 'notes', 'page',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export interface OfflineReply {
  answer: string;
  citedPages: number[];
  notFoundInNotes: boolean;
}

/**
 * Interactive offline study assistant.
 * Strictly answers from saved note pages, saved summary/terms, or student profile.
 */
export function answerOfflineFromNotes(
  noteTitle: string,
  pages: NotePage[],
  summary: NoteSummary | null,
  profile: AppUser | null,
  question: string,
): OfflineReply {
  const q = question.trim();
  const lower = q.toLowerCase();
  const name = profile?.fullName?.split(' ')[0] || 'there';

  // Friendly greetings
  if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b/.test(lower) && q.length < 30) {
    const subjectNote = profile?.favoriteSubject ? ` Ready to review ${profile.favoriteSubject}?` : '';
    return {
      answer: `Hi ${name}! I'm studying "${noteTitle}" offline with you.${subjectNote} Ask me about any term, key point, or page in this note, and I'll read the answer aloud.`,
      citedPages: [],
      notFoundInNotes: false,
    };
  }

  // Questions about the student's own profile
  if (/(who am i|my name|my age|my course|my year|my field|my subject|my details|my profile)/.test(lower)) {
    if (!profile) {
      return {
        answer: "I don't have your student details saved yet. Open Profile to add your name, age, course, year, interested field, and subject.",
        citedPages: [],
        notFoundInNotes: false,
      };
    }
    const parts: string[] = [`Your name is ${profile.fullName}.`];
    if (profile.age) parts.push(`Age: ${profile.age}.`);
    if (profile.course) parts.push(`Course: ${profile.course}.`);
    if (profile.studyYear) parts.push(`Year: ${profile.studyYear}.`);
    if (profile.interestedField) parts.push(`Interested field: ${profile.interestedField}.`);
    if (profile.favoriteSubject) parts.push(`Favorite subject: ${profile.favoriteSubject}.`);
    return {
      answer: parts.join(' '),
      citedPages: [],
      notFoundInNotes: false,
    };
  }

  // Summary request
  if (/(summarize|summary|overview|key points)/.test(lower) && summary) {
    const points = summary.keyPoints.slice(0, 4).map((p, i) => `${i + 1}. ${p}`).join(' ');
    return {
      answer: `${summary.overview} Key points: ${points}`,
      citedPages: [],
      notFoundInNotes: false,
    };
  }

  // Direct match against saved important terms
  if (summary && summary.importantTerms.length > 0) {
    for (const termObj of summary.importantTerms) {
      if (lower.includes(termObj.term.toLowerCase())) {
        const cite = termObj.page ? ` [p. ${termObj.page}]` : '';
        return {
          answer: `${termObj.term}: ${termObj.definition}${cite}`,
          citedPages: termObj.page ? [termObj.page] : [],
          notFoundInNotes: false,
        };
      }
    }
  }

  // Explicit page lookup: "page 2" or "p. 2"
  const pageMatch = lower.match(/\b(?:page|p\.?)\s*(\d+)\b/);
  if (pageMatch) {
    const pNum = Number(pageMatch[1]);
    const page = pages.find((p) => p.pageNumber === pNum);
    if (page) {
      const snippet = page.content.replace(/\s+/g, ' ').trim().slice(0, 420);
      return {
        answer: `From page ${pNum}: ${snippet}${page.content.length > 420 ? '...' : ''} [p. ${pNum}]`,
        citedPages: [pNum],
        notFoundInNotes: false,
      };
    }
  }

  // Keyword scoring across individual sentences in every saved page
  const qTokens = tokenize(q);
  if (qTokens.length === 0) {
    return {
      answer: `Ask me a specific question about "${noteTitle}" using keywords from your notes, and I'll look it up offline.`,
      citedPages: [],
      notFoundInNotes: true,
    };
  }

  const candidates: Array<{ score: number; text: string; page: number }> = [];
  for (const page of pages) {
    const sentences = page.content
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 20);

    for (const sentence of sentences) {
      const sTokens = new Set(tokenize(sentence));
      let matches = 0;
      for (const tok of qTokens) {
        if (sTokens.has(tok)) matches += 1;
        else {
          for (const st of sTokens) {
            if (st.length >= 4 && (st.startsWith(tok) || tok.startsWith(st))) {
              matches += 0.6;
              break;
            }
          }
        }
      }
      if (matches >= 1) {
        candidates.push({
          score: matches / qTokens.length,
          text: sentence,
          page: page.pageNumber,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.filter((c) => c.score >= 0.3).slice(0, 2);

  if (top.length === 0) {
    return {
      answer: `I couldn't find that in your saved offline notes for "${noteTitle}". Try asking with different keywords from the note, or reconnect to ask a deeper question.`,
      citedPages: [],
      notFoundInNotes: true,
    };
  }

  const citedPages = Array.from(new Set(top.map((t) => t.page))).sort((a, b) => a - b);
  const combined = top.map((t) => `${t.text} [p. ${t.page}]`).join(' ');
  return {
    answer: `${name}, based on your saved notes: ${combined}`,
    citedPages,
    notFoundInNotes: false,
  };
}

/**
 * Browser SpeechSynthesis wrapper — works 100% offline with zero network calls.
 */
export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speakText(text: string, onEnd?: () => void): void {
  if (!isSpeechSynthesisSupported()) {
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const clean = text.replace(/\[p\.\s*\d+\]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) {
    onEnd?.();
    return;
  }
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = 'en-US';
  utterance.rate = 0.98;
  utterance.pitch = 1.0;
  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onEnd?.();
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}
