import React, { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { Check, ChevronDown, Copy, LoaderCircle, LogOut, MessageSquare, Share2, Sparkles, TableProperties, UsersRound, X } from 'lucide-react';
import type { AcademicProfileData } from '../types';
import type { SemesterNumber } from './SubjectSelectionDialog';
import { ThemeToggle, type AppTheme } from './ThemeToggle';
import { trackEvent } from '../analytics';
import CalCreditLogo from './CalCreditLogo';
import { motionVariants, transitions } from '../motion';
import { CURRENT_APP_VERSION } from '../versionUtils';
import { acquireOverlayScrollLock } from './TourErrorBoundary';

export interface AcademicProfileFormValues extends AcademicProfileData {
  selectedSemester: SemesterNumber;
}

interface AcademicProfileFormProps {
  profile: AcademicProfileData | null;
  initialSemester: SemesterNumber | null;
  email: string;
  guestMode: boolean;
  submitLabel: string;
  onSave: (values: AcademicProfileFormValues) => Promise<void>;
  onCancel?: () => void;
}

const semesterOptions: SemesterNumber[] = [1, 2, 3, 4, 5, 6, 7, 8];

const normalizeDept = (d?: string): string => {
  if (!d) return 'CSE';
  const u = d.trim().toUpperCase();
  if (u === 'ECE') return 'ECE';
  if (u === 'CIVIL' || u === 'CE') return 'CIVIL';
  if (u === 'GEO' || u === 'GI' || u === 'GEOINFORMATICS') return 'GEO';
  if (u === 'BME' || u === 'BM' || u === 'BIOMEDICAL') return 'BME';
  if (u === 'IT' || u === 'INFORMATION_TECHNOLOGY' || u === 'INFOTECH') return 'IT';
  if (u === 'EEE' || u === 'ELECTRICAL') return 'EEE';
  if (u === 'MFG' || u === 'MANUFACTURING') return 'MFG';
  if (u === 'VLSI' || u === 'ELECTRONICS_VLSI') return 'VLSI';
  if (u === 'MECH' || u === 'MECHANICAL') return 'MECH';
  if (u === 'PT' || u === 'PRINTING' || u === 'PPT') return 'PT';
  if (u === 'MINING' || u === 'MINE' || u === 'MN' || u === 'MI') return 'MINING';
  if (u === 'MSE' || u === 'MATSCI' || u === 'MS') return 'MSE';
  if (u === 'IE' || u === 'INDUSTRIAL') return 'IE';
  return 'CSE';
};

export const DEPARTMENT_OPTIONS = [
  { value: 'BME', label: 'Biomedical Engineering (BME)' },
  { value: 'CIVIL', label: 'Civil Engineering (CIVIL)' },
  { value: 'CSE', label: 'Computer Science and Engineering (CSE)' },
  { value: 'EEE', label: 'Electrical and Electronics Engineering (EEE)' },
  { value: 'ECE', label: 'Electronics and Communication Engineering (ECE)' },
  { value: 'VLSI', label: 'Electronics Engineering (VLSI Design and Technology)' },
  { value: 'GEO', label: 'Geoinformatics (GEO)' },
  { value: 'IE', label: 'Industrial Engineering (IE)' },
  { value: 'IT', label: 'Information Technology (IT)' },
  { value: 'MFG', label: 'Manufacturing Engineering (MFG)' },
  { value: 'MSE', label: 'Materials Science and Engineering (MSE)' },
  { value: 'MECH', label: 'Mechanical Engineering (MECH)' },
  { value: 'MINING', label: 'Mining Engineering (MINING)' },
  { value: 'PT', label: 'Printing and Packaging Technology (PT)' },
] as const;

export const AcademicProfileForm: React.FC<AcademicProfileFormProps> = ({
  profile,
  initialSemester,
  email,
  guestMode,
  submitLabel,
  onSave,
  onCancel,
}) => {
  const reduceMotion = useReducedMotion();
  const [studentName, setStudentName] = useState(profile?.studentName ?? '');
  const [rollNumber, setRollNumber] = useState(profile?.rollNumber ?? '');
  const [department, setDepartment] = useState(() => normalizeDept(profile?.department));
  const [semester, setSemester] = useState(initialSemester?.toString() ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [isDeptOpen, setIsDeptOpen] = useState(false);
  const [isSemOpen, setIsSemOpen] = useState(false);
  const deptMenuRef = useRef<HTMLDivElement>(null);
  const semMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDeptOpen && !isSemOpen) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (deptMenuRef.current && !deptMenuRef.current.contains(event.target as Node)) {
        setIsDeptOpen(false);
      }
      if (semMenuRef.current && !semMenuRef.current.contains(event.target as Node)) {
        setIsSemOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsDeptOpen(false);
        setIsSemOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDeptOpen, isSemOpen]);

  useEffect(() => {
    setStudentName(profile?.studentName ?? '');
    setRollNumber(profile?.rollNumber ?? '');
    setDepartment(normalizeDept(profile?.department));
    setSemester(initialSemester?.toString() ?? '');
    setError('');
  }, [profile, initialSemester]);

  useEffect(() => {
    document.getElementById('academic-student-name')?.focus();
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = {
      studentName: studentName.trim(),
      rollNumber: rollNumber.trim(),
      department,
    };
    const semesterValue = Number(semester);
    if (!values.studentName || !values.rollNumber) {
      setError('Enter your student name and roll number to continue.');
      return;
    }
    if (!semesterOptions.includes(semesterValue as SemesterNumber)) {
      setError('Choose your current semester to continue.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave({ ...values, selectedSemester: semesterValue as SemesterNumber });
    } catch (saveError) {
      console.error('Unable to save academic profile:', saveError);
      setError('Your profile could not be saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-[#172554]">
            Student name
          </span>
          <input
            id="academic-student-name"
            name="studentName"
            type="text"
            autoComplete="name"
            placeholder="Your full name"
            value={studentName}
            onChange={(event) => setStudentName(event.currentTarget.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'academic-profile-error' : undefined}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-[#172554]">
            Roll number
          </span>
          <input
            id="academic-roll-number"
            name="rollNumber"
            type="text"
            autoComplete="off"
            placeholder="Enter your roll number"
            value={rollNumber}
            onChange={(event) => setRollNumber(event.currentTarget.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'academic-profile-error' : undefined}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 tabular-nums font-numeric"
          />
        </label>

        <div>
          <span className="mb-1.5 block text-xs font-bold text-[#172554]">
            Email address
          </span>
          <p className="min-h-11 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 break-words">
            {guestMode ? 'Temporary guest session' : email || 'Email unavailable'}
          </p>
        </div>

        {/* Department Dropdown matching App UI */}
        <div className="relative" ref={deptMenuRef}>
          <span className="mb-1.5 block text-xs font-bold text-[#172554]">
            Department
          </span>
          <button
            id="academic-department-trigger"
            type="button"
            aria-haspopup="listbox"
            aria-expanded={isDeptOpen}
            onClick={() => {
              setIsDeptOpen((prev) => !prev);
              setIsSemOpen(false);
            }}
            className="flex min-h-11 w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-sm font-semibold text-slate-900 shadow-xs transition-colors hover:border-[#172554] focus:border-[#172554] focus:outline-2 focus:outline-[#172554] cursor-pointer"
          >
            <span className="truncate pr-2">
              {DEPARTMENT_OPTIONS.find((d) => d.value === department)?.label || department}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-300 ease-out ${isDeptOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          <AnimatePresence>
            {isDeptOpen && (
              <motion.div
                key="academic-dept-dropdown"
                initial={reduceMotion ? false : { opacity: 0, y: -10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                style={{ transformOrigin: 'top' }}
                role="listbox"
                aria-label="Department options"
                className="absolute left-0 right-0 z-50 mt-1.5 max-h-60 overflow-y-auto overscroll-contain pr-1 custom-department-scrollbar rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5"
              >
                {DEPARTMENT_OPTIONS.map((opt) => {
                  const isSelected = department === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setDepartment(opt.value);
                        setIsDeptOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 text-[#172554] font-bold'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-[#172554]" aria-hidden="true" />}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>

        </div>

        {/* Semester Dropdown matching App UI */}
        <div className="relative" ref={semMenuRef}>
          <span className="mb-1.5 block text-xs font-bold text-[#172554]">
            Current semester
          </span>
          <button
            id="academic-semester-trigger"
            type="button"
            aria-haspopup="listbox"
            aria-expanded={isSemOpen}
            onClick={() => {
              setIsSemOpen((prev) => !prev);
              setIsDeptOpen(false);
            }}
            className="flex min-h-11 w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-sm font-semibold text-slate-900 shadow-xs transition-colors hover:border-[#172554] focus:border-[#172554] focus:outline-2 focus:outline-[#172554] cursor-pointer"
          >
            <span className={semester ? 'text-slate-900' : 'text-slate-400'}>
              {semester ? `Semester ${semester}` : 'Choose semester…'}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-300 ease-out ${isSemOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          <AnimatePresence>
            {isSemOpen && (
              <motion.div
                key="academic-sem-dropdown"
                initial={reduceMotion ? false : { opacity: 0, y: -10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                style={{ transformOrigin: 'top' }}
                role="listbox"
                aria-label="Semester options"
                className="absolute left-0 right-0 z-50 mt-1.5 max-h-60 overflow-y-auto overscroll-contain pr-1 custom-department-scrollbar rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5"
              >
                {semesterOptions.map((opt) => {
                  const isSelected = semester === String(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setSemester(String(opt));
                        setIsSemOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 text-[#172554] font-bold'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span>Semester {opt}</span>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-[#172554]" aria-hidden="true" />}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {error && (
        <p id="academic-profile-error" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-900" role="alert">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-[#172554] hover:bg-slate-50 disabled:opacity-60"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="min-h-11 rounded-lg bg-[#172554] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1e3a8a] disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#172554]"
        >
          {saving ? 'Saving profile…' : submitLabel}
        </button>
      </div>
    </form>
  );
};

interface AcademicSetupScreenProps extends Omit<AcademicProfileFormProps, 'submitLabel' | 'onCancel'> {
  theme: AppTheme;
  onToggleTheme: () => void;
}

export const AcademicSetupScreen: React.FC<AcademicSetupScreenProps> = ({ theme, onToggleTheme, ...props }) => (
  <main className="min-h-screen bg-transparent px-4 py-8 pt-[calc(2rem+var(--safe-area-top))] pb-[calc(2rem+var(--safe-area-bottom))] transition-[padding] duration-300 ease-out text-slate-900 sm:px-6 sm:py-12">
    <section className="mx-auto w-full max-w-xl rounded-2xl border border-slate-300 bg-white p-5 shadow-sm sm:p-8">
      <div className="mb-7 flex items-start justify-between gap-3 border-b border-slate-200 pb-5">
        <div className="flex min-w-0 flex-col gap-2">
          <CalCreditLogo markSize={36} wordHeight={22} />
          <div>
            <h1 className="text-xl font-black text-[#172554] sm:text-2xl">Academic Setup</h1>
            <p className="mt-1 max-w-prose text-xs text-slate-600">Add your academic details to personalize your course workspace.</p>
          </div>
        </div>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      </div>
      <AcademicProfileForm {...props} submitLabel="Save and continue" />
    </section>
  </main>
);

const WhatsAppLogo: React.FC<{ className?: string }> = ({ className = 'h-[18px] w-[18px]' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true" data-brand-logo="whatsapp">
    <path
      fill="#25D366"
      d="M12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0 0 12.05 0Z"
    />
    <path
      transform="translate(2.16 2.16) scale(0.82)"
      fill="#FFFFFF"
      d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"
    />
  </svg>
);

const InstagramLogo: React.FC<{ className?: string }> = ({ className = 'h-[18px] w-[18px]' }) => {
  const gradientId = useId();
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" data-brand-logo="instagram">
      <defs>
        <radialGradient id={gradientId} cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#FDF497" />
          <stop offset="5%" stopColor="#FDF497" />
          <stop offset="45%" stopColor="#FD5949" />
          <stop offset="60%" stopColor="#D6249F" />
          <stop offset="90%" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="6" fill={`url(#${gradientId})`} />
      <rect x="5.1" y="5.1" width="13.8" height="13.8" rx="4.1" fill="none" stroke="#FFFFFF" strokeWidth="1.75" />
      <circle cx="12" cy="12" r="3.25" fill="none" stroke="#FFFFFF" strokeWidth="1.75" />
      <circle cx="16.1" cy="7.9" r="1.05" fill="#FFFFFF" />
    </svg>
  );
};

interface ProfileDrawerProps extends Omit<AcademicProfileFormProps, 'submitLabel'> {
  isOpen: boolean;
  onClose: () => void;
  theme: AppTheme;
  onToggleTheme: () => void;
  onOpenGrades: () => void;
  onOpenFeedback: () => void;
  onOpenCredits: () => void;
  onReplayTour?: () => void;
  onLogout: () => void;
  logoutPending: boolean;
  appVersion?: string;
}

const ProfileDrawerBody: React.FC<ProfileDrawerProps> = ({
  isOpen,
  onClose,
  profile,
  initialSemester,
  email,
  guestMode,
  onSave,
  theme,
  onToggleTheme,
  onOpenGrades,
  onOpenFeedback,
  onOpenCredits,
  onReplayTour,
  onLogout,
  logoutPending,
  appVersion = CURRENT_APP_VERSION,
}) => {
  const reduceMotion = useReducedMotion();
  const [editing, setEditing] = useState(false);
  const [referralOpen, setReferralOpen] = useState(false);
  const [referralNotice, setReferralNotice] = useState('');
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const isClosingRef = useRef(false);
  const dragX = useMotionValue(0);
  const backdropDragOpacity = useTransform(dragX, [-340, 0], [0, 1]);

  useEffect(() => {
    if (isOpen) {
      isClosingRef.current = false;
      dragX.set(0);
    }
  }, [isOpen, dragX]);

  useEffect(() => {
    const aside = asideRef.current;
    if (!isOpen || !aside) return;

    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let isDragging = false;
    let canDrag = false;

    const handleTouchStart = (e: TouchEvent) => {
      if (isClosingRef.current) return;
      const target = e.target as Element | null;
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) {
        canDrag = false;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      touchStartTime = Date.now();
      isDragging = false;
      canDrag = true;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!canDrag || isClosingRef.current) return;
      const touch = e.touches[0];
      if (!touch) return;
      const deltaX = touch.clientX - touchStartX;
      const deltaY = touch.clientY - touchStartY;

      if (!isDragging) {
        if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 10) {
          canDrag = false;
          return;
        }
        if (deltaX < -20 && Math.abs(deltaX) > Math.abs(deltaY)) {
          isDragging = true;
          touchStartX = touch.clientX;
          touchStartTime = Date.now();
        }
      }

      if (isDragging) {
        if (e.cancelable) e.preventDefault();
        const offset = Math.min(0, touch.clientX - touchStartX);
        dragX.set(offset);
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!isDragging) {
        canDrag = false;
        return;
      }
      const touch = e.changedTouches[0];
      const endX = touch ? touch.clientX : touchStartX;
      const deltaX = Math.min(0, endX - touchStartX);
      const distanceLeft = Math.abs(deltaX);
      const elapsed = Math.max(1, Date.now() - touchStartTime);
      const velocityLeft = (distanceLeft / elapsed) * 1000;
      const width = aside.getBoundingClientRect().width || 320;
      const shouldDismiss = distanceLeft > Math.min(100, width * 0.25) || velocityLeft > 450;

      if (shouldDismiss && !isClosingRef.current) {
        isClosingRef.current = true;
        animate(dragX, -(width + 24), {
          duration: reduceMotion ? 0 : 0.22,
          ease: [0.32, 0.72, 0, 1],
        }).then(() => {
          onClose();
        });
      } else {
        animate(dragX, 0, {
          type: 'spring',
          damping: 28,
          stiffness: 350,
        });
      }
      isDragging = false;
      canDrag = false;
    };

    aside.addEventListener('touchstart', handleTouchStart, { passive: true });
    aside.addEventListener('touchmove', handleTouchMove, { passive: false });
    aside.addEventListener('touchend', handleTouchEnd, { passive: true });
    aside.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    return () => {
      aside.removeEventListener('touchstart', handleTouchStart);
      aside.removeEventListener('touchmove', handleTouchMove);
      aside.removeEventListener('touchend', handleTouchEnd);
      aside.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [isOpen, dragX, onClose, reduceMotion]);

  const referralMessage = [
    'Hey guys! Check out *CalCredit – Your new Academic Sidekick!* 🎓',
    '',
    'A clean, accurate GPA, CGPA & CA marks calculator designed specifically for Anna University regulations.',
    '',
    "*What's inside:*",
    '• Instant CA & End-Sem marks breakdown across departments',
    '• Fast GPA & CGPA calculation with regulation credit mapping',
    '• Target grade simulator to see what marks you need to hit your goal',
    '',
    '📥 *Download the latest APK here:*',
    '',
    '*Android:*',
    'https://github.com/project-calcredit/CalCredit-Releases/releases/download/v1.2.1/CalCredit-v1.2.1.apk',
    '',
    '*iOS:*',
    'https://calcredit.web.app/download',
  ].join('\n');

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const input = document.createElement('textarea');
      input.value = text;
      input.setAttribute('readonly', '');
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      const copied = document.execCommand('copy');
      input.remove();
      return copied;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const releaseScrollLock = acquireOverlayScrollLock();
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const drawer = document.getElementById('academic-profile-drawer');
      const focusable = drawer?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      releaseScrollLock();
      previouslyFocused?.focus();
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) setEditing(false);
  }, [isOpen]);

  return (
    <motion.div
      className="fixed inset-0 z-[70] h-dvh max-h-dvh overflow-hidden"
      role="presentation"
      initial={reduceMotion ? false : 'initial'}
      animate="animate"
      exit={reduceMotion ? undefined : 'exit'}
    >
      <motion.div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-pointer"
        variants={reduceMotion ? undefined : motionVariants.backdrop}
        initial={reduceMotion ? { opacity: 1 } : 'initial'}
        animate="animate"
        exit={reduceMotion ? undefined : 'exit'}
      >
        <motion.div
          className="h-full w-full bg-slate-950/60"
          style={{ opacity: backdropDragOpacity }}
        />
      </motion.div>
      <motion.div
        className="absolute inset-y-0 left-0 flex h-full max-h-dvh w-[86vw] max-w-[21rem] sm:max-w-sm"
        initial={reduceMotion ? { x: 0 } : { x: '-100%' }}
        animate={{ x: 0 }}
        exit={reduceMotion ? undefined : { x: '-100%' }}
        transition={reduceMotion ? { duration: 0 } : transitions.overlay}
        style={{ willChange: 'transform' }}
      >
        <motion.aside
          ref={asideRef}
          id="academic-profile-drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="academic-profile-title"
          className="flex h-full max-h-dvh w-full flex-col rounded-r-2xl border-r border-slate-300 dark:border-slate-800 bg-white dark:bg-[#161618] shadow-2xl overflow-hidden"
          style={{ x: dragX, willChange: 'transform' }}
        >
        <header className="shrink-0 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161618] px-3.5 sm:px-4 py-2 pt-[calc(0.5rem+var(--safe-area-top))]">
          <div className="flex items-center gap-2.5">
            {editing ? (
              <>
                <CalCreditLogo markSize={26} wordHeight={0} />
                <h2 id="academic-profile-title" className="text-sm font-black text-[#172554] dark:text-slate-100">
                  Edit Profile
                </h2>
              </>
            ) : (
              <h2 id="academic-profile-title" className="flex items-center">
                <CalCreditLogo markSize={37.5} wordHeight={19} subtitle />
              </h2>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close profile"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e1e20] text-[#172554] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#252528] focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer transition-colors"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto custom-department-scrollbar p-4 sm:p-5 space-y-4 pb-[calc(1.5rem+var(--safe-area-bottom))] sm:pb-6 overscroll-contain">
          {editing ? (
            <AcademicProfileForm
              profile={profile}
              initialSemester={initialSemester}
              email={email}
              guestMode={guestMode}
              submitLabel="Save Changes"
              onSave={async (values) => {
                await onSave(values);
                setEditing(false);
                window.requestAnimationFrame(() => editButtonRef.current?.focus());
              }}
              onCancel={() => {
                setEditing(false);
                window.requestAnimationFrame(() => editButtonRef.current?.focus());
              }}
            />
          ) : (
            <>
              {/* 1. Your Profile banner */}
              <div className="rounded-xl bg-[#172554] dark:bg-[#1e293b] px-4 py-3 text-white flex items-center shadow-sm">
                <span className="text-xs font-black">Your Profile</span>
              </div>

              {/* 2-6. Profile Details Card: Student Name -> Roll Number -> Email -> Department -> Current Semester */}
              <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e1e20] p-4 shadow-sm divide-y divide-slate-200 dark:divide-slate-700">
                <div className="pb-3">
                  <dt className="text-xs font-bold text-slate-500 dark:text-slate-400">Student Name</dt>
                  <dd className="mt-1 text-sm font-bold text-[#172554] dark:text-slate-100 break-words">
                    {profile?.studentName || (guestMode ? 'Guest Student' : 'Student')}
                  </dd>
                </div>
                <div className="py-3">
                  <dt className="text-xs font-bold text-slate-500 dark:text-slate-400">Roll Number</dt>
                  <dd className="mt-1 text-sm font-bold text-[#172554] dark:text-slate-100 break-words">
                    {profile?.rollNumber || 'Not provided'}
                  </dd>
                </div>
                <div className="py-3">
                  <dt className="text-xs font-bold text-slate-500 dark:text-slate-400">Email</dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-200 break-words">
                    {guestMode ? 'Temporary guest session' : email || 'Email unavailable'}
                  </dd>
                </div>
                <div id="tour-profile-department" className="py-3">
                  <dt className="text-xs font-bold text-slate-500 dark:text-slate-400">Department</dt>
                  <dd className="mt-1 text-sm font-bold text-[#172554] dark:text-slate-100">
                    {profile?.department === 'ECE'
                      ? 'Electronics & Communication Engg.'
                      : profile?.department === 'CIVIL' || profile?.department === 'CE'
                      ? 'Civil Engineering'
                      : profile?.department === 'GEO' || profile?.department === 'GI' || profile?.department === 'GEOINFORMATICS'
                      ? 'Geoinformatics'
                      : profile?.department === 'BME' || profile?.department === 'BM' || profile?.department === 'BIOMEDICAL'
                      ? 'Biomedical Engineering'
                      : profile?.department === 'IT' || profile?.department === 'INFORMATION_TECHNOLOGY' || profile?.department === 'INFOTECH'
                      ? 'Information Technology'
                      : profile?.department === 'EEE' || profile?.department === 'ELECTRICAL'
                      ? 'Electrical & Electronics Engg.'
                      : profile?.department === 'MFG' || profile?.department === 'MANUFACTURING'
                      ? 'Manufacturing Engineering'
                      : profile?.department === 'VLSI' || profile?.department === 'ELECTRONICS_VLSI'
                      ? 'Electronics Engg. (VLSI Design & Tech)'
                      : profile?.department === 'MECH' || profile?.department === 'MECHANICAL'
                      ? 'Mechanical Engineering'
                      : profile?.department === 'PT' || profile?.department === 'PRINTING' || profile?.department === 'PPT'
                      ? 'Printing and Packaging Technology'
                      : profile?.department === 'MINING' || profile?.department === 'MINE' || profile?.department === 'MN' || profile?.department === 'MI'
                      ? 'Mining Engineering'
                      : profile?.department === 'MSE' || profile?.department === 'MATSCI' || profile?.department === 'MS'
                      ? 'Materials Science and Engineering'
                      : profile?.department === 'IE' || profile?.department === 'INDUSTRIAL'
                      ? 'Industrial Engineering'
                      : 'Computer Science & Engg.'}
                  </dd>
                </div>
                <div className="pt-3">
                  <dt className="text-xs font-bold text-slate-500 dark:text-slate-400">Current Semester</dt>
                  <dd className="mt-1 text-sm font-bold text-[#172554] dark:text-slate-100">
                    {initialSemester ? `Semester ${initialSemester}` : 'Not selected'}
                  </dd>
                </div>
              </div>

              {/* 7. Edit Profile */}
              <button
                ref={editButtonRef}
                type="button"
                id="tour-edit-profile"
                data-tour="edit-profile"
                onClick={() => setEditing(true)}
                className="min-h-11 w-full rounded-xl bg-[#d97757] dark:bg-[#e08564] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#b95f43] dark:hover:bg-[#cf6d4c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] transition-colors cursor-pointer"
              >
                Edit Profile
              </button>

              {/* Grading reference, directly above Feedback */}
              <button
                type="button"
                onClick={onOpenGrades}
                className="flex min-h-12 w-full items-center justify-between rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e1e20] p-3.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-[#252528] focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#d97757]/10 dark:bg-[#e08564]/15 text-[#b95f43] dark:text-[#e08564]">
                    <TableProperties className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <span className="block text-sm font-bold text-[#172554] dark:text-slate-100">Grading</span>
                  </div>
                </div>
              </button>

              {/* Feedback */}
              <button
                type="button"
                id="tour-profile-feedback"
                data-tour="profile-feedback"
                onClick={onOpenFeedback}
                className="flex min-h-12 w-full items-center justify-between rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e1e20] p-3.5 text-left hover:bg-slate-50 dark:hover:bg-[#252528] transition-colors focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#d97757]/10 dark:bg-[#e08564]/15 text-[#b95f43] dark:text-[#e08564]">
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <span className="block text-sm font-bold text-[#172554] dark:text-slate-100">Feedback</span>
                  </div>
                </div>
              </button>

              {/* 9. Credits */}
              <button
                type="button"
                onClick={onOpenCredits}
                className="flex min-h-12 w-full items-center justify-between rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e1e20] p-3.5 text-left hover:bg-slate-50 dark:hover:bg-[#252528] transition-colors focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#d97757]/10 dark:bg-[#e08564]/15 text-[#b95f43] dark:text-[#e08564]">
                    <UsersRound className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <span className="block text-sm font-bold text-[#172554] dark:text-slate-100">Credits</span>
                  </div>
                </div>
              </button>

              {/* Replay tour */}
              {onReplayTour && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReplayTour();
                  }}
                  className="flex min-h-12 w-full items-center justify-between rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e1e20] p-3.5 text-left hover:bg-slate-50 dark:hover:bg-[#252528] transition-colors focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#d97757]/10 dark:bg-[#e08564]/15 text-[#b95f43] dark:text-[#e08564]">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <span className="block text-sm font-bold text-[#172554] dark:text-slate-100">Replay tour</span>
                    </div>
                  </div>
                </button>
              )}

              {/* Refer a friend */}
              <section
                id="tour-profile-refer"
                data-tour="profile-refer"
                className="overflow-hidden rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e1e20]"
              >
                <button
                  type="button"
                  aria-expanded={referralOpen}
                  aria-controls="profile-referral-options"
                  onClick={() => {
                    setReferralOpen((open) => !open);
                    setReferralNotice('');
                  }}
                  className="flex min-h-12 w-full items-center justify-between bg-white dark:bg-[#1e1e20] p-3.5 text-left hover:bg-slate-50 dark:hover:bg-[#252528] transition-colors focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#d97757]/10 dark:bg-[#e08564]/15 text-[#b95f43] dark:text-[#e08564]">
                      <Share2 className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <span className="block text-sm font-bold text-[#172554] dark:text-slate-100">Refer a friend</span>
                    </div>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-500 dark:text-slate-400 transition-transform ${referralOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {referralOpen && (
                  <div id="profile-referral-options" className="space-y-2 border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1e1e20] p-3">
                    <button
                      type="button"
                      onClick={async () => {
                        const copied = await copyText(referralMessage);
                        if (copied) trackEvent('share', { content_type: 'referral', method: 'copy_link' });
                        setReferralNotice(copied ? 'Invite message and download links copied.' : 'Could not copy the invite. Please try again.');
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#252528] px-3 text-left text-xs font-bold text-[#172554] dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-[#2e2e32] focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
                        <Copy className="h-4 w-4" />
                      </span>
                      Copy download link
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(referralMessage)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent('share', { content_type: 'referral', method: 'whatsapp' })}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#252528] px-3 text-left text-xs font-bold text-[#172554] dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-[#2e2e32] focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
                        <WhatsAppLogo className="h-[18px] w-[18px]" />
                      </span>
                      Share on WhatsApp
                    </a>
                    <a
                      href="https://www.instagram.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={async () => {
                        trackEvent('share', { content_type: 'referral', method: 'instagram' });
                        const copied = await copyText(referralMessage);
                        setReferralNotice(copied
                          ? 'Invite message copied. Paste it into Instagram.'
                          : 'Could not copy the invite. Please copy it before posting on Instagram.');
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#252528] px-3 text-left text-xs font-bold text-[#172554] dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-[#2e2e32] focus-visible:outline-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] cursor-pointer"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
                        <InstagramLogo className="h-[18px] w-[18px]" />
                      </span>
                      Share on Instagram
                    </a>
                    {referralNotice && (
                      <p className="px-1 text-xs font-semibold text-slate-600 dark:text-slate-300" role="status" aria-live="polite">
                        {referralNotice}
                      </p>
                    )}
                  </div>
                )}
              </section>

              {/* 10. App Version Explanatory Text */}
              {guestMode && (
                <div
                  className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
                  role="status"
                >
                  <strong className="font-black">Guest session:</strong> Your
                  courses and results exist only in memory and will be cleared
                  when you reload or close this page.
                </div>
              )}
              <p className="text-center text-xs text-slate-400 font-medium pt-1">
                CalCredit <span className="font-mono font-semibold text-slate-500">v{appVersion}</span>
              </p>

            </>
          )}
        </div>

        {/* 10. Logout at the bottom with safe-area spacing elevated only for mobile 3-button navigation */}
        {!editing && (
          <footer className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161618] p-4 pb-[calc(1rem+var(--safe-area-bottom))] transition-[padding] duration-300 ease-out sm:pb-4">
            <button
              type="button"
              onClick={onLogout}
              disabled={logoutPending}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-300 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-2.5 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-rose-500 cursor-pointer"
            >
              {logoutPending
                ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                : <LogOut className="h-4 w-4" aria-hidden="true" />}
              {logoutPending ? 'Signing out…' : guestMode ? 'Exit Guest Session' : 'Log out'}
            </button>
          </footer>
        )}
        </motion.aside>
      </motion.div>
    </motion.div>
  );
};

export const ProfileDrawer: React.FC<ProfileDrawerProps> = (props) => (
  <AnimatePresence initial={false}>
    {props.isOpen && <ProfileDrawerBody {...props} />}
  </AnimatePresence>
);
