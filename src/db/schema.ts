import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Users (linked to Firebase Auth UID + student profile details)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default('Student'),
  age: integer('age'),
  course: text('course').notNull().default(''),
  studyYear: text('study_year').notNull().default(''),
  interestedField: text('interested_field').notNull().default(''),
  favoriteSubject: text('favorite_subject').notNull().default(''),
  profileCompleted: boolean('profile_completed').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Uploaded PDFs or typed notes
export const notes = pgTable('notes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  subject: text('subject').notNull().default('General'),
  sourceType: text('source_type').notNull(), // 'pdf' | 'text'
  originalFilename: text('original_filename'),
  pageCount: integer('page_count').notNull().default(1),
  rawText: text('raw_text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. Page-by-page extracted text (used for page citations)
export const notePages = pgTable('note_pages', {
  id: serial('id').primaryKey(),
  noteId: integer('note_id')
    .references(() => notes.id, { onDelete: 'cascade' })
    .notNull(),
  pageNumber: integer('page_number').notNull(),
  content: text('content').notNull(),
});

// 4. AI-generated summary (key points & important terms)
export interface ImportantTerm {
  term: string;
  definition: string;
  page?: number | null;
}

export const summaries = pgTable('summaries', {
  id: serial('id').primaryKey(),
  noteId: integer('note_id')
    .references(() => notes.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  overview: text('overview').notNull(),
  keyPoints: jsonb('key_points').$type<string[]>().notNull(),
  importantTerms: jsonb('important_terms').$type<ImportantTerm[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Generated quizzes
export const quizzes = pgTable('quizzes', {
  id: serial('id').primaryKey(),
  noteId: integer('note_id')
    .references(() => notes.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  questionCount: integer('question_count').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. Individual MCQ and short-answer quiz questions
export const quizQuestions = pgTable('quiz_questions', {
  id: serial('id').primaryKey(),
  quizId: integer('quiz_id')
    .references(() => quizzes.id, { onDelete: 'cascade' })
    .notNull(),
  questionType: text('question_type').notNull(), // 'mcq' | 'short'
  topic: text('topic').notNull().default('Core Concept'),
  prompt: text('prompt').notNull(),
  options: jsonb('options').$type<string[] | null>(),
  correctAnswer: text('correct_answer').notNull(),
  explanation: text('explanation').notNull(),
  sourcePage: integer('source_page'),
});

// 7. Quiz attempts for dashboard analytics & weak topics
export interface TopicResult {
  topic: string;
  correct: number;
  total: number;
}

export interface GradedAnswer {
  questionId: number;
  userAnswer: string;
  isCorrect: boolean;
  feedback: string;
}

export const quizAttempts = pgTable('quiz_attempts', {
  id: serial('id').primaryKey(),
  quizId: integer('quiz_id')
    .references(() => quizzes.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  score: doublePrecision('score').notNull(),
  total: integer('total').notNull(),
  topicResults: jsonb('topic_results').$type<TopicResult[]>().notNull(),
  answers: jsonb('answers').$type<GradedAnswer[]>().notNull().default([]),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  completedAt: timestamp('completed_at').defaultNow().notNull(),
});

// 8. Study time sessions
export const studySessions = pgTable('study_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  noteId: integer('note_id').references(() => notes.id, { onDelete: 'set null' }),
  topic: text('topic').notNull().default('General Study'),
  durationSeconds: integer('duration_seconds').notNull(),
  startedAt: timestamp('started_at').defaultNow().notNull(),
});

// 9. Phase 2: Grounded chat messages citing page numbers
export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  noteId: integer('note_id')
    .references(() => notes.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  citedPages: jsonb('cited_pages').$type<number[]>().notNull().default([]),
  notFoundInNotes: boolean('not_found_in_notes').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Phase 2: Spaced-repetition flashcards (SM-2)
export const flashcards = pgTable('flashcards', {
  id: serial('id').primaryKey(),
  noteId: integer('note_id')
    .references(() => notes.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  front: text('front').notNull(),
  back: text('back').notNull(),
  sourcePage: integer('source_page'),
  easeFactor: doublePrecision('ease_factor').notNull().default(2.5),
  intervalDays: integer('interval_days').notNull().default(0),
  repetitions: integer('repetitions').notNull().default(0),
  nextReviewAt: timestamp('next_review_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Phase 2: Private study groups
export const studyGroups = pgTable('study_groups', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  inviteCode: text('invite_code').notNull().unique(),
  createdBy: integer('created_by')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12. Phase 2: Group membership (members-only access control)
export const groupMembers = pgTable(
  'group_members',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => studyGroups.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'), // 'owner' | 'member'
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('group_members_group_user_idx').on(table.groupId, table.userId)],
);

// 13. Phase 2: Notes shared into a study group (uploader-only delete)
export const groupSharedNotes = pgTable(
  'group_shared_notes',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => studyGroups.id, { onDelete: 'cascade' })
      .notNull(),
    noteId: integer('note_id')
      .references(() => notes.id, { onDelete: 'cascade' })
      .notNull(),
    uploadedBy: integer('uploaded_by')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sharedAt: timestamp('shared_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('group_shared_notes_group_note_idx').on(table.groupId, table.noteId)],
);

// 14. Phase 3: Speaking & communication coach sessions
export interface GrammarFix {
  original: string;
  suggestion: string;
  reason: string;
}

export const speakingSessions = pgTable('speaking_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  noteId: integer('note_id').references(() => notes.id, { onDelete: 'set null' }),
  topic: text('topic').notNull(),
  transcript: text('transcript').notNull(),
  durationSeconds: integer('duration_seconds').notNull(),
  wordsPerMinute: integer('words_per_minute').notNull(),
  fillerWordCounts: jsonb('filler_word_counts').$type<Record<string, number>>().notNull(),
  clarityScore: integer('clarity_score').notNull(), // 0-100 rubric from notes alignment & structure
  grammarFeedback: jsonb('grammar_feedback').$type<GrammarFix[]>().notNull(),
  accuracyFeedback: text('accuracy_feedback').notNull(),
  overallTips: jsonb('overall_tips').$type<string[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 15. Phase 3: Idempotent offline sync log
export const syncLogs = pgTable('sync_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  clientEventId: text('client_event_id').notNull().unique(),
  eventType: text('event_type').notNull(),
  syncedAt: timestamp('synced_at').defaultNow().notNull(),
});

// 16. Study group normal messaging (members-only real-time chat)
export const groupMessages = pgTable('group_messages', {
  id: serial('id').primaryKey(),
  groupId: integer('group_id')
    .references(() => studyGroups.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  clientMessageId: text('client_message_id').unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 17. Private student document vault (marks card, Aadhaar, ID card, certificates)
export const studentDocuments = pgTable('student_documents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  category: text('category').notNull().default('other'), // 'marks_card' | 'aadhaar' | 'id_card' | 'certificate' | 'other'
  mimeType: text('mime_type').notNull(),
  originalFilename: text('original_filename').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull(),
  fileDataUrl: text('file_data_url').notNull(),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 18. Parent contact & read-only tracking access code
export const parentLinks = pgTable('parent_links', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  parentName: text('parent_name').notNull().default(''),
  relationship: text('relationship').notNull().default('Parent'),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  accessCode: text('access_code').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 19. Parent reminder & progress messages
export const parentReminders = pgTable('parent_reminders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  message: text('message').notNull(),
  category: text('category').notNull().default('reminder'), // 'reminder' | 'progress' | 'exam' | 'attendance'
  status: text('status').notNull().default('sent'), // 'sent' | 'read'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 20. Current year/semester class timetable & personal study timetable
export const timetableEntries = pgTable('timetable_entries', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  scheduleType: text('schedule_type').notNull().default('class'), // 'class' | 'study'
  termLabel: text('term_label').notNull().default('Current Semester'),
  dayOfWeek: text('day_of_week').notNull(), // 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'
  startTime: text('start_time').notNull(), // 'HH:MM'
  endTime: text('end_time').notNull(), // 'HH:MM'
  subject: text('subject').notNull(),
  details: text('details').notNull().default(''), // room / teacher / study goal
  completed: boolean('completed').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 21. Student mobile/social media usage & distraction tracking
export const appUsageLogs = pgTable('app_usage_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  appName: text('app_name').notNull(),
  category: text('category').notNull().default('social'), // 'social' | 'entertainment' | 'gaming' | 'messaging' | 'other'
  minutes: integer('minutes').notNull(),
  usageDate: text('usage_date').notNull(), // 'YYYY-MM-DD'
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
