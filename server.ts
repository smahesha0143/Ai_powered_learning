import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  appUsageLogs,
  chatMessages,
  flashcards,
  groupMembers,
  groupMessages,
  groupSharedNotes,
  notePages,
  notes,
  parentLinks,
  parentReminders,
  quizAttempts,
  quizQuestions,
  quizzes,
  speakingSessions,
  studentDocuments,
  studyGroups,
  studySessions,
  summaries,
  syncLogs,
  timetableEntries,
  users,
  type GradedAnswer,
  type TopicResult,
} from './src/db/schema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { getOrCreateUser, updateUserProfile } from './src/db/users.ts';
import {
  extractPdfPages,
  MAX_PDF_BYTES,
  splitTypedTextIntoPages,
  UploadValidationError,
  validatePdfBuffer,
} from './src/server/pdf.ts';
import {
  analyzeSpeakingExplanation,
  answerEasyStudentQuestion,
  chatWithNotePages,
  generateFlashcardsFromPages,
  generateQuizFromPages,
  generateSummaryFromPages,
  gradeShortAnswer,
  recommendYoutubeVideos,
  transcribeAudioClip,
} from './src/server/gemini.ts';
import { computeNextSm2, type ReviewRating } from './src/server/sm2.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '5mb' }));

// Strict memory upload limit for PDFs (10 MB)
const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES, files: 1 },
});

// Strict memory upload limit for speaking audio clips (15 MB)
const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
});

// Strict memory upload limit for private student documents (5 MB)
const MAX_DOC_BYTES = 5 * 1024 * 1024;
const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOC_BYTES, files: 1 },
});

function detectSafeDocMime(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | null {
  if (buffer.length >= 4 && buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return 'application/pdf';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function generateParentCode(): string {
  return `PAR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

// Helper: parse positive integer route params safely
function parseId(raw: string | string[] | undefined): number | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

// Helper: check if user owns the note OR belongs to a group where the note is shared
async function getAccessibleNote(noteId: number, userId: number) {
  const rows = await db.select().from(notes).where(eq(notes.id, noteId));
  const note = rows[0];
  if (!note) return null;
  if (note.userId === userId) {
    return { note, isOwner: true };
  }

  // Check shared group access
  const sharedRows = await db
    .select({ id: groupSharedNotes.id })
    .from(groupSharedNotes)
    .innerJoin(groupMembers, eq(groupSharedNotes.groupId, groupMembers.groupId))
    .where(and(eq(groupSharedNotes.noteId, noteId), eq(groupMembers.userId, userId)))
    .limit(1);

  if (sharedRows.length > 0) {
    return { note, isOwner: false };
  }
  return null;
}

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return `NS-${code}`;
}

function sendError(res: Response, status: number, message: string) {
  res.status(status).json({ error: message });
}

// Friendly Gemini error translation
function handleRouteError(res: Response, err: unknown, fallback: string) {
  if (err instanceof UploadValidationError) {
    sendError(res, err.status, err.message);
    return;
  }
  if (err instanceof z.ZodError) {
    sendError(res, 400, err.issues[0]?.message || 'Please check your input and try again.');
    return;
  }
  console.error(fallback, err);
  const msg = err instanceof Error ? err.message : fallback;
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    sendError(
      res,
      403,
      'AI request was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    );
    return;
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    sendError(res, 429, 'AI rate limit reached. Please wait a moment and try again.');
    return;
  }
  sendError(res, 500, msg.startsWith('Database') ? 'A database error occurred. Please try again.' : msg || fallback);
}

// --- HEALTH CHECK ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// --- AUTH / ACCOUNT & STUDENT PROFILE ---
app.get('/api/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.appUser });
});

const profileSchema = z.object({
  fullName: z.string().trim().min(1, 'Please enter your name.').max(100),
  age: z
    .union([z.number().int().min(5).max(120), z.null()])
    .optional()
    .default(null),
  course: z.string().trim().max(120).optional().default(''),
  studyYear: z.string().trim().max(60).optional().default(''),
  interestedField: z.string().trim().max(120).optional().default(''),
  favoriteSubject: z.string().trim().max(120).optional().default(''),
});

app.get('/api/profile', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.appUser });
});

app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = profileSchema.parse(req.body ?? {});
    const updated = await updateUserProfile(req.appUser!.id, {
      fullName: parsed.fullName,
      age: parsed.age ?? null,
      course: parsed.course,
      studyYear: parsed.studyYear,
      interestedField: parsed.interestedField,
      favoriteSubject: parsed.favoriteSubject,
    });
    if (!updated) {
      sendError(res, 404, 'Account not found.');
      return;
    }
    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        fullName: updated.fullName,
        age: updated.age ?? null,
        course: updated.course ?? '',
        studyYear: updated.studyYear ?? '',
        interestedField: updated.interestedField ?? '',
        favoriteSubject: updated.favoriteSubject ?? '',
        profileCompleted: Boolean(updated.profileCompleted),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save student profile.');
  }
});

// --- NOTES LIST & UPLOAD ---
app.get('/api/notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const myNotes = await db
      .select({
        id: notes.id,
        title: notes.title,
        subject: notes.subject,
        sourceType: notes.sourceType,
        originalFilename: notes.originalFilename,
        pageCount: notes.pageCount,
        createdAt: notes.createdAt,
      })
      .from(notes)
      .where(eq(notes.userId, userId))
      .orderBy(desc(notes.createdAt));

    if (myNotes.length === 0) {
      res.json({ notes: [] });
      return;
    }

    const noteIds = myNotes.map((n) => n.id);
    const [summaryRows, quizRows, cardRows] = await Promise.all([
      db
        .select({ noteId: summaries.noteId })
        .from(summaries)
        .where(inArray(summaries.noteId, noteIds)),
      db
        .select({ noteId: quizzes.noteId })
        .from(quizzes)
        .where(and(inArray(quizzes.noteId, noteIds), eq(quizzes.userId, userId))),
      db
        .select({
          noteId: flashcards.noteId,
          nextReviewAt: flashcards.nextReviewAt,
        })
        .from(flashcards)
        .where(and(inArray(flashcards.noteId, noteIds), eq(flashcards.userId, userId))),
    ]);

    const summarySet = new Set(summaryRows.map((s) => s.noteId));
    const quizCounts = new Map<number, number>();
    for (const q of quizRows) {
      quizCounts.set(q.noteId, (quizCounts.get(q.noteId) ?? 0) + 1);
    }
    const cardCounts = new Map<number, number>();
    const dueCounts = new Map<number, number>();
    const now = new Date();
    for (const c of cardRows) {
      cardCounts.set(c.noteId, (cardCounts.get(c.noteId) ?? 0) + 1);
      if (new Date(c.nextReviewAt) <= now) {
        dueCounts.set(c.noteId, (dueCounts.get(c.noteId) ?? 0) + 1);
      }
    }

    res.json({
      notes: myNotes.map((n) => ({
        ...n,
        sourceType: n.sourceType as 'pdf' | 'text',
        createdAt: n.createdAt.toISOString(),
        hasSummary: summarySet.has(n.id),
        quizCount: quizCounts.get(n.id) ?? 0,
        flashcardCount: cardCounts.get(n.id) ?? 0,
        dueFlashcards: dueCounts.get(n.id) ?? 0,
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load your notes.');
  }
});

const textNoteSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters.').max(140),
  subject: z.string().trim().min(1).max(60).optional().default('General'),
  content: z.string().trim().min(30, 'Please enter at least 30 characters of notes.'),
});

app.post('/api/notes/create-text', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = textNoteSchema.parse(req.body);
    const pages = splitTypedTextIntoPages(parsed.content);
    const rawText = pages.map((p) => p.content).join('\n\n');

    const inserted = await db
      .insert(notes)
      .values({
        userId,
        title: parsed.title,
        subject: parsed.subject,
        sourceType: 'text',
        originalFilename: null,
        pageCount: pages.length,
        rawText,
      })
      .returning();

    const createdNote = inserted[0];
    await db.insert(notePages).values(
      pages.map((p) => ({
        noteId: createdNote.id,
        pageNumber: p.pageNumber,
        content: p.content,
      })),
    );

    res.status(201).json({
      note: {
        id: createdNote.id,
        title: createdNote.title,
        subject: createdNote.subject,
        sourceType: 'text',
        originalFilename: null,
        pageCount: createdNote.pageCount,
        createdAt: createdNote.createdAt.toISOString(),
        hasSummary: false,
        quizCount: 0,
        flashcardCount: 0,
        dueFlashcards: 0,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save your typed notes.');
  }
});

app.post('/api/notes/upload-pdf', requireAuth, (req: AuthRequest, res: Response) => {
  pdfUpload.single('file')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
        sendError(res, 413, 'PDF file is too large. Maximum allowed size is 10 MB.');
        return;
      }
      sendError(res, 400, 'Could not process the uploaded file.');
      return;
    }

    try {
      const userId = req.appUser!.id;
      const file = req.file;
      if (!file) {
        throw new UploadValidationError('Please choose a PDF file to upload.');
      }

      validatePdfBuffer(file.buffer, file.originalname, file.mimetype);
      const rawTitle = String(req.body?.title ?? '').trim();
      const rawSubject = String(req.body?.subject ?? 'General').trim() || 'General';
      const fallbackTitle = file.originalname.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
      const title = (rawTitle || fallbackTitle || 'Untitled PDF Note').slice(0, 140);
      const subject = rawSubject.slice(0, 60);

      const pages = await extractPdfPages(file.buffer);
      const rawText = pages.map((p) => p.content).join('\n\n');

      const inserted = await db
        .insert(notes)
        .values({
          userId,
          title,
          subject,
          sourceType: 'pdf',
          originalFilename: file.originalname.slice(0, 200),
          pageCount: pages.length,
          rawText,
        })
        .returning();

      const createdNote = inserted[0];
      await db.insert(notePages).values(
        pages.map((p) => ({
          noteId: createdNote.id,
          pageNumber: p.pageNumber,
          content: p.content,
        })),
      );

      res.status(201).json({
        note: {
          id: createdNote.id,
          title: createdNote.title,
          subject: createdNote.subject,
          sourceType: 'pdf',
          originalFilename: createdNote.originalFilename,
          pageCount: createdNote.pageCount,
          createdAt: createdNote.createdAt.toISOString(),
          hasSummary: false,
          quizCount: 0,
          flashcardCount: 0,
          dueFlashcards: 0,
        },
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to upload PDF note.');
    }
  });
});

app.get('/api/notes/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    const userId = req.appUser!.id;
    const access = await getAccessibleNote(noteId, userId);
    if (!access) {
      sendError(res, 404, 'Note not found or you do not have access.');
      return;
    }

    const [pagesRows, summaryRows, quizRows, cardRows, chatRows] = await Promise.all([
      db
        .select()
        .from(notePages)
        .where(eq(notePages.noteId, noteId))
        .orderBy(notePages.pageNumber),
      db.select().from(summaries).where(eq(summaries.noteId, noteId)).limit(1),
      db
        .select()
        .from(quizzes)
        .where(and(eq(quizzes.noteId, noteId), eq(quizzes.userId, userId)))
        .orderBy(desc(quizzes.createdAt)),
      db
        .select()
        .from(flashcards)
        .where(and(eq(flashcards.noteId, noteId), eq(flashcards.userId, userId)))
        .orderBy(flashcards.nextReviewAt),
      db
        .select()
        .from(chatMessages)
        .where(and(eq(chatMessages.noteId, noteId), eq(chatMessages.userId, userId)))
        .orderBy(chatMessages.createdAt),
    ]);

    const quizIds = quizRows.map((q) => q.id);
    const attemptRows =
      quizIds.length > 0
        ? await db
            .select()
            .from(quizAttempts)
            .where(and(inArray(quizAttempts.quizId, quizIds), eq(quizAttempts.userId, userId)))
        : [];

    const quizStats = new Map<number, { count: number; best: number | null }>();
    for (const a of attemptRows) {
      const pct = a.total > 0 ? Math.round((a.score / a.total) * 100) : 0;
      const prev = quizStats.get(a.quizId) ?? { count: 0, best: null };
      quizStats.set(a.quizId, {
        count: prev.count + 1,
        best: prev.best === null ? pct : Math.max(prev.best, pct),
      });
    }

    res.json({
      note: {
        ...access.note,
        sourceType: access.note.sourceType as 'pdf' | 'text',
        createdAt: access.note.createdAt.toISOString(),
        isOwner: access.isOwner,
        pages: pagesRows,
        summary: summaryRows[0]
          ? {
              ...summaryRows[0],
              createdAt: summaryRows[0].createdAt.toISOString(),
            }
          : null,
        quizzes: quizRows.map((q) => ({
          id: q.id,
          noteId: q.noteId,
          title: q.title,
          questionCount: q.questionCount,
          createdAt: q.createdAt.toISOString(),
          bestScore: quizStats.get(q.id)?.best ?? null,
          attemptCount: quizStats.get(q.id)?.count ?? 0,
        })),
        flashcards: cardRows.map((c) => ({
          ...c,
          nextReviewAt: c.nextReviewAt.toISOString(),
        })),
        chatMessages: chatRows.map((m) => ({
          ...m,
          createdAt: m.createdAt.toISOString(),
        })),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load note details.');
  }
});

app.delete('/api/notes/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    const userId = req.appUser!.id;
    const deleted = await db
      .delete(notes)
      .where(and(eq(notes.id, noteId), eq(notes.userId, userId)))
      .returning({ id: notes.id });
    if (deleted.length === 0) {
      sendError(res, 404, 'Note not found or only the uploader can delete it.');
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete note.');
  }
});

// --- SUMMARY (NOTES-ONLY) ---
app.post('/api/notes/:id/summary', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    const access = await getAccessibleNote(noteId, req.appUser!.id);
    if (!access) {
      sendError(res, 404, 'Note not found.');
      return;
    }
    const pagesRows = await db
      .select({ pageNumber: notePages.pageNumber, content: notePages.content })
      .from(notePages)
      .where(eq(notePages.noteId, noteId))
      .orderBy(notePages.pageNumber);

    const generated = await generateSummaryFromPages(access.note.title, pagesRows);
    const saved = await db
      .insert(summaries)
      .values({
        noteId,
        overview: generated.overview,
        keyPoints: generated.keyPoints,
        importantTerms: generated.importantTerms,
      })
      .onConflictDoUpdate({
        target: summaries.noteId,
        set: {
          overview: generated.overview,
          keyPoints: generated.keyPoints,
          importantTerms: generated.importantTerms,
          createdAt: new Date(),
        },
      })
      .returning();

    res.json({
      summary: {
        ...saved[0],
        createdAt: saved[0].createdAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to generate summary.');
  }
});

// --- QUIZZES (MCQ + SHORT ANSWER) ---
const generateQuizSchema = z.object({
  mcqCount: z.number().int().min(0).max(10).default(4),
  shortCount: z.number().int().min(0).max(5).default(2),
});

app.post('/api/notes/:id/quizzes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    const userId = req.appUser!.id;
    const access = await getAccessibleNote(noteId, userId);
    if (!access) {
      sendError(res, 404, 'Note not found.');
      return;
    }
    const parsed = generateQuizSchema.parse(req.body ?? {});
    if (parsed.mcqCount + parsed.shortCount < 1) {
      sendError(res, 400, 'Please request at least 1 question.');
      return;
    }

    const pagesRows = await db
      .select({ pageNumber: notePages.pageNumber, content: notePages.content })
      .from(notePages)
      .where(eq(notePages.noteId, noteId))
      .orderBy(notePages.pageNumber);

    const questions = await generateQuizFromPages(
      access.note.title,
      pagesRows,
      parsed.mcqCount,
      parsed.shortCount,
    );

    if (questions.length === 0) {
      sendError(res, 500, 'No quiz questions could be generated from these notes.');
      return;
    }

    const insertedQuiz = await db
      .insert(quizzes)
      .values({
        noteId,
        userId,
        title: `${access.note.title} — Practice Quiz`,
        questionCount: questions.length,
      })
      .returning();

    const quiz = insertedQuiz[0];
    const insertedQuestions = await db
      .insert(quizQuestions)
      .values(
        questions.map((q) => ({
          quizId: quiz.id,
          questionType: q.questionType,
          topic: q.topic,
          prompt: q.prompt,
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          sourcePage: q.sourcePage,
        })),
      )
      .returning();

    res.status(201).json({
      quiz: {
        id: quiz.id,
        noteId: quiz.noteId,
        title: quiz.title,
        questionCount: quiz.questionCount,
        createdAt: quiz.createdAt.toISOString(),
        bestScore: null,
        attemptCount: 0,
      },
      questions: insertedQuestions.map((q) => ({
        id: q.id,
        quizId: q.quizId,
        questionType: q.questionType as 'mcq' | 'short',
        topic: q.topic,
        prompt: q.prompt,
        options: q.options,
        sourcePage: q.sourcePage,
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to generate quiz.');
  }
});

app.get('/api/quizzes/:quizId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const quizId = parseId(req.params.quizId);
    if (!quizId) {
      sendError(res, 400, 'Invalid quiz ID.');
      return;
    }
    const userId = req.appUser!.id;
    const quizRows = await db
      .select()
      .from(quizzes)
      .where(and(eq(quizzes.id, quizId), eq(quizzes.userId, userId)))
      .limit(1);
    if (quizRows.length === 0) {
      sendError(res, 404, 'Quiz not found.');
      return;
    }

    const qRows = await db
      .select({
        id: quizQuestions.id,
        quizId: quizQuestions.quizId,
        questionType: quizQuestions.questionType,
        topic: quizQuestions.topic,
        prompt: quizQuestions.prompt,
        options: quizQuestions.options,
        sourcePage: quizQuestions.sourcePage,
      })
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, quizId))
      .orderBy(quizQuestions.id);

    res.json({
      quiz: {
        ...quizRows[0],
        createdAt: quizRows[0].createdAt.toISOString(),
      },
      questions: qRows,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load quiz.');
  }
});

const submitQuizSchema = z.object({
  answers: z.record(z.string(), z.string()),
  durationSeconds: z.number().int().min(0).max(14400).default(0),
});

app.post('/api/quizzes/:quizId/submit', requireAuth, async (req: AuthRequest, res) => {
  try {
    const quizId = parseId(req.params.quizId);
    if (!quizId) {
      sendError(res, 400, 'Invalid quiz ID.');
      return;
    }
    const userId = req.appUser!.id;
    const quizRows = await db
      .select()
      .from(quizzes)
      .where(and(eq(quizzes.id, quizId), eq(quizzes.userId, userId)))
      .limit(1);
    if (quizRows.length === 0) {
      sendError(res, 404, 'Quiz not found.');
      return;
    }
    const quiz = quizRows[0];
    const parsed = submitQuizSchema.parse(req.body);

    const [qRows, pagesRows] = await Promise.all([
      db
        .select()
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, quizId))
        .orderBy(quizQuestions.id),
      db
        .select({ pageNumber: notePages.pageNumber, content: notePages.content })
        .from(notePages)
        .where(eq(notePages.noteId, quiz.noteId))
        .orderBy(notePages.pageNumber),
    ]);

    let totalScore = 0;
    const topicMap = new Map<string, TopicResult>();
    const gradedAnswers: GradedAnswer[] = [];

    for (const q of qRows) {
      const userAnswer = String(parsed.answers[String(q.id)] ?? '').trim();
      let isCorrect = false;
      let earned = 0;
      let feedback = q.explanation;

      if (q.questionType === 'mcq') {
        isCorrect = userAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
        earned = isCorrect ? 1 : 0;
        feedback = isCorrect
          ? `Correct! ${q.explanation}`
          : `Expected "${q.correctAnswer}". ${q.explanation}`;
      } else {
        if (!userAnswer) {
          earned = 0;
          isCorrect = false;
          feedback = `No answer entered. Model answer: ${q.correctAnswer}`;
        } else {
          const graded = await gradeShortAnswer(q.prompt, q.correctAnswer, userAnswer, pagesRows);
          earned = graded.score;
          isCorrect = graded.isCorrect;
          feedback = `${graded.feedback} ${q.explanation}`;
        }
      }

      totalScore += earned;
      gradedAnswers.push({
        questionId: q.id,
        userAnswer,
        isCorrect,
        feedback,
      });

      const existingTopic = topicMap.get(q.topic) ?? { topic: q.topic, correct: 0, total: 0 };
      existingTopic.correct += earned;
      existingTopic.total += 1;
      topicMap.set(q.topic, existingTopic);
    }

    const topicResults = Array.from(topicMap.values());
    const insertedAttempt = await db
      .insert(quizAttempts)
      .values({
        quizId,
        userId,
        score: Number(totalScore.toFixed(2)),
        total: qRows.length,
        topicResults,
        answers: gradedAnswers,
        durationSeconds: parsed.durationSeconds,
      })
      .returning();

    if (parsed.durationSeconds >= 5) {
      await db.insert(studySessions).values({
        userId,
        noteId: quiz.noteId,
        topic: quiz.title,
        durationSeconds: parsed.durationSeconds,
      });
    }

    const attempt = insertedAttempt[0];
    res.json({
      result: {
        id: attempt.id,
        quizId: attempt.quizId,
        score: attempt.score,
        total: attempt.total,
        percent: qRows.length > 0 ? Math.round((attempt.score / qRows.length) * 100) : 0,
        topicResults,
        answers: gradedAnswers,
        durationSeconds: attempt.durationSeconds,
        completedAt: attempt.completedAt.toISOString(),
        questions: qRows,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to grade quiz submission.');
  }
});

// --- STUDY SESSIONS ---
const studySessionSchema = z.object({
  noteId: z.number().int().positive().nullable().optional(),
  topic: z.string().trim().min(1).max(120).default('General Study'),
  durationSeconds: z.number().int().min(10).max(14400),
});

app.post('/api/study-sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = studySessionSchema.parse(req.body);
    await db.insert(studySessions).values({
      userId,
      noteId: parsed.noteId ?? null,
      topic: parsed.topic,
      durationSeconds: parsed.durationSeconds,
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save study session.');
  }
});

// --- DASHBOARD ---
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;

    const [noteCountRes, attemptsRows, sessionsRows, cardRows, usageRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(notes)
        .where(eq(notes.userId, userId)),
      db
        .select({
          id: quizAttempts.id,
          quizId: quizAttempts.quizId,
          score: quizAttempts.score,
          total: quizAttempts.total,
          topicResults: quizAttempts.topicResults,
          completedAt: quizAttempts.completedAt,
          quizTitle: quizzes.title,
          noteId: quizzes.noteId,
          noteTitle: notes.title,
        })
        .from(quizAttempts)
        .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
        .innerJoin(notes, eq(quizzes.noteId, notes.id))
        .where(eq(quizAttempts.userId, userId))
        .orderBy(desc(quizAttempts.completedAt)),
      db
        .select()
        .from(studySessions)
        .where(eq(studySessions.userId, userId))
        .orderBy(desc(studySessions.startedAt)),
      db
        .select({ nextReviewAt: flashcards.nextReviewAt })
        .from(flashcards)
        .where(eq(flashcards.userId, userId)),
      db
        .select()
        .from(appUsageLogs)
        .where(eq(appUsageLogs.userId, userId))
        .orderBy(desc(appUsageLogs.usageDate)),
    ]);

    const totalNotes = noteCountRes[0]?.count ?? 0;
    const totalQuizzesTaken = attemptsRows.length;

    let pctSum = 0;
    const topicAgg = new Map<string, { correct: number; total: number }>();
    for (const a of attemptsRows) {
      pctSum += a.total > 0 ? (a.score / a.total) * 100 : 0;
      for (const tr of a.topicResults ?? []) {
        const prev = topicAgg.get(tr.topic) ?? { correct: 0, total: 0 };
        prev.correct += tr.correct;
        prev.total += tr.total;
        topicAgg.set(tr.topic, prev);
      }
    }

    const averageScorePercent =
      totalQuizzesTaken > 0 ? Math.round(pctSum / totalQuizzesTaken) : 0;

    const weakTopics = Array.from(topicAgg.entries())
      .map(([topic, vals]) => ({
        topic,
        correct: Number(vals.correct.toFixed(1)),
        total: vals.total,
        accuracy: vals.total > 0 ? Math.round((vals.correct / vals.total) * 100) : 0,
      }))
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 6);

    const totalStudySeconds = sessionsRows.reduce((acc, s) => acc + s.durationSeconds, 0);
    const totalStudyMinutes = Math.round(totalStudySeconds / 60);

    const now = new Date();
    const dueFlashcards = cardRows.filter((c) => new Date(c.nextReviewAt) <= now).length;

    // Daily study time & distraction comparison (last 7 days)
    const dailyStudySecMap = new Map<string, number>();
    const dailyDistractionMap = new Map<string, number>();
    const dailyStudy: Array<{ date: string; label: string; minutes: number }> = [];
    const dailyDates: Array<{ date: string; label: string }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      dailyStudySecMap.set(iso, 0);
      dailyDistractionMap.set(iso, 0);
      dailyStudy.push({ date: iso, label, minutes: 0 });
      dailyDates.push({ date: iso, label });
    }
    for (const s of sessionsRows) {
      const iso = new Date(s.startedAt).toISOString().slice(0, 10);
      if (dailyStudySecMap.has(iso)) {
        dailyStudySecMap.set(iso, (dailyStudySecMap.get(iso) ?? 0) + s.durationSeconds);
      }
    }
    for (const day of dailyStudy) {
      day.minutes = Math.round((dailyStudySecMap.get(day.date) ?? 0) / 60);
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    let todayDistractionMinutes = 0;
    let weekDistractionMinutes = 0;
    const appAgg = new Map<string, { appName: string; category: string; minutes: number }>();

    for (const u of usageRows) {
      if (u.usageDate === todayIso) {
        todayDistractionMinutes += u.minutes;
      }
      if (dailyDistractionMap.has(u.usageDate)) {
        dailyDistractionMap.set(
          u.usageDate,
          (dailyDistractionMap.get(u.usageDate) ?? 0) + u.minutes,
        );
        weekDistractionMinutes += u.minutes;
        const key = u.appName.toLowerCase();
        const prev = appAgg.get(key) ?? { appName: u.appName, category: u.category, minutes: 0 };
        prev.minutes += u.minutes;
        appAgg.set(key, prev);
      }
    }

    const weekStudyMinutes = dailyStudy.reduce((sum, d) => sum + d.minutes, 0);
    const dailyComparison = dailyDates.map((d) => ({
      date: d.date,
      label: d.label,
      studyMinutes: Math.round((dailyStudySecMap.get(d.date) ?? 0) / 60),
      distractionMinutes: dailyDistractionMap.get(d.date) ?? 0,
    }));
    const byApp = Array.from(appAgg.values())
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, 8);

    // Score trend (chronological last 8 attempts)
    const scoreTrend = attemptsRows
      .slice(0, 8)
      .reverse()
      .map((a, idx) => ({
        label: `Q${idx + 1}`,
        percent: a.total > 0 ? Math.round((a.score / a.total) * 100) : 0,
      }));

    res.json({
      dashboard: {
        totalNotes,
        totalQuizzesTaken,
        averageScorePercent,
        totalStudyMinutes,
        dueFlashcards,
        weakTopics,
        recentAttempts: attemptsRows.slice(0, 6).map((a) => ({
          id: a.id,
          quizId: a.quizId,
          quizTitle: a.quizTitle,
          noteId: a.noteId,
          noteTitle: a.noteTitle,
          score: a.score,
          total: a.total,
          percent: a.total > 0 ? Math.round((a.score / a.total) * 100) : 0,
          completedAt: a.completedAt.toISOString(),
        })),
        dailyStudy,
        scoreTrend,
        usageSummary: {
          todayDistractionMinutes,
          weekDistractionMinutes,
          weekStudyMinutes,
          byApp,
          dailyComparison,
        },
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load dashboard.');
  }
});

// --- PHASE 2: CHAT WITH NOTES (CITING PAGE NUMBERS) ---
const chatSchema = z.object({
  message: z.string().trim().min(2, 'Please type a question.').max(1000),
});

app.post('/api/notes/:id/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    const userId = req.appUser!.id;
    const access = await getAccessibleNote(noteId, userId);
    if (!access) {
      sendError(res, 404, 'Note not found.');
      return;
    }
    const parsed = chatSchema.parse(req.body);

    const [pagesRows, historyRows] = await Promise.all([
      db
        .select({ pageNumber: notePages.pageNumber, content: notePages.content })
        .from(notePages)
        .where(eq(notePages.noteId, noteId))
        .orderBy(notePages.pageNumber),
      db
        .select({ role: chatMessages.role, content: chatMessages.content })
        .from(chatMessages)
        .where(and(eq(chatMessages.noteId, noteId), eq(chatMessages.userId, userId)))
        .orderBy(chatMessages.createdAt),
    ]);

    const userSaved = await db
      .insert(chatMessages)
      .values({
        noteId,
        userId,
        role: 'user',
        content: parsed.message,
        citedPages: [],
        notFoundInNotes: false,
      })
      .returning();

    const aiReply = await chatWithNotePages(
      access.note.title,
      pagesRows,
      historyRows.map((h) => ({
        role: h.role === 'assistant' ? 'assistant' : 'user',
        content: h.content,
      })),
      parsed.message,
    );

    const assistantSaved = await db
      .insert(chatMessages)
      .values({
        noteId,
        userId,
        role: 'assistant',
        content: aiReply.answer,
        citedPages: aiReply.citedPages,
        notFoundInNotes: aiReply.notFoundInNotes,
      })
      .returning();

    res.json({
      userMessage: {
        ...userSaved[0],
        createdAt: userSaved[0].createdAt.toISOString(),
      },
      assistantMessage: {
        ...assistantSaved[0],
        createdAt: assistantSaved[0].createdAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to reply to your question.');
  }
});

app.delete('/api/notes/:id/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    await db
      .delete(chatMessages)
      .where(and(eq(chatMessages.noteId, noteId), eq(chatMessages.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to clear chat history.');
  }
});

// --- PHASE 2: SPACED-REPETITION FLASHCARDS ---
const genFlashcardsSchema = z.object({
  count: z.number().int().min(3).max(15).default(8),
});

app.post('/api/notes/:id/flashcards/generate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    const userId = req.appUser!.id;
    const access = await getAccessibleNote(noteId, userId);
    if (!access) {
      sendError(res, 404, 'Note not found.');
      return;
    }
    const parsed = genFlashcardsSchema.parse(req.body ?? {});
    const pagesRows = await db
      .select({ pageNumber: notePages.pageNumber, content: notePages.content })
      .from(notePages)
      .where(eq(notePages.noteId, noteId))
      .orderBy(notePages.pageNumber);

    const generated = await generateFlashcardsFromPages(
      access.note.title,
      pagesRows,
      parsed.count,
    );

    if (generated.length === 0) {
      sendError(res, 500, 'No flashcards could be generated from these notes.');
      return;
    }

    const inserted = await db
      .insert(flashcards)
      .values(
        generated.map((c) => ({
          noteId,
          userId,
          front: c.front,
          back: c.back,
          sourcePage: c.sourcePage,
        })),
      )
      .returning();

    res.status(201).json({
      flashcards: inserted.map((c) => ({
        ...c,
        nextReviewAt: c.nextReviewAt.toISOString(),
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to generate flashcards.');
  }
});

const createCardSchema = z.object({
  front: z.string().trim().min(2).max(500),
  back: z.string().trim().min(2).max(1000),
  sourcePage: z.number().int().positive().nullable().optional(),
});

app.post('/api/notes/:id/flashcards', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = parseId(req.params.id);
    if (!noteId) {
      sendError(res, 400, 'Invalid note ID.');
      return;
    }
    const userId = req.appUser!.id;
    const access = await getAccessibleNote(noteId, userId);
    if (!access) {
      sendError(res, 404, 'Note not found.');
      return;
    }
    const parsed = createCardSchema.parse(req.body);
    const inserted = await db
      .insert(flashcards)
      .values({
        noteId,
        userId,
        front: parsed.front,
        back: parsed.back,
        sourcePage: parsed.sourcePage ?? null,
      })
      .returning();

    res.status(201).json({
      flashcard: {
        ...inserted[0],
        nextReviewAt: inserted[0].nextReviewAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create flashcard.');
  }
});

const reviewCardSchema = z.object({
  rating: z.enum(['again', 'hard', 'good', 'easy']),
});

app.post('/api/flashcards/:cardId/review', requireAuth, async (req: AuthRequest, res) => {
  try {
    const cardId = parseId(req.params.cardId);
    if (!cardId) {
      sendError(res, 400, 'Invalid flashcard ID.');
      return;
    }
    const userId = req.appUser!.id;
    const parsed = reviewCardSchema.parse(req.body);

    const existingRows = await db
      .select()
      .from(flashcards)
      .where(and(eq(flashcards.id, cardId), eq(flashcards.userId, userId)))
      .limit(1);
    if (existingRows.length === 0) {
      sendError(res, 404, 'Flashcard not found.');
      return;
    }
    const card = existingRows[0];
    const next = computeNextSm2(
      {
        easeFactor: card.easeFactor,
        intervalDays: card.intervalDays,
        repetitions: card.repetitions,
      },
      parsed.rating as ReviewRating,
    );

    const updated = await db
      .update(flashcards)
      .set({
        easeFactor: next.easeFactor,
        intervalDays: next.intervalDays,
        repetitions: next.repetitions,
        nextReviewAt: next.nextReviewAt,
      })
      .where(eq(flashcards.id, cardId))
      .returning();

    res.json({
      flashcard: {
        ...updated[0],
        nextReviewAt: updated[0].nextReviewAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to record flashcard review.');
  }
});

app.delete('/api/flashcards/:cardId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const cardId = parseId(req.params.cardId);
    if (!cardId) {
      sendError(res, 400, 'Invalid flashcard ID.');
      return;
    }
    const deleted = await db
      .delete(flashcards)
      .where(and(eq(flashcards.id, cardId), eq(flashcards.userId, req.appUser!.id)))
      .returning({ id: flashcards.id });
    if (deleted.length === 0) {
      sendError(res, 404, 'Flashcard not found.');
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete flashcard.');
  }
});

// --- PHASE 2: PRIVATE STUDY GROUPS (MEMBERS ONLY, UPLOADER-ONLY DELETE) ---
app.get('/api/groups', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const rows = await db
      .select({
        id: studyGroups.id,
        name: studyGroups.name,
        description: studyGroups.description,
        inviteCode: studyGroups.inviteCode,
        createdAt: studyGroups.createdAt,
        role: groupMembers.role,
      })
      .from(groupMembers)
      .innerJoin(studyGroups, eq(groupMembers.groupId, studyGroups.id))
      .where(eq(groupMembers.userId, userId))
      .orderBy(desc(studyGroups.createdAt));

    if (rows.length === 0) {
      res.json({ groups: [] });
      return;
    }

    const groupIds = rows.map((g) => g.id);
    const [memberRows, sharedRows] = await Promise.all([
      db
        .select({ groupId: groupMembers.groupId })
        .from(groupMembers)
        .where(inArray(groupMembers.groupId, groupIds)),
      db
        .select({ groupId: groupSharedNotes.groupId })
        .from(groupSharedNotes)
        .where(inArray(groupSharedNotes.groupId, groupIds)),
    ]);

    const memberCounts = new Map<number, number>();
    for (const m of memberRows) {
      memberCounts.set(m.groupId, (memberCounts.get(m.groupId) ?? 0) + 1);
    }
    const sharedCounts = new Map<number, number>();
    for (const s of sharedRows) {
      sharedCounts.set(s.groupId, (sharedCounts.get(s.groupId) ?? 0) + 1);
    }

    res.json({
      groups: rows.map((g) => ({
        ...g,
        memberCount: memberCounts.get(g.id) ?? 1,
        sharedNoteCount: sharedCounts.get(g.id) ?? 0,
        createdAt: g.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load study groups.');
  }
});

const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Group name must be at least 2 characters.').max(80),
  description: z.string().trim().max(240).optional().default(''),
});

app.post('/api/groups', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = createGroupSchema.parse(req.body);
    const inviteCode = generateInviteCode();

    const created = await db
      .insert(studyGroups)
      .values({
        name: parsed.name,
        description: parsed.description,
        inviteCode,
        createdBy: userId,
      })
      .returning();

    const group = created[0];
    await db.insert(groupMembers).values({
      groupId: group.id,
      userId,
      role: 'owner',
    });

    res.status(201).json({
      group: {
        id: group.id,
        name: group.name,
        description: group.description,
        inviteCode: group.inviteCode,
        role: 'owner',
        memberCount: 1,
        sharedNoteCount: 0,
        createdAt: group.createdAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create study group.');
  }
});

const joinGroupSchema = z.object({
  inviteCode: z.string().trim().min(4).max(20),
});

app.post('/api/groups/join', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = joinGroupSchema.parse(req.body);
    const code = parsed.inviteCode.toUpperCase();

    const groupRows = await db
      .select()
      .from(studyGroups)
      .where(eq(studyGroups.inviteCode, code))
      .limit(1);

    if (groupRows.length === 0) {
      sendError(res, 404, 'No study group found with that invite code.');
      return;
    }

    const group = groupRows[0];
    await db
      .insert(groupMembers)
      .values({ groupId: group.id, userId, role: 'member' })
      .onConflictDoNothing();

    res.json({ ok: true, groupId: group.id, name: group.name });
  } catch (err) {
    handleRouteError(res, err, 'Failed to join study group.');
  }
});

app.get('/api/groups/:groupId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parseId(req.params.groupId);
    if (!groupId) {
      sendError(res, 400, 'Invalid group ID.');
      return;
    }
    const userId = req.appUser!.id;

    // Enforce members-only access
    const membership = await db
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
      .limit(1);
    if (membership.length === 0) {
      sendError(res, 403, 'Only members of this study group can view its notes.');
      return;
    }

    const [groupRows, memberRows, sharedRows] = await Promise.all([
      db.select().from(studyGroups).where(eq(studyGroups.id, groupId)).limit(1),
      db
        .select({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          role: groupMembers.role,
          joinedAt: groupMembers.joinedAt,
        })
        .from(groupMembers)
        .innerJoin(users, eq(groupMembers.userId, users.id))
        .where(eq(groupMembers.groupId, groupId))
        .orderBy(groupMembers.joinedAt),
      db
        .select({
          sharedId: groupSharedNotes.id,
          noteId: notes.id,
          title: notes.title,
          subject: notes.subject,
          pageCount: notes.pageCount,
          uploadedBy: groupSharedNotes.uploadedBy,
          uploadedByName: users.fullName,
          sharedAt: groupSharedNotes.sharedAt,
        })
        .from(groupSharedNotes)
        .innerJoin(notes, eq(groupSharedNotes.noteId, notes.id))
        .innerJoin(users, eq(groupSharedNotes.uploadedBy, users.id))
        .where(eq(groupSharedNotes.groupId, groupId))
        .orderBy(desc(groupSharedNotes.sharedAt)),
    ]);

    const group = groupRows[0];
    if (!group) {
      sendError(res, 404, 'Study group not found.');
      return;
    }

    res.json({
      group: {
        id: group.id,
        name: group.name,
        description: group.description,
        inviteCode: group.inviteCode,
        myRole: membership[0].role,
        members: memberRows.map((m) => ({
          ...m,
          joinedAt: m.joinedAt.toISOString(),
        })),
        sharedNotes: sharedRows.map((s) => ({
          sharedId: s.sharedId,
          noteId: s.noteId,
          title: s.title,
          subject: s.subject,
          pageCount: s.pageCount,
          uploadedByName: s.uploadedByName,
          uploadedByMe: s.uploadedBy === userId,
          sharedAt: s.sharedAt.toISOString(),
        })),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load study group.');
  }
});

const shareNoteSchema = z.object({
  noteId: z.number().int().positive(),
});

app.post('/api/groups/:groupId/share', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parseId(req.params.groupId);
    if (!groupId) {
      sendError(res, 400, 'Invalid group ID.');
      return;
    }
    const userId = req.appUser!.id;
    const parsed = shareNoteSchema.parse(req.body);

    const membership = await db
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
      .limit(1);
    if (membership.length === 0) {
      sendError(res, 403, 'You must be a member of this group to share notes.');
      return;
    }

    const ownedNote = await db
      .select({ id: notes.id })
      .from(notes)
      .where(and(eq(notes.id, parsed.noteId), eq(notes.userId, userId)))
      .limit(1);
    if (ownedNote.length === 0) {
      sendError(res, 403, 'You can only share notes that you uploaded.');
      return;
    }

    await db
      .insert(groupSharedNotes)
      .values({
        groupId,
        noteId: parsed.noteId,
        uploadedBy: userId,
      })
      .onConflictDoNothing();

    res.status(201).json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to share note with group.');
  }
});

app.delete('/api/groups/:groupId/notes/:sharedId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parseId(req.params.groupId);
    const sharedId = parseId(req.params.sharedId);
    if (!groupId || !sharedId) {
      sendError(res, 400, 'Invalid group or note ID.');
      return;
    }
    const userId = req.appUser!.id;

    const existing = await db
      .select()
      .from(groupSharedNotes)
      .where(and(eq(groupSharedNotes.id, sharedId), eq(groupSharedNotes.groupId, groupId)))
      .limit(1);

    if (existing.length === 0) {
      sendError(res, 404, 'Shared note not found.');
      return;
    }

    if (existing[0].uploadedBy !== userId) {
      sendError(res, 403, 'Only the person who uploaded this note can remove it from the group.');
      return;
    }

    await db.delete(groupSharedNotes).where(eq(groupSharedNotes.id, sharedId));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to remove shared note.');
  }
});

// --- REAL-TIME STUDY GROUP MESSAGING (WEBSOCKETS + REST) ---
interface GroupRoomClient {
  ws: WebSocket;
  userId: number;
  fullName: string;
}

const groupRooms = new Map<number, Set<GroupRoomClient>>();

function getOnlineGroupMembers(groupId: number): Array<{ userId: number; fullName: string }> {
  const clients = groupRooms.get(groupId);
  if (!clients) return [];
  const seen = new Map<number, string>();
  for (const c of clients) {
    seen.set(c.userId, c.fullName);
  }
  return Array.from(seen.entries()).map(([userId, fullName]) => ({ userId, fullName }));
}

function broadcastToGroup(groupId: number, payload: unknown): void {
  const clients = groupRooms.get(groupId);
  if (!clients || clients.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

async function isGroupMember(groupId: number, userId: number): Promise<boolean> {
  const membership = await db
    .select({ id: groupMembers.id })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .limit(1);
  return membership.length > 0;
}

const groupMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty.').max(2000, 'Message is too long (max 2000 characters).'),
  clientMessageId: z.string().trim().min(1).max(120).optional(),
});

async function createAndBroadcastGroupMessage(
  groupId: number,
  userId: number,
  senderName: string,
  content: string,
  clientMessageId?: string,
) {
  // Idempotent lookup when clientMessageId is supplied
  if (clientMessageId) {
    const existing = await db
      .select({
        id: groupMessages.id,
        groupId: groupMessages.groupId,
        userId: groupMessages.userId,
        content: groupMessages.content,
        clientMessageId: groupMessages.clientMessageId,
        createdAt: groupMessages.createdAt,
        senderName: users.fullName,
      })
      .from(groupMessages)
      .innerJoin(users, eq(groupMessages.userId, users.id))
      .where(
        and(eq(groupMessages.groupId, groupId), eq(groupMessages.clientMessageId, clientMessageId)),
      )
      .limit(1);
    if (existing.length > 0) {
      return {
        ...existing[0],
        createdAt: existing[0].createdAt.toISOString(),
      };
    }
  }

  const inserted = await db
    .insert(groupMessages)
    .values({
      groupId,
      userId,
      content,
      clientMessageId: clientMessageId ?? null,
    })
    .returning();

  const row = inserted[0];
  const msg = {
    id: row.id,
    groupId: row.groupId,
    userId: row.userId,
    senderName,
    content: row.content,
    clientMessageId: row.clientMessageId,
    createdAt: row.createdAt.toISOString(),
  };

  broadcastToGroup(groupId, { type: 'message:created', message: msg });
  return msg;
}

app.get('/api/groups/:groupId/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parseId(req.params.groupId);
    if (!groupId) {
      sendError(res, 400, 'Invalid group ID.');
      return;
    }
    const userId = req.appUser!.id;
    const member = await isGroupMember(groupId, userId);
    if (!member) {
      sendError(res, 403, 'Only group members can view messages.');
      return;
    }

    const rows = await db
      .select({
        id: groupMessages.id,
        groupId: groupMessages.groupId,
        userId: groupMessages.userId,
        content: groupMessages.content,
        clientMessageId: groupMessages.clientMessageId,
        createdAt: groupMessages.createdAt,
        senderName: users.fullName,
      })
      .from(groupMessages)
      .innerJoin(users, eq(groupMessages.userId, users.id))
      .where(eq(groupMessages.groupId, groupId))
      .orderBy(desc(groupMessages.createdAt))
      .limit(150);

    res.json({
      messages: rows.reverse().map((m) => ({
        ...m,
        isMine: m.userId === userId,
        createdAt: m.createdAt.toISOString(),
      })),
      onlineMembers: getOnlineGroupMembers(groupId),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load group messages.');
  }
});

app.post('/api/groups/:groupId/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parseId(req.params.groupId);
    if (!groupId) {
      sendError(res, 400, 'Invalid group ID.');
      return;
    }
    const userId = req.appUser!.id;
    const member = await isGroupMember(groupId, userId);
    if (!member) {
      sendError(res, 403, 'Only group members can send messages.');
      return;
    }

    const parsed = groupMessageSchema.parse(req.body);
    const msg = await createAndBroadcastGroupMessage(
      groupId,
      userId,
      req.appUser!.fullName,
      parsed.content,
      parsed.clientMessageId,
    );

    res.status(201).json({
      message: { ...msg, isMine: msg.userId === userId },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to send message.');
  }
});

app.delete(
  '/api/groups/:groupId/messages/:messageId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const groupId = parseId(req.params.groupId);
      const messageId = parseId(req.params.messageId);
      if (!groupId || !messageId) {
        sendError(res, 400, 'Invalid group or message ID.');
        return;
      }
      const userId = req.appUser!.id;
      const member = await isGroupMember(groupId, userId);
      if (!member) {
        sendError(res, 403, 'Only group members can access this chat.');
        return;
      }

      const existing = await db
        .select({ id: groupMessages.id, userId: groupMessages.userId })
        .from(groupMessages)
        .where(and(eq(groupMessages.id, messageId), eq(groupMessages.groupId, groupId)))
        .limit(1);

      if (existing.length === 0) {
        res.json({ ok: true });
        return;
      }
      if (existing[0].userId !== userId) {
        sendError(res, 403, 'You can only delete your own messages.');
        return;
      }

      await db.delete(groupMessages).where(eq(groupMessages.id, messageId));
      broadcastToGroup(groupId, { type: 'message:deleted', messageId });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err, 'Failed to delete message.');
    }
  },
);

// --- PHASE 3: COMMUNICATION IMPROVER ---
app.get('/api/speaking', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const rows = await db
      .select({
        id: speakingSessions.id,
        noteId: speakingSessions.noteId,
        noteTitle: notes.title,
        topic: speakingSessions.topic,
        transcript: speakingSessions.transcript,
        durationSeconds: speakingSessions.durationSeconds,
        wordsPerMinute: speakingSessions.wordsPerMinute,
        fillerWordCounts: speakingSessions.fillerWordCounts,
        clarityScore: speakingSessions.clarityScore,
        grammarFeedback: speakingSessions.grammarFeedback,
        accuracyFeedback: speakingSessions.accuracyFeedback,
        overallTips: speakingSessions.overallTips,
        createdAt: speakingSessions.createdAt,
      })
      .from(speakingSessions)
      .leftJoin(notes, eq(speakingSessions.noteId, notes.id))
      .where(eq(speakingSessions.userId, userId))
      .orderBy(desc(speakingSessions.createdAt))
      .limit(20);

    res.json({
      sessions: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load speaking practice history.');
  }
});

app.post('/api/speaking/transcribe', requireAuth, (req: AuthRequest, res: Response) => {
  audioUpload.single('audio')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      sendError(res, 400, 'Audio file is too large (max 15 MB) or invalid.');
      return;
    }
    try {
      const file = req.file;
      if (!file || file.buffer.length === 0) {
        sendError(res, 400, 'Please record or attach an audio clip.');
        return;
      }
      const allowedMime = new Set([
        'audio/webm',
        'audio/mp4',
        'audio/mpeg',
        'audio/mp3',
        'audio/wav',
        'audio/ogg',
        'audio/x-m4a',
      ]);
      const baseMime = (file.mimetype || 'audio/webm').split(';')[0].trim().toLowerCase();
      if (!allowedMime.has(baseMime)) {
        sendError(res, 400, 'Unsupported audio format.');
        return;
      }

      const transcript = await transcribeAudioClip(file.buffer.toString('base64'), baseMime);
      res.json({ transcript });
    } catch (err) {
      handleRouteError(res, err, 'Could not transcribe audio clip.');
    }
  });
});

const analyzeSpeakingSchema = z.object({
  topic: z.string().trim().min(2).max(120),
  transcript: z.string().trim().min(15, 'Please speak or type at least a few sentences to analyze.').max(15000),
  durationSeconds: z.number().int().min(5).max(3600),
  noteId: z.number().int().positive().nullable().optional(),
});

app.post('/api/speaking/analyze', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = analyzeSpeakingSchema.parse(req.body);

    let pagesRows: Array<{ pageNumber: number; content: string }> | null = null;
    if (parsed.noteId) {
      const access = await getAccessibleNote(parsed.noteId, userId);
      if (access) {
        pagesRows = await db
          .select({ pageNumber: notePages.pageNumber, content: notePages.content })
          .from(notePages)
          .where(eq(notePages.noteId, parsed.noteId))
          .orderBy(notePages.pageNumber);
      }
    }

    const analysis = await analyzeSpeakingExplanation(
      parsed.topic,
      parsed.transcript,
      parsed.durationSeconds,
      pagesRows,
    );

    const inserted = await db
      .insert(speakingSessions)
      .values({
        userId,
        noteId: parsed.noteId ?? null,
        topic: parsed.topic,
        transcript: parsed.transcript,
        durationSeconds: parsed.durationSeconds,
        wordsPerMinute: analysis.wordsPerMinute,
        fillerWordCounts: analysis.fillerWordCounts,
        clarityScore: analysis.clarityScore,
        grammarFeedback: analysis.grammarFeedback,
        accuracyFeedback: analysis.accuracyFeedback,
        overallTips: analysis.overallTips,
      })
      .returning();

    // Log speaking practice as study time too
    await db.insert(studySessions).values({
      userId,
      noteId: parsed.noteId ?? null,
      topic: `Speaking: ${parsed.topic}`,
      durationSeconds: parsed.durationSeconds,
    });

    res.status(201).json({
      session: {
        ...inserted[0],
        createdAt: inserted[0].createdAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to analyze your speaking explanation.');
  }
});

app.delete('/api/speaking/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      sendError(res, 400, 'Invalid session ID.');
      return;
    }
    await db
      .delete(speakingSessions)
      .where(and(eq(speakingSessions.id, id), eq(speakingSessions.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete speaking session.');
  }
});

// --- PHASE 3: OFFLINE BUNDLE & IDEMPOTENT SYNC ---
app.get('/api/offline-bundle', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const myNotes = await db
      .select({
        id: notes.id,
        title: notes.title,
        subject: notes.subject,
        sourceType: notes.sourceType,
        pageCount: notes.pageCount,
        createdAt: notes.createdAt,
      })
      .from(notes)
      .where(eq(notes.userId, userId))
      .orderBy(desc(notes.createdAt));

    if (myNotes.length === 0) {
      res.json({
        bundle: {
          syncedAt: new Date().toISOString(),
          profile: req.appUser,
          notes: [],
        },
      });
      return;
    }

    const noteIds = myNotes.map((n) => n.id);
    const [pageRows, sumRows, cardRows, quizRows, chatRows] = await Promise.all([
      db
        .select()
        .from(notePages)
        .where(inArray(notePages.noteId, noteIds))
        .orderBy(notePages.pageNumber),
      db.select().from(summaries).where(inArray(summaries.noteId, noteIds)),
      db
        .select()
        .from(flashcards)
        .where(and(inArray(flashcards.noteId, noteIds), eq(flashcards.userId, userId))),
      db
        .select()
        .from(quizzes)
        .where(and(inArray(quizzes.noteId, noteIds), eq(quizzes.userId, userId))),
      db
        .select()
        .from(chatMessages)
        .where(and(inArray(chatMessages.noteId, noteIds), eq(chatMessages.userId, userId)))
        .orderBy(chatMessages.createdAt),
    ]);

    const quizIds = quizRows.map((q) => q.id);
    const qRows =
      quizIds.length > 0
        ? await db.select().from(quizQuestions).where(inArray(quizQuestions.quizId, quizIds))
        : [];

    const pagesByNote = new Map<number, typeof pageRows>();
    for (const p of pageRows) {
      const list = pagesByNote.get(p.noteId) ?? [];
      list.push(p);
      pagesByNote.set(p.noteId, list);
    }
    const summaryByNote = new Map(sumRows.map((s) => [s.noteId, s]));
    const cardsByNote = new Map<number, typeof cardRows>();
    for (const c of cardRows) {
      const list = cardsByNote.get(c.noteId) ?? [];
      list.push(c);
      cardsByNote.set(c.noteId, list);
    }
    const chatsByNote = new Map<number, typeof chatRows>();
    for (const m of chatRows) {
      const list = chatsByNote.get(m.noteId) ?? [];
      list.push(m);
      chatsByNote.set(m.noteId, list);
    }
    const questionsByQuiz = new Map<number, typeof qRows>();
    for (const q of qRows) {
      const list = questionsByQuiz.get(q.quizId) ?? [];
      list.push(q);
      questionsByQuiz.set(q.quizId, list);
    }
    const quizzesByNote = new Map<number, typeof quizRows>();
    for (const q of quizRows) {
      const list = quizzesByNote.get(q.noteId) ?? [];
      list.push(q);
      quizzesByNote.set(q.noteId, list);
    }

    res.json({
      bundle: {
        syncedAt: new Date().toISOString(),
        profile: req.appUser,
        notes: myNotes.map((n) => {
          const sum = summaryByNote.get(n.id);
          return {
            id: n.id,
            title: n.title,
            subject: n.subject,
            sourceType: n.sourceType as 'pdf' | 'text',
            pageCount: n.pageCount,
            createdAt: n.createdAt.toISOString(),
            pages: pagesByNote.get(n.id) ?? [],
            summary: sum ? { ...sum, createdAt: sum.createdAt.toISOString() } : null,
            flashcards: (cardsByNote.get(n.id) ?? []).map((c) => ({
              ...c,
              nextReviewAt: c.nextReviewAt.toISOString(),
            })),
            chatMessages: (chatsByNote.get(n.id) ?? []).map((m) => ({
              ...m,
              createdAt: m.createdAt.toISOString(),
            })),
            quizzes: (quizzesByNote.get(n.id) ?? []).map((q) => ({
              id: q.id,
              title: q.title,
              questions: (questionsByQuiz.get(q.id) ?? []).map((qq) => ({
                id: qq.id,
                quizId: qq.quizId,
                questionType: qq.questionType as 'mcq' | 'short',
                topic: qq.topic,
                prompt: qq.prompt,
                options: qq.options,
                correctAnswer: qq.correctAnswer,
                explanation: qq.explanation,
                sourcePage: qq.sourcePage,
              })),
            })),
          };
        }),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to prepare offline study bundle.');
  }
});

const syncEventSchema = z.object({
  clientEventId: z.string().min(4).max(120),
  eventType: z.enum(['flashcard_review', 'study_session', 'profile_update', 'create_text_note']),
  payload: z.record(z.string(), z.unknown()),
});

app.post('/api/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const events = z.array(syncEventSchema).max(100).parse(req.body?.events ?? []);
    let syncedCount = 0;

    for (const evt of events) {
      const existing = await db
        .select({ id: syncLogs.id })
        .from(syncLogs)
        .where(eq(syncLogs.clientEventId, evt.clientEventId))
        .limit(1);
      if (existing.length > 0) continue;

      if (evt.eventType === 'flashcard_review') {
        const cardId = Number(evt.payload.cardId);
        const rating = String(evt.payload.rating) as ReviewRating;
        if (Number.isInteger(cardId) && ['again', 'hard', 'good', 'easy'].includes(rating)) {
          const cardRows = await db
            .select()
            .from(flashcards)
            .where(and(eq(flashcards.id, cardId), eq(flashcards.userId, userId)))
            .limit(1);
          if (cardRows.length > 0) {
            const next = computeNextSm2(cardRows[0], rating);
            await db
              .update(flashcards)
              .set({
                easeFactor: next.easeFactor,
                intervalDays: next.intervalDays,
                repetitions: next.repetitions,
                nextReviewAt: next.nextReviewAt,
              })
              .where(eq(flashcards.id, cardId));
          }
        }
      } else if (evt.eventType === 'study_session') {
        const dur = Number(evt.payload.durationSeconds);
        const topic = String(evt.payload.topic ?? 'Offline Study').slice(0, 120);
        if (Number.isFinite(dur) && dur >= 10 && dur <= 14400) {
          await db.insert(studySessions).values({
            userId,
            noteId: null,
            topic,
            durationSeconds: Math.round(dur),
          });
        }
      } else if (evt.eventType === 'profile_update') {
        const p = profileSchema.safeParse(evt.payload);
        if (p.success) {
          await updateUserProfile(userId, {
            fullName: p.data.fullName,
            age: p.data.age ?? null,
            course: p.data.course,
            studyYear: p.data.studyYear,
            interestedField: p.data.interestedField,
            favoriteSubject: p.data.favoriteSubject,
          });
        }
      } else if (evt.eventType === 'create_text_note') {
        const t = textNoteSchema.safeParse(evt.payload);
        if (t.success) {
          const pages = splitTypedTextIntoPages(t.data.content);
          const inserted = await db
            .insert(notes)
            .values({
              userId,
              title: t.data.title,
              subject: t.data.subject,
              sourceType: 'text',
              originalFilename: null,
              pageCount: pages.length,
              rawText: pages.map((pg) => pg.content).join('\n\n'),
            })
            .returning();
          const createdNote = inserted[0];
          await db.insert(notePages).values(
            pages.map((pg) => ({
              noteId: createdNote.id,
              pageNumber: pg.pageNumber,
              content: pg.content,
            })),
          );
        }
      }

      await db.insert(syncLogs).values({
        userId,
        clientEventId: evt.clientEventId,
        eventType: evt.eventType,
      });
      syncedCount += 1;
    }

    res.json({ ok: true, syncedCount });
  } catch (err) {
    handleRouteError(res, err, 'Failed to sync offline progress.');
  }
});

// --- PRIVATE STUDENT DOCUMENT VAULT (MARKS CARD, AADHAAR, ID CARD, ETC.) ---
const docMetaSchema = z.object({
  title: z.string().trim().min(2, 'Please enter a document title.').max(120),
  category: z.enum(['marks_card', 'aadhaar', 'id_card', 'certificate', 'other']).default('other'),
  notes: z.string().trim().max(500).optional().default(''),
});

app.get('/api/documents', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const rows = await db
      .select({
        id: studentDocuments.id,
        title: studentDocuments.title,
        category: studentDocuments.category,
        mimeType: studentDocuments.mimeType,
        originalFilename: studentDocuments.originalFilename,
        fileSizeBytes: studentDocuments.fileSizeBytes,
        notes: studentDocuments.notes,
        createdAt: studentDocuments.createdAt,
      })
      .from(studentDocuments)
      .where(eq(studentDocuments.userId, userId))
      .orderBy(desc(studentDocuments.createdAt));

    res.json({
      documents: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load documents.');
  }
});

app.get('/api/documents/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      sendError(res, 400, 'Invalid document ID.');
      return;
    }
    const rows = await db
      .select()
      .from(studentDocuments)
      .where(and(eq(studentDocuments.id, id), eq(studentDocuments.userId, req.appUser!.id)))
      .limit(1);
    if (rows.length === 0) {
      sendError(res, 404, 'Document not found.');
      return;
    }
    const doc = rows[0];
    res.json({
      document: {
        id: doc.id,
        title: doc.title,
        category: doc.category,
        mimeType: doc.mimeType,
        originalFilename: doc.originalFilename,
        fileSizeBytes: doc.fileSizeBytes,
        fileDataUrl: doc.fileDataUrl,
        notes: doc.notes,
        createdAt: doc.createdAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to open document.');
  }
});

app.post('/api/documents', requireAuth, (req: AuthRequest, res: Response) => {
  docUpload.single('file')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      sendError(res, 400, 'File is too large (max 5 MB) or invalid.');
      return;
    }
    try {
      const file = req.file;
      if (!file || file.buffer.length === 0) {
        sendError(res, 400, 'Please choose a photo (JPG, PNG, WEBP) or PDF file.');
        return;
      }
      const detectedMime = detectSafeDocMime(file.buffer);
      if (!detectedMime) {
        sendError(res, 400, 'Only valid JPG, PNG, WEBP photos or PDF documents are allowed.');
        return;
      }
      const parsed = docMetaSchema.parse({
        title: req.body?.title || file.originalname.replace(/\.[^.]+$/, ''),
        category: req.body?.category || 'other',
        notes: req.body?.notes || '',
      });

      const dataUrl = `data:${detectedMime};base64,${file.buffer.toString('base64')}`;
      const inserted = await db
        .insert(studentDocuments)
        .values({
          userId: req.appUser!.id,
          title: parsed.title,
          category: parsed.category,
          mimeType: detectedMime,
          originalFilename: file.originalname.slice(0, 180),
          fileSizeBytes: file.buffer.length,
          fileDataUrl: dataUrl,
          notes: parsed.notes,
        })
        .returning({
          id: studentDocuments.id,
          title: studentDocuments.title,
          category: studentDocuments.category,
          mimeType: studentDocuments.mimeType,
          originalFilename: studentDocuments.originalFilename,
          fileSizeBytes: studentDocuments.fileSizeBytes,
          notes: studentDocuments.notes,
          createdAt: studentDocuments.createdAt,
        });

      const row = inserted[0];
      res.status(201).json({
        document: { ...row, createdAt: row.createdAt.toISOString() },
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to save document.');
    }
  });
});

app.delete('/api/documents/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      sendError(res, 400, 'Invalid document ID.');
      return;
    }
    await db
      .delete(studentDocuments)
      .where(and(eq(studentDocuments.id, id), eq(studentDocuments.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete document.');
  }
});

// --- PARENT TRACKING & REMINDERS ---
async function ensureParentLink(userId: number) {
  const existing = await db
    .select()
    .from(parentLinks)
    .where(eq(parentLinks.userId, userId))
    .limit(1);
  if (existing.length > 0) return existing[0];

  const inserted = await db
    .insert(parentLinks)
    .values({
      userId,
      parentName: '',
      relationship: 'Parent',
      phone: '',
      email: '',
      accessCode: generateParentCode(),
    })
    .returning();
  return inserted[0];
}

const parentSettingsSchema = z.object({
  parentName: z.string().trim().max(100),
  relationship: z.string().trim().max(50).default('Parent'),
  phone: z.string().trim().max(30).default(''),
  email: z.string().trim().max(120).default(''),
});

const parentReminderSchema = z.object({
  message: z.string().trim().min(2, 'Please write a reminder message.').max(1000),
  category: z.enum(['reminder', 'progress', 'exam', 'attendance']).default('reminder'),
});

app.get('/api/parent-settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const [link, reminders] = await Promise.all([
      ensureParentLink(userId),
      db
        .select()
        .from(parentReminders)
        .where(eq(parentReminders.userId, userId))
        .orderBy(desc(parentReminders.createdAt))
        .limit(50),
    ]);

    res.json({
      parentLink: {
        id: link.id,
        parentName: link.parentName,
        relationship: link.relationship,
        phone: link.phone,
        email: link.email,
        accessCode: link.accessCode,
        updatedAt: link.updatedAt.toISOString(),
      },
      reminders: reminders.map((r) => ({
        id: r.id,
        message: r.message,
        category: r.category,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load parent settings.');
  }
});

app.put('/api/parent-settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = parentSettingsSchema.parse(req.body);
    await ensureParentLink(userId);
    const updated = await db
      .update(parentLinks)
      .set({
        parentName: parsed.parentName,
        relationship: parsed.relationship,
        phone: parsed.phone,
        email: parsed.email,
        updatedAt: new Date(),
      })
      .where(eq(parentLinks.userId, userId))
      .returning();

    const link = updated[0];
    res.json({
      parentLink: {
        id: link.id,
        parentName: link.parentName,
        relationship: link.relationship,
        phone: link.phone,
        email: link.email,
        accessCode: link.accessCode,
        updatedAt: link.updatedAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save parent details.');
  }
});

app.post('/api/parent-settings/regenerate-code', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    await ensureParentLink(userId);
    const updated = await db
      .update(parentLinks)
      .set({ accessCode: generateParentCode(), updatedAt: new Date() })
      .where(eq(parentLinks.userId, userId))
      .returning();
    res.json({ accessCode: updated[0].accessCode });
  } catch (err) {
    handleRouteError(res, err, 'Failed to regenerate parent code.');
  }
});

app.post('/api/parent-reminders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = parentReminderSchema.parse(req.body);
    const inserted = await db
      .insert(parentReminders)
      .values({
        userId,
        message: parsed.message,
        category: parsed.category,
        status: 'sent',
      })
      .returning();
    const r = inserted[0];
    res.status(201).json({
      reminder: {
        id: r.id,
        message: r.message,
        category: r.category,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to send reminder.');
  }
});

app.delete('/api/parent-reminders/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      sendError(res, 400, 'Invalid reminder ID.');
      return;
    }
    await db
      .delete(parentReminders)
      .where(and(eq(parentReminders.id, id), eq(parentReminders.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete reminder.');
  }
});

// Public read-only Parent Portal endpoint (secured by unique cryptographically random accessCode)
// NEVER exposes email, Aadhaar/marks cards, or private raw notes
app.get('/api/parent-portal/:code', async (req: Request, res: Response) => {
  try {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    if (!/^PAR-[A-F0-9]{8}$/.test(rawCode)) {
      sendError(res, 404, 'Invalid parent tracking code.');
      return;
    }

    const linkRows = await db
      .select()
      .from(parentLinks)
      .where(eq(parentLinks.accessCode, rawCode))
      .limit(1);
    if (linkRows.length === 0) {
      sendError(res, 404, 'Parent tracking code not found or has been reset.');
      return;
    }
    const link = linkRows[0];
    const userId = link.userId;

    const [studentRows, noteCountRes, attemptsRows, sessionsRows, usageRows, timetableRows, reminderRows] =
      await Promise.all([
        db
          .select({
            fullName: users.fullName,
            course: users.course,
            studyYear: users.studyYear,
            favoriteSubject: users.favoriteSubject,
          })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(notes)
          .where(eq(notes.userId, userId)),
        db
          .select({
            score: quizAttempts.score,
            total: quizAttempts.total,
            topicResults: quizAttempts.topicResults,
            completedAt: quizAttempts.completedAt,
            noteTitle: notes.title,
          })
          .from(quizAttempts)
          .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
          .innerJoin(notes, eq(quizzes.noteId, notes.id))
          .where(eq(quizAttempts.userId, userId))
          .orderBy(desc(quizAttempts.completedAt))
          .limit(20),
        db.select().from(studySessions).where(eq(studySessions.userId, userId)),
        db.select().from(appUsageLogs).where(eq(appUsageLogs.userId, userId)),
        db
          .select()
          .from(timetableEntries)
          .where(eq(timetableEntries.userId, userId))
          .orderBy(timetableEntries.dayOfWeek, timetableEntries.startTime)
          .limit(20),
        db
          .select()
          .from(parentReminders)
          .where(eq(parentReminders.userId, userId))
          .orderBy(desc(parentReminders.createdAt))
          .limit(30),
      ]);

    const student = studentRows[0] ?? {
      fullName: 'Student',
      course: '',
      studyYear: '',
      favoriteSubject: '',
    };

    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 6);
    const weekAgoIso = weekAgo.toISOString().slice(0, 10);
    const todayIso = new Date().toISOString().slice(0, 10);

    const weekStudyMinutes = Math.round(
      sessionsRows
        .filter((s) => new Date(s.startedAt).toISOString().slice(0, 10) >= weekAgoIso)
        .reduce((acc, s) => acc + s.durationSeconds, 0) / 60,
    );
    const todayDistractionMinutes = usageRows
      .filter((u) => u.usageDate === todayIso)
      .reduce((acc, u) => acc + u.minutes, 0);
    const weekDistractionMinutes = usageRows
      .filter((u) => u.usageDate >= weekAgoIso)
      .reduce((acc, u) => acc + u.minutes, 0);

    let pctSum = 0;
    const topicAgg = new Map<string, { correct: number; total: number }>();
    for (const a of attemptsRows) {
      pctSum += a.total > 0 ? (a.score / a.total) * 100 : 0;
      for (const tr of a.topicResults ?? []) {
        const prev = topicAgg.get(tr.topic) ?? { correct: 0, total: 0 };
        prev.correct += tr.correct;
        prev.total += tr.total;
        topicAgg.set(tr.topic, prev);
      }
    }

    res.json({
      snapshot: {
        student,
        parentName: link.parentName || 'Parent',
        stats: {
          totalNotes: noteCountRes[0]?.count ?? 0,
          totalQuizzesTaken: attemptsRows.length,
          averageScorePercent:
            attemptsRows.length > 0 ? Math.round(pctSum / attemptsRows.length) : 0,
          weekStudyMinutes,
          weekDistractionMinutes,
          todayDistractionMinutes,
        },
        weakTopics: Array.from(topicAgg.entries())
          .map(([topic, v]) => ({
            topic,
            correct: Number(v.correct.toFixed(1)),
            total: v.total,
            accuracy: v.total > 0 ? Math.round((v.correct / v.total) * 100) : 0,
          }))
          .sort((a, b) => a.accuracy - b.accuracy)
          .slice(0, 5),
        recentAttempts: attemptsRows.slice(0, 6).map((a) => ({
          noteTitle: a.noteTitle,
          percent: a.total > 0 ? Math.round((a.score / a.total) * 100) : 0,
          score: a.score,
          total: a.total,
          completedAt: a.completedAt.toISOString(),
        })),
        upcomingTimetable: timetableRows.map((t) => ({
          ...t,
          createdAt: t.createdAt.toISOString(),
        })),
        reminders: reminderRows.map((r) => ({
          id: r.id,
          message: r.message,
          category: r.category,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        })),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load parent view.');
  }
});

app.post('/api/parent-portal/:code/reminders/:reminderId/read', async (req: Request, res: Response) => {
  try {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    const reminderId = parseId(req.params.reminderId);
    if (!/^PAR-[A-F0-9]{8}$/.test(rawCode) || !reminderId) {
      sendError(res, 400, 'Invalid request.');
      return;
    }
    const linkRows = await db
      .select({ userId: parentLinks.userId })
      .from(parentLinks)
      .where(eq(parentLinks.accessCode, rawCode))
      .limit(1);
    if (linkRows.length === 0) {
      sendError(res, 404, 'Parent code not found.');
      return;
    }
    await db
      .update(parentReminders)
      .set({ status: 'read' })
      .where(and(eq(parentReminders.id, reminderId), eq(parentReminders.userId, linkRows[0].userId)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to mark reminder read.');
  }
});

// --- CLASS / SEMESTER & STUDY TIMETABLE ---
const timetableSchema = z.object({
  scheduleType: z.enum(['class', 'study']),
  termLabel: z.string().trim().min(1).max(60).default('Current Semester'),
  dayOfWeek: z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format'),
  subject: z.string().trim().min(1, 'Subject is required.').max(100),
  details: z.string().trim().max(200).optional().default(''),
});

const timetablePatchSchema = z.object({
  completed: z.boolean().optional(),
  subject: z.string().trim().min(1).max(100).optional(),
  details: z.string().trim().max(200).optional(),
});

app.get('/api/timetable', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(timetableEntries)
      .where(eq(timetableEntries.userId, req.appUser!.id))
      .orderBy(timetableEntries.startTime);
    res.json({
      entries: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load timetable.');
  }
});

app.post('/api/timetable', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = timetableSchema.parse(req.body);
    const inserted = await db
      .insert(timetableEntries)
      .values({
        userId: req.appUser!.id,
        ...parsed,
        completed: false,
      })
      .returning();
    res.status(201).json({
      entry: { ...inserted[0], createdAt: inserted[0].createdAt.toISOString() },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save timetable slot.');
  }
});

app.patch('/api/timetable/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      sendError(res, 400, 'Invalid timetable ID.');
      return;
    }
    const parsed = timetablePatchSchema.parse(req.body);
    const updated = await db
      .update(timetableEntries)
      .set(parsed)
      .where(and(eq(timetableEntries.id, id), eq(timetableEntries.userId, req.appUser!.id)))
      .returning();
    if (updated.length === 0) {
      sendError(res, 404, 'Timetable entry not found.');
      return;
    }
    res.json({
      entry: { ...updated[0], createdAt: updated[0].createdAt.toISOString() },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update timetable slot.');
  }
});

app.delete('/api/timetable/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      sendError(res, 400, 'Invalid timetable ID.');
      return;
    }
    await db
      .delete(timetableEntries)
      .where(and(eq(timetableEntries.id, id), eq(timetableEntries.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete timetable slot.');
  }
});

// --- MOBILE / SOCIAL MEDIA USAGE TRACKING ---
const usageSchema = z.object({
  appName: z.string().trim().min(1, 'Please enter an app name.').max(60),
  category: z.enum(['social', 'entertainment', 'gaming', 'messaging', 'other']).default('social'),
  minutes: z.number().int().min(1, 'Enter at least 1 minute.').max(1440),
  usageDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(200).optional().default(''),
});

app.get('/api/usage', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(appUsageLogs)
      .where(eq(appUsageLogs.userId, req.appUser!.id))
      .orderBy(desc(appUsageLogs.usageDate), desc(appUsageLogs.createdAt))
      .limit(100);
    res.json({
      logs: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load screen time logs.');
  }
});

app.post('/api/usage', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = usageSchema.parse(req.body);
    const usageDate = parsed.usageDate || new Date().toISOString().slice(0, 10);
    const inserted = await db
      .insert(appUsageLogs)
      .values({
        userId: req.appUser!.id,
        appName: parsed.appName,
        category: parsed.category,
        minutes: parsed.minutes,
        usageDate,
        note: parsed.note,
      })
      .returning();
    res.status(201).json({
      log: { ...inserted[0], createdAt: inserted[0].createdAt.toISOString() },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save usage log.');
  }
});

app.delete('/api/usage/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      sendError(res, 400, 'Invalid usage log ID.');
      return;
    }
    await db
      .delete(appUsageLogs)
      .where(and(eq(appUsageLogs.id, id), eq(appUsageLogs.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete usage log.');
  }
});

// --- EASY AI STUDENT ASSISTANT CHAT ---
const assistantSchema = z.object({
  message: z.string().trim().min(1, 'Please ask a question.').max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      }),
    )
    .max(10)
    .optional()
    .default([]),
});

app.post('/api/assistant/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.appUser!.id;
    const parsed = assistantSchema.parse(req.body);

    const [noteRows, attemptRows, sessionRows, timetableRows, usageRows, docRows, reminderRows] =
      await Promise.all([
        db
          .select({ title: notes.title, subject: notes.subject })
          .from(notes)
          .where(eq(notes.userId, userId))
          .orderBy(desc(notes.createdAt))
          .limit(15),
        db
          .select({ score: quizAttempts.score, total: quizAttempts.total, topicResults: quizAttempts.topicResults })
          .from(quizAttempts)
          .where(eq(quizAttempts.userId, userId)),
        db.select().from(studySessions).where(eq(studySessions.userId, userId)),
        db.select().from(timetableEntries).where(eq(timetableEntries.userId, userId)),
        db.select().from(appUsageLogs).where(eq(appUsageLogs.userId, userId)),
        db
          .select({ title: studentDocuments.title, category: studentDocuments.category })
          .from(studentDocuments)
          .where(eq(studentDocuments.userId, userId)),
        db
          .select({ message: parentReminders.message, category: parentReminders.category })
          .from(parentReminders)
          .where(eq(parentReminders.userId, userId))
          .orderBy(desc(parentReminders.createdAt))
          .limit(5),
      ]);

    const todayIso = new Date().toISOString().slice(0, 10);
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 6);
    const weekAgoIso = weekAgo.toISOString().slice(0, 10);

    const studyMin7d = Math.round(
      sessionRows
        .filter((s) => new Date(s.startedAt).toISOString().slice(0, 10) >= weekAgoIso)
        .reduce((a, s) => a + s.durationSeconds, 0) / 60,
    );
    const distractionToday = usageRows
      .filter((u) => u.usageDate === todayIso)
      .reduce((a, u) => a + u.minutes, 0);
    const distraction7d = usageRows
      .filter((u) => u.usageDate >= weekAgoIso)
      .reduce((a, u) => a + u.minutes, 0);

    const appTotals = new Map<string, number>();
    for (const u of usageRows.filter((x) => x.usageDate >= weekAgoIso)) {
      appTotals.set(u.appName, (appTotals.get(u.appName) ?? 0) + u.minutes);
    }
    const topApps = Array.from(appTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([app, min]) => `${app}: ${min}m`)
      .join(', ');

    const topicAgg = new Map<string, { c: number; t: number }>();
    for (const a of attemptRows) {
      for (const tr of a.topicResults ?? []) {
        const p = topicAgg.get(tr.topic) ?? { c: 0, t: 0 };
        p.c += tr.correct;
        p.t += tr.total;
        topicAgg.set(tr.topic, p);
      }
    }
    const weakTopics = Array.from(topicAgg.entries())
      .map(([topic, v]) => `${topic} (${v.t > 0 ? Math.round((v.c / v.t) * 100) : 0}%)`)
      .slice(0, 5)
      .join(', ');

    const avgPct =
      attemptRows.length > 0
        ? Math.round(
            attemptRows.reduce((s, a) => s + (a.total > 0 ? (a.score / a.total) * 100 : 0), 0) /
              attemptRows.length,
          )
        : 0;

    const u = req.appUser!;
    const contextLines = [
      `Student: ${u.fullName} | Age: ${u.age ?? 'not set'} | Course: ${u.course || 'not set'} | Year: ${u.studyYear || 'not set'} | Field: ${u.interestedField || 'not set'} | Subject: ${u.favoriteSubject || 'not set'}`,
      `Notes saved (${noteRows.length}): ${noteRows.map((n) => `${n.title} (${n.subject})`).join(', ') || 'none'}`,
      `Quizzes taken: ${attemptRows.length}, Average score: ${avgPct}%, Weak/reviewed topics: ${weakTopics || 'none yet'}`,
      `Study time (last 7 days): ${studyMin7d} min`,
      `Mobile/social media distraction (today): ${distractionToday} min | (last 7 days): ${distraction7d} min | Top apps: ${topApps || 'none logged'}`,
      `Class timetable (${timetableRows.filter((t) => t.scheduleType === 'class').length} slots): ${
        timetableRows
          .filter((t) => t.scheduleType === 'class')
          .map((t) => `${t.dayOfWeek} ${t.startTime}-${t.endTime} ${t.subject}${t.details ? ` (${t.details})` : ''}`)
          .join('; ') || 'none added'
      }`,
      `Study timetable (${timetableRows.filter((t) => t.scheduleType === 'study').length} slots): ${
        timetableRows
          .filter((t) => t.scheduleType === 'study')
          .map((t) => `${t.dayOfWeek} ${t.startTime}-${t.endTime} ${t.subject}${t.completed ? ' [done]' : ''}`)
          .join('; ') || 'none added'
      }`,
      `Private documents vault (${docRows.length} items, metadata only): ${
        docRows.map((d) => `${d.title} [${d.category}]`).join(', ') || 'none saved'
      }`,
      `Recent parent reminders (${reminderRows.length}): ${
        reminderRows.map((r) => `${r.category}: ${r.message}`).join(' | ') || 'none'
      }`,
    ].join('\n');

    const answer = await answerEasyStudentQuestion(parsed.message, contextLines, parsed.history);
    res.json({ answer });
  } catch (err) {
    handleRouteError(res, err, 'Could not answer right now.');
  }
});

// --- TOPIC-BASED YOUTUBE VIDEO RECOMMENDATIONS ---
const videoRecommendSchema = z.object({
  topic: z.string().trim().min(2, 'Please enter a topic to search.').max(120),
  level: z.enum(['beginner', 'exam_prep', 'deep_dive']).default('beginner'),
  language: z.string().trim().max(40).default('English'),
});

app.post('/api/videos/recommend', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = videoRecommendSchema.parse(req.body);
    const u = req.appUser!;
    const studentContext = [u.course, u.studyYear, u.interestedField].filter(Boolean).join(', ');
    const result = await recommendYoutubeVideos({
      topic: parsed.topic,
      level: parsed.level,
      language: parsed.language,
      studentContext,
    });
    res.json(result);
  } catch (err) {
    handleRouteError(res, err, 'Could not find video recommendations right now.');
  }
});

// Global API error guard
app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API error:', err);
  sendError(res, 500, 'An unexpected server error occurred.');
});

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const server = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { overlay: false },
        ws: {
          server,
          path: '/__vite_ws',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqPath = (request.url || '').split('?')[0];
    if (reqPath !== '/ws/groups') {
      // Leave /__vite_ws (and any other upgrade path) to Vite's listener
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    let roomGroupId: number | null = null;
    let clientRecord: GroupRoomClient | null = null;
    let authTimeout: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (!clientRecord && ws.readyState === WebSocket.OPEN) {
        ws.close(4401, 'Authentication timeout');
      }
    }, 10000);

    const cleanup = () => {
      if (authTimeout) {
        clearTimeout(authTimeout);
        authTimeout = null;
      }
      if (roomGroupId !== null && clientRecord) {
        const room = groupRooms.get(roomGroupId);
        if (room) {
          room.delete(clientRecord);
          if (room.size === 0) {
            groupRooms.delete(roomGroupId);
          } else {
            broadcastToGroup(roomGroupId, {
              type: 'presence:update',
              onlineMembers: getOnlineGroupMembers(roomGroupId),
            });
          }
        }
        clientRecord = null;
        roomGroupId = null;
      }
    };

    ws.on('message', async (raw) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (data.type === 'ping') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
        return;
      }

      if (data.type === 'auth') {
        if (clientRecord) return;
        const token = typeof data.token === 'string' ? data.token.trim() : '';
        const groupId = Number(data.groupId);
        if (!token || !Number.isInteger(groupId) || groupId <= 0) {
          ws.close(4401, 'Invalid auth payload');
          return;
        }
        try {
          const decoded = await adminAuth.verifyIdToken(token);
          const email = decoded.email ?? '';
          const fallbackName = decoded.name || (email ? email.split('@')[0] : 'Student');
          const dbUser = await getOrCreateUser(decoded.uid, email, fallbackName);
          const member = await isGroupMember(groupId, dbUser.id);
          if (!member) {
            ws.close(4403, 'Not a group member');
            return;
          }
          if (authTimeout) {
            clearTimeout(authTimeout);
            authTimeout = null;
          }
          roomGroupId = groupId;
          clientRecord = { ws, userId: dbUser.id, fullName: dbUser.fullName };
          let room = groupRooms.get(groupId);
          if (!room) {
            room = new Set();
            groupRooms.set(groupId, room);
          }
          room.add(clientRecord);

          const onlineMembers = getOnlineGroupMembers(groupId);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ready', onlineMembers }));
          }
          broadcastToGroup(groupId, { type: 'presence:update', onlineMembers });
        } catch {
          ws.close(4401, 'Unauthorized');
        }
        return;
      }

      if (data.type === 'message:send') {
        if (!clientRecord || roomGroupId === null) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'error', message: 'Not authenticated.' }));
          }
          return;
        }
        const parsed = groupMessageSchema.safeParse({
          content: data.content,
          clientMessageId: data.clientMessageId,
        });
        if (!parsed.success) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'error',
                message: parsed.error.issues[0]?.message || 'Invalid message.',
              }),
            );
          }
          return;
        }
        try {
          await createAndBroadcastGroupMessage(
            roomGroupId,
            clientRecord.userId,
            clientRecord.fullName,
            parsed.data.content,
            parsed.data.clientMessageId,
          );
        } catch {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'error', message: 'Could not save message.' }));
          }
        }
      }
    });

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NoteScholar server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
