import { useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, Send, Trash2 } from 'lucide-react';
import { api } from '../lib/api.ts';
import { auth } from '../lib/firebase.ts';
import type { GroupMessage, GroupOnlineMember } from '../types.ts';

interface GroupChatPanelProps {
  groupId: number;
  groupName: string;
  currentUserId: number;
  isOffline: boolean;
}

function cacheKey(groupId: number) {
  return `notescholar_group_chat_${groupId}`;
}

function readCachedMessages(groupId: number): GroupMessage[] {
  try {
    const raw = localStorage.getItem(cacheKey(groupId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GroupMessage[]) : [];
  } catch {
    return [];
  }
}

function writeCachedMessages(groupId: number, msgs: GroupMessage[]): void {
  try {
    localStorage.setItem(cacheKey(groupId), JSON.stringify(msgs.slice(-150)));
  } catch {
    // ignore storage errors
  }
}

function mergeMessageIdempotent(
  list: GroupMessage[],
  incoming: GroupMessage,
  currentUserId: number,
): GroupMessage[] {
  const normalized: GroupMessage = {
    ...incoming,
    isMine: currentUserId > 0 ? incoming.userId === currentUserId : incoming.isMine,
  };
  const existingIdx = list.findIndex(
    (m) =>
      m.id === normalized.id ||
      (Boolean(normalized.clientMessageId) && m.clientMessageId === normalized.clientMessageId),
  );
  if (existingIdx >= 0) {
    const next = [...list];
    next[existingIdx] = normalized;
    return next;
  }
  return [...list, normalized];
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function GroupChatPanel({
  groupId,
  groupName,
  currentUserId,
  isOffline,
}: GroupChatPanelProps) {
  const [messages, setMessages] = useState<GroupMessage[]>(() => readCachedMessages(groupId));
  const [onlineMembers, setOnlineMembers] = useState<GroupOnlineMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // Persist messages cache locally
  useEffect(() => {
    if (messages.length > 0) {
      writeCachedMessages(groupId, messages);
    }
  }, [groupId, messages]);

  // Initial load + WebSocket room connection
  useEffect(() => {
    let active = true;
    let attempt = 0;

    const loadHistory = async () => {
      setLoading(true);
      setError(null);
      if (isOffline) {
        setMessages(readCachedMessages(groupId));
        setLoading(false);
        return;
      }
      try {
        const res = await api.getGroupMessages(groupId);
        if (!active) return;
        setMessages(res.messages);
        setOnlineMembers(res.onlineMembers);
        writeCachedMessages(groupId, res.messages);
      } catch (err) {
        if (!active) return;
        const cached = readCachedMessages(groupId);
        if (cached.length > 0) {
          setMessages(cached);
        } else {
          setError(err instanceof Error ? err.message : 'Could not load group chat.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    const connectWs = async () => {
      if (!active || isOffline) return;
      const user = auth.currentUser;
      if (!user) return;
      try {
        const token = await user.getIdToken();
        if (!active) return;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws/groups`);
        wsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          ws.send(JSON.stringify({ type: 'auth', token, groupId }));
          if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25000);
        };

        ws.onmessage = (event) => {
          if (!active) return;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }

          if (payload.type === 'ready') {
            setWsConnected(true);
            if (Array.isArray(payload.onlineMembers)) {
              setOnlineMembers(payload.onlineMembers as GroupOnlineMember[]);
            }
          } else if (payload.type === 'presence:update') {
            if (Array.isArray(payload.onlineMembers)) {
              setOnlineMembers(payload.onlineMembers as GroupOnlineMember[]);
            }
          } else if (payload.type === 'message:created' && payload.message) {
            const incoming = payload.message as GroupMessage;
            setMessages((prev) => mergeMessageIdempotent(prev, incoming, currentUserId));
          } else if (payload.type === 'message:deleted' && typeof payload.messageId === 'number') {
            setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
          } else if (payload.type === 'error' && typeof payload.message === 'string') {
            setError(payload.message);
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          if (pingTimerRef.current) {
            window.clearInterval(pingTimerRef.current);
            pingTimerRef.current = null;
          }
          wsRef.current = null;
          if (!active || isOffline) return;
          const delay = Math.min(15000, 1000 * Math.pow(2, attempt++));
          reconnectTimerRef.current = window.setTimeout(() => {
            connectWs();
          }, delay);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        // Fallback REST send still works seamlessly
      }
    };

    loadHistory();
    connectWs();

    return () => {
      active = false;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [groupId, isOffline, currentUserId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending || isOffline) return;
    setInput('');
    setSending(true);
    setError(null);

    const clientMessageId = `msg-${currentUserId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && wsConnected) {
        ws.send(JSON.stringify({ type: 'message:send', content: text, clientMessageId }));
      } else {
        const sent = await api.sendGroupMessage(groupId, text, clientMessageId);
        setMessages((prev) => mergeMessageIdempotent(prev, sent, currentUserId));
      }
    } catch (err) {
      setInput(text);
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (messageId: number) => {
    setError(null);
    try {
      await api.deleteGroupMessage(groupId, messageId);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete message.');
    }
  };

  const onlineText =
    isOffline
      ? 'Offline — showing saved messages'
      : onlineMembers.length > 0
        ? `${onlineMembers.length} ${onlineMembers.length === 1 ? 'member' : 'members'} in chat`
        : wsConnected
          ? 'Connected live'
          : 'Connecting...';

  return (
    <div className="bg-white border border-slate-200 rounded-xl flex flex-col h-[520px]">
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-slate-900 truncate">
            {groupName} chat
          </h2>
          <p className="text-xs text-slate-500">{onlineText}</p>
        </div>
        {onlineMembers.length > 1 && (
          <p className="hidden sm:block text-xs text-slate-500 truncate max-w-[240px]">
            {onlineMembers.map((m) => m.fullName.split(' ')[0]).join(', ')}
          </p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
        {loading ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-500 gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading messages...
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
            <MessageSquare className="w-8 h-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-700">No messages yet</p>
            <p className="text-xs text-slate-500 max-w-xs">
              Start the conversation with your study group members here.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.isMine ? 'items-end' : 'items-start'}`}
            >
              <div className="flex items-center gap-2 mb-1 px-1">
                <span className="text-[11px] font-medium text-slate-600">
                  {msg.isMine ? 'You' : msg.senderName}
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {formatTime(msg.createdAt)}
                </span>
              </div>
              <div className="group flex items-end gap-1.5 max-w-[85%]">
                {msg.isMine && !isOffline && (
                  <button
                    type="button"
                    onClick={() => handleDelete(msg.id)}
                    aria-label="Delete message"
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 text-slate-400 hover:text-red-600 rounded-lg transition-opacity cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <div
                  className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    msg.isMine
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <p className="mx-4 mb-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      <form
        onSubmit={handleSend}
        className="p-3 sm:p-4 border-t border-slate-200 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isOffline || sending}
          maxLength={2000}
          placeholder={
            isOffline ? 'Reconnect to send messages to the group' : 'Write a message to the group...'
          }
          className="flex-1 min-h-[44px] px-4 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 focus:bg-white"
        />
        <button
          type="submit"
          disabled={isOffline || sending || !input.trim()}
          aria-label="Send message"
          className="min-h-[44px] px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5 text-sm font-medium shrink-0 cursor-pointer"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
