import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  FileText,
  MessageSquare,
  Plus,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { GroupChatPanel } from './GroupChatPanel.tsx';
import type { NoteListItem, StudyGroupDetail, StudyGroupItem } from '../types.ts';

interface StudyGroupsViewProps {
  myNotes: NoteListItem[];
  currentUserId?: number;
  isOffline?: boolean;
  onOpenNote: (noteId: number) => void;
}

type GroupTab = 'chat' | 'notes' | 'members';

export function StudyGroupsView({
  myNotes,
  currentUserId = 0,
  isOffline = false,
  onOpenNote,
}: StudyGroupsViewProps) {
  const [groups, setGroups] = useState<StudyGroupItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<StudyGroupDetail | null>(null);
  const [groupTab, setGroupTab] = useState<GroupTab>('chat');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create & Join form state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [shareNoteId, setShareNoteId] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);

  const loadGroups = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getGroups();
      setGroups(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load study groups.');
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (id: number) => {
    setError(null);
    try {
      const d = await api.getGroup(id);
      setDetail(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open study group.');
      setSelectedId(null);
    }
  };

  useEffect(() => {
    loadGroups();
  }, []);

  useEffect(() => {
    if (selectedId) {
      setGroupTab('chat');
      loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newName.trim().length < 2) return;
    setError(null);
    try {
      const created = await api.createGroup(newName.trim(), newDesc.trim());
      setNewName('');
      setNewDesc('');
      setGroups([created, ...groups]);
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create study group.');
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setError(null);
    try {
      const res = await api.joinGroup(joinCode.trim());
      setJoinCode('');
      setNotice(`Joined “${res.name}”.`);
      window.setTimeout(() => setNotice(null), 3000);
      await loadGroups();
      setSelectedId(res.groupId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join group.');
    }
  };

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !shareNoteId) return;
    setError(null);
    try {
      await api.shareNoteToGroup(detail.id, Number(shareNoteId));
      setShareNoteId('');
      setNotice('Note shared with group.');
      window.setTimeout(() => setNotice(null), 2500);
      await loadDetail(detail.id);
      await loadGroups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to share note.');
    }
  };

  const handleRemoveShared = async (sharedId: number) => {
    if (!detail) return;
    setError(null);
    try {
      await api.removeSharedNote(detail.id, sharedId);
      await loadDetail(detail.id);
      await loadGroups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Only the uploader can remove this note.');
    }
  };

  const copyInvite = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (selectedId && detail) {
    return (
      <div className="space-y-6">
        <button
          onClick={() => setSelectedId(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          All study groups
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">{detail.name}</h1>
            {detail.description && (
              <p className="mt-1 text-sm text-slate-600">{detail.description}</p>
            )}
            <p className="mt-1.5 text-xs text-slate-500">
              {detail.members.length} {detail.members.length === 1 ? 'member' : 'members'} ·{' '}
              {detail.sharedNotes.length} shared{' '}
              {detail.sharedNotes.length === 1 ? 'note' : 'notes'} · Members-only access
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <span className="text-slate-500 mr-2">Invite code</span>
              <span className="font-mono font-semibold text-slate-900">{detail.inviteCode}</span>
            </div>
            <button
              onClick={() => copyInvite(detail.inviteCode)}
              aria-label="Copy invite code"
              className="min-h-[38px] px-3 bg-white border border-slate-200 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer flex items-center gap-1 text-xs font-medium"
            >
              {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        {error && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
            {error}
          </p>
        )}
        {notice && (
          <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
            {notice}
          </p>
        )}

        {/* Group tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
          {(
            [
              { id: 'chat', label: 'Group chat', icon: MessageSquare },
              { id: 'notes', label: `Shared notes (${detail.sharedNotes.length})`, icon: FileText },
              { id: 'members', label: `Members (${detail.members.length})`, icon: Users },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = groupTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setGroupTab(t.id)}
                className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {groupTab === 'chat' && (
          <GroupChatPanel
            groupId={detail.id}
            groupName={detail.name}
            currentUserId={currentUserId}
            isOffline={isOffline}
          />
        )}

        {groupTab === 'notes' && (
          <div className="space-y-4">
            {/* Share a note form */}
            <form
              onSubmit={handleShare}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center gap-3"
            >
              <select
                value={shareNoteId}
                onChange={(e) => setShareNoteId(e.target.value)}
                className="flex-1 min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">Choose one of your notes to share...</option>
                {myNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title} ({n.subject})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!shareNoteId || isOffline}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                Share note
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h2 className="font-display text-base font-semibold text-slate-900 mb-4">
                Shared notes
              </h2>
              {detail.sharedNotes.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  No notes shared yet. Share one of your notes above so group members can study it.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {detail.sharedNotes.map((sn) => (
                    <div key={sn.sharedId} className="py-3.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <button
                          onClick={() => onOpenNote(sn.noteId)}
                          className="text-sm font-semibold text-slate-900 hover:text-blue-700 text-left truncate block cursor-pointer"
                        >
                          {sn.title}
                        </button>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {sn.subject} · {sn.pageCount} pages · Shared by{' '}
                          {sn.uploadedByMe ? 'you' : sn.uploadedByName}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => onOpenNote(sn.noteId)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 whitespace-nowrap cursor-pointer"
                        >
                          Study <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        {sn.uploadedByMe && (
                          <button
                            onClick={() => handleRemoveShared(sn.sharedId)}
                            aria-label="Remove note you uploaded"
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {groupTab === 'members' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="font-display text-base font-semibold text-slate-900 mb-4">Members</h2>
            <div className="divide-y divide-slate-100">
              {detail.members.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{m.fullName}</p>
                    <p className="text-xs text-slate-500 truncate">{m.email}</p>
                  </div>
                  <span className="text-xs text-slate-500 capitalize shrink-0">{m.role}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Study groups
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Private groups where only members can view shared notes and only uploaders can remove them.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {notice}
        </p>
      )}

      {/* Create or join */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">Create a group</h2>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Group name (e.g. Organic Chemistry Lab)"
            className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Short description (optional)"
            className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            disabled={newName.trim().length < 2}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create group
          </button>
        </form>

        <form
          onSubmit={handleJoin}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Join with invite code
            </h2>
            <p className="text-xs text-slate-500">
              Ask a classmate for their group’s invite code (for example, NS-4K9P2R).
            </p>
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="NS-XXXXXX"
              className="w-full min-h-[42px] px-3 text-sm font-mono uppercase border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <button
              type="submit"
              disabled={!joinCode.trim()}
              className="min-h-[42px] px-4 text-sm font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              Join group
            </button>
          </div>
        </form>
      </div>

      {/* Groups list */}
      <div>
        <h2 className="font-display text-base font-semibold text-slate-900 mb-3">Your groups</h2>
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
            <Users className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">
              You haven’t joined any study groups yet. Create one above or enter an invite code.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {groups.map((g) => (
              <button
                key={g.id}
                onClick={() => setSelectedId(g.id)}
                className="text-left bg-white border border-slate-200 hover:border-blue-500 rounded-xl p-5 transition-colors cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-base font-semibold text-slate-900 truncate">
                    {g.name}
                  </span>
                  <span className="font-mono text-xs text-slate-500 shrink-0">{g.inviteCode}</span>
                </div>
                {g.description && (
                  <p className="text-sm text-slate-600 line-clamp-1">{g.description}</p>
                )}
                <p className="text-xs text-slate-500 tabular-nums">
                  {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'} · {g.sharedNoteCount}{' '}
                  shared {g.sharedNoteCount === 1 ? 'note' : 'notes'} · {g.role}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
