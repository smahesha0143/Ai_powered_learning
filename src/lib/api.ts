import { authFetch } from './firebase.ts';
import type {
  AppUsageLog,
  AppUser,
  ChatMessage,
  DashboardData,
  DocumentCategory,
  Flashcard,
  GroupMessage,
  GroupOnlineMember,
  NoteDetail,
  NoteListItem,
  NoteSummary,
  OfflineBundle,
  ParentLink,
  ParentPortalSnapshot,
  ParentReminder,
  ParentReminderCategory,
  QuizAttemptResult,
  QuizQuestion,
  QuizSummaryItem,
  SpeakingSession,
  StudentDocumentDetail,
  StudentDocumentMeta,
  StudentProfileInput,
  StudyGroupDetail,
  StudyGroupItem,
  TimetableDay,
  TimetableEntry,
  UsageCategory,
  VideoRecommendation,
} from '../types.ts';

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const raw = isJson ? await res.json().catch(() => null) : await res.text().catch(() => '');

  if (!res.ok) {
    const serverError =
      raw && typeof raw === 'object' && 'error' in raw && typeof raw.error === 'string'
        ? raw.error
        : '';
    throw new Error(serverError || `Request failed (${res.status}). Please try again.`);
  }

  if (!isJson || raw === null || typeof raw !== 'object') {
    throw new Error('Unexpected response from server. Please refresh and try again.');
  }

  return raw as T;
}

export const api = {
  async getMe(): Promise<AppUser> {
    const res = await authFetch('/api/me');
    const data = await parseJsonOrThrow<{ user?: AppUser }>(res);
    if (!data.user) throw new Error('Could not load your account details.');
    return data.user;
  },

  async updateProfile(payload: StudentProfileInput): Promise<AppUser> {
    const res = await authFetch('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ user?: AppUser }>(res);
    if (!data.user) throw new Error('Could not save your student profile.');
    return data.user;
  },

  async getDashboard(): Promise<DashboardData> {
    const res = await authFetch('/api/dashboard');
    const data = await parseJsonOrThrow<{ dashboard?: DashboardData }>(res);
    if (!data.dashboard) throw new Error('Could not load dashboard data.');
    return data.dashboard;
  },

  async logStudySession(payload: {
    noteId: number | null;
    topic: string;
    durationSeconds: number;
  }): Promise<void> {
    const res = await authFetch('/api/study-sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await parseJsonOrThrow(res);
  },

  async getNotes(): Promise<NoteListItem[]> {
    const res = await authFetch('/api/notes');
    const data = await parseJsonOrThrow<{ notes?: NoteListItem[] }>(res);
    if (!Array.isArray(data.notes)) return [];
    return data.notes.filter((n): n is NoteListItem => Boolean(n && typeof n.id === 'number'));
  },

  async getNote(id: number): Promise<NoteDetail> {
    const res = await authFetch(`/api/notes/${id}`);
    const data = await parseJsonOrThrow<{ note?: NoteDetail }>(res);
    if (!data.note) throw new Error('Could not load note details.');
    return data.note;
  },

  async createTextNote(payload: {
    title: string;
    subject: string;
    content: string;
  }): Promise<NoteListItem> {
    const res = await authFetch('/api/notes/create-text', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ note?: NoteListItem }>(res);
    if (!data.note || typeof data.note.id !== 'number') {
      throw new Error('Could not save your note. Please try again.');
    }
    return data.note;
  },

  async uploadPdfNote(file: File, title: string, subject: string): Promise<NoteListItem> {
    const formData = new FormData();
    formData.append('file', file);
    if (title.trim()) formData.append('title', title.trim());
    if (subject.trim()) formData.append('subject', subject.trim());
    const res = await authFetch('/api/notes/upload-pdf', {
      method: 'POST',
      body: formData,
    });
    const data = await parseJsonOrThrow<{ note?: NoteListItem }>(res);
    if (!data.note || typeof data.note.id !== 'number') {
      throw new Error('Could not save your uploaded PDF. Please try again.');
    }
    return data.note;
  },

  async deleteNote(id: number): Promise<void> {
    const res = await authFetch(`/api/notes/${id}`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  async generateSummary(noteId: number): Promise<NoteSummary> {
    const res = await authFetch(`/api/notes/${noteId}/summary`, { method: 'POST' });
    const data = await parseJsonOrThrow<{ summary: NoteSummary }>(res);
    return data.summary;
  },

  async generateQuiz(
    noteId: number,
    mcqCount: number,
    shortCount: number,
  ): Promise<{ quiz: QuizSummaryItem; questions: QuizQuestion[] }> {
    const res = await authFetch(`/api/notes/${noteId}/quizzes`, {
      method: 'POST',
      body: JSON.stringify({ mcqCount, shortCount }),
    });
    return parseJsonOrThrow(res);
  },

  async getQuiz(
    quizId: number,
  ): Promise<{ quiz: { id: number; noteId: number; title: string }; questions: QuizQuestion[] }> {
    const res = await authFetch(`/api/quizzes/${quizId}`);
    return parseJsonOrThrow(res);
  },

  async submitQuiz(
    quizId: number,
    answers: Record<string, string>,
    durationSeconds: number,
  ): Promise<QuizAttemptResult> {
    const res = await authFetch(`/api/quizzes/${quizId}/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers, durationSeconds }),
    });
    const data = await parseJsonOrThrow<{ result: QuizAttemptResult }>(res);
    return data.result;
  },

  async sendChat(
    noteId: number,
    message: string,
  ): Promise<{ userMessage: ChatMessage; assistantMessage: ChatMessage }> {
    const res = await authFetch(`/api/notes/${noteId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    return parseJsonOrThrow(res);
  },

  async clearChat(noteId: number): Promise<void> {
    const res = await authFetch(`/api/notes/${noteId}/chat`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  async generateFlashcards(noteId: number, count = 8): Promise<Flashcard[]> {
    const res = await authFetch(`/api/notes/${noteId}/flashcards/generate`, {
      method: 'POST',
      body: JSON.stringify({ count }),
    });
    const data = await parseJsonOrThrow<{ flashcards: Flashcard[] }>(res);
    return data.flashcards;
  },

  async createFlashcard(
    noteId: number,
    front: string,
    back: string,
    sourcePage: number | null,
  ): Promise<Flashcard> {
    const res = await authFetch(`/api/notes/${noteId}/flashcards`, {
      method: 'POST',
      body: JSON.stringify({ front, back, sourcePage }),
    });
    const data = await parseJsonOrThrow<{ flashcard: Flashcard }>(res);
    return data.flashcard;
  },

  async reviewFlashcard(
    cardId: number,
    rating: 'again' | 'hard' | 'good' | 'easy',
  ): Promise<Flashcard> {
    const res = await authFetch(`/api/flashcards/${cardId}/review`, {
      method: 'POST',
      body: JSON.stringify({ rating }),
    });
    const data = await parseJsonOrThrow<{ flashcard: Flashcard }>(res);
    return data.flashcard;
  },

  async deleteFlashcard(cardId: number): Promise<void> {
    const res = await authFetch(`/api/flashcards/${cardId}`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  async getGroups(): Promise<StudyGroupItem[]> {
    const res = await authFetch('/api/groups');
    const data = await parseJsonOrThrow<{ groups?: StudyGroupItem[] }>(res);
    return Array.isArray(data.groups) ? data.groups : [];
  },

  async createGroup(name: string, description: string): Promise<StudyGroupItem> {
    const res = await authFetch('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    });
    const data = await parseJsonOrThrow<{ group?: StudyGroupItem }>(res);
    if (!data.group) throw new Error('Could not create study group.');
    return data.group;
  },

  async joinGroup(inviteCode: string): Promise<{ groupId: number; name: string }> {
    const res = await authFetch('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    });
    return parseJsonOrThrow(res);
  },

  async getGroup(groupId: number): Promise<StudyGroupDetail> {
    const res = await authFetch(`/api/groups/${groupId}`);
    const data = await parseJsonOrThrow<{ group?: StudyGroupDetail }>(res);
    if (!data.group) throw new Error('Could not load study group.');
    return data.group;
  },

  async shareNoteToGroup(groupId: number, noteId: number): Promise<void> {
    const res = await authFetch(`/api/groups/${groupId}/share`, {
      method: 'POST',
      body: JSON.stringify({ noteId }),
    });
    await parseJsonOrThrow(res);
  },

  async removeSharedNote(groupId: number, sharedId: number): Promise<void> {
    const res = await authFetch(`/api/groups/${groupId}/notes/${sharedId}`, {
      method: 'DELETE',
    });
    await parseJsonOrThrow(res);
  },

  async getGroupMessages(
    groupId: number,
  ): Promise<{ messages: GroupMessage[]; onlineMembers: GroupOnlineMember[] }> {
    const res = await authFetch(`/api/groups/${groupId}/messages`);
    const data = await parseJsonOrThrow<{
      messages?: GroupMessage[];
      onlineMembers?: GroupOnlineMember[];
    }>(res);
    return {
      messages: Array.isArray(data.messages) ? data.messages : [],
      onlineMembers: Array.isArray(data.onlineMembers) ? data.onlineMembers : [],
    };
  },

  async sendGroupMessage(
    groupId: number,
    content: string,
    clientMessageId?: string,
  ): Promise<GroupMessage> {
    const res = await authFetch(`/api/groups/${groupId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content, clientMessageId }),
    });
    const data = await parseJsonOrThrow<{ message?: GroupMessage }>(res);
    if (!data.message) throw new Error('Could not send message.');
    return data.message;
  },

  async deleteGroupMessage(groupId: number, messageId: number): Promise<void> {
    const res = await authFetch(`/api/groups/${groupId}/messages/${messageId}`, {
      method: 'DELETE',
    });
    await parseJsonOrThrow(res);
  },

  async getSpeakingSessions(): Promise<SpeakingSession[]> {
    const res = await authFetch('/api/speaking');
    const data = await parseJsonOrThrow<{ sessions?: SpeakingSession[] }>(res);
    return Array.isArray(data.sessions) ? data.sessions : [];
  },

  async transcribeAudio(audioBlob: Blob, filename = 'explanation.webm'): Promise<string> {
    const formData = new FormData();
    formData.append('audio', audioBlob, filename);
    const res = await authFetch('/api/speaking/transcribe', {
      method: 'POST',
      body: formData,
    });
    const data = await parseJsonOrThrow<{ transcript?: string }>(res);
    return data.transcript ?? '';
  },

  async analyzeSpeaking(payload: {
    topic: string;
    transcript: string;
    durationSeconds: number;
    noteId: number | null;
  }): Promise<SpeakingSession> {
    const res = await authFetch('/api/speaking/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ session?: SpeakingSession }>(res);
    if (!data.session) throw new Error('Could not analyze speaking clip.');
    return data.session;
  },

  async deleteSpeakingSession(id: number): Promise<void> {
    const res = await authFetch(`/api/speaking/${id}`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  async getOfflineBundle(): Promise<OfflineBundle> {
    const res = await authFetch('/api/offline-bundle');
    const data = await parseJsonOrThrow<{ bundle?: OfflineBundle }>(res);
    if (!data.bundle) throw new Error('Could not prepare offline study pack.');
    return data.bundle;
  },

  async syncOfflineEvents(
    events: Array<{
      clientEventId: string;
      eventType: 'flashcard_review' | 'study_session' | 'profile_update' | 'create_text_note';
      payload: Record<string, unknown>;
    }>,
  ): Promise<number> {
    const res = await authFetch('/api/sync', {
      method: 'POST',
      body: JSON.stringify({ events }),
    });
    const data = await parseJsonOrThrow<{ syncedCount: number }>(res);
    return data.syncedCount;
  },

  // --- Private Document Vault ---
  async getDocuments(): Promise<StudentDocumentMeta[]> {
    const res = await authFetch('/api/documents');
    const data = await parseJsonOrThrow<{ documents?: StudentDocumentMeta[] }>(res);
    return Array.isArray(data.documents) ? data.documents : [];
  },

  async getDocument(id: number): Promise<StudentDocumentDetail> {
    const res = await authFetch(`/api/documents/${id}`);
    const data = await parseJsonOrThrow<{ document?: StudentDocumentDetail }>(res);
    if (!data.document) throw new Error('Could not open document.');
    return data.document;
  },

  async uploadDocument(
    file: File,
    title: string,
    category: DocumentCategory,
    notes: string,
  ): Promise<StudentDocumentMeta> {
    const formData = new FormData();
    formData.append('file', file);
    if (title.trim()) formData.append('title', title.trim());
    formData.append('category', category);
    if (notes.trim()) formData.append('notes', notes.trim());
    const res = await authFetch('/api/documents', {
      method: 'POST',
      body: formData,
    });
    const data = await parseJsonOrThrow<{ document?: StudentDocumentMeta }>(res);
    if (!data.document) throw new Error('Could not save document.');
    return data.document;
  },

  async deleteDocument(id: number): Promise<void> {
    const res = await authFetch(`/api/documents/${id}`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  // --- Parent Tracking & Reminders ---
  async getParentSettings(): Promise<{ parentLink: ParentLink; reminders: ParentReminder[] }> {
    const res = await authFetch('/api/parent-settings');
    const data = await parseJsonOrThrow<{
      parentLink?: ParentLink;
      reminders?: ParentReminder[];
    }>(res);
    if (!data.parentLink) throw new Error('Could not load parent details.');
    return {
      parentLink: data.parentLink,
      reminders: Array.isArray(data.reminders) ? data.reminders : [],
    };
  },

  async updateParentSettings(payload: {
    parentName: string;
    relationship: string;
    phone: string;
    email: string;
  }): Promise<ParentLink> {
    const res = await authFetch('/api/parent-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ parentLink?: ParentLink }>(res);
    if (!data.parentLink) throw new Error('Could not save parent details.');
    return data.parentLink;
  },

  async regenerateParentCode(): Promise<string> {
    const res = await authFetch('/api/parent-settings/regenerate-code', {
      method: 'POST',
    });
    const data = await parseJsonOrThrow<{ accessCode?: string }>(res);
    if (!data.accessCode) throw new Error('Could not generate new code.');
    return data.accessCode;
  },

  async createParentReminder(
    message: string,
    category: ParentReminderCategory,
  ): Promise<ParentReminder> {
    const res = await authFetch('/api/parent-reminders', {
      method: 'POST',
      body: JSON.stringify({ message, category }),
    });
    const data = await parseJsonOrThrow<{ reminder?: ParentReminder }>(res);
    if (!data.reminder) throw new Error('Could not send reminder.');
    return data.reminder;
  },

  async deleteParentReminder(id: number): Promise<void> {
    const res = await authFetch(`/api/parent-reminders/${id}`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  // Public read-only Parent Portal (no auth header)
  async getParentPortal(code: string): Promise<ParentPortalSnapshot> {
    const safeCode = encodeURIComponent(code.trim().toUpperCase());
    const res = await fetch(`/api/parent-portal/${safeCode}`);
    const data = await parseJsonOrThrow<{ snapshot?: ParentPortalSnapshot }>(res);
    if (!data.snapshot) throw new Error('Could not load parent portal.');
    return data.snapshot;
  },

  async markParentReminderRead(code: string, reminderId: number): Promise<void> {
    const safeCode = encodeURIComponent(code.trim().toUpperCase());
    const res = await fetch(`/api/parent-portal/${safeCode}/reminders/${reminderId}/read`, {
      method: 'POST',
    });
    await parseJsonOrThrow(res);
  },

  // --- Timetables ---
  async getTimetable(): Promise<TimetableEntry[]> {
    const res = await authFetch('/api/timetable');
    const data = await parseJsonOrThrow<{ entries?: TimetableEntry[] }>(res);
    return Array.isArray(data.entries) ? data.entries : [];
  },

  async createTimetableEntry(payload: {
    scheduleType: 'class' | 'study';
    termLabel: string;
    dayOfWeek: TimetableDay;
    startTime: string;
    endTime: string;
    subject: string;
    details: string;
  }): Promise<TimetableEntry> {
    const res = await authFetch('/api/timetable', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ entry?: TimetableEntry }>(res);
    if (!data.entry) throw new Error('Could not save timetable slot.');
    return data.entry;
  },

  async updateTimetableEntry(
    id: number,
    payload: Partial<Pick<TimetableEntry, 'completed' | 'subject' | 'details'>>,
  ): Promise<TimetableEntry> {
    const res = await authFetch(`/api/timetable/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ entry?: TimetableEntry }>(res);
    if (!data.entry) throw new Error('Could not update timetable slot.');
    return data.entry;
  },

  async deleteTimetableEntry(id: number): Promise<void> {
    const res = await authFetch(`/api/timetable/${id}`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  // --- Mobile / Social Media Usage Logs ---
  async getUsageLogs(): Promise<AppUsageLog[]> {
    const res = await authFetch('/api/usage');
    const data = await parseJsonOrThrow<{ logs?: AppUsageLog[] }>(res);
    return Array.isArray(data.logs) ? data.logs : [];
  },

  async createUsageLog(payload: {
    appName: string;
    category: UsageCategory;
    minutes: number;
    usageDate?: string;
    note?: string;
  }): Promise<AppUsageLog> {
    const res = await authFetch('/api/usage', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ log?: AppUsageLog }>(res);
    if (!data.log) throw new Error('Could not save screen time log.');
    return data.log;
  },

  async deleteUsageLog(id: number): Promise<void> {
    const res = await authFetch(`/api/usage/${id}`, { method: 'DELETE' });
    await parseJsonOrThrow(res);
  },

  // --- Easy AI Assistant Chat ---
  async askEasyAssistant(
    message: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
  ): Promise<string> {
    const res = await authFetch('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ message, history }),
    });
    const data = await parseJsonOrThrow<{ answer?: string }>(res);
    return data.answer ?? "I couldn't generate a reply right now. Please try again.";
  },

  // --- Topic-Based YouTube Video Recommendations ---
  async recommendVideos(payload: {
    topic: string;
    level: 'beginner' | 'exam_prep' | 'deep_dive';
    language: string;
  }): Promise<{ summary: string; videos: VideoRecommendation[] }> {
    const res = await authFetch('/api/videos/recommend', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{
      summary?: string;
      videos?: VideoRecommendation[];
    }>(res);
    return {
      summary: data.summary ?? '',
      videos: Array.isArray(data.videos) ? data.videos : [],
    };
  },
};
