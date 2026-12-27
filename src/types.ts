export interface AppUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  age: number | null;
  course: string;
  studyYear: string;
  interestedField: string;
  favoriteSubject: string;
  profileCompleted: boolean;
}

export interface StudentProfileInput {
  fullName: string;
  age: number | null;
  course: string;
  studyYear: string;
  interestedField: string;
  favoriteSubject: string;
}

export interface ImportantTerm {
  term: string;
  definition: string;
  page?: number | null;
}

export interface NotePage {
  id: number;
  noteId: number;
  pageNumber: number;
  content: string;
}

export interface NoteSummary {
  id: number;
  noteId: number;
  overview: string;
  keyPoints: string[];
  importantTerms: ImportantTerm[];
  createdAt: string;
}

export interface NoteListItem {
  id: number;
  title: string;
  subject: string;
  sourceType: 'pdf' | 'text';
  originalFilename: string | null;
  pageCount: number;
  createdAt: string;
  hasSummary: boolean;
  quizCount: number;
  flashcardCount: number;
  dueFlashcards: number;
}

export interface QuizQuestion {
  id: number;
  quizId: number;
  questionType: 'mcq' | 'short';
  topic: string;
  prompt: string;
  options: string[] | null;
  correctAnswer?: string;
  explanation?: string;
  sourcePage: number | null;
}

export interface QuizSummaryItem {
  id: number;
  noteId: number;
  title: string;
  questionCount: number;
  createdAt: string;
  bestScore: number | null;
  attemptCount: number;
}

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

export interface QuizAttemptResult {
  id: number;
  quizId: number;
  score: number;
  total: number;
  percent: number;
  topicResults: TopicResult[];
  answers: GradedAnswer[];
  durationSeconds: number;
  completedAt: string;
  questions: Array<QuizQuestion & { correctAnswer: string; explanation: string }>;
}

export interface ChatMessage {
  id: number;
  noteId: number;
  role: 'user' | 'assistant';
  content: string;
  citedPages: number[];
  notFoundInNotes: boolean;
  createdAt: string;
}

export interface Flashcard {
  id: number;
  noteId: number;
  front: string;
  back: string;
  sourcePage: number | null;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
}

export interface NoteDetail {
  id: number;
  userId: number;
  title: string;
  subject: string;
  sourceType: 'pdf' | 'text';
  originalFilename: string | null;
  pageCount: number;
  rawText: string;
  createdAt: string;
  isOwner: boolean;
  pages: NotePage[];
  summary: NoteSummary | null;
  quizzes: QuizSummaryItem[];
  flashcards: Flashcard[];
  chatMessages: ChatMessage[];
}

export interface DashboardData {
  totalNotes: number;
  totalQuizzesTaken: number;
  averageScorePercent: number;
  totalStudyMinutes: number;
  dueFlashcards: number;
  weakTopics: Array<{
    topic: string;
    accuracy: number;
    correct: number;
    total: number;
  }>;
  recentAttempts: Array<{
    id: number;
    quizId: number;
    quizTitle: string;
    noteId: number;
    noteTitle: string;
    score: number;
    total: number;
    percent: number;
    completedAt: string;
  }>;
  dailyStudy: Array<{
    date: string;
    label: string;
    minutes: number;
  }>;
  scoreTrend: Array<{
    label: string;
    percent: number;
  }>;
  usageSummary?: {
    todayDistractionMinutes: number;
    weekDistractionMinutes: number;
    weekStudyMinutes: number;
    byApp: Array<{
      appName: string;
      category: string;
      minutes: number;
    }>;
    dailyComparison: Array<{
      date: string;
      label: string;
      studyMinutes: number;
      distractionMinutes: number;
    }>;
  };
}

export interface StudyGroupItem {
  id: number;
  name: string;
  description: string;
  inviteCode: string;
  role: string;
  memberCount: number;
  sharedNoteCount: number;
  createdAt: string;
}

export interface StudyGroupDetail {
  id: number;
  name: string;
  description: string;
  inviteCode: string;
  myRole: string;
  members: Array<{
    id: number;
    fullName: string;
    email: string;
    role: string;
    joinedAt: string;
  }>;
  sharedNotes: Array<{
    sharedId: number;
    noteId: number;
    title: string;
    subject: string;
    pageCount: number;
    uploadedByName: string;
    uploadedByMe: boolean;
    sharedAt: string;
  }>;
}

export interface GroupMessage {
  id: number;
  groupId: number;
  userId: number;
  senderName: string;
  content: string;
  isMine: boolean;
  clientMessageId?: string | null;
  createdAt: string;
}

export interface GroupOnlineMember {
  userId: number;
  fullName: string;
}

export interface GrammarFix {
  original: string;
  suggestion: string;
  reason: string;
}

export interface SpeakingSession {
  id: number;
  noteId: number | null;
  noteTitle?: string | null;
  topic: string;
  transcript: string;
  durationSeconds: number;
  wordsPerMinute: number;
  fillerWordCounts: Record<string, number>;
  clarityScore: number;
  grammarFeedback: GrammarFix[];
  accuracyFeedback: string;
  overallTips: string[];
  createdAt: string;
}

export interface OfflineBundle {
  syncedAt: string;
  profile?: AppUser;
  notes: Array<{
    id: number;
    title: string;
    subject: string;
    sourceType?: 'pdf' | 'text';
    pageCount: number;
    createdAt?: string;
    pages: NotePage[];
    summary: NoteSummary | null;
    flashcards: Flashcard[];
    chatMessages?: ChatMessage[];
    quizzes: Array<{
      id: number;
      title: string;
      questions: Array<QuizQuestion & { correctAnswer: string; explanation: string }>;
    }>;
  }>;
}

export type DocumentCategory = 'marks_card' | 'aadhaar' | 'id_card' | 'certificate' | 'other';

export interface StudentDocumentMeta {
  id: number;
  title: string;
  category: DocumentCategory;
  mimeType: string;
  originalFilename: string;
  fileSizeBytes: number;
  notes: string;
  createdAt: string;
}

export interface StudentDocumentDetail extends StudentDocumentMeta {
  fileDataUrl: string;
}

export interface ParentLink {
  id: number;
  parentName: string;
  relationship: string;
  phone: string;
  email: string;
  accessCode: string;
  updatedAt: string;
}

export type ParentReminderCategory = 'reminder' | 'progress' | 'exam' | 'attendance';

export interface ParentReminder {
  id: number;
  message: string;
  category: ParentReminderCategory;
  status: 'sent' | 'read';
  createdAt: string;
}

export interface ParentPortalSnapshot {
  student: {
    fullName: string;
    course: string;
    studyYear: string;
    favoriteSubject: string;
  };
  parentName: string;
  stats: {
    totalNotes: number;
    totalQuizzesTaken: number;
    averageScorePercent: number;
    weekStudyMinutes: number;
    weekDistractionMinutes: number;
    todayDistractionMinutes: number;
  };
  weakTopics: Array<{
    topic: string;
    accuracy: number;
    correct: number;
    total: number;
  }>;
  recentAttempts: Array<{
    noteTitle: string;
    percent: number;
    score: number;
    total: number;
    completedAt: string;
  }>;
  upcomingTimetable: TimetableEntry[];
  reminders: ParentReminder[];
}

export type TimetableDay = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export interface TimetableEntry {
  id: number;
  scheduleType: 'class' | 'study';
  termLabel: string;
  dayOfWeek: TimetableDay;
  startTime: string;
  endTime: string;
  subject: string;
  details: string;
  completed: boolean;
  createdAt: string;
}

export type UsageCategory = 'social' | 'entertainment' | 'gaming' | 'messaging' | 'other';

export interface AppUsageLog {
  id: number;
  appName: string;
  category: UsageCategory;
  minutes: number;
  usageDate: string;
  note: string;
  createdAt: string;
}

export interface EasyChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  mode: 'online' | 'offline';
  createdAt: string;
}

export interface VideoRecommendation {
  id: string;
  title: string;
  channel: string;
  reason: string;
  url: string;
  youtubeId: string | null;
  searchQuery: string;
  topic: string;
  isDirectVideo: boolean;
  savedAt?: string;
}

