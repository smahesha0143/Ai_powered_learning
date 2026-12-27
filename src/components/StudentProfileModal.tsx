import { useState } from 'react';
import { GraduationCap, X } from 'lucide-react';
import type { AppUser, StudentProfileInput } from '../types.ts';

interface StudentProfileModalProps {
  user: AppUser;
  isFirstTime?: boolean;
  onSave: (input: StudentProfileInput) => Promise<void>;
  onClose: () => void;
}

const YEAR_OPTIONS = [
  'High School',
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  'Postgraduate',
  'Self-learner',
];

export function StudentProfileModal({
  user,
  isFirstTime = false,
  onSave,
  onClose,
}: StudentProfileModalProps) {
  const [fullName, setFullName] = useState(user.fullName || '');
  const [age, setAge] = useState(user.age ? String(user.age) : '');
  const [course, setCourse] = useState(user.course || '');
  const [studyYear, setStudyYear] = useState(user.studyYear || '');
  const [interestedField, setInterestedField] = useState(user.interestedField || '');
  const [favoriteSubject, setFavoriteSubject] = useState(user.favoriteSubject || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim()) {
      setError('Please enter your name.');
      return;
    }
    let parsedAge: number | null = null;
    if (age.trim()) {
      const n = Number(age.trim());
      if (!Number.isInteger(n) || n < 5 || n > 120) {
        setError('Please enter a valid age between 5 and 120.');
        return;
      }
      parsedAge = n;
    }

    setSaving(true);
    try {
      await onSave({
        fullName: fullName.trim(),
        age: parsedAge,
        course: course.trim(),
        studyYear: studyYear.trim(),
        interestedField: interestedField.trim(),
        favoriteSubject: favoriteSubject.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div>
              <h2 id="profile-modal-title" className="font-display text-base font-semibold text-slate-900">
                {isFirstTime ? 'Tell us about yourself' : 'Student details'}
              </h2>
              <p className="text-xs text-slate-500">
                Used to personalize your study chat online &amp; offline
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="st-name" className="block text-xs font-medium text-slate-700 mb-1">
                Full name *
              </label>
              <input
                id="st-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Priya Sharma"
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="st-age" className="block text-xs font-medium text-slate-700 mb-1">
                Age
              </label>
              <input
                id="st-age"
                type="number"
                min={5}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="20"
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="st-course" className="block text-xs font-medium text-slate-700 mb-1">
                Course / Degree
              </label>
              <input
                id="st-course"
                type="text"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="e.g. B.Tech Computer Science"
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="st-year" className="block text-xs font-medium text-slate-700 mb-1">
                Year
              </label>
              <select
                id="st-year"
                value={studyYear}
                onChange={(e) => setStudyYear(e.target.value)}
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              >
                <option value="">Select year...</option>
                {YEAR_OPTIONS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="st-field" className="block text-xs font-medium text-slate-700 mb-1">
                Interested field
              </label>
              <input
                id="st-field"
                type="text"
                value={interestedField}
                onChange={(e) => setInterestedField(e.target.value)}
                placeholder="e.g. AI & Data Science"
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="st-subject" className="block text-xs font-medium text-slate-700 mb-1">
                Subject
              </label>
              <input
                id="st-subject"
                type="text"
                value={favoriteSubject}
                onChange={(e) => setFavoriteSubject(e.target.value)}
                placeholder="e.g. Data Structures"
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {isFirstTime ? 'Skip for now' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save details'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
