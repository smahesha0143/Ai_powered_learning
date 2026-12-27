import type {
  AppUser,
  ChatMessage,
  DashboardData,
  NoteDetail,
  NoteListItem,
  OfflineBundle,
} from '../types.ts';

const DB_NAME = 'notescholar-offline-v2';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_QUEUE = 'syncQueue';

export type OfflineEventType =
  | 'flashcard_review'
  | 'study_session'
  | 'profile_update'
  | 'create_text_note';

export interface OfflineSyncEvent {
  clientEventId: string;
  eventType: OfflineEventType;
  payload: Record<string, unknown>;
  createdAt: string;
}

const LOCAL_USER_KEY = 'notescholar_cached_user_v1';

export function saveCachedUserSummary(user: AppUser): void {
  try {
    localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedUserSummary(): AppUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AppUser;
  } catch {
    return null;
  }
}

export function clearCachedUserSummary(): void {
  try {
    localStorage.removeItem(LOCAL_USER_KEY);
  } catch {
    // ignore
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'clientEventId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    tx.objectStore(STORE_KV).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveOfflineBundle(bundle: OfflineBundle): Promise<void> {
  await kvSet('bundle', bundle);
  if (bundle.profile) {
    saveCachedUserSummary(bundle.profile);
    await kvSet('profile', bundle.profile);
  }
}

export async function loadOfflineBundle(): Promise<OfflineBundle | null> {
  return kvGet<OfflineBundle>('bundle');
}

export async function saveOfflineDashboard(data: DashboardData): Promise<void> {
  await kvSet('dashboard', data);
}

export async function loadOfflineDashboard(): Promise<DashboardData | null> {
  return kvGet<DashboardData>('dashboard');
}

export async function saveOfflineProfile(user: AppUser): Promise<void> {
  saveCachedUserSummary(user);
  await kvSet('profile', user);
}

export async function loadOfflineProfile(): Promise<AppUser | null> {
  const fromDb = await kvGet<AppUser>('profile');
  return fromDb ?? loadCachedUserSummary();
}

export async function getOfflineNotesList(): Promise<NoteListItem[]> {
  const bundle = await loadOfflineBundle();
  if (!bundle || !Array.isArray(bundle.notes)) return [];
  const now = new Date();
  return bundle.notes.map((n) => ({
    id: n.id,
    title: n.title,
    subject: n.subject,
    sourceType: n.sourceType ?? 'text',
    originalFilename: null,
    pageCount: n.pageCount,
    createdAt: n.createdAt ?? bundle.syncedAt,
    hasSummary: Boolean(n.summary),
    quizCount: n.quizzes.length,
    flashcardCount: n.flashcards.length,
    dueFlashcards: n.flashcards.filter((c) => new Date(c.nextReviewAt) <= now).length,
  }));
}

export async function getOfflineNoteDetail(noteId: number): Promise<NoteDetail | null> {
  const bundle = await loadOfflineBundle();
  if (!bundle) return null;
  const n = bundle.notes.find((item) => item.id === noteId);
  if (!n) return null;

  return {
    id: n.id,
    userId: bundle.profile?.id ?? 0,
    title: n.title,
    subject: n.subject,
    sourceType: n.sourceType ?? 'text',
    originalFilename: null,
    pageCount: n.pageCount,
    rawText: (n.pages ?? []).map((p) => p.content).join('\n\n'),
    createdAt: n.createdAt ?? bundle.syncedAt,
    isOwner: true,
    pages: n.pages ?? [],
    summary: n.summary,
    quizzes: n.quizzes.map((q) => ({
      id: q.id,
      noteId: n.id,
      title: q.title,
      questionCount: q.questions.length,
      createdAt: n.createdAt ?? bundle.syncedAt,
      bestScore: null,
      attemptCount: 0,
    })),
    flashcards: n.flashcards,
    chatMessages: n.chatMessages ?? [],
  };
}

export async function saveOfflineNoteDetail(detail: NoteDetail): Promise<void> {
  const existing = (await loadOfflineBundle()) ?? {
    syncedAt: new Date().toISOString(),
    notes: [],
  };
  const nextEntry = {
    id: detail.id,
    title: detail.title,
    subject: detail.subject,
    sourceType: detail.sourceType,
    pageCount: detail.pageCount,
    createdAt: detail.createdAt,
    pages: detail.pages,
    summary: detail.summary,
    flashcards: detail.flashcards,
    chatMessages: detail.chatMessages,
    quizzes: existing.notes.find((x) => x.id === detail.id)?.quizzes ?? [],
  };
  const idx = existing.notes.findIndex((x) => x.id === detail.id);
  const nextNotes = [...existing.notes];
  if (idx >= 0) {
    nextNotes[idx] = nextEntry;
  } else {
    nextNotes.unshift(nextEntry);
  }
  await kvSet('bundle', { ...existing, notes: nextNotes });
}

export async function addOfflineTextNote(
  title: string,
  subject: string,
  content: string,
): Promise<NoteListItem> {
  const existing = (await loadOfflineBundle()) ?? {
    syncedAt: new Date().toISOString(),
    notes: [],
  };
  const tempId = -Date.now();
  const paragraphs = content.trim().split(/\n\s*\n/);
  const pages: Array<{ id: number; noteId: number; pageNumber: number; content: string }> = [];
  let buf = '';
  for (const para of paragraphs) {
    if (buf && buf.length + para.length > 2500) {
      pages.push({ id: tempId - pages.length, noteId: tempId, pageNumber: pages.length + 1, content: buf.trim() });
      buf = para;
    } else {
      buf = buf ? `${buf}\n\n${para}` : para;
    }
  }
  if (buf.trim()) {
    pages.push({ id: tempId - pages.length, noteId: tempId, pageNumber: pages.length + 1, content: buf.trim() });
  }
  const nowIso = new Date().toISOString();
  existing.notes.unshift({
    id: tempId,
    title,
    subject,
    sourceType: 'text',
    pageCount: Math.max(1, pages.length),
    createdAt: nowIso,
    pages,
    summary: null,
    flashcards: [],
    chatMessages: [],
    quizzes: [],
  });
  await kvSet('bundle', existing);
  await enqueueSyncEvent('create_text_note', { title, subject, content });

  return {
    id: tempId,
    title,
    subject,
    sourceType: 'text',
    originalFilename: null,
    pageCount: Math.max(1, pages.length),
    createdAt: nowIso,
    hasSummary: false,
    quizCount: 0,
    flashcardCount: 0,
    dueFlashcards: 0,
  };
}

export async function appendOfflineChatMessages(
  noteId: number,
  messages: ChatMessage[],
): Promise<void> {
  const existing = await loadOfflineBundle();
  if (!existing) return;
  const target = existing.notes.find((n) => n.id === noteId);
  if (!target) return;
  target.chatMessages = [...(target.chatMessages ?? []), ...messages];
  await kvSet('bundle', existing);
}

export async function enqueueSyncEvent(
  eventType: OfflineEventType,
  payload: Record<string, unknown>,
): Promise<void> {
  const db = await openDb();
  const evt: OfflineSyncEvent = {
    clientEventId: `${eventType}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    eventType,
    payload,
    createdAt: new Date().toISOString(),
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(evt);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getQueuedSyncEvents(): Promise<OfflineSyncEvent[]> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineSyncEvent[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function clearQueuedSyncEvents(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    const store = tx.objectStore(STORE_QUEUE);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
