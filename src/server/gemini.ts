import { GoogleGenAI } from '@google/genai';
import type { GrammarFix, ImportantTerm } from '../db/schema.ts';

const apiKey = process.env.GEMINI_API_KEY;

// Shared client for text, summarization, quiz generation, chat, and coaching feedback
export const ai = new GoogleGenAI({
  apiKey,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for audio transcription (gemini-3.5-transcribe)
export const audioAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const TEXT_MODEL = 'gemini-helium';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const MAX_NOTE_CONTEXT_CHARS = 45000;

export interface PageChunk {
  pageNumber: number;
  content: string;
}

export function formatPagesForPrompt(pages: PageChunk[]): string {
  const joined = pages
    .map((p) => `--- PAGE ${p.pageNumber} ---\n${p.content.trim()}`)
    .join('\n\n');
  if (joined.length <= MAX_NOTE_CONTEXT_CHARS) {
    return joined;
  }
  return joined.slice(0, MAX_NOTE_CONTEXT_CHARS) + '\n\n[Note truncated due to length limit]';
}

function assertApiKey() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'AI service is not configured. Please check GEMINI_API_KEY in Settings > Secrets.',
    );
  }
}

function parseJsonSafe<T>(raw: string | undefined, fallbackMsg: string): T {
  if (!raw || !raw.trim()) {
    throw new Error(fallbackMsg);
  }
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned) as T;
  } catch (err) {
    console.error('Failed to parse JSON from Gemini response:', raw, err);
    throw new Error(fallbackMsg, { cause: err });
  }
}

export async function generateSummaryFromPages(
  title: string,
  pages: PageChunk[],
): Promise<{ overview: string; keyPoints: string[]; importantTerms: ImportantTerm[] }> {
  assertApiKey();
  const context = formatPagesForPrompt(pages);

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'You are a careful study tutor helping a student summarize their own class notes.',
      'STRICT RULE: Use ONLY facts explicitly written in the provided note pages.',
      'Do NOT add outside knowledge, assumptions, or facts not present in the notes.',
      'If a page number is available for a term, include its exact page number from the "--- PAGE N ---" header.',
      'Keep explanations simple, crisp, and beginner-friendly.',
    ].join('\n'),
    input: `Summarize the note titled "${title}".\n\nNOTES:\n${context}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          overview: {
            type: 'string',
            description: '2-3 sentence plain-language overview of ONLY what is in these notes.',
          },
          keyPoints: {
            type: 'array',
            items: { type: 'string' },
            description: '5 to 10 concise key points taken directly from the notes.',
          },
          importantTerms: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                term: { type: 'string' },
                definition: {
                  type: 'string',
                  description: 'Clear definition using only information stated in the notes.',
                },
                page: { type: 'integer', description: 'Exact page number where the term appears.' },
              },
              required: ['term', 'definition'],
            },
            description: '4 to 10 important terms defined in the notes.',
          },
        },
        required: ['overview', 'keyPoints', 'importantTerms'],
      },
    },
    store: false,
  });

  return parseJsonSafe(
    interaction.output_text,
    'Could not generate a structured summary from these notes. Please try again.',
  );
}

export interface GeneratedQuestion {
  questionType: 'mcq' | 'short';
  topic: string;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  explanation: string;
  sourcePage: number | null;
}

export async function generateQuizFromPages(
  title: string,
  pages: PageChunk[],
  mcqCount: number,
  shortCount: number,
): Promise<GeneratedQuestion[]> {
  assertApiKey();
  const context = formatPagesForPrompt(pages);

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'You are an exam tutor creating practice questions strictly from the student’s uploaded notes.',
      'STRICT RULE: Every question, option, correct answer, and explanation MUST come strictly from the provided note pages.',
      'Never ask about concepts that are not stated in the notes.',
      'For MCQ questions, provide exactly 4 clear options and set correctAnswer to match ONE option text verbatim.',
      'For short-answer questions, set options to null and give a concise model answer in correctAnswer.',
      'Assign a short 1-3 word topic name to each question so weak topics can be tracked.',
      'Always include sourcePage matching the "--- PAGE N ---" marker where the answer is found.',
    ].join('\n'),
    input: `Create exactly ${mcqCount} multiple-choice questions (questionType: "mcq") and ${shortCount} short-answer questions (questionType: "short") from "${title}".\n\nNOTES:\n${context}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                questionType: { type: 'string', enum: ['mcq', 'short'] },
                topic: { type: 'string' },
                prompt: { type: 'string' },
                options: {
                  type: 'array',
                  items: { type: 'string' },
                  nullable: true,
                },
                correctAnswer: { type: 'string' },
                explanation: { type: 'string' },
                sourcePage: { type: 'integer' },
              },
              required: ['questionType', 'topic', 'prompt', 'correctAnswer', 'explanation'],
            },
          },
        },
        required: ['questions'],
      },
    },
    store: false,
  });

  const parsed = parseJsonSafe<{ questions: GeneratedQuestion[] }>(
    interaction.output_text,
    'Could not generate quiz questions from these notes. Please try again.',
  );

  return (parsed.questions ?? []).map((q) => ({
    questionType: q.questionType === 'short' ? 'short' : 'mcq',
    topic: (q.topic || 'Core Concept').trim(),
    prompt: q.prompt.trim(),
    options:
      q.questionType === 'mcq' && Array.isArray(q.options) ? q.options.slice(0, 4) : null,
    correctAnswer: q.correctAnswer.trim(),
    explanation: q.explanation.trim(),
    sourcePage: typeof q.sourcePage === 'number' && q.sourcePage >= 1 ? q.sourcePage : null,
  }));
}

export async function gradeShortAnswer(
  question: string,
  expectedAnswer: string,
  studentAnswer: string,
  pages: PageChunk[],
): Promise<{ isCorrect: boolean; score: number; feedback: string }> {
  assertApiKey();
  const context = formatPagesForPrompt(pages);

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'You are grading a student’s short-answer response strictly against their uploaded notes.',
      'Score from 0 (incorrect/missing) to 1 (fully accurate). Use 0.5 for partially correct answers.',
      'Mark isCorrect true when score >= 0.7.',
      'Keep feedback encouraging, concise (1-2 sentences), and grounded only in the notes.',
    ].join('\n'),
    input: [
      `Question: ${question}`,
      `Expected Answer from Notes: ${expectedAnswer}`,
      `Student Answer: ${studentAnswer || '(blank)'}`,
      `\nNOTES:\n${context.slice(0, 12000)}`,
    ].join('\n\n'),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          score: { type: 'number', description: '0, 0.5, or 1' },
          isCorrect: { type: 'boolean' },
          feedback: { type: 'string' },
        },
        required: ['score', 'isCorrect', 'feedback'],
      },
    },
    store: false,
  });

  const result = parseJsonSafe<{ score: number; isCorrect: boolean; feedback: string }>(
    interaction.output_text,
    'Could not grade short answer right now.',
  );

  const boundedScore = Math.max(0, Math.min(1, Number(result.score) || 0));
  return {
    score: boundedScore,
    isCorrect: boundedScore >= 0.7,
    feedback: result.feedback || `Reference answer: ${expectedAnswer}`,
  };
}

export async function chatWithNotePages(
  title: string,
  pages: PageChunk[],
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  userQuestion: string,
): Promise<{ answer: string; citedPages: number[]; notFoundInNotes: boolean }> {
  assertApiKey();
  const context = formatPagesForPrompt(pages);
  const recentHistory = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.content}`)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'You are a strict study assistant answering questions about a single uploaded note.',
      'ABSOLUTE RULE: Answer using ONLY information explicitly stated in the NOTES below.',
      'If the answer is NOT in the provided notes, set notFoundInNotes to true, citedPages to [], and answer exactly: "I couldn\'t find that in your uploaded notes. Try checking another document or adding more details to this note."',
      'Whenever you DO find the answer, set notFoundInNotes to false, cite page numbers inside the answer like [p. 2], and list those exact integer page numbers in citedPages.',
      'Never invent facts or use outside knowledge.',
    ].join('\n'),
    input: [
      `NOTE TITLE: ${title}`,
      `NOTES:\n${context}`,
      recentHistory ? `RECENT CONVERSATION:\n${recentHistory}` : '',
      `STUDENT QUESTION: ${userQuestion}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          citedPages: {
            type: 'array',
            items: { type: 'integer' },
          },
          notFoundInNotes: { type: 'boolean' },
        },
        required: ['answer', 'citedPages', 'notFoundInNotes'],
      },
    },
    store: false,
  });

  const parsed = parseJsonSafe<{
    answer: string;
    citedPages: number[];
    notFoundInNotes: boolean;
  }>(interaction.output_text, 'Could not answer your question right now. Please try again.');

  const validPages = new Set(pages.map((p) => p.pageNumber));
  const cleanCitations = parsed.notFoundInNotes
    ? []
    : Array.from(
        new Set(
          (parsed.citedPages ?? []).filter((n) => Number.isInteger(n) && validPages.has(n)),
        ),
      ).sort((a, b) => a - b);

  return {
    answer: parsed.answer,
    citedPages: cleanCitations,
    notFoundInNotes: Boolean(parsed.notFoundInNotes),
  };
}

export interface GeneratedFlashcard {
  front: string;
  back: string;
  sourcePage: number | null;
}

export async function generateFlashcardsFromPages(
  title: string,
  pages: PageChunk[],
  count: number,
): Promise<GeneratedFlashcard[]> {
  assertApiKey();
  const context = formatPagesForPrompt(pages);

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'Create concise spaced-repetition flashcards using ONLY facts written in the provided notes.',
      'Front: a clear question, concept, or prompt.',
      'Back: a crisp, accurate answer strictly from the notes (1-3 sentences max).',
      'Include sourcePage matching the "--- PAGE N ---" header where the fact appears.',
    ].join('\n'),
    input: `Create ${count} high-value study flashcards from "${title}".\n\nNOTES:\n${context}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          cards: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                front: { type: 'string' },
                back: { type: 'string' },
                sourcePage: { type: 'integer' },
              },
              required: ['front', 'back'],
            },
          },
        },
        required: ['cards'],
      },
    },
    store: false,
  });

  const parsed = parseJsonSafe<{ cards: GeneratedFlashcard[] }>(
    interaction.output_text,
    'Could not create flashcards from these notes. Please try again.',
  );

  return (parsed.cards ?? []).map((c) => ({
    front: c.front.trim(),
    back: c.back.trim(),
    sourcePage: typeof c.sourcePage === 'number' && c.sourcePage >= 1 ? c.sourcePage : null,
  }));
}

export async function transcribeAudioClip(
  base64Audio: string,
  mimeType: string,
): Promise<string> {
  assertApiKey();
  const interaction = await audioAi.interactions.create({
    model: TRANSCRIBE_MODEL,
    input: [
      {
        type: 'audio',
        data: base64Audio,
        mime_type: mimeType,
      },
      {
        type: 'text',
        text: 'Transcribe this student explanation word-for-word, keeping filler words like um, uh, like, you know, so, actually, and basically intact so we can coach speaking habits.',
      },
    ],
    store: false,
  });

  return (interaction.output_text ?? '').trim();
}

const FILLER_PHRASES = [
  'you know',
  'i mean',
  'kind of',
  'sort of',
  'um',
  'uh',
  'er',
  'like',
  'basically',
  'actually',
  'literally',
];

export function countFillerWords(transcript: string): Record<string, number> {
  const lower = transcript.toLowerCase();
  const counts: Record<string, number> = {};
  for (const phrase of FILLER_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'g');
    const matches = lower.match(regex);
    if (matches && matches.length > 0) {
      counts[phrase] = matches.length;
    }
  }
  return counts;
}

export async function analyzeSpeakingExplanation(
  topic: string,
  transcript: string,
  durationSeconds: number,
  pages: PageChunk[] | null,
): Promise<{
  wordsPerMinute: number;
  fillerWordCounts: Record<string, number>;
  clarityScore: number;
  grammarFeedback: GrammarFix[];
  accuracyFeedback: string;
  overallTips: string[];
}> {
  assertApiKey();
  const words = transcript.trim().split(/\s+/).filter(Boolean);
  const safeDuration = Math.max(5, durationSeconds);
  const wordsPerMinute = Math.round((words.length / safeDuration) * 60);
  const fillerWordCounts = countFillerWords(transcript);

  const noteContext = pages && pages.length > 0 ? formatPagesForPrompt(pages).slice(0, 18000) : '';

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'You are a friendly speaking coach helping a student explain a topic clearly aloud.',
      'Evaluate: (1) clarity & organization, (2) grammar improvements (quote short phrases), (3) practical delivery tips.',
      noteContext
        ? 'IMPORTANT: For accuracyFeedback, check the explanation STRICTLY against the provided study notes. Point out what was accurate or missing according to those notes. If something is not mentioned in the notes, say so clearly instead of guessing.'
        : 'For accuracyFeedback, note that no reference note was attached so you are giving structure and clarity feedback only.',
      'Give a clarityScore integer from 0 to 100 based on structure, conciseness, and filler-word control.',
    ].join('\n'),
    input: [
      `Topic: ${topic}`,
      `Duration: ${safeDuration} seconds (${wordsPerMinute} words/min)`,
      `Filler words detected: ${JSON.stringify(fillerWordCounts)}`,
      `Transcript:\n${transcript}`,
      noteContext ? `REFERENCE NOTES:\n${noteContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          clarityScore: { type: 'integer' },
          grammarFeedback: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                original: { type: 'string' },
                suggestion: { type: 'string' },
                reason: { type: 'string' },
              },
              required: ['original', 'suggestion', 'reason'],
            },
          },
          accuracyFeedback: { type: 'string' },
          overallTips: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['clarityScore', 'grammarFeedback', 'accuracyFeedback', 'overallTips'],
      },
    },
    store: false,
  });

  const parsed = parseJsonSafe<{
    clarityScore: number;
    grammarFeedback: GrammarFix[];
    accuracyFeedback: string;
    overallTips: string[];
  }>(interaction.output_text, 'Could not analyze your speaking clip right now. Please try again.');

  return {
    wordsPerMinute,
    fillerWordCounts,
    clarityScore: Math.max(0, Math.min(100, Math.round(parsed.clarityScore || 0))),
    grammarFeedback: (parsed.grammarFeedback ?? []).slice(0, 6),
    accuracyFeedback: parsed.accuracyFeedback,
    overallTips: (parsed.overallTips ?? []).slice(0, 5),
  };
}

export async function answerEasyStudentQuestion(
  question: string,
  studentContext: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
): Promise<string> {
  assertApiKey();

  const convo = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Helper'}: ${m.content}`)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'You are NoteScholar Helper, a warm, encouraging study mentor for students.',
      'Explain everything in a VERY EASY, simple, beginner-friendly way using short sentences and clear bullet points when helpful.',
      'You can answer questions about the student’s profile, class timetable, study timetable, study time, social media / mobile usage wasting time, weak quiz topics, saved document categories (counts/titles only), parent reminders, and general study tips or concept doubts.',
      'Always be accurate to the provided STUDENT CONTEXT when answering personal questions (timetable, scores, social media minutes, weak topics, reminders, saved docs). If a personal record is missing or empty, kindly tell the student how to add it in the app.',
      'Never ask for or repeat sensitive ID numbers like Aadhaar numbers.',
      'Keep answers concise (usually 3-8 short lines) so they sound natural when read aloud.',
    ].join('\n'),
    input: [
      `STUDENT CONTEXT:\n${studentContext}`,
      convo ? `RECENT CONVERSATION:\n${convo}` : '',
      `STUDENT QUESTION:\n${question}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Could not generate an answer right now. Please try again.');
  }
  return text;
}

export interface RecommendedVideoItem {
  id: string;
  title: string;
  channel: string;
  reason: string;
  url: string;
  youtubeId: string | null;
  searchQuery: string;
  topic: string;
  isDirectVideo: boolean;
}

function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace('/', '').trim();
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v')?.trim() || '';
        return /^[A-Za-z0-9_-]{11}$/.test(v) ? v : null;
      }
      const match = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
      if (match) return match[1];
    }
  } catch {
    return null;
  }
  return null;
}

function isSafeYouTubeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be')
    );
  } catch {
    return false;
  }
}

export async function recommendYoutubeVideos(params: {
  topic: string;
  level: 'beginner' | 'exam_prep' | 'deep_dive';
  language: string;
  studentContext: string;
}): Promise<{ videos: RecommendedVideoItem[]; summary: string }> {
  assertApiKey();

  const levelDesc =
    params.level === 'beginner'
      ? 'easy, visual, beginner-friendly explanations'
      : params.level === 'exam_prep'
        ? 'fast revision, solved examples, and exam-focused tutorials'
        : 'in-depth conceptual and practical lectures';

  const langRule =
    params.language && params.language.toLowerCase() !== 'any'
      ? `Prefer videos taught in ${params.language}.`
      : 'English or bilingual educational videos are great.';

  const interaction = await ai.interactions.create({
    model: TEXT_MODEL,
    system_instruction: [
      'You help students find genuinely helpful educational YouTube videos for a specific study topic.',
      'Use Google Search to find real, popular, trustworthy educational YouTube videos (prefer channels like Khan Academy, CrashCourse, MIT OpenCourseWare, 3Blue1Brown, freeCodeCamp, Gate Smashers, Neso Academy, Physics Wallah, Organic Chemistry Tutor, or strong university/educator channels matching the language).',
      'Return a short 1-sentence study tip on the first line prefixed with "TIP: ".',
      'Then list 4 to 6 recommended YouTube videos, one per line, using this exact pipe-separated format:',
      'VIDEO: <Title> | <Channel Name> | <1 short sentence on why it helps> | <best YouTube search query> | <exact https://www.youtube.com/watch?v=... URL if verified from search, else NONE>',
      'Never invent fake video IDs or URLs. If unsure of the exact watch URL, write NONE.',
    ].join('\n'),
    input: [
      `Topic: ${params.topic}`,
      `Study level: ${levelDesc}`,
      langRule,
      params.studentContext ? `Student background: ${params.studentContext}` : '',
      'Search YouTube for the best real educational videos on this topic and list them in the exact format.',
    ]
      .filter(Boolean)
      .join('\n'),
    tools: [{ type: 'google_search' }],
    store: false,
  });

  // Collect real grounded YouTube citations returned by Google Search
  const groundedYouTubeLinks: Array<{ url: string; title: string; youtubeId: string | null }> = [];
  const seenUrls = new Set<string>();
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && isSafeYouTubeUrl(ann.url)) {
              const ytId = extractYouTubeId(ann.url);
              const canonical = ytId ? `https://www.youtube.com/watch?v=${ytId}` : ann.url;
              if (!seenUrls.has(canonical)) {
                seenUrls.add(canonical);
                groundedYouTubeLinks.push({
                  url: canonical,
                  title: (ann.title || '').replace(/\s*-\s*YouTube\s*$/i, '').trim(),
                  youtubeId: ytId,
                });
              }
            }
          }
        }
      }
    }
  }

  const rawText = interaction.output_text ?? '';
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let summary = '';
  const videos: RecommendedVideoItem[] = [];
  const usedGroundedUrls = new Set<string>();

  for (const line of lines) {
    if (/^TIP:/i.test(line) && !summary) {
      summary = line.replace(/^TIP:\s*/i, '').trim();
      continue;
    }
    if (!/^VIDEO:/i.test(line)) continue;
    const payload = line.replace(/^VIDEO:\s*/i, '').trim();
    const parts = payload.split('|').map((p) => p.trim());
    const title = parts[0] || '';
    const channel = parts[1] || 'YouTube Educator';
    const reason = parts[2] || `Covers ${params.topic} clearly.`;
    const searchQuery = parts[3] || `${title} ${channel} ${params.topic}`.trim();
    const rawUrl = parts[4] || '';

    if (!title) continue;

    let finalUrl = '';
    let youtubeId: string | null = null;
    let isDirectVideo = false;

    // 1. Trust URL only if it appears in verified Google Search citations
    if (rawUrl && rawUrl.toUpperCase() !== 'NONE' && isSafeYouTubeUrl(rawUrl)) {
      const candidateId = extractYouTubeId(rawUrl);
      const candidateCanonical = candidateId
        ? `https://www.youtube.com/watch?v=${candidateId}`
        : rawUrl;
      if (seenUrls.has(candidateCanonical)) {
        finalUrl = candidateCanonical;
        youtubeId = candidateId;
        isDirectVideo = Boolean(candidateId);
        usedGroundedUrls.add(candidateCanonical);
      }
    }

    // 2. Otherwise try fuzzy-matching a grounded YouTube citation by title words
    if (!finalUrl) {
      const titleWords = title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const match = groundedYouTubeLinks.find((g) => {
        if (usedGroundedUrls.has(g.url) || !g.title) return false;
        const gLower = g.title.toLowerCase();
        const overlap = titleWords.filter((w) => gLower.includes(w)).length;
        return overlap >= 2;
      });
      if (match) {
        finalUrl = match.url;
        youtubeId = match.youtubeId;
        isDirectVideo = Boolean(match.youtubeId);
        usedGroundedUrls.add(match.url);
      }
    }

    // 3. Safe clickable YouTube search link if no exact video citation was verified
    if (!finalUrl) {
      finalUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;
    }

    videos.push({
      id: `${Date.now()}-${videos.length}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      channel,
      reason,
      url: finalUrl,
      youtubeId,
      searchQuery,
      topic: params.topic,
      isDirectVideo,
    });
  }

  // Append any extra grounded YouTube videos returned by Search that weren't matched yet
  for (const g of groundedYouTubeLinks) {
    if (videos.length >= 6) break;
    if (usedGroundedUrls.has(g.url) || !g.youtubeId || !g.title) continue;
    videos.push({
      id: `${Date.now()}-g-${videos.length}-${Math.random().toString(36).slice(2, 7)}`,
      title: g.title,
      channel: 'YouTube',
      reason: `Matched from live YouTube search for "${params.topic}".`,
      url: g.url,
      youtubeId: g.youtubeId,
      searchQuery: `${g.title} ${params.topic}`,
      topic: params.topic,
      isDirectVideo: true,
    });
  }

  // Guarantee at least helpful search-based picks if parsing returned nothing
  if (videos.length === 0) {
    const cleanTopic = params.topic.trim();
    videos.push({
      id: `${Date.now()}-fallback-1`,
      title: `${cleanTopic} — Beginner Explanation`,
      channel: 'YouTube Search',
      reason: `Find top-rated ${params.level.replace('_', ' ')} lessons on ${cleanTopic}.`,
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${cleanTopic} ${params.language !== 'Any' ? params.language : ''} tutorial explained simply`.trim())}`,
      youtubeId: null,
      searchQuery: `${cleanTopic} tutorial`,
      topic: cleanTopic,
      isDirectVideo: false,
    });
  }

  return {
    summary:
      summary ||
      `Focus on one short video about ${params.topic}, pause to take 3 bullet notes, then test yourself with a quiz.`,
    videos: videos.slice(0, 6),
  };
}

