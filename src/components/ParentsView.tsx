import { useEffect, useState } from 'react';
import {
  BellRing,
  Check,
  Copy,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  AppUser,
  DashboardData,
  ParentLink,
  ParentReminder,
  ParentReminderCategory,
} from '../types.ts';

interface ParentsViewProps {
  user: AppUser | null;
  dashboard: DashboardData | null;
  isOffline: boolean;
  onOpenPortalPreview: (code: string) => void;
}

const REMINDER_CATEGORIES: Array<{ value: ParentReminderCategory; label: string }> = [
  { value: 'reminder', label: 'General reminder' },
  { value: 'progress', label: 'Weekly progress' },
  { value: 'exam', label: 'Exam alert' },
  { value: 'attendance', label: 'Class / study update' },
];

export function ParentsView({
  user,
  dashboard,
  isOffline,
  onOpenPortalPreview,
}: ParentsViewProps) {
  const [parentLink, setParentLink] = useState<ParentLink | null>(null);
  const [reminders, setReminders] = useState<ParentReminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [parentName, setParentName] = useState('');
  const [relationship, setRelationship] = useState('Parent');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const [reminderText, setReminderText] = useState('');
  const [reminderCat, setReminderCat] = useState<ParentReminderCategory>('reminder');
  const [sending, setSending] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3000);
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API may be blocked in some contexts
    }
  };

  const loadSettings = async () => {
    setLoading(true);
    setError(null);
    if (isOffline) {
      setLoading(false);
      return;
    }
    try {
      const data = await api.getParentSettings();
      setParentLink(data.parentLink);
      setReminders(data.reminders);
      setParentName(data.parentLink.parentName);
      setRelationship(data.parentLink.relationship || 'Parent');
      setPhone(data.parentLink.phone);
      setEmail(data.parentLink.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load parent tracker settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, [isOffline]);

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingContact(true);
    setError(null);
    try {
      const updated = await api.updateParentSettings({
        parentName: parentName.trim(),
        relationship: relationship.trim() || 'Parent',
        phone: phone.trim(),
        email: email.trim(),
      });
      setParentLink(updated);
      flashNotice('Parent contact details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save parent details.');
    } finally {
      setSavingContact(false);
    }
  };

  const handleRegenerateCode = async () => {
    setRegenerating(true);
    setError(null);
    try {
      const newCode = await api.regenerateParentCode();
      setParentLink((prev) => (prev ? { ...prev, accessCode: newCode } : prev));
      flashNotice('New tracking code generated. Previous links no longer work.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not regenerate code.');
    } finally {
      setRegenerating(false);
    }
  };

  const insertProgressSummary = () => {
    const studentName = user?.fullName || 'Your student';
    const avg = dashboard?.averageScorePercent ?? 0;
    const studyMin = dashboard?.usageSummary?.weekStudyMinutes ?? dashboard?.totalStudyMinutes ?? 0;
    const distractionMin = dashboard?.usageSummary?.weekDistractionMinutes ?? 0;
    const weak = dashboard?.weakTopics?.[0]?.topic;
    const lines = [
      `Weekly Update from ${studentName}:`,
      `• Quiz average: ${dashboard?.totalQuizzesTaken ? `${avg}%` : 'No quizzes yet'} (${dashboard?.totalQuizzesTaken ?? 0} attempts)`,
      `• Study time (7 days): ${studyMin} min`,
      `• Social media / mobile usage (7 days): ${distractionMin} min`,
      weak ? `• Topic needing extra practice: ${weak}` : '',
      parentLink?.accessCode ? `Track live progress with code: ${parentLink.accessCode}` : '',
    ].filter(Boolean);
    setReminderCat('progress');
    setReminderText(lines.join('\n'));
  };

  const handleSendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderText.trim()) return;
    setSending(true);
    setError(null);
    try {
      const created = await api.createParentReminder(reminderText.trim(), reminderCat);
      setReminders((prev) => [created, ...prev]);
      setReminderText('');
      flashNotice('Reminder saved to Parent Portal.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reminder.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteReminder = async (id: number) => {
    try {
      await api.deleteParentReminder(id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete reminder.');
    }
  };

  const portalLink =
    parentLink?.accessCode && typeof window !== 'undefined'
      ? `${window.location.origin}/?parent=${encodeURIComponent(parentLink.accessCode)}`
      : '';

  const phoneDigits = phone.replace(/[^0-9+]/g, '');
  const waDigits = phone.replace(/[^0-9]/g, '');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Parents &amp; reminders
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Share a read-only progress view with your parents and send them study or exam reminders.
        </p>
      </div>

      {isOffline && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm">
          Reconnect to the internet to update parent details, share tracking codes, or send
          reminders.
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-2.5 text-sm">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-56 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      ) : !isOffline && parentLink ? (
        <div className="space-y-6">
          {/* Tracking Code Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Parent tracking code (read-only)
                </h2>
                <p className="text-xs text-slate-600 mt-1 max-w-xl leading-relaxed">
                  Parents can open this portal to view quiz scores, study vs. social media time,
                  timetable, and reminders. They can never see your Aadhaar, marks cards, or private
                  notes.
                </p>
              </div>
              <button
                onClick={() => onOpenPortalPreview(parentLink.accessCode)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Preview parent view
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-lg font-bold tracking-wider text-slate-900 select-all">
                {parentLink.accessCode}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => copyText(parentLink.accessCode, 'code')}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'code' ? 'Copied' : 'Copy code'}
                </button>
                <button
                  onClick={() => copyText(portalLink, 'link')}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  {copiedKey === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'link' ? 'Link copied' : 'Copy portal link'}
                </button>
                <button
                  onClick={handleRegenerateCode}
                  disabled={regenerating}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                  Reset code
                </button>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Parent Contact Details */}
            <form
              onSubmit={handleSaveContact}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
            >
              <h2 className="font-display text-base font-semibold text-slate-900">
                Parent contact details
              </h2>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Parent / guardian name</span>
                <input
                  type="text"
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  placeholder="e.g. Rajesh Kumar"
                  maxLength={100}
                  className="w-full min-h-[40px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Relationship</span>
                <input
                  type="text"
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value)}
                  placeholder="Mother / Father / Guardian"
                  maxLength={50}
                  className="w-full min-h-[40px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Phone / WhatsApp number</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +919876543210"
                  maxLength={30}
                  className="w-full min-h-[40px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Email (optional)</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="parent@example.com"
                  maxLength={120}
                  className="w-full min-h-[40px] px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <button
                type="submit"
                disabled={savingContact}
                className="w-full min-h-[42px] text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {savingContact ? 'Saving...' : 'Save parent details'}
              </button>
            </form>

            {/* Reminder Composer */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-blue-600" />
                  Send reminder to parent
                </h2>
                <button
                  type="button"
                  onClick={insertProgressSummary}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                >
                  Insert weekly progress summary
                </button>
              </div>

              <form onSubmit={handleSendReminder} className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {REMINDER_CATEGORIES.map((c) => (
                    <button
                      type="button"
                      key={c.value}
                      onClick={() => setReminderCat(c.value)}
                      className={`min-h-[32px] px-3 text-xs font-medium rounded-lg border cursor-pointer ${
                        reminderCat === c.value
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <textarea
                  value={reminderText}
                  onChange={(e) => setReminderText(e.target.value)}
                  rows={4}
                  maxLength={1000}
                  required
                  placeholder="Write a message for your parents (e.g. Math exam is on Friday, or a weekly progress update)..."
                  className="w-full p-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={sending || !reminderText.trim()}
                    className="inline-flex items-center gap-2 min-h-[42px] px-5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    {sending ? 'Sending...' : 'Save & post reminder'}
                  </button>
                </div>
              </form>

              {/* Sent Reminders */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Sent reminders ({reminders.length})
                </h3>
                {reminders.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    No reminder messages posted yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {reminders.map((r) => (
                      <div
                        key={r.id}
                        className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-700 capitalize">
                            {r.category}
                          </span>
                          <div className="flex items-center gap-2 text-slate-500">
                            <span
                              className={
                                r.status === 'read'
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-amber-700 font-medium'
                              }
                            >
                              {r.status === 'read' ? 'Read by parent' : 'Sent'}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {new Date(r.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>
                        <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                          {r.message}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => copyText(r.message, `rem-${r.id}`)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 px-2.5 py-1 rounded-md hover:bg-slate-100 cursor-pointer"
                            >
                              {copiedKey === `rem-${r.id}` ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {copiedKey === `rem-${r.id}` ? 'Copied' : 'Copy'}
                            </button>
                            {phoneDigits && (
                              <a
                                href={`sms:${phoneDigits}?body=${encodeURIComponent(r.message)}`}
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 bg-white border border-slate-200 px-2.5 py-1 rounded-md hover:bg-blue-50"
                              >
                                <MessageSquare className="w-3 h-3" />
                                SMS
                              </a>
                            )}
                            {waDigits && (
                              <a
                                href={`https://wa.me/${waDigits}?text=${encodeURIComponent(r.message)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-white border border-slate-200 px-2.5 py-1 rounded-md hover:bg-emerald-50"
                              >
                                WhatsApp
                              </a>
                            )}
                          </div>
                          <button
                            onClick={() => handleDeleteReminder(r.id)}
                            className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                            aria-label="Delete reminder"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
