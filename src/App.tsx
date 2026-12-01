import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { Capacitor } from "@capacitor/core";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { App as CapacitorApp } from "@capacitor/app";
import { AcademicProfileData, Department, InternshipTrainingMarks, MiniProjectMarks, SubjectData } from "./types";
import {
  DEFAULT_SUBJECT,
  calculateMarks,
  getCourseType,
  getCourseWeights,
  syncScoresArray,
  GRADE_SCALE,
  SPECIAL_GRADES,
  isGhostPlaceholderCourse,
} from "./calculatorUtils";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { motionVariants } from "./motion";
import { ContinuousAssessmentSection } from "./components/ContinuousAssessmentSection";
import { DynamicScoreBoxes } from "./components/DynamicScoreBoxes";
import { EndSemesterSection } from "./components/EndSemesterSection";
import { ResultsSummaryPanel } from "./components/ResultsSummaryPanel";
import {
  ELECTIVE_SLOTS_BY_SEMESTER,
  PRESET_COURSES,
  SubjectSelectionDialog,
  getPresetCourses,
  getElectiveSlotsBySemester,
  getAllPresetCourses,
  type PresetCourse,
  type SemesterNumber,
} from "./components/SubjectSelectionDialog";
import {
  SemesterCourseDashboard,
  type CourseProgress,
  type SemesterCourseRow,
  type SemesterElectiveRow,
} from "./components/SemesterCourseDashboard";
import { ProjectWorkAssessmentSection } from "./components/ProjectWorkAssessmentSection";
import { ContinuousAssessmentMarksSection } from "./components/ContinuousAssessmentMarksSection";
import { MaxMarksInput } from "./components/MaxMarksInput";
import {
  applyEstimatedScores,
  GPACalculator,
  hasEstimateableComponents,
  isCa2TargetSimulatorReady,
  isTargetSimulatorReady,
  subjectMarksComplete,
} from "./components/GPACalculator";
import { MobileBottomNavigation } from "./components/MobileBottomNavigation";
const MobileCoursesSheet = React.lazy(() =>
  import("./components/MobileCoursesSheet").then((m) => ({ default: m.MobileCoursesSheet }))
);
import { MobileSwipeNavigator } from "./components/MobileSwipeNavigator";
import { acknowledgeInteraction, acknowledgeSelection, acknowledgeCompletion } from "./haptics";
const DesktopCoursesPanel = React.lazy(() =>
  import("./components/DesktopCoursesPanel").then((m) => ({ default: m.DesktopCoursesPanel }))
);
import {
  AcademicProfileFormValues,
  AcademicSetupScreen,
  ProfileDrawer,
} from "./components/AcademicProfile";
import { StickyResultSummary } from "./components/StickyResultSummary";
import { TourErrorBoundary, TOUR_STORAGE_KEY, forceUnlockTourScroll } from "./components/TourErrorBoundary";
const FirstTimeTour = React.lazy(() => import("./components/FirstTimeTour"));
import { createPortal } from "react-dom";
import { ThemeToggle, type AppTheme } from "./components/ThemeToggle";
import CalCreditLogo from "./components/CalCreditLogo";
import LaunchAnimation from "./components/LaunchAnimation";
import { AmbientWallpaper } from "./components/AmbientWallpaper";
const CGPAHub = React.lazy(() =>
  import("./components/CGPAHub").then((m) => ({ default: m.CGPAHub }))
);
import { GPA_COURSES, getGpaCourses, getAllGpaCourses } from "./gpaCourses";
const GOOGLE_REDIRECT_PENDING_KEY = "calcredit_google_redirect_pending";
const AuthScreen = React.lazy(() =>
  import("./components/AuthScreen").then((m) => ({ default: m.AuthScreen }))
);
const FeedbackHub = React.lazy(() =>
  import("./components/FeedbackHub").then((m) => ({ default: m.FeedbackHub }))
);
const CreditsScreen = React.lazy(() =>
  import("./components/CreditsScreen").then((m) => ({ default: m.CreditsScreen }))
);
const ForceUpdateScreen = React.lazy(() =>
  import("./components/ForceUpdateScreen").then((m) => ({ default: m.ForceUpdateScreen }))
);
import {
  CURRENT_APP_VERSION,
  fetchAppVersionConfig,
  isVersionOutdated,
  type AppVersionConfig,
} from "./versionUtils";
import { auth, firebaseConfigReady, firebaseValidationError } from "./firebase";
import { trackEvent } from "./analytics";
import { logSecurityEvent } from "./securityLogger";
import {
  importLegacySubjects,
  loadUserWorkspace,
  saveCalculatedGrade,
  saveGpaHistory,
  saveUserAcademicProfile,
  saveUserPreferences,
  skipLegacyMigration,
  syncUserSubjects,
  type GpaHistoryEntry,
} from "./firebaseData";
import {
  createOfflineDraft,
  fallbackWorkspaceFromDraft,
  getPendingSubjectChanges,
  mergePendingSubjects,
  readOfflineDraft,
  removeSyncedPendingSubjects,
  writeOfflineDraft,
  type PendingGradeRecord,
} from "./offlineDrafts";
import {
  ArrowLeft,
  BookOpen,
  Calculator,
  ArrowDown,
  GraduationCap,
  LoaderCircle,
  AlertCircle,
  ChevronDown,
  HelpCircle,
  Check,
  X,
  RotateCcw,
  UserRound,
} from "lucide-react";

const LAST_WORKING_POSITION_KEY = "calcredit_last_working_position";

interface LastWorkingPosition {
  semester: SemesterNumber | null;
  subjectId: string;
  activeTab: "calculator" | "grades" | "gpa" | "cgpa";
}

function getStoredWorkingPosition(): Partial<LastWorkingPosition> | null {
  try {
    const raw = window.localStorage.getItem(LAST_WORKING_POSITION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const LEGACY_STORAGE_KEY = "ca_ese_calculator_sem1_user_selected_v18";
const THEME_STORAGE_KEY = "calcredit_theme";
const GOOGLE_ACCOUNT_SELECTION_STORE_ID =
  "calcredit_choose_google_account_after_signout";

function getInitialTheme(): AppTheme {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark") return "dark";
    if (saved === "light") return "light";
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  } catch (error) {
    console.error("Unable to load the saved theme preference:", error);
    return "light";
  }
}

function findSubjectForCourse(
  subjects: SubjectData[],
  course: PresetCourse
): SubjectData | undefined {
  // 1. Highest priority: Exact ID match
  const byId = subjects.find(
    (subject) => subject.id === `course_${course.id}` || subject.id === course.id
  );
  if (byId) return byId;

  // 2. Exact code match
  if (course.code && course.code.trim()) {
    const cleanCourseCode = course.code.trim().toUpperCase();
    const byCode = subjects.find((subject) => {
      if (!subject.code || !subject.code.trim()) return false;
      if (subject.code.trim().toUpperCase() !== cleanCourseCode) return false;
      if (course.semester && subject.semester && subject.semester !== course.semester) return false;
      if (course.electiveSlot && subject.electiveSlot && subject.electiveSlot !== course.electiveSlot) return false;
      return true;
    });
    if (byCode) return byCode;
  }

  // 3. Match by electiveSlot + name
  const cleanCourseName = course.name.trim().toLowerCase();
  if (course.electiveSlot) {
    const bySlot = subjects.find(
      (subject) =>
        subject.electiveSlot === course.electiveSlot &&
        subject.name.trim().toLowerCase() === cleanCourseName &&
        (!course.semester || !subject.semester || subject.semester === course.semester)
    );
    if (bySlot) return bySlot;
  }

  // 4. Match by semester + name (ensuring codes don't conflict)
  if (course.semester) {
    const bySem = subjects.find((subject) => {
      if (subject.semester && subject.semester !== course.semester) return false;
      if (course.code && subject.code && course.code.trim().toUpperCase() !== subject.code.trim().toUpperCase()) return false;
      if (course.electiveSlot && subject.electiveSlot && course.electiveSlot !== subject.electiveSlot) return false;
      return subject.name.trim().toLowerCase() === cleanCourseName;
    });
    if (bySem) return bySem;
  }

  // 5. Fallback name match (only if codes don't conflict and slots don't conflict)
  return subjects.find((subject) => {
    if (course.code && subject.code && course.code.trim().toUpperCase() !== subject.code.trim().toUpperCase()) return false;
    if (course.electiveSlot && subject.electiveSlot && course.electiveSlot !== subject.electiveSlot) return false;
    return subject.name.trim().toLowerCase() === cleanCourseName;
  });
}

function findPresetForSubject(
  subject: SubjectData,
  department?: string
): PresetCourse | undefined {
  const dept = typeof department === "string" ? department : undefined;
  const presets = dept ? getPresetCourses(dept) : getAllPresetCourses();

  // 1. Highest priority: Exact ID match
  const byId = presets.find(
    (course) => subject.id === `course_${course.id}` || subject.id === course.id
  );
  if (byId) return byId;

  // 2. Exact code match
  if (subject.code && subject.code.trim()) {
    const cleanSubjectCode = subject.code.trim().toUpperCase();
    // Prefer matching code + same slot & semester
    const byCodeAndSlot = presets.find(
      (course) =>
        course.code &&
        course.code.trim().toUpperCase() === cleanSubjectCode &&
        (!subject.semester || course.semester === subject.semester) &&
        (!subject.electiveSlot || course.electiveSlot === subject.electiveSlot)
    );
    if (byCodeAndSlot) return byCodeAndSlot;

    const byCode = presets.find(
      (course) =>
        course.code &&
        course.code.trim().toUpperCase() === cleanSubjectCode
    );
    if (byCode) return byCode;
  }

  // 3. Match by electiveSlot + name
  const cleanSubjectName = subject.name.trim().toLowerCase();
  if (subject.electiveSlot) {
    const bySlot = presets.find(
      (course) =>
        course.electiveSlot === subject.electiveSlot &&
        course.name.trim().toLowerCase() === cleanSubjectName &&
        (!subject.semester || course.semester === subject.semester)
    );
    if (bySlot) return bySlot;
  }

  // 4. Match by semester + name (ensuring codes don't conflict)
  if (subject.semester) {
    const bySem = presets.find((course) => {
      if (course.semester && course.semester !== subject.semester) return false;
      if (subject.code && course.code && subject.code.trim().toUpperCase() !== course.code.trim().toUpperCase()) return false;
      if (subject.electiveSlot && course.electiveSlot && subject.electiveSlot !== course.electiveSlot) return false;
      return course.name.trim().toLowerCase() === cleanSubjectName;
    });
    if (bySem) return bySem;
  }

  // 5. Fallback name match (only if codes don't conflict and slots don't conflict)
  return presets.find((course) => {
    if (subject.code && course.code && subject.code.trim().toUpperCase() !== course.code.trim().toUpperCase()) return false;
    if (subject.electiveSlot && course.electiveSlot && subject.electiveSlot !== course.electiveSlot) return false;
    return course.name.trim().toLowerCase() === cleanSubjectName;
  });
}

function getSubjectSemester(
  subject: SubjectData,
  department?: string
): number | null {
  const dept = typeof department === "string" ? department : undefined;
  const match =
    subject.name.match(/(?:sem|semester)[-.\s_]*([1-8])/i) ||
    (subject.code && subject.code.match(/(?:sem|semester)[-.\s_]*([1-8])/i));
  if (match) {
    return parseInt(match[1], 10);
  }
  if (
    typeof subject.semester === "number" &&
    subject.semester >= 1 &&
    subject.semester <= 8
  ) {
    return subject.semester;
  }
  const preset = findPresetForSubject(subject, department);
  if (preset?.semester) {
    return preset.semester;
  }
  const gpaList = dept ? getGpaCourses(dept) : getAllGpaCourses();
  const gpaMatch = gpaList.find(
    (c) =>
      (Boolean(c.code) && subject.code === c.code) ||
      c.name.trim().toLowerCase() === subject.name.trim().toLowerCase()
  );
  if (gpaMatch?.semester) {
    return gpaMatch.semester;
  }
  return null;
}

function normalizeSubjectForSyllabus(subject: SubjectData): SubjectData {
  const normalizedName = subject.name
    .trim()
    .toLowerCase()
    .replace(/[–—-]/g, " ")
    .replace(/\s+/g, " ");
  if (normalizedName === "universal human values")
    return { ...subject, courseType: "universal-human-values" };
  if (normalizedName === "standards computer science & engg.")
    return { ...subject, courseType: "standards-course" };
  if (
    normalizedName === "industry oriented course i" ||
    normalizedName === "industry oriented course ii" ||
    normalizedName === "industry oriented course iii"
  ) {
    return { ...subject, courseType: "industry-oriented-tests" };
  }
  if (
    normalizedName === "audit course i" ||
    normalizedName === "audit course ii"
  )
    return { ...subject, courseType: "audit-course" };
  if (
    normalizedName === "heritage of tamils" ||
    normalizedName === "tamils and technology"
  ) {
    const activityOneCount = Math.max(
      1,
      Math.floor(Number(subject.act1No) || 0)
    );
    const activityTwoCount = Math.max(
      1,
      Math.floor(Number(subject.act2No) || 0)
    );
    return {
      ...subject,
      courseType: "heritage-course",
      act1No: activityOneCount,
      act1Scores: syncScoresArray(subject.act1Scores, activityOneCount),
      act2No: activityTwoCount,
      act2Scores: syncScoresArray(subject.act2Scores, activityTwoCount),
    };
  }
  if (normalizedName === "self learning course")
    return { ...subject, code: "CS23L01", courseType: "self-learning" };
  if (normalizedName === "skill development course i")
    return { ...subject, courseType: "laboratory-course" };
  if (normalizedName === "open elective ii")
    return { ...subject, code: "", courseType: "theory" };
  if (
    normalizedName === "cryptography and system security" ||
    normalizedName === "compiler design"
  )
    return { ...subject, courseType: "3-0-2" };
  if (normalizedName === "engineering entrepreneurship development")
    return { ...subject, code: "UC23E01", courseType: "2-0-2" };
  if (
    normalizedName === "perspectives of sustainable development" ||
    normalizedName === "perspectives of sustainability development"
  ) {
    return {
      ...subject,
      name: "Perspectives of Sustainability Development",
      code: "CS23U02",
      courseType: "2-0-2",
    };
  }
  if (normalizedName === "makespace" || normalizedName === "makerspace")
    return { ...subject, name: "Makerspace", courseType: "1-0-4" };
  if (normalizedName === "mini project summer internship") {
    return {
      ...subject,
      courseType: subject.courseType === "internship-training"
        ? "internship-training"
        : "mini-project",
    };
  }
  if (
    normalizedName === "project work" ||
    normalizedName === "internship cum project work" ||
    normalizedName === "project work internship cum project work"
  ) {
    return {
      ...subject,
      name: "Project Work / Internship cum Project Work",
      code:
        subject.code?.toUpperCase() === "EC23801"
          ? "EC23801"
          : subject.code || "CS23801",
      courseType: "project",
    };
  }
  const matchingPreset = getAllPresetCourses().find(
    (course) =>
      course.name
        .trim()
        .toLowerCase()
        .replace(/[–—-]/g, " ")
        .replace(/\s+/g, " ") === normalizedName
  );
  if (matchingPreset) {
    return {
      ...subject,
      name: matchingPreset.name,
      code: matchingPreset.code,
      courseType: matchingPreset.courseType,
    };
  }
  return subject;
}

function mergeDuplicateProjectSubjects(subjects: SubjectData[]): SubjectData[] {
  const projects = subjects.filter((subject) =>
    ["project", "project-work"].includes(getCourseType(subject))
  );
  if (projects.length < 2) return subjects;
  const projectMarkKeys: Array<
    keyof NonNullable<SubjectData["projectWorkMarks"]>
  > = [
    "reviewI",
    "reviewII",
    "reviewIII",
    "thesisGuide",
    "thesisExternal",
    "vivaExternal",
    "vivaInternal",
  ];
  const projectWithMostMarks = projects.toSorted((first, second) => {
    const countMarks = (subject: SubjectData) =>
      projectMarkKeys.filter((key) => {
        const mark = subject.projectWorkMarks?.[key];
        return mark !== "" && mark !== null && mark !== undefined;
      }).length;
    return countMarks(second) - countMarks(first);
  })[0];
  const mergedProjectMark = (
    key: keyof NonNullable<SubjectData["projectWorkMarks"]>
  ) => {
    const markedSubject = projects.find((subject) => {
      const mark = subject.projectWorkMarks?.[key];
      return mark !== "" && mark !== null && mark !== undefined;
    });
    return markedSubject?.projectWorkMarks?.[key] ?? "";
  };
  const projectWorkMarks = {
    reviewI: mergedProjectMark("reviewI"),
    reviewII: mergedProjectMark("reviewII"),
    reviewIII: mergedProjectMark("reviewIII"),
    thesisGuide: mergedProjectMark("thesisGuide"),
    thesisExternal: mergedProjectMark("thesisExternal"),
    vivaExternal: mergedProjectMark("vivaExternal"),
    vivaInternal: mergedProjectMark("vivaInternal"),
  };
  const merged = {
    ...projectWithMostMarks,
    name: "Project Work / Internship cum Project Work",
    code: "CS23801",
    courseType: "project" as const,
    projectWorkMarks,
  };
  const projectIds = new Set(projects.map((subject) => subject.id));
  return [...subjects.filter((subject) => !projectIds.has(subject.id)), merged];
}

function hasEnteredSubjectMarks(subject: SubjectData): boolean {
  const scalarMarks = [
    subject.ese,
    subject.eseLab,
    subject.test1,
    subject.test2,
    subject.act1No,
    subject.act2No,
    subject.lab1No,
    subject.lab2No,
    subject.labCourseWorkMark,
    subject.labCourseMidtermMark,
    subject.labCourseExamMark,
  ];
  return (
    scalarMarks.some(
      (value) => value !== "" && value !== null && value !== undefined
    ) ||
    [
      ...subject.act1Scores,
      ...subject.act2Scores,
      ...subject.lab1Scores,
      ...subject.lab2Scores,
    ].some((value) => value !== "" && value !== null && value !== undefined) ||
    Object.values(subject.projectWorkMarks ?? {}).some(
      (value) => value !== "" && value !== null && value !== undefined
    ) ||
    Object.values(subject.miniProjectMarks ?? {}).some(
      (value) => value !== "" && value !== null && value !== undefined
    ) ||
    Object.values(subject.internshipTrainingMarks ?? {}).some(
      (value) => value !== "" && value !== null && value !== undefined
    )
  );
}

function getCourseProgress(
  subject: SubjectData | undefined,
  calculatedSignatures: Record<string, string>
): CourseProgress {
  if (!subject || !hasEnteredSubjectMarks(subject)) return "Not started";
  if (
    Boolean(calculatedSignatures[subject.id]) &&
    (calculatedSignatures[subject.id] === JSON.stringify(subject) || subjectMarksComplete(subject))
  ) {
    return "Marks completed";
  }

  const courseType = getCourseType(subject);
  if (courseType === 'mini-project' && subject.miniProjectMarks) {
    const marks = subject.miniProjectMarks;
    const values = [marks.reviewI, marks.reviewII, marks.reviewIIIReport, marks.reviewIIIViva];
    const filled = values.filter((v) => v !== '' && v !== null && v !== undefined).length;
    if (filled > 0 && filled < 4) return "Missing information";
  } else if (courseType === 'internship-training' && subject.internshipTrainingMarks) {
    const marks = subject.internshipTrainingMarks;
    const values = [marks.report, marks.presentation, marks.vivaVoce, marks.industryViva];
    const filled = values.filter((v) => v !== '' && v !== null && v !== undefined).length;
    if (filled > 0 && filled < 4) return "Missing information";
  } else if (courseType === 'project-work' && subject.projectWorkMarks) {
    const values = Object.values(subject.projectWorkMarks);
    const filled = values.filter((v) => v !== '' && v !== null && v !== undefined).length;
    if (filled > 0 && filled < values.length) return "Missing information";
  } else {
    const act1Count = Number(subject.act1No) || 0;
    const act2Count = Number(subject.act2No) || 0;
    const lab1Count = Number(subject.lab1No) || 0;
    const lab2Count = Number(subject.lab2No) || 0;
    const act1Entered = subject.act1Scores.filter((v) => v !== '' && v !== null && v !== undefined).length;
    const act2Entered = subject.act2Scores.filter((v) => v !== '' && v !== null && v !== undefined).length;
    const lab1Entered = subject.lab1Scores.filter((v) => v !== '' && v !== null && v !== undefined).length;
    const lab2Entered = subject.lab2Scores.filter((v) => v !== '' && v !== null && v !== undefined).length;

    if (
      (act1Count > 0 && act1Entered < act1Count) ||
      (act2Count > 0 && act2Entered < act2Count) ||
      (lab1Count > 0 && lab1Entered < lab1Count) ||
      (lab2Count > 0 && lab2Entered < lab2Count)
    ) {
      return "Missing information";
    }

    const weights = getCourseWeights(courseType);
    if (weights.testWeight > 0) {
      const hasTest1 = subject.test1 !== '' && subject.test1 !== null && subject.test1 !== undefined;
      const hasTest2 = subject.test2 !== '' && subject.test2 !== null && subject.test2 !== undefined;
      if ((hasTest1 && !hasTest2) || (!hasTest1 && hasTest2)) {
        return "Missing information";
      }
    }
  }

  return "In progress";
}

interface AuthenticatedAppProps {
  user: User | null;
  guestMode: boolean;
  initialDepartment?: Department;
  onSignOut: () => Promise<void>;
  onExitGuest: () => void;
  signOutPending: boolean;
  signOutError: string;
  theme: AppTheme;
  onToggleTheme: () => void;
}

function parseLegacySubjects(): SubjectData[] {
  try {
    const saved = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    const parsed: unknown = saved ? JSON.parse(saved) : null;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SubjectData =>
      Boolean(
        item &&
          typeof item === "object" &&
          typeof item.name === "string" &&
          item.name.trim() &&
          !isGhostPlaceholderCourse(item)
      )
    );
  } catch {
    return [];
  }
}

function firebaseErrorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : "unknown";
}

function WorkspaceLoading({ message }: { message: string }) {
  const reduceMotion = useReducedMotion();
  const pulseClass = reduceMotion ? '' : 'animate-pulse';

  return (
    <main className="min-h-screen bg-transparent p-4 sm:p-6 md:p-8 max-w-5xl mx-auto space-y-6" aria-busy="true" aria-label={message}>
      {/* App bar skeleton */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className={`h-8 w-32 rounded-lg bg-slate-200 dark:bg-slate-800 ${pulseClass}`} />
        <div className="flex items-center gap-3">
          <div className={`h-8 w-20 rounded-lg bg-slate-200 dark:bg-slate-800 ${pulseClass}`} />
          <div className={`h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-800 ${pulseClass}`} />
        </div>
      </div>

      {/* Header card skeleton */}
      <div className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#202024] p-5 shadow-sm space-y-3 ${pulseClass}`}>
        <div className="h-5 w-48 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-4 w-72 rounded bg-slate-100 dark:bg-slate-800/60" />
      </div>

      {/* Grid skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className={`h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#202024] p-4 ${pulseClass}`} />
        <div className={`h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#202024] p-4 ${pulseClass}`} />
      </div>

      <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 pt-4">
        <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>{message}</span>
      </div>
    </main>
  );
}

export default function App() {
  const reduceMotion = useReducedMotion();
  const [user, setUser] = useState<User | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [guestDepartment, setGuestDepartment] = useState<Department>('CSE');
  const [theme, setTheme] = useState<AppTheme>(getInitialTheme);
  const [authResolved, setAuthResolved] = useState(false);
  const [authError, setAuthError] = useState("");
  const [forceGoogleAccountSelection, setForceGoogleAccountSelection] =
    useState(() => {
      try {
        return (
          window.localStorage.getItem(GOOGLE_ACCOUNT_SELECTION_STORE_ID) ===
          "true"
        );
      } catch {
        return false;
      }
    });
  const [signOutPending, setSignOutPending] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [launching, setLaunching] = useState(() => {
    try {
      return window.sessionStorage.getItem("calcredit_launch_played") !== "true";
    } catch {
      return true;
    }
  });
  const [versionConfig, setVersionConfig] = useState<AppVersionConfig | null>(null);

  const checkVersion = useCallback(async () => {
    const cfg = await fetchAppVersionConfig();
    setVersionConfig(cfg);
  }, []);

  useEffect(() => {
    checkVersion();
  }, [checkVersion]);

  useEffect(() => {
    if (document.documentElement.dataset.theme !== theme) {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.error("Unable to save the theme preference:", error);
    }
    try {
      const androidBridge = (window as unknown as {
        AndroidInsets?: {
          setDarkMode?: (isDark: boolean) => void;
        };
      })?.AndroidInsets;
      androidBridge?.setDarkMode?.(theme === "dark");
    } catch {
      // Non-blocking fallback
    }
  }, [theme]);

  const themeSwitchTimeoutRef = useRef<number | null>(null);

  const toggleTheme = useCallback(() => {
    if (themeSwitchTimeoutRef.current !== null) {
      window.clearTimeout(themeSwitchTimeoutRef.current);
    }

    const currentTheme =
      document.documentElement.dataset.theme === "dark" ||
      document.documentElement.classList.contains("dark")
        ? "dark"
        : "light";
    const nextTheme: AppTheme = currentTheme === "light" ? "dark" : "light";

    // 1. Immediately stamp theme-switching class and target theme attributes onto the document root.
    document.documentElement.classList.add("theme-switching");
    document.documentElement.dataset.theme = nextTheme;
    document.documentElement.classList.toggle("dark", nextTheme === "dark");

    // 2. Defer storage I/O, native bridge, and React state reconciliation until after paint
    // so the interaction yields immediately and keeps INP low.
    window.requestAnimationFrame(() => {
      React.startTransition(() => {
        setTheme(nextTheme);
      });
      trackEvent("theme_changed", { theme: nextTheme });
      window.setTimeout(() => {
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
        } catch (error) {
          console.error("Unable to save the theme preference:", error);
        }
        try {
          const androidBridge = (window as unknown as {
            AndroidInsets?: {
              setDarkMode?: (isDark: boolean) => void;
            };
          })?.AndroidInsets;
          androidBridge?.setDarkMode?.(nextTheme === "dark");
        } catch {
          // Non-blocking fallback
        }
      }, 0);
    });

    themeSwitchTimeoutRef.current = window.setTimeout(() => {
      document.documentElement.classList.remove("theme-switching");
      themeSwitchTimeoutRef.current = null;
    }, 600);
  }, []);

  useEffect(() => {
    return () => {
      if (themeSwitchTimeoutRef.current !== null) {
        window.clearTimeout(themeSwitchTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthResolved(true);
      return;
    }
    const authResolutionTimeout = window.setTimeout(() => {
      console.warn(
        "Firebase authentication state did not resolve in time; showing the sign-in screen."
      );
      setAuthResolved(true);
    }, 10000);
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        window.clearTimeout(authResolutionTimeout);
        setUser(nextUser);
        if (nextUser) {
          try {
            window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
          } catch {}
          setForceGoogleAccountSelection(false);
          try {
            window.localStorage.removeItem(GOOGLE_ACCOUNT_SELECTION_STORE_ID);
          } catch (error) {
            console.error(
              "Unable to clear Google account selection preference:",
              error
            );
          }
        }
        setAuthResolved(true);
        setAuthError("");
        setSignOutPending(false);
      },
      (error) => {
        window.clearTimeout(authResolutionTimeout);
        console.error("Unable to resolve authentication state:", error);
        setAuthError(
          "Could not verify your sign-in state. Check your connection and reload the page."
        );
        setAuthResolved(true);
      }
    );
    return () => {
      window.clearTimeout(authResolutionTimeout);
      unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    if (!auth || signOutPending) return;
    setSignOutPending(true);
    setSignOutError("");
    setForceGoogleAccountSelection(true);
    try {
      window.localStorage.setItem(GOOGLE_ACCOUNT_SELECTION_STORE_ID, "true");
    } catch (error) {
      console.error(
        "Unable to save Google account selection preference:",
        error
      );
    }
    try {
      if (Capacitor.isNativePlatform()) {
        await FirebaseAuthentication.signOut().catch(() => {});
      }
      await signOut(auth);
      logSecurityEvent('AUTH_LOGOUT', 'info');
    } catch (error) {
      console.error("Unable to sign out:", error);
      setForceGoogleAccountSelection(false);
      try {
        window.localStorage.removeItem(GOOGLE_ACCOUNT_SELECTION_STORE_ID);
      } catch (storageError) {
        console.error(
          "Unable to clear Google account selection preference:",
          storageError
        );
      }
      setSignOutError("Could not log out. Please try again.");
      setSignOutPending(false);
    }
  };

  const handleContinueAsGuest = (dept: Department = 'CSE') => {
    setAuthError("");
    setGuestDepartment(dept);
    setGuestMode(true);
  };

  const handleExitGuest = () => setGuestMode(false);

  const isOutdated = Boolean(
    versionConfig && isVersionOutdated(CURRENT_APP_VERSION, versionConfig.minimumVersion)
  );
  const isMaintenance = Boolean(versionConfig?.maintenanceMode);

  if (isOutdated || isMaintenance) {
    return (
      <React.Suspense fallback={null}>
        <ForceUpdateScreen
          currentVersion={CURRENT_APP_VERSION}
          config={versionConfig!}
          onRetry={checkVersion}
        />
      </React.Suspense>
    );
  }

  let content: React.ReactNode;
  if (guestMode) {
    content = (
      <AuthenticatedApp
        key={`guest-session-${guestDepartment}`}
        user={null}
        guestMode
        initialDepartment={guestDepartment}
        onSignOut={handleSignOut}
        onExitGuest={handleExitGuest}
        signOutPending={false}
        signOutError=""
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  } else if (!firebaseConfigReady || !auth) {
    content = (
      <React.Suspense fallback={<WorkspaceLoading message="Loading sign-in…" />}>
        <AuthScreen
          configurationError={
            firebaseValidationError
              ? `Configuration error: ${firebaseValidationError}. Sign-in is unavailable.`
              : "Firebase is not configured. Account sign-in is unavailable."
          }
          forceGoogleAccountSelection={forceGoogleAccountSelection}
          onContinueAsGuest={handleContinueAsGuest}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      </React.Suspense>
    );
  } else if (!authResolved) {
    content = <WorkspaceLoading message="Checking your sign-in…" />;
  } else if (authError) {
    content = (
      <main className="min-h-screen bg-transparent flex items-center justify-center p-6">
        <section
          className="max-w-lg w-full bg-white border border-rose-200 p-6 shadow-sm rounded-2xl text-sm text-rose-900"
          role="alert"
        >
          {authError}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 block bg-[#172554] px-4 py-2.5 text-xs font-bold text-white rounded-xl cursor-pointer hover:bg-[#1e3a8a] transition-colors"
          >
            Reload
          </button>
        </section>
      </main>
    );
  } else if (typeof window !== "undefined" && window.location.search.includes("screen=credits")) {
    content = (
      <div className="min-h-screen p-4">
        <React.Suspense fallback={null}>
          <CreditsScreen />
        </React.Suspense>
      </div>
    );
  } else if (typeof window !== "undefined" && window.location.search.includes("screen=courses")) {
    content = (
      <div className="min-h-screen p-4 bg-white text-slate-900 relative">
        <header className="p-4 border-b border-slate-200">
          <h1 className="text-xl font-bold">Matrices and Calculus</h1>
          <p className="text-sm text-slate-600">Total 50.40/100 · Grade U</p>
        </header>
        <div className="p-4 space-y-4">
          <div className="p-4 border rounded-xl bg-slate-50">
            <h2 className="font-bold">CA Test 1</h2>
            <p>Score: 50 / 50</p>
          </div>
          <div className="p-4 border rounded-xl bg-slate-50">
            <h2 className="font-bold">CA Test 2</h2>
            <p>Score: 45 / 50</p>
          </div>
        </div>
        <React.Suspense fallback={null}>
        <MobileCoursesSheet
          isOpen={true}
          semester={1}
          courses={[
            {
              course: { id: "ma3151", name: "Matrices and Calculus", code: "MA3151", type: "Theory", courseType: "theory", semester: 1 },
              subject: null,
              progress: "In progress",
            },
            {
              course: { id: "ph3151", name: "Engineering Physics", code: "PH3151", type: "Theory", courseType: "theory", semester: 1 },
              subject: null,
              progress: "In progress",
            },
          ]}
          electiveSlots={[]}
          electiveOptions={{}}
          selectedSubjectId="ma3151"
          allCoursesCalculated={false}
          onClose={() => {}}
          onSelectCourse={() => {}}
          onCalculateGpa={() => {}}
        />
        </React.Suspense>
      </div>
    );
  } else if (typeof window !== "undefined" && window.location.search.includes("screen=profile")) {
    content = (
      <div className="min-h-screen p-4 bg-slate-900">
        <ProfileDrawer
          isOpen={true}
          onClose={() => {}}
          profile={{
            studentName: "Raghu Nandan S",
            rollNumber: "2026123013",
            department: "CSE",
          }}
          initialSemester={1}
          email="danraghu2008@gmail.com"
          guestMode={false}
          onSave={async () => {}}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenGrades={() => {}}
          onOpenFeedback={() => {}}
          onOpenCredits={() => {}}
          onReplayTour={() => {}}
          onLogout={() => {}}
          logoutPending={false}
        />
      </div>
    );
  } else if (typeof window !== "undefined" && window.location.search.includes("screen=gpa")) {
    content = (
      <div className="min-h-screen p-4">
        <GPACalculator
          subjects={[]}
          calculatedSignatures={{}}
          department="CSE"
          initialSemester={1}
          onCalculate={async () => {}}
          history={[]}
          includeEstimates={false}
          estimatePercentage={80}
          guestMode={false}
        />
      </div>
    );
  } else if (typeof window !== "undefined" && window.location.search.includes("screen=cgpa")) {
    content = (
      <div className="min-h-screen p-4">
        <React.Suspense fallback={null}>
          <CGPAHub department="CSE" />
        </React.Suspense>
      </div>
    );
  } else if (typeof window !== "undefined" && window.location.search.includes("screen=ca-dropdown")) {
    const isEstimated = !window.location.search.includes("estimated=false");
    content = (
      <div className="min-h-screen p-4 max-w-xl mx-auto">
        <ContinuousAssessmentSection
          number={1}
          title="Continuous Assessment 1"
          testMax={50}
          test={45}
          onTestMaxChange={() => {}}
          onTestChange={() => {}}
          testPoints={4.5}
          testWeight={5}
          actNo={0}
          onActNoChange={() => {}}
          actScores={[]}
          onActScoresChange={() => {}}
          actPoints={2.0}
          actWeight={2.5}
          actStartIndex={1}
          labNo={0}
          onLabNoChange={() => {}}
          labScores={[]}
          onLabScoresChange={() => {}}
          labPoints={14.0}
          labWeight={17.5}
          labStartIndex={1}
          estimatedMarks={isEstimated}
          estimatePercentage={80}
          onUncheckEstimate={() => {
            const url = new URL(window.location.href);
            url.searchParams.set("estimated", "false");
            window.location.href = url.toString();
          }}
        />
      </div>
    );
  } else if (!user) {
    content = (
      <React.Suspense fallback={<WorkspaceLoading message="Loading sign-in…" />}>
        <AuthScreen
          forceGoogleAccountSelection={forceGoogleAccountSelection}
          onContinueAsGuest={handleContinueAsGuest}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      </React.Suspense>
    );
  } else {
    content = (
      <AuthenticatedApp
        key={user.uid}
        user={user}
        guestMode={false}
        onSignOut={handleSignOut}
        onExitGuest={handleExitGuest}
        signOutPending={signOutPending}
        signOutError={signOutError}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <>
      <AmbientWallpaper />
      <div
        style={{ display: launching ? 'none' : undefined }}
        className={`contents ${launching ? 'launch-guarded-content hidden' : ''}`}
        aria-hidden={launching ? "true" : undefined}
      >
        {content}
      </div>
      {launching &&
        createPortal(
          <LaunchAnimation
            theme={theme}
            onDone={() => {
              try {
                window.sessionStorage.setItem("calcredit_launch_played", "true");
              } catch {
                /* ignore */
              }
              if (typeof document !== "undefined") {
                document.documentElement.classList.remove("launch-pending");
              }
              setLaunching(false);
            }}
          />,
          document.body
        )}
    </>
  );
}

function AuthenticatedApp({
  user,
  guestMode,
  initialDepartment = 'CSE',
  onSignOut,
  onExitGuest,
  signOutPending,
  signOutError,
  theme,
  onToggleTheme,
}: AuthenticatedAppProps) {
  const reduceMotion = useReducedMotion();
  const [subjects, setSubjects] = useState<SubjectData[]>([]);
  const [profile, setProfile] = useState<AcademicProfileData | null>(() => {
    if (guestMode) {
      return {
        studentName: 'Guest Student',
        rollNumber: 'GUEST',
        department: initialDepartment,
      };
    }
    return null;
  });
  const currentDepartment =
    profile?.department === "ECE"
      ? "ECE"
      : profile?.department === "CIVIL" || profile?.department === "CE"
      ? "CIVIL"
      : profile?.department === "GEO" || profile?.department === "GI" || profile?.department === "GEOINFORMATICS"
      ? "GEO"
      : profile?.department === "BME" || profile?.department === "BM" || profile?.department === "BIOMEDICAL"
      ? "BME"
      : profile?.department === "IT" || profile?.department === "INFORMATION_TECHNOLOGY" || profile?.department === "INFOTECH"
      ? "IT"
      : profile?.department === "EEE" || profile?.department === "ELECTRICAL"
      ? "EEE"
      : profile?.department === "MFG" || profile?.department === "MANUFACTURING"
      ? "MFG"
      : profile?.department === "VLSI" || profile?.department === "ELECTRONICS_VLSI"
      ? "VLSI"
      : profile?.department === "MECH" || profile?.department === "MECHANICAL"
      ? "MECH"
      : profile?.department === "PT" || profile?.department === "PRINTING" || profile?.department === "PPT"
      ? "PT"
      : profile?.department === "MINING" || profile?.department === "MINE" || profile?.department === "MN" || profile?.department === "MI"
      ? "MINING"
      : profile?.department === "MSE" || profile?.department === "MATSCI" || profile?.department === "MS"
      ? "MSE"
      : profile?.department === "IE" || profile?.department === "INDUSTRIAL"
      ? "IE"
      : "CSE";
  const deptPresets = useMemo(
    () => getPresetCourses(currentDepartment),
    [currentDepartment]
  );
  const deptElectiveSlots = useMemo(
    () => getElectiveSlotsBySemester(currentDepartment),
    [currentDepartment]
  );
  const deptGpaCourses = useMemo(
    () => getGpaCourses(currentDepartment),
    [currentDepartment]
  );
  const storedWorkingPos = useRef(getStoredWorkingPosition());
  const [currentSubjectId, setCurrentSubjectId] = useState(() => storedWorkingPos.current?.subjectId ?? "");
  const [selectedSemester, setSelectedSemester] = useState<SemesterNumber | null>(() => {
    const sem = storedWorkingPos.current?.semester;
    return typeof sem === 'number' && sem >= 1 && sem <= 8 ? (sem as SemesterNumber) : null;
  });
  const [isSemesterMenuOpen, setIsSemesterMenuOpen] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "calculator" | "grades" | "gpa" | "cgpa"
  >(() => {
    const tab = storedWorkingPos.current?.activeTab;
    return tab && ["calculator", "grades", "gpa", "cgpa"].includes(tab) ? tab : "calculator";
  });
  const [swipeColOffset, setSwipeColOffset] = useState(0);
  const [undoToast, setUndoToast] = useState<{
    subjectId: string;
    previousSnapshot: SubjectData;
    message: string;
    timestamp: number;
  } | null>(null);
  const undoTimeoutRef = useRef<number | null>(null);

  const triggerUndoableAction = (message: string, previousSubject: SubjectData) => {
    if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
    setUndoToast({
      subjectId: previousSubject.id,
      previousSnapshot: { ...previousSubject },
      message,
      timestamp: Date.now(),
    });
    undoTimeoutRef.current = window.setTimeout(() => {
      setUndoToast(null);
    }, 6000);
  };

  const handlePerformUndo = () => {
    if (!undoToast) return;
    acknowledgeInteraction();
    setSubjects((prev) =>
      prev.map((s) => (s.id === undoToast.subjectId ? { ...undoToast.previousSnapshot } : s))
    );
    setUndoToast(null);
    if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
  };
  const [isMobileCoursesOpen, setIsMobileCoursesOpen] = useState(false);
  const [isDesktopCoursesOpen, setIsDesktopCoursesOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isTourActive, setIsTourActive] = useState(false);

  const handleCloseTour = useCallback(() => {
    forceUnlockTourScroll();
    trackEvent("tutorial_complete");
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, "true");
    } catch {}
    setIsProfileOpen(false);
    setShowFeedbackHub(false);
    setIsMobileCoursesOpen(false);
    setIsDesktopCoursesOpen(false);
    setActiveTab("calculator");
    setIsTourActive(false);
  }, []);

  useEffect(() => {
    if (isTourActive) return;
    try {
      const tourSeen = Boolean(localStorage.getItem(TOUR_STORAGE_KEY));
      if (tourSeen) return;
    } catch {
      return;
    }

    const launchTourWhenIdle = () => {
      trackEvent("tutorial_begin");
      setIsTourActive(true);
    };

    if (typeof window === "undefined") return;

    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    if (typeof win.requestIdleCallback === "function") {
      const idleHandle = win.requestIdleCallback(launchTourWhenIdle, { timeout: 2500 });
      return () => {
        if (typeof win.cancelIdleCallback === "function") {
          win.cancelIdleCallback(idleHandle);
        }
      };
    }

    const timer = setTimeout(launchTourWhenIdle, 1500);
    return () => clearTimeout(timer);
  }, [isTourActive]);
  const [showFeedbackHub, setShowFeedbackHub] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const [includeEstimates, setIncludeEstimates] = useState(false);
  const [estimatePercentage, setEstimatePercentage] = useState(80);
  const [showEstimateHelp, setShowEstimateHelp] = useState(false);
  const estimateHelpRef = useRef<HTMLDivElement>(null);
  const [calculatedSignatures, setCalculatedSignatures] = useState<
    Record<string, string>
  >({});
  const [gpaHistory, setGpaHistory] = useState<GpaHistoryEntry[]>([]);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [dialogElectiveSlot, setDialogElectiveSlot] = useState<string | null>(
    null
  );
  const [dataLoading, setDataLoading] = useState(Boolean(user));
  const [dataError, setDataError] = useState("");
  useEffect(() => {
    try {
      window.localStorage.setItem(
        LAST_WORKING_POSITION_KEY,
        JSON.stringify({
          semester: selectedSemester,
          subjectId: currentSubjectId,
          activeTab,
        })
      );
    } catch {}
  }, [selectedSemester, currentSubjectId, activeTab]);

  const [saveError, setSaveError] = useState("");
  const [saveErrorCanRetrySync, setSaveErrorCanRetrySync] = useState(false);
  const [isErrorDismissing, setIsErrorDismissing] = useState(false);
  const errorTimeoutRef = useRef<number | null>(null);

  const showToastError = useCallback((message: string, canRetrySync = false) => {
    setSaveError(message);
    setSaveErrorCanRetrySync(Boolean(message && canRetrySync));
  }, []);

  useEffect(() => {
    if (!showEstimateHelp) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowEstimateHelp(false);
    };
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (
        estimateHelpRef.current &&
        !estimateHelpRef.current.contains(e.target as Node)
      ) {
        setShowEstimateHelp(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [showEstimateHelp]);

  useEffect(() => {
    if (!saveError) {
      setIsErrorDismissing(false);
      return;
    }

    setIsErrorDismissing(false);
    if (errorTimeoutRef.current) {
      window.clearTimeout(errorTimeoutRef.current);
    }

    // Auto-dismiss after 7 seconds with left-to-right exit transition
    errorTimeoutRef.current = window.setTimeout(() => {
      setIsErrorDismissing(true);
      errorTimeoutRef.current = window.setTimeout(() => {
        showToastError("");
        setIsErrorDismissing(false);
      }, 320);
    }, 7000);

    return () => {
      if (errorTimeoutRef.current) {
        window.clearTimeout(errorTimeoutRef.current);
      }
    };
  }, [saveError, showToastError]);

  const handleDismissSaveError = () => {
    if (errorTimeoutRef.current) {
      window.clearTimeout(errorTimeoutRef.current);
    }
    setIsErrorDismissing(true);
    errorTimeoutRef.current = window.setTimeout(() => {
      showToastError("");
      setIsErrorDismissing(false);
    }, 320);
  };
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [syncAttempt, setSyncAttempt] = useState(0);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [legacySubjects, setLegacySubjects] = useState<SubjectData[]>([]);
  const [migrationResolved, setMigrationResolved] = useState(false);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationError, setMigrationError] = useState("");
  const [calculationState, setCalculationState] = useState<
    "idle" | "calculating" | "saving" | "success" | "error"
  >("idle");
  const persistedSubjectsRef = useRef<Map<string, string>>(new Map());
  const subjectsRef = useRef<SubjectData[]>(subjects);
  subjectsRef.current = subjects;
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const preferencesQueueRef = useRef<Promise<void>>(Promise.resolve());
  const preferencesSignatureRef = useRef("");
  const preferencesSyncFailedRef = useRef(false);
  const semesterMenuRef = useRef<HTMLDivElement>(null);
  const latestPreferencesRef = useRef({
    currentSubjectId,
    activeTab,
    includeEstimates,
    estimatePercentage,
    selectedSemester,
  });
  const calculationRevisionRef = useRef(0);

  useEffect(() => {
    if (!isSemesterMenuOpen) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        semesterMenuRef.current &&
        !semesterMenuRef.current.contains(event.target as Node)
      ) {
        setIsSemesterMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () =>
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [isSemesterMenuOpen]);
  const mobileCoursesButtonRef = useRef<HTMLButtonElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const dialogReturnFocusRef = useRef<HTMLElement | null>(null);
  latestPreferencesRef.current = {
    currentSubjectId,
    activeTab,
    includeEstimates,
    estimatePercentage,
    selectedSemester,
  };

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const cachedDraft = readOfflineDraft(user.uid);
    setDataLoading(true);
    setDataError("");
    void loadUserWorkspace(user.uid)
      .then((workspace) => {
        if (cancelled) return;
        const loadedSubjects = mergeDuplicateProjectSubjects(
          mergePendingSubjects(workspace.subjects, cachedDraft ?? createOfflineDraft(user.uid))
            .filter((s) => !isGhostPlaceholderCourse(s))
            .map(normalizeSubjectForSyllabus)
        );
        setProfile(workspace.profile);
        const recalculationRequiredTypes = new Set([
          "universal-human-values",
          "standards-course",
          "audit-course",
          "heritage-course",
          "self-learning",
          "laboratory-course",
          "project",
          "project-work",
        ]);
        const currentCalculationSignatures = {
          ...workspace.calculatedSignatures,
          ...(cachedDraft?.calculatedSignatures ?? {}),
        };
        loadedSubjects.forEach((subject) => {
          if (recalculationRequiredTypes.has(getCourseType(subject)))
            delete currentCalculationSignatures[subject.id];
        });
        setSubjects(loadedSubjects);

        const firstMatchedCourse = loadedSubjects
          .map((subject) =>
            findPresetForSubject(subject, workspace.profile?.department)
          )
          .find(Boolean);
        const savedSemester = workspace.preferences.selectedSemester;
        const initialSemester =
          savedSemester !== null && savedSemester >= 1 && savedSemester <= 8
            ? (savedSemester as SemesterNumber)
            : firstMatchedCourse?.semester ?? 1;
        setSelectedSemester(initialSemester);

        const preferredId = workspace.preferences.currentSubjectId;
        const matchingSemSubject = loadedSubjects.find(
          (s) =>
            s.id === preferredId &&
            getSubjectSemester(s, workspace.profile?.department) === initialSemester
        );
        const firstInSemSubject = loadedSubjects.find(
          (s) =>
            getSubjectSemester(s, workspace.profile?.department) === initialSemester
        );
        const selectedId =
          matchingSemSubject?.id ||
          firstInSemSubject?.id ||
          loadedSubjects[0]?.id ||
          "";
        setCurrentSubjectId(selectedId);
        setIsEditorOpen(false);
        setActiveTab(workspace.preferences.activeTab);
        setIncludeEstimates(workspace.preferences.includeEstimates);
        setEstimatePercentage(workspace.preferences.estimatePercentage);
        setCalculatedSignatures(currentCalculationSignatures);
        setGpaHistory(workspace.gpaHistory);
        setLegacySubjects(parseLegacySubjects());
        setMigrationResolved(workspace.migrationResolved);
        persistedSubjectsRef.current = workspace.persistedSubjectSnapshots;
        preferencesSignatureRef.current = JSON.stringify({
          currentSubjectId: selectedId,
          activeTab: workspace.preferences.activeTab,
          includeEstimates: workspace.preferences.includeEstimates,
          estimatePercentage: workspace.preferences.estimatePercentage,
          selectedSemester: initialSemester,
        });
        setIsDialogOpen(false);
        setDataLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("Unable to load account data:", error);
        if (cachedDraft) {
          const cachedWorkspace = fallbackWorkspaceFromDraft(cachedDraft);
          const loadedSubjects = mergeDuplicateProjectSubjects(
            cachedWorkspace.subjects
              .filter((subject) => !isGhostPlaceholderCourse(subject))
              .map(normalizeSubjectForSyllabus)
          );
          setProfile(cachedWorkspace.profile);
          setSubjects(loadedSubjects);
          setCalculatedSignatures(cachedWorkspace.calculatedSignatures);
          setGpaHistory(cachedWorkspace.gpaHistory);
          setMigrationResolved(true);
          persistedSubjectsRef.current = new Map(
            loadedSubjects.map((subject) => [subject.id, JSON.stringify(subject)])
          );
          cachedDraft.pendingSubjectIds.forEach((id) => {
            const subject = loadedSubjects.find((item) => item.id === id);
            if (subject) {
              persistedSubjectsRef.current.set(id, `__offline_pending__${JSON.stringify(subject)}`);
            }
          });
          cachedDraft.deletedSubjectIds.forEach((id) =>
            persistedSubjectsRef.current.set(id, "__offline_deleted__")
          );
          const initialSemester = (cachedWorkspace.preferences.selectedSemester ??
            (loadedSubjects[0] ? getSubjectSemester(loadedSubjects[0]) : null) ?? 1) as SemesterNumber;
          setSelectedSemester(initialSemester);
          setCurrentSubjectId(
            loadedSubjects.some((subject) => subject.id === cachedWorkspace.preferences.currentSubjectId)
              ? cachedWorkspace.preferences.currentSubjectId
              : loadedSubjects[0]?.id ?? ""
          );
          setActiveTab(cachedWorkspace.preferences.activeTab);
          setIncludeEstimates(cachedWorkspace.preferences.includeEstimates);
          setEstimatePercentage(cachedWorkspace.preferences.estimatePercentage);
          preferencesSignatureRef.current = JSON.stringify(cachedWorkspace.preferences);
          showToastError(
            "Using this device's saved workspace. Pending changes will sync when connection returns.",
            true
          );
          setDataLoading(false);
          return;
        }
        setDataError(
          "Could not load your account data. Check your connection, then retry."
        );
        setDataLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, loadAttempt]);

  useEffect(() => {
    const updateOnlineState = () => {
      setIsOnline(navigator.onLine);
      if (navigator.onLine) setSyncAttempt((attempt) => attempt + 1);
    };
    window.addEventListener("online", updateOnlineState);
    window.addEventListener("offline", updateOnlineState);
    return () => {
      window.removeEventListener("online", updateOnlineState);
      window.removeEventListener("offline", updateOnlineState);
    };
  }, []);

  useEffect(() => {
    if (!user || dataLoading || dataError) return;
    const existing = readOfflineDraft(user.uid) ?? createOfflineDraft(user.uid);
    const changes = getPendingSubjectChanges(
      subjects,
      persistedSubjectsRef.current,
      existing.pendingSubjectIds,
      existing.deletedSubjectIds
    );
    writeOfflineDraft({
      ...existing,
      updatedAt: Date.now(),
      subjects,
      pendingSubjectIds: changes.pendingSubjectIds,
      deletedSubjectIds: changes.deletedSubjectIds,
      calculatedSignatures,
      profile,
      preferences: {
        currentSubjectId,
        activeTab,
        includeEstimates,
        estimatePercentage,
        selectedSemester,
      },
      gpaHistory,
    });
  }, [
    user?.uid,
    dataLoading,
    dataError,
    subjects,
    calculatedSignatures,
    profile,
    currentSubjectId,
    activeTab,
    includeEstimates,
    estimatePercentage,
    selectedSemester,
    gpaHistory,
  ]);

  useEffect(() => {
    if (!user || dataLoading || dataError) return;
    const snapshot = [...subjects];
    const timeout = window.setTimeout(() => {
      if (!isOnline) {
        showToastError(
          "You're offline. Your changes are saved on this device and will sync when you're back online.",
          true
        );
        return;
      }
      persistQueueRef.current = persistQueueRef.current
        .then(async () => {
          const latestSnapshots = await syncUserSubjects(
            user.uid,
            snapshot,
            persistedSubjectsRef.current
          );
          persistedSubjectsRef.current = latestSnapshots;
          let draft = readOfflineDraft(user.uid);
          if (draft) {
            draft = removeSyncedPendingSubjects(
              draft,
              snapshot,
              draft.deletedSubjectIds
            );
            const latestById = new Map(snapshot.map((subject) => [subject.id, subject]));
            const liveById = new Map(subjectsRef.current.map((subject) => [subject.id, subject]));
            for (const [subjectId, record] of Object.entries(draft.pendingGrades)) {
              const savedSubject = latestById.get(subjectId);
              const liveSubject = liveById.get(subjectId);
              if (!savedSubject || JSON.stringify(savedSubject) !== record.inputSignature) {
                // Only drop a pending grade if the latest live subject also no longer matches its signature.
                if (!liveSubject || JSON.stringify(liveSubject) !== record.inputSignature) {
                  const pendingGrades: Record<string, PendingGradeRecord> = { ...draft.pendingGrades };
                  delete pendingGrades[subjectId];
                  draft = { ...draft, pendingGrades };
                }
                continue;
              }
              await saveCalculatedGrade(user.uid, savedSubject, record);
              const freshDraft = readOfflineDraft(user.uid);
              if (freshDraft) {
                const pendingGrades: Record<string, PendingGradeRecord> = { ...freshDraft.pendingGrades };
                if (pendingGrades[subjectId]?.inputSignature === record.inputSignature) {
                  delete pendingGrades[subjectId];
                }
                draft = { ...freshDraft, pendingGrades };
                writeOfflineDraft(draft);
              }
            }
            writeOfflineDraft(draft);
            if (
              !draft.pendingSubjectIds.length &&
              !draft.deletedSubjectIds.length &&
              !Object.keys(draft.pendingGrades).length &&
              !preferencesSyncFailedRef.current
            ) {
              showToastError("");
            }
          } else if (!preferencesSyncFailedRef.current) {
            showToastError("");
          }
        })
        .catch((error: unknown) => {
          console.error("Unable to save account data:", error);
          showToastError(
            !navigator.onLine
              ? "You're offline. Your changes are saved on this device and will sync when you're back online."
              : `You're online, but sync failed (Firebase: ${firebaseErrorCode(error)}). Your changes remain saved on this device; retry sync.`,
            true
          );
        });
    }, 450);
    return () => window.clearTimeout(timeout);
  }, [subjects, user?.uid, dataLoading, dataError, isOnline, syncAttempt]);

  useEffect(() => {
    if (!user || dataLoading || dataError) return;
    const preferences = {
      currentSubjectId,
      activeTab,
      includeEstimates,
      estimatePercentage,
      selectedSemester,
    };
    const signature = JSON.stringify(preferences);
    if (signature === preferencesSignatureRef.current) return;
    const timeout = window.setTimeout(() => {
      preferencesQueueRef.current = preferencesQueueRef.current
        .then(async () => {
          if (
            signature === preferencesSignatureRef.current ||
            signature !== JSON.stringify(latestPreferencesRef.current)
          )
            return;
          await saveUserPreferences(user.uid, preferences);
          preferencesSyncFailedRef.current = false;
          if (signature === JSON.stringify(latestPreferencesRef.current)) {
            preferencesSignatureRef.current = signature;
          }
          const latestDraft = readOfflineDraft(user.uid);
          if (
            !latestDraft ||
            (!latestDraft.pendingSubjectIds.length &&
              !latestDraft.deletedSubjectIds.length &&
              !Object.keys(latestDraft.pendingGrades).length)
          ) {
            showToastError("");
          }
        })
        .catch((error: unknown) => {
          console.error("Unable to save account preferences:", error);
          preferencesSyncFailedRef.current = true;
          showToastError("Your latest preferences could not be saved.", true);
        });
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [
    currentSubjectId,
    activeTab,
    includeEstimates,
    estimatePercentage,
    selectedSemester,
    user?.uid,
    dataLoading,
    dataError,
    syncAttempt,
  ]);

  useEffect(() => {
    if (isDialogOpen || !dialogReturnFocusRef.current) return;
    dialogReturnFocusRef.current.focus();
    dialogReturnFocusRef.current = null;
  }, [isDialogOpen]);

  useEffect(() => {
    const screenName = showFeedbackHub
      ? "feedback"
      : showCredits
      ? "credits"
      : isDesktopCoursesOpen
      ? "courses"
      : activeTab;
    trackEvent("screen_view", { screen_name: screenName });
    if (screenName === "credits") {
      trackEvent("credits_opened");
    }
  }, [activeTab, showFeedbackHub, showCredits, isDesktopCoursesOpen]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = CapacitorApp.addListener("backButton", () => {
      if (isTourActive) return void handleCloseTour();
      if (isMobileCoursesOpen) return void setIsMobileCoursesOpen(false);
      if (isDialogOpen) return void setIsDialogOpen(false);
      if (isProfileOpen) return void setIsProfileOpen(false);
      if (isEditorOpen) return void setIsEditorOpen(false);
      if (showFeedbackHub) return void setShowFeedbackHub(false);
      if (showCredits) return void setShowCredits(false);
      if (activeTab !== "calculator") return void setActiveTab("calculator");
      void CapacitorApp.exitApp();
    });
    return () => { void listener.then((handle) => handle.remove()); };
  }, [activeTab, isDialogOpen, isEditorOpen, isMobileCoursesOpen, isProfileOpen, isTourActive, showCredits, showFeedbackHub, handleCloseTour]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [currentSubjectId]);

  // Keep numeric mark fields and their immediate label context above the
  // Android keyboard. visualViewport reflects the actual available viewport
  // on modern WebViews; when it is unavailable we retain normal browser flow.
  useEffect(() => {
    let focusedField: HTMLInputElement | null = null;
    let frame: number | null = null;
    const viewport = window.visualViewport;

    const keepFocusedFieldVisible = () => {
      if (!focusedField || document.activeElement !== focusedField) return;
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const availableHeight = viewport?.height ?? window.innerHeight;
        const bounds = focusedField?.getBoundingClientRect();
        if (!bounds) return;
        const topClearance = 84;
        const bottomClearance = 88;
        const lowerBound = availableHeight - bottomClearance;
        if (bounds.bottom > lowerBound) {
          window.scrollBy({ top: bounds.bottom - lowerBound, behavior: "smooth" });
        } else if (bounds.top < topClearance) {
          window.scrollBy({ top: bounds.top - topClearance, behavior: "smooth" });
        }
      });
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      focusedField = target instanceof HTMLInputElement && (target.type === "number" || target.inputMode === "decimal" || target.inputMode === "numeric")
        ? target
        : null;
      keepFocusedFieldVisible();
    };
    const onFocusOut = () => { focusedField = null; };

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    viewport?.addEventListener("resize", keepFocusedFieldVisible);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      viewport?.removeEventListener("resize", keepFocusedFieldVisible);
    };
  }, []);

  const currentSubject = useMemo(() => {
    // 1. Direct match by currentSubjectId
    let found = subjects.find(
      (s) => s.id === currentSubjectId && !isGhostPlaceholderCourse(s)
    );
    if (found) {
      if (selectedSemester === null) return found;
      const sem = getSubjectSemester(found, currentDepartment);
      if (sem === null || sem === selectedSemester) return found;
    }

    // 2. Flexible prefix match (with or without 'course_' prefix)
    if (currentSubjectId) {
      const strippedId = currentSubjectId.replace(/^course_/, "");
      const altFound = subjects.find(
        (s) =>
          !isGhostPlaceholderCourse(s) &&
          (s.id === strippedId || s.id === `course_${strippedId}`)
      );
      if (altFound) {
        if (selectedSemester === null) return altFound;
        const sem = getSubjectSemester(altFound, currentDepartment);
        if (sem === null || sem === selectedSemester) return altFound;
      }

      // 3. Match via Preset Course for the current department
      const presets = getPresetCourses(currentDepartment);
      const matchingPreset = presets.find(
        (p) =>
          p.id === currentSubjectId ||
          `course_${p.id}` === currentSubjectId ||
          p.id === strippedId ||
          (Boolean(p.code) && p.code.toUpperCase() === strippedId.toUpperCase())
      );
      if (matchingPreset) {
        const presetSubject = findSubjectForCourse(subjects, matchingPreset);
        if (presetSubject && !isGhostPlaceholderCourse(presetSubject)) {
          return presetSubject;
        }
      }
    }

    // 4. Semester fallback ONLY if no match was found
    if (selectedSemester !== null) {
      const semSubject = subjects.find((s) => {
        if (isGhostPlaceholderCourse(s)) return false;
        const sem = getSubjectSemester(s, currentDepartment);
        return sem === selectedSemester;
      });
      if (semSubject) return semSubject;
    }
    return (
      subjects.find((s) => !isGhostPlaceholderCourse(s)) || DEFAULT_SUBJECT
    );
  }, [subjects, currentSubjectId, selectedSemester, currentDepartment]);

  useEffect(() => {
    if (
      currentSubject.id &&
      currentSubject.id !== "sub_1" &&
      currentSubject.id !== currentSubjectId
    ) {
      setCurrentSubjectId(currentSubject.id);
    }
  }, [currentSubject.id, currentSubjectId]);

  const hasSubjectSelected = Boolean(
    currentSubject.name && currentSubject.name.trim().length > 0
  );
  const currentSubjectSignature = JSON.stringify(currentSubject);
  const hasCalculatedCurrentSubject =
    calculatedSignatures[currentSubject.id] === currentSubjectSignature;
  const currentSubjectUsesEstimates =
    includeEstimates && hasEstimateableComponents(currentSubject);
  const displayedSubject = currentSubjectUsesEstimates
    ? applyEstimatedScores(currentSubject, estimatePercentage)
    : currentSubject;
  const isComputationalThinking =
    currentSubject.code === "CS23101" ||
    currentSubject.courseType === "1-0-2" ||
    Boolean(
      currentSubject.name &&
        currentSubject.name.toLowerCase().includes("computational")
    );
  const isIndustryOrientedTests =
    getCourseType(currentSubject) === "industry-oriented-tests";
  const currentCourseType = getCourseType(currentSubject);
  const isUniversalHumanValues = currentCourseType === "universal-human-values";
  const isSelfLearning = currentCourseType === "self-learning";
  const isLaboratoryCourse = currentCourseType === "laboratory-course";
  const isTwoTestCourse = [
    "industry-oriented-tests",
    "standards-course",
    "audit-course",
  ].includes(currentCourseType);
  const markMaximum = (key: string, fallback: number) =>
    Math.max(1, Number(currentSubject.markMaxima?.[key]) || fallback);

  // Update specific fields of the current subject
  const updateCurrentSubject = (updates: Partial<SubjectData>) => {
    if (undoToast) {
      setUndoToast(null);
      if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
    }
    calculationRevisionRef.current += 1;
    setSubjects((prev) =>
      prev.map((s) => {
        if (s.id !== currentSubject.id) return s;

        const updated = {
          ...s,
          ...updates,
          ...(updates.markMaxima ? { markMaxima: { ...s.markMaxima, ...updates.markMaxima } } : {}),
          ...(updates.miniProjectMarks ? { miniProjectMarks: { ...s.miniProjectMarks, ...updates.miniProjectMarks } } : {}),
          ...(updates.internshipTrainingMarks
            ? { internshipTrainingMarks: { ...s.internshipTrainingMarks, ...updates.internshipTrainingMarks } }
            : {}),
          ...(updates.projectWorkMarks ? { projectWorkMarks: { ...s.projectWorkMarks, ...updates.projectWorkMarks } } : {}),
        };

        // Preserve existing scores and default newly added entries to 8 when estimates are off.
        if (updates.act1No !== undefined) {
          const previousLength = updated.act1Scores.length;
          updated.act1Scores = syncScoresArray(
            updated.act1Scores,
            updates.act1No
          );
          if (!includeEstimates && !isUniversalHumanValues) {
            for (
              let index = previousLength;
              index < updated.act1Scores.length;
              index += 1
            )
              updated.act1Scores[index] = 8;
          }
        }
        if (updates.act2No !== undefined) {
          const previousLength = updated.act2Scores.length;
          updated.act2Scores = syncScoresArray(
            updated.act2Scores,
            updates.act2No
          );
          if (!includeEstimates && !isUniversalHumanValues) {
            for (
              let index = previousLength;
              index < updated.act2Scores.length;
              index += 1
            )
              updated.act2Scores[index] = 8;
          }
        }
        if (updates.lab1No !== undefined) {
          const previousLength = updated.lab1Scores.length;
          updated.lab1Scores = syncScoresArray(
            updated.lab1Scores,
            updates.lab1No
          );
          if (!includeEstimates && !isUniversalHumanValues) {
            for (
              let index = previousLength;
              index < updated.lab1Scores.length;
              index += 1
            )
              updated.lab1Scores[index] = 8;
          }
        }
        if (updates.lab2No !== undefined) {
          const previousLength = updated.lab2Scores.length;
          updated.lab2Scores = syncScoresArray(
            updated.lab2Scores,
            updates.lab2No
          );
          if (!includeEstimates && !isUniversalHumanValues) {
            for (
              let index = previousLength;
              index < updated.lab2Scores.length;
              index += 1
            )
              updated.lab2Scores[index] = 8;
          }
        }

        return updated;
      })
    );
  };

  const updateMarkMaximum = (
    key: string,
    value: number | string,
    scoreField?: keyof SubjectData,
    fallback = 100
  ) => {
    const nextMax = Math.max(1, Number(value) || fallback);
    if (undoToast) {
      setUndoToast(null);
      if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
    }
    calculationRevisionRef.current += 1;
    setSubjects((prev) =>
      prev.map((s) => {
        if (s.id !== currentSubject.id) return s;
        const currentScore = scoreField ? s[scoreField] : undefined;
        return {
          ...s,
          markMaxima: {
            ...s.markMaxima,
            [key]: value,
          },
          ...(scoreField && currentScore !== "" && currentScore !== undefined
            ? { [scoreField]: Math.min(nextMax, Math.max(0, Number(currentScore) || 0)) }
            : {}),
        };
      })
    );
  };

  const updateEstimateSettings = (
    nextEnabled: boolean,
    nextPercentage = estimatePercentage
  ) => {
    calculationRevisionRef.current += 1;
    setIncludeEstimates(nextEnabled);
    setEstimatePercentage(nextPercentage);
    setCalculatedSignatures((previous) => {
      const next = { ...previous };
      delete next[currentSubject.id];
      return next;
    });
  };

  const handleSemesterChange = (value: string) => {
    const semester = Number(value) as SemesterNumber;
    if (!Number.isInteger(semester) || semester < 1 || semester > 8) {
      setSelectedSemester(null);
      setIsEditorOpen(false);
      return;
    }
    setSelectedSemester(semester);
    setIsEditorOpen(false);
    const currentSubjectSem = getSubjectSemester(currentSubject, currentDepartment);
    if (currentSubjectSem !== null && currentSubjectSem !== semester) {
      const matchInNewSem = subjects.find(
        (s) =>
          !isGhostPlaceholderCourse(s) &&
          getSubjectSemester(s, currentDepartment) === semester
      );
      setCurrentSubjectId(matchInNewSem ? matchInNewSem.id : "");
    }
    if (activeTab !== "cgpa") setActiveTab("calculator");
    setIsDesktopCoursesOpen(false);
    setShowFeedbackHub(false);
  };

  const applyPresetCourseToSubjects = (
    previous: SubjectData[],
    course: PresetCourse,
    department: Department
  ): { nextSubjects: SubjectData[]; targetSubjectId: string } => {
    const isHeritageCourse =
      getCourseType({
        ...DEFAULT_SUBJECT,
        name: course.name,
        courseType: course.courseType,
      }) === "heritage-course" ||
      course.name.trim().toLowerCase() === "heritage of tamils" ||
      course.code === "UC23H01";

    const stableId = `course_${course.id}`;
    let targetSubjectId = stableId;

    const existing = findSubjectForCourse(previous, course);
    if (existing) {
      targetSubjectId = existing.id;
      let hasChanges = false;
      let updatedSubject = existing;

      if (!updatedSubject.semester && course.semester) {
        updatedSubject = { ...updatedSubject, semester: course.semester };
        hasChanges = true;
      }
      if (!updatedSubject.code && course.code) {
        updatedSubject = { ...updatedSubject, code: course.code };
        hasChanges = true;
      }
      if (isHeritageCourse && updatedSubject.courseType !== "heritage-course") {
        const act1Count = Math.max(1, Number(existing.act1No) || 0);
        const act2Count = Math.max(1, Number(existing.act2No) || 0);
        updatedSubject = {
          ...updatedSubject,
          courseType: "heritage-course",
          act1No: act1Count,
          act1Scores: syncScoresArray(updatedSubject.act1Scores, act1Count),
          act2No: act2Count,
          act2Scores: syncScoresArray(updatedSubject.act2Scores, act2Count),
          ...(course.electiveSlot ? { electiveSlot: course.electiveSlot } : {}),
        };
        hasChanges = true;
      } else if (course.electiveSlot && updatedSubject.electiveSlot !== course.electiveSlot) {
        updatedSubject = { ...updatedSubject, electiveSlot: course.electiveSlot };
        hasChanges = true;
      }

      let nextSubjects = previous;
      if (course.electiveSlot && course.semester) {
        nextSubjects = previous.filter((s) => {
          if (s.id === existing.id) return true;
          const sPreset = findPresetForSubject(s, department);
          const sSlot = s.electiveSlot || sPreset?.electiveSlot;
          const sSem = s.semester ?? sPreset?.semester;
          return !(sSlot === course.electiveSlot && sSem === course.semester);
        });
      }
      if (hasChanges) {
        nextSubjects = nextSubjects.map((s) => (s.id === existing.id ? updatedSubject : s));
      }

      return { nextSubjects, targetSubjectId };
    }

    // If choosing an elective for a specific slot, replace any previous elective subject in that same slot for this semester
    let filteredPrevious = previous;
    if (course.electiveSlot && course.semester) {
      filteredPrevious = previous.filter((s) => {
        const sPreset = findPresetForSubject(s, department);
        const sSlot = s.electiveSlot || sPreset?.electiveSlot;
        const sSem = s.semester ?? sPreset?.semester;
        return !(sSlot === course.electiveSlot && sSem === course.semester);
      });
    }

    const newSubject: SubjectData = {
      ...DEFAULT_SUBJECT,
      id: stableId,
      name: course.name,
      code: course.code,
      semester: course.semester,
      courseType: isHeritageCourse ? "heritage-course" : course.courseType,
      electiveSlot: course.electiveSlot,
      ...(course.courseType === "universal-human-values"
        ? { act1No: 1, act1Scores: [""], act2No: 1, act2Scores: [""] }
        : {}),
      ...(isHeritageCourse
        ? { act1No: 1, act1Scores: [""], act2No: 1, act2Scores: [""] }
        : {}),
      ...(course.courseType === "self-learning"
        ? { selfLearningPassMark: 50 }
        : {}),
    };
    targetSubjectId = newSubject.id;
    return { nextSubjects: [...filteredPrevious, newSubject], targetSubjectId };
  };

  const handleOpenPresetCourse = (course: PresetCourse) => {
    if (undoToast) {
      setUndoToast(null);
      if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
    }
    acknowledgeSelection();
    calculationRevisionRef.current += 1;

    // Synchronously compute the updated subjects list and exact deterministic target ID
    const result = applyPresetCourseToSubjects(subjects, course, currentDepartment);
    const targetSubjectId = result.targetSubjectId;

    React.startTransition(() => {
      setSubjects(result.nextSubjects);
      setCurrentSubjectId(targetSubjectId);
      setSelectedSemester(course.semester);
      setActiveTab("calculator");
      setIsDesktopCoursesOpen(false);
      setIsMobileCoursesOpen(false);
      setShowFeedbackHub(false);
      setIsEditorOpen(true);
      setIsDialogOpen(false);
    });
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });
  };

  const handleAssignElectiveCourse = (course: PresetCourse) => {
    if (undoToast) {
      setUndoToast(null);
      if (undoTimeoutRef.current) window.clearTimeout(undoTimeoutRef.current);
    }
    acknowledgeSelection();
    calculationRevisionRef.current += 1;

    const result = applyPresetCourseToSubjects(subjects, course, currentDepartment);
    setSubjects(result.nextSubjects);
  };

  const handleOpenElectivePicker = (slot: string) => {
    const activeElement = document.activeElement;
    dialogReturnFocusRef.current =
      activeElement instanceof HTMLElement &&
      activeElement.closest("#mobile-courses-sheet")
        ? mobileCoursesButtonRef.current
        : activeElement instanceof HTMLElement
        ? activeElement
        : null;
    setDialogElectiveSlot(slot);
    setIsDialogOpen(true);
  };

  const handleCloseSubjectDialog = () => {
    setIsDialogOpen(false);
  };

  const closeMobileCourses = useCallback(
    () => setIsMobileCoursesOpen(false),
    []
  );
  const closeProfileDrawer = useCallback(() => setIsProfileOpen(false), []);
  const handleOpenFeedbackHub = () => {
    setIsProfileOpen(false);
    setIsMobileCoursesOpen(false);
    setIsDesktopCoursesOpen(false);
    setShowCredits(false);
    setShowFeedbackHub(true);
  };

  const handleRestoreTestMaxForTour = useCallback(() => {
    if (currentSubject && currentSubject.test1Max !== 50) {
      updateCurrentSubject({ test1Max: 50 });
    }
  }, [currentSubject, updateCurrentSubject]);

  const handleOpenCourseCalculatorForTour = useCallback(() => {
    setIsProfileOpen(false);
    setShowFeedbackHub(false);
    setShowCredits(false);
    setIsMobileCoursesOpen(false);
    setIsDesktopCoursesOpen(false);
    setActiveTab("calculator");
    const currentSem = selectedSemester ?? 1;
    if (!selectedSemester) {
      setSelectedSemester(1);
    }
    if (!isEditorOpen || !hasSubjectSelected) {
      const semCourses = deptPresets.filter((course) => course.semester === currentSem && course.group !== "elective");
      const targetCourse =
        semCourses.find(
          (course) =>
            course.courseType === "theory" || !["project", "project-work", "mini-project"].includes(course.courseType)
        ) || semCourses[0];
      if (targetCourse) {
        handleOpenPresetCourse(targetCourse);
      }
    }
  }, [selectedSemester, isEditorOpen, hasSubjectSelected, deptPresets, handleOpenPresetCourse]);

  const handleOpenTargetSimulatorForTour = useCallback(() => {
    setIsProfileOpen(false);
    setShowFeedbackHub(false);
    setShowCredits(false);
    setIsMobileCoursesOpen(false);
    setIsDesktopCoursesOpen(false);
    setActiveTab("calculator");
    const currentSem = selectedSemester ?? 1;
    if (!selectedSemester) {
      setSelectedSemester(1);
    }
    if (!isEditorOpen || !hasSubjectSelected) {
      const semCourses = deptPresets.filter((course) => course.semester === currentSem && course.group !== "elective");
      const targetCourse =
        semCourses.find(
          (course) =>
            course.courseType === "theory" || !["project", "project-work", "mini-project"].includes(course.courseType)
        ) || semCourses[0];
      if (targetCourse) {
        handleOpenPresetCourse(targetCourse);
      }
    }
  }, [selectedSemester, isEditorOpen, hasSubjectSelected, deptPresets, handleOpenPresetCourse]);

  const handleOpenGrades = () => {
    setIsProfileOpen(false);
    setIsMobileCoursesOpen(false);
    setIsDesktopCoursesOpen(false);
    setShowCredits(false);
    setShowFeedbackHub(false);
    setActiveTab("grades");
  };

  const handleOpenCredits = () => {
    setIsProfileOpen(false);
    setIsMobileCoursesOpen(false);
    setIsDesktopCoursesOpen(false);
    setShowFeedbackHub(false);
    setShowCredits(true);
  };

  const handleSaveAcademicProfile = async (
    values: AcademicProfileFormValues
  ) => {
    const { selectedSemester: nextSemester, ...nextProfile } = values;
    const nextActiveTab =
      selectedSemester !== nextSemester ? "calculator" : activeTab;
    const nextPreferences = {
      currentSubjectId,
      activeTab: nextActiveTab,
      includeEstimates,
      estimatePercentage,
      selectedSemester: nextSemester,
    };
    latestPreferencesRef.current = nextPreferences;

    if (user) {
      const saveTask = preferencesQueueRef.current.then(async () => {
        await saveUserAcademicProfile(user.uid, nextProfile, nextPreferences);
        preferencesSignatureRef.current = JSON.stringify(nextPreferences);
      });
      preferencesQueueRef.current = saveTask.catch(() => undefined);
      await saveTask;
    }

    setProfile(nextProfile);
    setSelectedSemester(nextSemester);
    setActiveTab(nextActiveTab);
    trackEvent("academic_profile_saved", {
      department: nextProfile.department,
      semester: nextSemester,
    });
    if (selectedSemester !== nextSemester) {
      setIsEditorOpen(false);
      setIsMobileCoursesOpen(false);
      setIsDialogOpen(false);
    }
    showToastError("");
  };

  const handleProfileLogout = () => {
    setIsProfileOpen(false);
    setIsMobileCoursesOpen(false);
    if (user) {
      void onSignOut();
    } else {
      onExitGuest();
    }
  };

  const handleReset = () => {
    triggerUndoableAction(`Cleared marks for ${currentSubject.name || 'course'}`, currentSubject);
    updateCurrentSubject({
      ...DEFAULT_SUBJECT,
      id: currentSubject.id,
      name: currentSubject.name,
      code: currentSubject.code,
      courseType: currentSubject.courseType,
      ...(getCourseType(currentSubject) === "heritage-course"
        ? { act1No: 1, act1Scores: [""], act2No: 1, act2Scores: [""] }
        : {}),
    });
  };

  const handleImportLegacy = async () => {
    if (!user || migrationBusy || legacySubjects.length === 0) return;
    setMigrationBusy(true);
    setMigrationError("");
    try {
      const imported = await importLegacySubjects(
        user.uid,
        mergeDuplicateProjectSubjects(
          legacySubjects.map(normalizeSubjectForSyllabus)
        ),
        subjects
      );
      const nextSubjects = [...subjects, ...imported];
      persistedSubjectsRef.current = new Map(
        nextSubjects.map((subject) => [subject.id, JSON.stringify(subject)])
      );
      setSubjects(nextSubjects);
      setCurrentSubjectId(imported[0]?.id ?? currentSubjectId);
      setMigrationResolved(true);
    } catch (error) {
      console.error("Unable to import browser data:", error);
      setMigrationError(
        "Import did not complete. Your browser data was left unchanged; please try again."
      );
    } finally {
      setMigrationBusy(false);
    }
  };

  const handleSkipLegacy = async () => {
    if (!user || migrationBusy) return;
    setMigrationBusy(true);
    setMigrationError("");
    try {
      await skipLegacyMigration(user.uid);
      setMigrationResolved(true);
    } catch (error) {
      console.error("Unable to save migration choice:", error);
      setMigrationError("Your choice could not be saved. Please try again.");
    } finally {
      setMigrationBusy(false);
    }
  };

  const handleCalculateMarks = async () => {
    if (calculationState === "calculating" || calculationState === "saving")
      return;
    const revisionAtStart = calculationRevisionRef.current;
    const subjectIdAtStart = currentSubjectId;
    const subjectSnapshot: SubjectData = {
      ...currentSubject,
      act1Scores: [...currentSubject.act1Scores],
      act2Scores: [...currentSubject.act2Scores],
      lab1Scores: [...currentSubject.lab1Scores],
      lab2Scores: [...currentSubject.lab2Scores],
    };
    const subjectsSnapshot = subjects.map((subject) => ({
      ...subject,
      act1Scores: [...subject.act1Scores],
      act2Scores: [...subject.act2Scores],
      lab1Scores: [...subject.lab1Scores],
      lab2Scores: [...subject.lab2Scores],
    }));
    const estimateEnabledAtStart = includeEstimates;
    const estimatePercentageAtStart = estimatePercentage;
    const estimateWasApplied =
      estimateEnabledAtStart && hasEstimateableComponents(subjectSnapshot);
    const calculationSubject = estimateWasApplied
      ? applyEstimatedScores(subjectSnapshot, estimatePercentageAtStart)
      : subjectSnapshot;
    const calculationBreakdown = calculateMarks(calculationSubject);
    const inputSignature = JSON.stringify(subjectSnapshot);
    const presetCourse = deptPresets.find(
      (item) =>
        (Boolean(item.code) && item.code === subjectSnapshot.code) ||
        item.name.trim().toLowerCase() ===
          subjectSnapshot.name.trim().toLowerCase()
    );
    const course = presetCourse?.electiveSlot
      ? deptGpaCourses.find(
          (item) =>
            item.semester === presetCourse.semester &&
            item.electiveSlot === presetCourse.electiveSlot
        )
      : deptGpaCourses.find(
          (item) =>
            (Boolean(item.code) && item.code === subjectSnapshot.code) ||
            item.name.toLowerCase() ===
              subjectSnapshot.name.trim().toLowerCase() ||
            ((item.code === "CS23801" || item.code === "EC23801") &&
              ["project", "project-work"].includes(
                subjectSnapshot.courseType ?? ""
              ))
        );
    const hasMark = (value: number | string | null | undefined) =>
      value !== "" &&
      value !== null &&
      value !== undefined &&
      Number.isFinite(Number(value));
    const calculationType = getCourseType(subjectSnapshot);
    let incompleteMessage = "";
    if (calculationType === "self-learning" && !hasMark(subjectSnapshot.ese)) {
      incompleteMessage =
        "Enter all marks (final mark from the approved Self-Learning Course provider) before calculating.";
    } else if (
      calculationType === "mini-project" &&
      (!subjectSnapshot.miniProjectMarks ||
        [
          subjectSnapshot.miniProjectMarks.reviewI,
          subjectSnapshot.miniProjectMarks.reviewII,
          subjectSnapshot.miniProjectMarks.reviewIIIReport,
          subjectSnapshot.miniProjectMarks.reviewIIIViva,
        ].some((mark) => !hasMark(mark)))
    ) {
      incompleteMessage =
        "Enter all marks (Review I, Review II, and both Review III components) before calculating.";
    } else if (
      calculationType === "internship-training" &&
      (!subjectSnapshot.internshipTrainingMarks ||
        [
          subjectSnapshot.internshipTrainingMarks.report,
          subjectSnapshot.internshipTrainingMarks.presentation,
          subjectSnapshot.internshipTrainingMarks.vivaVoce,
          subjectSnapshot.internshipTrainingMarks.industryViva,
        ].some((mark) => !hasMark(mark)))
    ) {
      incompleteMessage =
        "Enter all marks (report, presentation, department viva, and industry representative viva) before calculating.";
    } else if (
      calculationType === "universal-human-values" &&
      (!hasMark(subjectSnapshot.test1) ||
        Number(subjectSnapshot.act1No) < 1 ||
        Number(subjectSnapshot.act2No) < 1 ||
        subjectSnapshot.act1Scores
          .slice(0, Number(subjectSnapshot.act1No))
          .some((score) => !hasMark(score)) ||
        subjectSnapshot.act2Scores
          .slice(0, Number(subjectSnapshot.act2No))
          .some((score) => !hasMark(score)))
    ) {
      incompleteMessage =
        "Enter all marks (UHV test mark and at least one assignment mark in each 15% assessment) before calculating.";
    } else if (
      calculationType === "laboratory-course" &&
      [
        subjectSnapshot.labCourseWorkMark,
        subjectSnapshot.labCourseMidtermMark,
        subjectSnapshot.labCourseExamMark,
      ].some((mark) => !hasMark(mark))
    ) {
      incompleteMessage =
        "Enter all three laboratory-course marks before calculating.";
    } else if (
      (calculationType === "project" || calculationType === "project-work") &&
      Object.values(subjectSnapshot.projectWorkMarks ?? {}).some(
        (mark) => !hasMark(mark)
      )
    ) {
      incompleteMessage =
        "Enter all review, project-report, and viva marks before calculating.";
    } else if (
      calculationType !== "self-learning" &&
      calculationType !== "mini-project" &&
      calculationType !== "internship-training" &&
      calculationType !== "universal-human-values" &&
      calculationType !== "laboratory-course" &&
      calculationType !== "project" &&
      calculationType !== "project-work"
    ) {
      const weights = getCourseWeights(calculationType);
      if (
        weights.testWeight > 0 &&
        (!hasMark(subjectSnapshot.test1) || !hasMark(subjectSnapshot.test2))
      )
        incompleteMessage =
          "Enter all marks (including both assessment test marks) before calculating.";
      else if (
        weights.actWeight > 0 &&
        !includeEstimates &&
        (Number(subjectSnapshot.act1No) < 1 ||
          Number(subjectSnapshot.act2No) < 1 ||
          subjectSnapshot.act1Scores
            .slice(0, Number(subjectSnapshot.act1No))
            .some((mark) => !hasMark(mark)) ||
          subjectSnapshot.act2Scores
            .slice(0, Number(subjectSnapshot.act2No))
            .some((mark) => !hasMark(mark)))
      )
        incompleteMessage =
          "Enter all marks (including at least one activity mark for each assessment) before calculating.";
      else if (
        weights.labWeight > 0 &&
        !includeEstimates &&
        (Number(subjectSnapshot.lab1No) < 1 ||
          Number(subjectSnapshot.lab2No) < 1 ||
          subjectSnapshot.lab1Scores
            .slice(0, Number(subjectSnapshot.lab1No))
            .some((mark) => !hasMark(mark)) ||
          subjectSnapshot.lab2Scores
            .slice(0, Number(subjectSnapshot.lab2No))
            .some((mark) => !hasMark(mark)))
      )
        incompleteMessage =
          "Enter all marks (including at least one practical/lab mark for each assessment) before calculating.";
      else if (weights.eseTheoryWeight > 0 && !hasMark(subjectSnapshot.ese))
        incompleteMessage =
          "Enter all marks (including the end-semester theory mark) before calculating.";
      else if (
        weights.eseLabWeight > 0 &&
        !includeEstimates &&
        !hasMark(subjectSnapshot.eseLab)
      )
        incompleteMessage =
          "Enter all marks (including the end-semester practical mark, or enable estimates) before calculating.";
    }
    if (incompleteMessage) {
      showToastError(incompleteMessage, false);
      return;
    }

    setCalculationState("calculating");
    showToastError("");
    trackEvent("grade_calculated", {
      course_type: calculationBreakdown.courseTypeLabel,
      grade: calculationBreakdown.grade.letter,
      department: currentDepartment,
      semester: selectedSemester ?? 0,
      estimate_enabled: estimateWasApplied,
    });
    const gradeRecord = {
      inputSignature,
      credits: course?.credits ?? 0,
      total: calculationBreakdown.total,
      grade: calculationBreakdown.grade.letter,
      gradeLabel: calculationBreakdown.grade.label,
      gradePoint: calculationBreakdown.grade.gradePoint,
      courseType: calculationBreakdown.courseTypeLabel,
      estimate: {
        enabled: estimateWasApplied,
        percentage: estimatePercentageAtStart,
      },
    };
    setCalculatedSignatures((previous) => ({
      ...previous,
      [subjectIdAtStart]: inputSignature,
    }));
    window.setTimeout(() => {
      scrollToSummary();
    }, 120);
    if (user) {
      const existing = readOfflineDraft(user.uid) ?? createOfflineDraft(user.uid);
      const changes = getPendingSubjectChanges(
        subjectsSnapshot,
        persistedSubjectsRef.current,
        existing.pendingSubjectIds,
        existing.deletedSubjectIds
      );
      writeOfflineDraft({
        ...existing,
        updatedAt: Date.now(),
        subjects: subjectsSnapshot,
        pendingSubjectIds: changes.pendingSubjectIds,
        deletedSubjectIds: changes.deletedSubjectIds,
        calculatedSignatures: {
          ...existing.calculatedSignatures,
          [subjectIdAtStart]: inputSignature,
        },
        pendingGrades: {
          ...existing.pendingGrades,
          [subjectIdAtStart]: gradeRecord,
        },
        profile,
        preferences: {
          currentSubjectId,
          activeTab,
          includeEstimates,
          estimatePercentage,
          selectedSemester,
        },
        gpaHistory,
      });
    }
    setCalculationState(user && isOnline ? "saving" : "success");
    try {
      if (user) {
        if (!isOnline) {
          showToastError(
            "You're offline. Your grade and changes are saved on this device and will sync when you're back online.",
            true
          );
          return;
        }
        const syncTask = persistQueueRef.current.then(async () => {
          const latestSnapshots = await syncUserSubjects(
            user.uid,
            subjectsSnapshot,
            persistedSubjectsRef.current
          );
          persistedSubjectsRef.current = latestSnapshots;
        });
        persistQueueRef.current = syncTask.catch(() => undefined);
        await syncTask;

        await saveCalculatedGrade(user.uid, subjectSnapshot, gradeRecord);
        const draft = readOfflineDraft(user.uid);
        if (draft) {
          const pendingGrades = { ...draft.pendingGrades };
          delete pendingGrades[subjectIdAtStart];
          writeOfflineDraft(removeSyncedPendingSubjects(
            { ...draft, pendingGrades },
            subjectsSnapshot,
            draft.deletedSubjectIds
          ));
        }
      }

      const currentRevisionMatches =
        calculationRevisionRef.current === revisionAtStart;
      const currentCourseMatches =
        currentSubjectId === subjectIdAtStart &&
        JSON.stringify(currentSubject) === inputSignature &&
        includeEstimates === estimateEnabledAtStart &&
        estimatePercentage === estimatePercentageAtStart;
      if (currentRevisionMatches && currentCourseMatches) {
        setCalculatedSignatures((previous) => ({
          ...previous,
          [subjectIdAtStart]: inputSignature,
        }));
        showToastError("");
      }
      setCalculationState("success");
    } catch (error) {
      console.error("Unable to save calculated grade:", error);
      showToastError(
        !navigator.onLine
          ? "You're offline. Your grade and changes are saved on this device and will sync when you're back online."
          : `You're online, but grade sync failed (Firebase: ${firebaseErrorCode(error)}). Your grade is saved on this device; retry sync.`,
        true
      );
      setCalculationState("success");
    }
  };

  const handleCalculateGpa = async (entry: GpaHistoryEntry) => {
    if (user) await saveGpaHistory(user.uid, entry);
    setGpaHistory((previous) =>
      [entry, ...previous].sort((a, b) => b.createdAtMs - a.createdAtMs)
    );
  };

  // Perform calculations
  const breakdown = useMemo(() => {
    return calculateMarks(displayedSubject);
  }, [displayedSubject]);

  const semesterCourseRows = useMemo<SemesterCourseRow[]>(() => {
    if (selectedSemester === null) return [];
    return deptPresets
      .filter(
        (course) =>
          course.semester === selectedSemester && course.group !== "elective"
      )
      .map((course) => {
        const subject = findSubjectForCourse(subjects, course) ?? null;
        return {
          course,
          subject,
          progress: getCourseProgress(subject ?? undefined, calculatedSignatures),
        };
      });
  }, [selectedSemester, subjects, calculatedSignatures, deptPresets]);

  const semesterElectiveRows = useMemo<SemesterElectiveRow[]>(() => {
    if (selectedSemester === null) return [];
    return (deptElectiveSlots[selectedSemester] ?? []).map((slot) => {
      const existingOption = subjects
        .map((subject) => ({
          subject,
          course: findPresetForSubject(subject, currentDepartment),
        }))
        .filter((entry) => {
          const entrySem = entry.subject.semester ?? entry.course?.semester;
          if (entrySem !== selectedSemester) return false;
          const isElective = entry.course?.group === "elective" || Boolean(entry.subject.electiveSlot);
          if (!isElective) return false;
          const assignedSlot = entry.subject.electiveSlot || entry.course?.electiveSlot;
          return assignedSlot === slot;
        })
        .at(-1);
      const course = existingOption?.course ?? (existingOption?.subject ? {
        id: existingOption.subject.id.replace(/^course_/, ''),
        name: existingOption.subject.name,
        code: existingOption.subject.code,
        type: existingOption.subject.courseType ?? 'theory',
        courseType: existingOption.subject.courseType ?? 'theory',
        semester: selectedSemester,
        group: 'elective' as const,
        electiveSlot: slot,
      } : null);
      const subject = existingOption?.subject ?? null;
      return {
        slot,
        course,
        subject,
        progress: getCourseProgress(subject ?? undefined, calculatedSignatures),
      };
    });
  }, [
    selectedSemester,
    subjects,
    calculatedSignatures,
    deptElectiveSlots,
    currentDepartment,
  ]);

  const mobileElectiveOptions = useMemo(
    () =>
      Object.fromEntries(
        (selectedSemester === null
          ? []
          : deptElectiveSlots[selectedSemester] ?? []
        ).map((slot) => [
          slot,
          deptPresets.filter(
            (course) =>
              course.semester === selectedSemester &&
              course.electiveSlot === slot
          ),
        ])
      ),
    [selectedSemester, deptElectiveSlots, deptPresets]
  );

  const courseFlow = useMemo(
    () => [
      ...semesterCourseRows.map((row) => ({
        kind: "course" as const,
        course: row.course,
        subject: row.subject,
      })),
      ...semesterElectiveRows.map((row) => ({
        kind: "elective" as const,
        course: row.course,
        subject: row.subject,
        slot: row.slot,
      })),
    ],
    [semesterCourseRows, semesterElectiveRows]
  );
  const currentCourseFlowIndex = courseFlow.findIndex(
    (item) => item.subject?.id === currentSubjectId
  );
  const nextCourseFlowItem =
    currentCourseFlowIndex >= 0
      ? courseFlow[currentCourseFlowIndex + 1]
      : undefined;
  const nextCourseActionLabel =
    currentCourseFlowIndex < 0
      ? null
      : nextCourseFlowItem
      ? "Next Course"
      : "Go to GPA Hub";

  const handleNextCourse = () => {
    if (!hasCalculatedCurrentSubject || currentCourseFlowIndex < 0) return;
    if (!nextCourseFlowItem) {
      setIsMobileCoursesOpen(false);
      setActiveTab("gpa");
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      return;
    }

    if (nextCourseFlowItem.kind === "elective" && !nextCourseFlowItem.course) {
      setIsMobileCoursesOpen(false);
      handleOpenElectivePicker(nextCourseFlowItem.slot);
    } else if (nextCourseFlowItem.course) {
      handleOpenPresetCourse(nextCourseFlowItem.course);
    }

    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };

  const allSemesterCoursesCalculated = useMemo(() => {
    if (selectedSemester === null || semesterCourseRows.length === 0)
      return false;
    const projectOptions = semesterCourseRows.filter(({ course }) =>
      ["project", "project-work"].includes(course.courseType)
    );
    const requiredCourses = semesterCourseRows.filter(
      ({ course }) => !["project", "project-work"].includes(course.courseType)
    );
    const coreCoursesCalculated = requiredCourses.every(
      (row) => row.progress === "Calculated"
    );
    const projectRequirementMet =
      projectOptions.length === 0 ||
      projectOptions.some((row) => row.progress === "Calculated");
    const electiveSlotsCalculated = semesterElectiveRows.every(
      (row) => Boolean(row.course) && row.progress === "Calculated"
    );
    return (
      coreCoursesCalculated && projectRequirementMet && electiveSlotsCalculated
    );
  }, [selectedSemester, semesterCourseRows, semesterElectiveRows]);

  const scrollToSummary = () => {
    const el =
      document.getElementById("results-summary-section") ??
      document.getElementById("summary-at-end");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (signOutPending) return <WorkspaceLoading message="Signing out…" />;
  if (dataLoading) return <WorkspaceLoading message="Loading your courses…" />;

  if (dataError) {
    return (
      <main className="min-h-screen bg-transparent flex items-center justify-center p-6">
        <section className="max-w-lg w-full bg-white border border-slate-300 p-6 shadow-sm rounded-2xl">
          <div className="flex items-start gap-3 text-rose-900">
            <AlertCircle
              className="w-5 h-5 mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <p className="text-sm" role="alert">
              {dataError}
            </p>
          </div>
          <div className="flex gap-3 mt-5">
            <button
              type="button"
              onClick={() => setLoadAttempt((count) => count + 1)}
              className="bg-[#172554] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1e3a8a] rounded-xl cursor-pointer transition-colors"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="border border-slate-300 px-4 py-2.5 text-xs font-bold text-[#172554] hover:bg-slate-50 rounded-xl cursor-pointer transition-colors"
            >
              Log out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (user && !profile) {
    return (
      <AcademicSetupScreen
        profile={profile}
        initialSemester={selectedSemester}
        email={user.email ?? ""}
        guestMode={false}
        onSave={handleSaveAcademicProfile}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />
    );
  }

  return (
    <div className="min-h-screen bg-transparent text-slate-900 flex flex-col">
      {/* Top Bar */}
      <div className="sticky top-0 z-30">
        <header className="bg-white dark:bg-[#161618] border-b border-slate-200 dark:border-slate-800 shadow-xs pt-[var(--safe-area-top)] transition-colors">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 min-h-12 sm:min-h-14 py-1 sm:py-0 flex items-center justify-between gap-2 sm:gap-4">
            {/* Brand wordmark */}
            <div className="flex min-w-0 shrink-0 items-center gap-2.5">
              <button
                ref={profileButtonRef}
                id="tour-profile-button"
                data-tour="profile-button"
                type="button"
                onClick={() => setIsProfileOpen(true)}
                aria-label="Open student profile"
                title="Open student profile"
                aria-haspopup="dialog"
                aria-expanded={isProfileOpen}
                aria-controls={
                  isProfileOpen ? "academic-profile-drawer" : undefined
                }
                className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#43566f]/25 bg-[#43566f]/10 shadow-sm transition-[border-color,background-color,box-shadow,transform] hover:border-[#43566f]/50 hover:bg-[#43566f]/15 hover:shadow-md active:scale-[0.96] dark:border-[#8da2bd]/35 dark:bg-[#43566f]/20 dark:hover:border-[#a9bbd0]/60 dark:hover:bg-[#43566f]/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#43566f] cursor-pointer"
              >
                <UserRound
                  className="h-5 w-5 shrink-0 text-[#43566f] transition-colors group-hover:text-[#34465d] dark:text-[#a9bbd0] dark:group-hover:text-white"
                  strokeWidth={3}
                  aria-hidden="true"
                />
              </button>
              <CalCreditLogo markSize={31.5} wordHeight={19} gap={0} />
            </div>

            <div className="hidden min-w-0 max-w-44 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 sm:flex">
              <div className="min-w-0">
                <p
                  className="truncate text-xs font-bold text-[#172554]"
                  title={
                    profile?.studentName.trim() ||
                    (guestMode ? "Guest Student" : "Student")
                  }
                >
                  {profile?.studentName.trim() ||
                    (guestMode ? "Guest Student" : "Student")}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {currentDepartment}
                </p>
              </div>
            </div>

            {/* Navigation Links */}
            <nav className="hidden md:flex items-center gap-4 text-xs font-bold text-[#172554]">
              <button
                id="tour-desktop-tab-calculator"
                data-tour="tab-calculator"
                type="button"
                onClick={() => {
                  setIsDesktopCoursesOpen(false);
                  setShowFeedbackHub(false);
                  setShowCredits(false);
                  setActiveTab("calculator");
                }}
                aria-label="Assessment Calculator"
                className={`transition-colors flex items-center gap-2 py-1 cursor-pointer ${
                  activeTab === "calculator"
                    ? "text-[#172554] font-black border-b-2 border-[#172554]"
                    : "text-slate-600 hover:text-[#172554]"
                }`}
              >
                <Calculator className="w-5 h-5" />
                <span className="hidden lg:inline">Assessment Calculator</span>
              </button>
              <button
                id="tour-desktop-tab-courses"
                data-tour="tab-courses"
                type="button"
                onClick={() => {
                  setIsMobileCoursesOpen(false);
                  setShowFeedbackHub(false);
                  setShowCredits(false);
                  setIsDesktopCoursesOpen(true);
                }}
                aria-label="Courses"
                className={`transition-colors flex items-center gap-2 py-1 cursor-pointer ${
                  isDesktopCoursesOpen
                    ? "text-[#172554] font-black border-b-2 border-[#172554]"
                    : "text-slate-600 hover:text-[#172554]"
                }`}
                aria-current={isDesktopCoursesOpen ? "page" : undefined}
              >
                <BookOpen className="w-5 h-5" />
                <span className="hidden lg:inline">Courses</span>
              </button>
              <button
                id="tour-desktop-tab-gpa"
                data-tour="tab-gpa"
                type="button"
                onClick={() => {
                  setIsDesktopCoursesOpen(false);
                  setShowFeedbackHub(false);
                  setShowCredits(false);
                  setActiveTab("gpa");
                }}
                aria-label="GPA Calculator"
                className={`transition-colors flex items-center gap-2 py-1 cursor-pointer ${
                  activeTab === "gpa"
                    ? "text-[#172554] font-black border-b-2 border-[#172554]"
                    : "text-slate-600 hover:text-[#172554]"
                }`}
              >
                <GraduationCap className="w-5 h-5" />
                <span className="hidden lg:inline">GPA Calculator</span>
              </button>
              <button
                id="tour-desktop-tab-cgpa"
                data-tour="tab-cgpa"
                type="button"
                onClick={() => {
                  setIsDesktopCoursesOpen(false);
                  setShowFeedbackHub(false);
                  setShowCredits(false);
                  setActiveTab("cgpa");
                }}
                aria-label="CGPA Hub"
                className={`transition-colors flex items-center gap-2 py-1 cursor-pointer ${
                  activeTab === "cgpa"
                    ? "text-[#172554] font-black border-b-2 border-[#172554]"
                    : "text-slate-600 hover:text-[#172554]"
                }`}
              >
                <GraduationCap className="w-5 h-5" aria-hidden="true" />
                <span className="hidden lg:inline">CGPA Hub</span>
              </button>
            </nav>

            <label className="ml-auto flex shrink-0 items-center gap-1.5 text-xs font-bold text-[#172554] dark:text-slate-200 sm:gap-2">
              <span className="hidden md:inline">Semester</span>
              <div ref={semesterMenuRef} className="relative">
                <button
                  id="tour-semester-selector"
                  data-tour="semester-selector"
                  type="button"
                  aria-label="Choose semester"
                  aria-haspopup="listbox"
                  aria-expanded={isSemesterMenuOpen}
                  onClick={() => setIsSemesterMenuOpen((open) => !open)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setIsSemesterMenuOpen(false);
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      setIsSemesterMenuOpen(true);
                    }
                  }}
                  className="inline-flex h-10 min-w-24 items-center justify-between gap-2 rounded-full border border-[var(--app-divider)] bg-[var(--app-surface)] pl-3 pr-3 text-xs font-bold text-[var(--app-primary-text)] shadow-sm transition-colors hover:border-[var(--app-action-accent)] focus:border-[var(--app-action-accent)] focus:outline-2 focus:outline-[var(--app-action-accent)] sm:min-w-28 sm:pl-4"
                >
                  <span>
                    {selectedSemester
                      ? `Semester ${selectedSemester}`
                      : "Choose…"}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-300 ease-out ${
                      isSemesterMenuOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                <AnimatePresence>
                  {isSemesterMenuOpen && (
                    <motion.div
                      key="header-semester-dropdown"
                      initial={reduceMotion ? false : { opacity: 0, y: -10, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={reduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.95 }}
                      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                      style={{ transformOrigin: "top right" }}
                      role="listbox"
                      aria-label="Semester options"
                      className="absolute right-0 z-40 mt-2 w-36 overflow-hidden rounded-xl border border-[var(--app-divider)] bg-[var(--app-surface)] p-1.5 shadow-lg ring-1 ring-black/5"
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={selectedSemester === null}
                        onClick={() => {
                          handleSemesterChange("");
                          setIsSemesterMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors ${
                          selectedSemester === null
                            ? "bg-[var(--app-soft-accent)] text-[var(--app-action-accent-strong)] font-bold"
                            : "text-[var(--app-primary-text)] hover:bg-[var(--app-structural-accent)]/10 hover:text-[var(--app-action-accent-strong)]"
                        }`}
                      >
                        <span>Choose…</span>
                        {selectedSemester === null && (
                          <Check
                            className="h-3.5 w-3.5 text-[var(--app-action-accent-strong)]"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((semester) => {
                        const isSelected = selectedSemester === semester;
                        return (
                          <button
                            key={semester}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              handleSemesterChange(String(semester));
                              setIsSemesterMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors ${
                              isSelected
                                ? "bg-[var(--app-soft-accent)] text-[var(--app-action-accent-strong)] font-bold"
                                : "text-[var(--app-primary-text)] hover:bg-[var(--app-structural-accent)]/10 hover:text-[var(--app-action-accent-strong)]"
                            }`}
                          >
                            <span>Semester {semester}</span>
                            {isSelected && (
                              <Check
                                className="h-3.5 w-3.5 text-[var(--app-action-accent-strong)]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </label>

            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </header>
        {!showFeedbackHub &&
          !showCredits &&
          activeTab === "calculator" &&
          isEditorOpen &&
          hasSubjectSelected &&
          (hasCalculatedCurrentSubject ? (
            <StickyResultSummary
              key={currentSubject.id}
              subjectName={currentSubject.name}
              total={breakdown.total}
              grade={breakdown.grade.letter}
              gradePoint={breakdown.grade.gradePoint}
              actionLabel={nextCourseActionLabel}
              onAction={handleNextCourse}
              onSummary={scrollToSummary}
              onResetToBlank={handleReset}
            />
          ) : (
            <div
              key={currentSubject.id}
              className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161618] shadow-xs animate-[sticky-result-in_160ms_ease-out] transition-colors"
              role="status"
              aria-live="polite"
              aria-label="Current subject status"
            >
              <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:flex-nowrap sm:gap-3 sm:px-6 lg:px-8 sm:py-2.5">
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  className="inline-flex min-w-0 flex-[1_1_10rem] items-center border-0 !bg-transparent bg-transparent p-0 text-lg font-black text-[#172554] dark:text-slate-100 shadow-none hover:text-[#1e3a8a] dark:hover:text-blue-300 cursor-pointer text-left sm:flex-1 sm:text-xl"
                  title="Back to course dashboard"
                >
                  <span className="truncate">{currentSubject.name}</span>
                </button>
                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#202024] px-3 text-xs font-bold text-[#172554] dark:text-slate-200 transition-colors hover:bg-slate-50 dark:hover:bg-[#2a2a30] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d97757]"
                    title="Clear all fields to enter fresh marks"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear form</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
      </div>

      <MobileBottomNavigation
        activeTab={showFeedbackHub || showCredits ? null : activeTab}
        coursesOpen={isMobileCoursesOpen}
        onNavigate={(tab) => {
          acknowledgeInteraction();
          setIsMobileCoursesOpen(false);
          setIsDesktopCoursesOpen(false);
          setShowFeedbackHub(false);
          setShowCredits(false);
          setActiveTab(tab);
        }}
        onToggleCourses={() => {
          setShowFeedbackHub(false);
          setShowCredits(false);
          setIsMobileCoursesOpen((open) => !open);
        }}
        coursesButtonRef={mobileCoursesButtonRef}
        swipeOffset={swipeColOffset}
      />

      {undoToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-[calc(5.25rem+var(--safe-area-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/98 dark:bg-[#202024]/98 p-3.5 shadow-lg transition-[bottom] duration-300 ease-out"
        >
          <span className="truncate text-xs font-semibold text-slate-700 dark:text-slate-300">
            {undoToast.message}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handlePerformUndo}
              className="rounded-lg bg-[#172554] dark:bg-[#d97757] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-[#172554]"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => setUndoToast(null)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {saveError && (
        <div
          className={`fixed inset-x-3 z-[100] flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 shadow-lg sm:inset-x-auto sm:right-6 sm:w-[min(28rem,calc(100vw-3rem))] ${
            isErrorDismissing ? "toast-exit-lr pointer-events-none" : "toast-in"
          } bottom-[calc(6.25rem+var(--safe-area-bottom))] md:bottom-6 transition-[bottom] duration-300 ease-out`}
          role="alert"
          aria-live="assertive"
        >
          <span className="min-w-0 break-words font-medium">{saveError}</span>
          <div className="flex shrink-0 items-center gap-2">
            {user && isOnline && saveErrorCanRetrySync && (
              <button
                type="button"
                onClick={() => setSyncAttempt((attempt) => attempt + 1)}
                className="rounded-lg bg-[#172554] dark:bg-[#d97757] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-2 focus-visible:outline-[#172554]"
              >
                Retry sync
              </button>
            )}
            <button
              type="button"
              onClick={handleDismissSaveError}
              className="rounded-lg border border-rose-300 dark:border-rose-700/60 bg-white dark:bg-[#202024] px-3 py-1.5 text-xs font-bold text-rose-900 dark:text-rose-200 hover:bg-rose-100/70 dark:hover:bg-rose-950/40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-rose-600"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-[calc(7.5rem+var(--safe-area-bottom))] md:pb-8 transition-[padding] duration-300 ease-out">
        {signOutError && (
          <div
            className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"
            role="alert"
          >
            {signOutError}
          </div>
        )}

        {user && !migrationResolved && legacySubjects.length > 0 && (
          <section
            className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5"
            aria-labelledby="migration-heading"
          >
            <h2 id="migration-heading" className="font-black text-[#172554]">
              Existing browser data found
            </h2>
            <p className="mt-1 text-sm text-slate-700">
              There are {legacySubjects.length} saved course
              {legacySubjects.length === 1 ? "" : "s"} in this browser. These
              records predate sign-in and are not linked to an account; import
              only if they belong to you. Importing copies them into{" "}
              {user.email ?? "your account"} without replacing cloud records or
              deleting the browser copy.
            </p>
            {migrationError && (
              <p
                className="mt-2 text-sm font-semibold text-rose-800"
                role="alert"
              >
                {migrationError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleImportLegacy()}
                disabled={migrationBusy}
                className="inline-flex items-center gap-2 rounded-lg bg-[#172554] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1e3a8a] disabled:opacity-60 cursor-pointer transition-colors"
              >
                {migrationBusy && (
                  <LoaderCircle
                    className="w-4 h-4 animate-spin"
                    aria-hidden="true"
                  />
                )}
                Import a copy
              </button>
              <button
                type="button"
                onClick={() => void handleSkipLegacy()}
                disabled={migrationBusy}
                className="rounded-lg border border-slate-400 bg-white px-4 py-2.5 text-xs font-bold text-[#172554] hover:bg-slate-50 disabled:opacity-60 cursor-pointer transition-colors"
              >
                Keep account separate
              </button>
            </div>
          </section>
        )}

        {(() => {
          const activeScreenKey = showFeedbackHub
            ? "feedback"
            : showCredits
            ? "credits"
            : isDesktopCoursesOpen
            ? "courses"
            : activeTab;

          return (
            <MobileSwipeNavigator
              activeTab={activeTab}
              disabled={showFeedbackHub || showCredits || isMobileCoursesOpen || isDesktopCoursesOpen || isTourActive}
              onSwipeOffsetChange={setSwipeColOffset}
              onNavigate={(tab) => {
                setIsMobileCoursesOpen(false);
                setIsDesktopCoursesOpen(false);
                setShowFeedbackHub(false);
                setShowCredits(false);
                setActiveTab(tab);
              }}
            >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeScreenKey}
                variants={reduceMotion ? undefined : motionVariants.page}
                initial={reduceMotion ? false : "initial"}
                animate="animate"
                exit={reduceMotion ? undefined : "exit"}
              >
                {activeScreenKey === "feedback" && (
                  <React.Suspense fallback={null}>
                    <FeedbackHub user={user} guestMode={guestMode} />
                  </React.Suspense>
                )}

                {activeScreenKey === "credits" && (
                  <React.Suspense fallback={null}>
                    <CreditsScreen />
                  </React.Suspense>
                )}

                {activeScreenKey === "courses" && (
                  <div className="hidden md:block">
                    <React.Suspense fallback={null}>
                      <DesktopCoursesPanel
                        semester={selectedSemester}
                        courses={semesterCourseRows}
                        electiveSlots={semesterElectiveRows}
                        electiveOptions={mobileElectiveOptions}
                        selectedSubjectId={isEditorOpen ? currentSubjectId : ""}
                        allCoursesCalculated={allSemesterCoursesCalculated}
                        onSelectCourse={handleOpenPresetCourse}
                        onAssignElective={handleAssignElectiveCourse}
                        onCalculateGpa={() => {
                          setIsDesktopCoursesOpen(false);
                          setActiveTab("gpa");
                        }}
                      />
                    </React.Suspense>
                  </div>
                )}

                {activeScreenKey === "calculator" && (
                  <div>
                    {selectedSemester === null && (
                      <section className="mx-auto my-6 max-w-xl rounded-2xl border border-slate-300 bg-white px-4 py-5 text-center shadow-sm sm:px-6 sm:py-6">
                        <h1 className="text-lg font-black text-[#172554]">
                          Choose your semester
                        </h1>
                        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                          Select a semester from the menu at the top right to see its
                          courses and start entering marks.
                        </p>
                      </section>
                    )}

                    {selectedSemester !== null && (
                      <div className="min-w-0 space-y-6">
                        <div
                          className={`min-w-0 ${isEditorOpen ? "hidden md:block" : ""}`}
                        >
                          <SemesterCourseDashboard
                            semester={selectedSemester}
                            courses={semesterCourseRows}
                            electiveSlots={semesterElectiveRows}
                            selectedSubjectId={isEditorOpen ? currentSubjectId : ""}
                            allCoursesCalculated={allSemesterCoursesCalculated}
                            onSelectCourse={handleOpenPresetCourse}
                            onSelectElective={handleOpenElectivePicker}
                            onCalculateGpa={() => setActiveTab("gpa")}
                          />
                        </div>

                        <AnimatePresence mode="wait" initial={false}>
                          {isEditorOpen && hasSubjectSelected && (
                            <motion.div
                              key={currentSubject.id}
                              variants={reduceMotion ? undefined : motionVariants.page}
                              initial={reduceMotion ? false : "initial"}
                              animate="animate"
                              exit={reduceMotion ? undefined : "exit"}
                              className="min-w-0"
                            >
                    <div className="space-y-5">
                      {/* Course Type Specification */}
                      <div>
                        {breakdown.courseType !== "heritage-course" && (
                          <div className="text-xs sm:text-sm font-bold text-[#172554] mb-2.5">
                            Course type: {breakdown.courseTypeLabel}
                          </div>
                        )}

                        {currentSubject.code === "MS23703" && (
                          <label className="mb-4 flex max-w-xl flex-col gap-1.5 rounded-xl border border-slate-300 bg-white p-3 text-xs font-bold text-[#172554] sm:flex-row sm:items-center sm:justify-between">
                            Assessment route for this course
                            <select
                              value={currentCourseType === "internship-training" ? "internship-training" : "mini-project"}
                              onChange={(event) => updateCurrentSubject({ courseType: event.currentTarget.value as "mini-project" | "internship-training" })}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                            >
                              <option value="mini-project">Mini-Project — Table 8</option>
                              <option value="internship-training">Summer Internship — Table 7</option>
                            </select>
                          </label>
                        )}

                        <div id="tour-estimated-lab-checkbox" data-tour="estimated-lab-checkbox" className="relative mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5">
                          <div className="inline-flex items-center gap-1.5">
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172554] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={includeEstimates}
                                onChange={(event) =>
                                  updateEstimateSettings(event.target.checked)
                                }
                                className="h-4 w-4 accent-[#172554]"
                              />
                              <span>
                                Include estimated lab &amp; activity average
                              </span>
                            </label>

                            {/* Accessible help tooltip/popover */}
                            <div
                              className="inline-flex items-center"
                              ref={estimateHelpRef}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setShowEstimateHelp((prev) => !prev)
                                }
                                className="p-1 text-slate-400 hover:text-[#172554] focus:outline-hidden focus:text-[#172554] cursor-pointer rounded-full transition-colors"
                                aria-label="How estimated marks work"
                                aria-expanded={showEstimateHelp}
                                aria-controls="estimate-help-popover"
                              >
                                <HelpCircle
                                  className="w-4 h-4"
                                  aria-hidden="true"
                                />
                              </button>
                              {showEstimateHelp && (
                                <div
                                  id="estimate-help-popover"
                                  role="tooltip"
                                  className="absolute left-2 right-2 sm:left-3 sm:right-auto sm:w-80 max-w-[calc(100%-1rem)] top-full mt-1.5 z-40 rounded-lg border border-slate-300 bg-white p-3.5 shadow-xl text-xs text-slate-700 space-y-2 animate-[sticky-result-in_160ms_ease-out]"
                                >
                                  <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                                    <p className="font-bold text-[#172554]">
                                      Estimated Lab &amp; Activity Marks
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => setShowEstimateHelp(false)}
                                      className="text-slate-400 hover:text-slate-700 text-xs font-bold px-1 cursor-pointer"
                                      aria-label="Close help"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                  <p className="leading-relaxed text-xs">
                                    When enabled, missing lab practicals,
                                    assignments, or activities are projected at
                                    this percentage (default 80%) so you can
                                    preview your overall grade early.
                                  </p>
                                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                                    <li>
                                      <strong>Entered marks are kept:</strong>{" "}
                                      Any marks you manually type are always
                                      preserved and never overwritten by the
                                      estimate.
                                    </li>
                                    <li>
                                      <strong>Missing scores only:</strong> The
                                      percentage is only applied to unentered
                                      activities or unentered ESE lab marks.
                                    </li>
                                    <li>
                                      <strong>Customizable:</strong> Adjust the
                                      percentage anytime to test different
                                      outcome scenarios.
                                    </li>
                                  </ul>
                                </div>
                              )}
                            </div>
                          </div>
                          {includeEstimates && (
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                              <span>Estimate</span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={estimatePercentage}
                                aria-label={`Estimated lab and activity percentage for ${currentSubject.name}`}
                                onChange={(event) => {
                                  const normalizedInput =
                                    event.currentTarget.value.replace(
                                      /^0+(?=\d)/,
                                      ""
                                    );
                                  event.currentTarget.value = normalizedInput;
                                  const value = Number(normalizedInput);
                                  updateEstimateSettings(
                                    includeEstimates,
                                    Math.min(
                                      100,
                                      Math.max(
                                        0,
                                        Number.isFinite(value) ? value : 0
                                      )
                                    )
                                  );
                                }}
                                className="w-14 rounded-md border border-slate-300 bg-white px-1.5 py-1 text-center text-xs font-bold text-[#172554] font-numeric tabular-nums focus:border-[#172554]"
                              />
                              <span>%</span>
                            </label>
                          )}
                          {currentSubjectUsesEstimates && (
                            <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                              Lab/activity marks calculated at{" "}
                              <strong className="font-numeric tabular-nums">{estimatePercentage}%</strong>
                            </span>
                          )}
                        </div>

                        {isLaboratoryCourse ? (
                          <section
                            className="space-y-3 rounded-2xl border border-slate-300 bg-white p-4 sm:p-5"
                            aria-labelledby="lab-course-heading"
                          >
                            <h3
                              id="lab-course-heading"
                              className="font-black text-[#172554]"
                            >
                              Laboratory Course Assessment
                            </h3>
                            <p className="text-sm text-slate-600">
                              Regulation 17.6: work/observation/record 45%,
                              midterm practical test 15%, and end-semester
                              practical examination 40%.
                            </p>
                            <div className="flex flex-wrap items-end gap-3">
                            <label
                              className="block text-xs font-bold text-[#172554]"
                              htmlFor="lab-course-work"
                            >
                              Student work, observation and record — 45%
                            </label>
                            <input
                              id="lab-course-work"
                              type="number"
                              min={0}
                              max={markMaximum("labCourseWork", 100)}
                              step={0.5}
                              value={currentSubject.labCourseWorkMark ?? ""}
                              onChange={(event) => {
                                const raw = event.currentTarget.value;
                                const max = markMaximum("labCourseWork", 100);
                                updateCurrentSubject({
                                  labCourseWorkMark:
                                    raw === ""
                                      ? ""
                                      : Math.min(max, Math.max(0, Number(raw) || 0)),
                                });
                              }}
                              className="w-full max-w-xs rounded-lg border border-[#172554] bg-white px-3 py-2 text-base font-bold text-[#172554] font-numeric tabular-nums"
                              placeholder={`Score out of ${markMaximum("labCourseWork", 100)}`}
                            />
                            <MaxMarksInput id="max-lab-course-work" label="Maximum marks for student work, observation and record" value={currentSubject.markMaxima?.labCourseWork ?? 100} onChange={(value) => updateMarkMaximum("labCourseWork", value, "labCourseWorkMark")} />
                            </div>
                            <div className="flex flex-wrap items-end gap-3">
                            <label
                              className="block text-xs font-bold text-[#172554]"
                              htmlFor="lab-course-midterm"
                            >
                              Midterm practical test — 15%
                            </label>
                            <input
                              id="lab-course-midterm"
                              type="number"
                              min={0}
                              max={markMaximum("labCourseMidterm", 100)}
                              step={0.5}
                              value={currentSubject.labCourseMidtermMark ?? ""}
                              onChange={(event) => {
                                const raw = event.currentTarget.value;
                                const max = markMaximum("labCourseMidterm", 100);
                                updateCurrentSubject({
                                  labCourseMidtermMark:
                                    raw === ""
                                      ? ""
                                      : Math.min(max, Math.max(0, Number(raw) || 0)),
                                });
                              }}
                              className="w-full max-w-xs rounded-lg border border-[#172554] bg-white px-3 py-2 text-base font-bold text-[#172554] font-numeric tabular-nums"
                              placeholder={`Score out of ${markMaximum("labCourseMidterm", 100)}`}
                            />
                            <MaxMarksInput id="max-lab-course-midterm" label="Maximum marks for midterm practical test" value={currentSubject.markMaxima?.labCourseMidterm ?? 100} onChange={(value) => updateMarkMaximum("labCourseMidterm", value, "labCourseMidtermMark")} />
                            </div>
                            <div className="flex flex-wrap items-end gap-3">
                            <label
                              className="block text-xs font-bold text-[#172554]"
                              htmlFor="lab-course-exam"
                            >
                              End-semester practical examination — 40%
                            </label>
                            <input
                              id="lab-course-exam"
                              type="number"
                              min={0}
                              max={markMaximum("labCourseExam", 100)}
                              step={0.5}
                              value={currentSubject.labCourseExamMark ?? ""}
                              onChange={(event) => {
                                const raw = event.currentTarget.value;
                                const max = markMaximum("labCourseExam", 100);
                                updateCurrentSubject({
                                  labCourseExamMark:
                                    raw === ""
                                      ? ""
                                      : Math.min(max, Math.max(0, Number(raw) || 0)),
                                });
                              }}
                              className="w-full max-w-xs rounded-lg border border-[#172554] bg-white px-3 py-2 text-base font-bold text-[#172554] font-numeric tabular-nums"
                              placeholder={`Score out of ${markMaximum("labCourseExam", 100)}`}
                            />
                            <MaxMarksInput id="max-lab-course-exam" label="Maximum marks for end-semester practical examination" value={currentSubject.markMaxima?.labCourseExam ?? 100} onChange={(value) => updateMarkMaximum("labCourseExam", value, "labCourseExamMark")} />
                            </div>
                          </section>
                        ) : isSelfLearning ? (
                          <section
                            className="rounded-2xl border border-slate-300 bg-white p-4 sm:p-5"
                            aria-labelledby="slc-result-heading"
                          >
                            <h3
                              id="slc-result-heading"
                              className="font-black text-[#172554]"
                            >
                              Self-Learning Course Result
                            </h3>
                            <p className="mt-1 text-sm text-slate-600">
                              Enter the final mark reported by the approved
                              learning provider. No CA or ESE is calculated in
                              this app.
                            </p>
                            <label
                              className="mt-4 block text-xs font-bold text-[#172554]"
                              htmlFor="slc-final-mark"
                            >
                              External result out of {markMaximum("eseTheory", 100)}
                            </label>
                            <input
                              id="slc-final-mark"
                              type="number"
                              min={0}
                              max={markMaximum("eseTheory", 100)}
                              step={0.01}
                              value={currentSubject.ese}
                              onChange={(event) => {
                                const raw = event.currentTarget.value;
                                const max = markMaximum("eseTheory", 100);
                                updateCurrentSubject({
                                  ese:
                                    raw === ""
                                      ? ""
                                      : Math.min(max, Math.max(0, Number(raw) || 0)),
                                });
                              }}
                              className="mt-1 w-full max-w-xs rounded-lg border border-[#172554] bg-white px-3 py-2 text-base font-bold text-[#172554] font-numeric tabular-nums"
                            />
                            <MaxMarksInput id="max-slc-final-mark" label="Maximum marks for provider result" value={currentSubject.markMaxima?.eseTheory ?? 100} onChange={(value) => updateMarkMaximum("eseTheory", value, "ese")} className="mt-2" />
                            <label
                              className="mt-4 flex max-w-sm flex-col gap-1 text-xs font-bold text-[#172554]"
                              htmlFor="slc-pass-mark"
                            >
                              Passing threshold
                              <select
                                id="slc-pass-mark"
                                value={
                                  Number(
                                    currentSubject.selfLearningPassMark
                                  ) === 40
                                    ? 40
                                    : 50
                                }
                                onChange={(event) =>
                                  updateCurrentSubject({
                                    selfLearningPassMark: Number(
                                      event.currentTarget.value
                                    ),
                                  })
                                }
                                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold normal-case"
                              >
                                <option value={50}>
                                  Other approved provider — 50%
                                </option>
                                <option value={40}>NPTEL / SWAYAM — 40%</option>
                              </select>
                            </label>
                            <p className="mt-2 text-xs text-slate-600">
                              The provider’s official result and grade
                              conversion remain authoritative.
                            </p>
                          </section>
                        ) : isUniversalHumanValues ? (
                          <div className="space-y-4">
                            <ContinuousAssessmentSection
                              number={1}
                              title="Universal Human Values — Test"
                              testMax={currentSubject.test1Max}
                              test={currentSubject.test1}
                              onTestMaxChange={(val) =>
                                updateCurrentSubject({ test1Max: val })
                              }
                              onTestChange={(val) =>
                                updateCurrentSubject({ test1: val })
                              }
                              testPoints={breakdown.test1_p}
                              testWeight={70}
                              allowCustomTestMax
                              testDisplayName="UHV Test"
                              isSingleAssessment
                              actNo={0}
                              onActNoChange={() => undefined}
                              actScores={[]}
                              onActScoresChange={() => undefined}
                              actPoints={0}
                              actWeight={0}
                              actStartIndex={1}
                              labNo={0}
                              onLabNoChange={() => undefined}
                              labScores={[]}
                              onLabScoresChange={() => undefined}
                              labPoints={0}
                              labWeight={0}
                              labStartIndex={1}
                            />
                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                              <DynamicScoreBoxes
                                title="Assignment 1"
                                category="assignment"
                                count={currentSubject.act1No}
                                onCountChange={(count) =>
                                  updateCurrentSubject({ act1No: count })
                                }
                                scores={currentSubject.act1Scores}
                                onScoresChange={(scores) =>
                                  updateCurrentSubject({ act1Scores: scores })
                                }
                                startIndex={1}
                                maxMarkPerBox={markMaximum("act1", 10)}
                                onMaxMarkPerBoxChange={(value) =>
                                  updateMarkMaximum("act1", value, undefined, 10)
                                }
                                weight={15}
                                calculatedPoints={breakdown.act1_p}
                                caName="UHV Assignment 1"
                                minimumCount={1}
                              />
                              <DynamicScoreBoxes
                                title="Assignment 2"
                                category="assignment"
                                count={currentSubject.act2No}
                                onCountChange={(count) =>
                                  updateCurrentSubject({ act2No: count })
                                }
                                scores={currentSubject.act2Scores}
                                onScoresChange={(scores) =>
                                  updateCurrentSubject({ act2Scores: scores })
                                }
                                startIndex={1}
                                maxMarkPerBox={markMaximum("act2", 10)}
                                onMaxMarkPerBoxChange={(value) =>
                                  updateMarkMaximum("act2", value, undefined, 10)
                                }
                                weight={15}
                                calculatedPoints={breakdown.act2_p}
                                caName="UHV Assignment 2"
                                minimumCount={1}
                              />
                            </div>
                          </div>
                        ) : breakdown.courseType === "mini-project" ? (
                          <ContinuousAssessmentMarksSection<MiniProjectMarks>
                            title="Mini-Project assessment — Table 8"
                            description="Enter each component score out of 100. This course is assessed entirely through continuous assessment."
                            fields={[
                              { key: "reviewI", label: "Review I" },
                              { key: "reviewII", label: "Review II" },
                              { key: "reviewIIIReport", label: "Review III — Report" },
                              { key: "reviewIIIViva", label: "Review III — Viva-Voce" },
                            ]}
                            marks={currentSubject.miniProjectMarks ?? {
                              reviewI: "",
                              reviewII: "",
                              reviewIIIReport: "",
                              reviewIIIViva: "",
                            }}
                            maxima={currentSubject.markMaxima}
                            onMaximumChange={(key, value) =>
                              updateMarkMaximum(`mini-project.${key}`, value)
                            }
                            breakdown={breakdown}
                            onMarksChange={(miniProjectMarks) =>
                              updateCurrentSubject({ miniProjectMarks })
                            }
                          />
                        ) : breakdown.courseType === "internship-training" ? (
                          <ContinuousAssessmentMarksSection<InternshipTrainingMarks>
                            title="Internship / Industrial Training assessment — Table 7"
                            description="Enter each component score out of 100. This course is assessed entirely through continuous assessment."
                            fields={[
                              { key: "report", label: "Report" },
                              { key: "presentation", label: "Presentation" },
                              { key: "vivaVoce", label: "Viva-Voce — Department" },
                              { key: "industryViva", label: "Viva-Voce — Industry representative" },
                            ]}
                            marks={currentSubject.internshipTrainingMarks ?? {
                              report: "",
                              presentation: "",
                              vivaVoce: "",
                              industryViva: "",
                            }}
                            maxima={currentSubject.markMaxima}
                            onMaximumChange={(key, value) =>
                              updateMarkMaximum(`internship-training.${key}`, value)
                            }
                            breakdown={breakdown}
                            onMarksChange={(internshipTrainingMarks) =>
                              updateCurrentSubject({ internshipTrainingMarks })
                            }
                          />
                        ) : breakdown.courseType === "project-work" ||
                          breakdown.courseType === "project" ? (
                          <ProjectWorkAssessmentSection
                            semester={selectedSemester}
                            assessmentTitle="Project Work / Internship cum Project Work"
                            marks={
                              currentSubject.projectWorkMarks ?? {
                                reviewI: "",
                                reviewII: "",
                                reviewIII: "",
                                thesisGuide: "",
                                thesisExternal: "",
                                vivaExternal: "",
                                vivaInternal: "",
                              }
                            }
                            maxima={currentSubject.markMaxima}
                            onMaximumChange={(key, value) =>
                              updateMarkMaximum(key, value)
                            }
                            breakdown={breakdown}
                            onCalculate={() => void handleCalculateMarks()}
                            calculationState={calculationState}
                            hasCalculated={hasCalculatedCurrentSubject}
                            guestMode={guestMode}
                            savePending={Boolean(
        user &&
        (persistedSubjectsRef.current.get(currentSubject.id) !== JSON.stringify(currentSubject) ||
          Boolean(readOfflineDraft(user.uid)?.pendingGrades?.[currentSubject.id]))
      )}
                            onMarksChange={(projectWorkMarks) =>
                              updateCurrentSubject({ projectWorkMarks })
                            }
                          />
                        ) : (
                          <>
                            {/* CA 1 Section */}
                            <ContinuousAssessmentSection
                              number={1}
                              title={
                                isIndustryOrientedTests
                                  ? "Mid-Term Test"
                                  : currentCourseType === "standards-course"
                                  ? "Standards Test I — Mid-Term"
                                  : currentCourseType === "audit-course"
                                  ? "Audit Test I — Mid-Term"
                                  : currentCourseType === "heritage-course"
                                  ? "Continuous Assessment 1"
                                  : "Continuous Assessment 1"
                              }
                              testMax={currentSubject.test1Max}
                              test={currentSubject.test1}
                              onTestMaxChange={(val) =>
                                updateCurrentSubject({ test1Max: val })
                              }
                              onTestChange={(val) =>
                                updateCurrentSubject({ test1: val })
                              }
                              testPoints={breakdown.test1_p}
                              testWeight={breakdown.testWeight}
                              allowCustomTestMax={
                                isComputationalThinking || isTwoTestCourse
                              }
                              testDisplayName={
                                isIndustryOrientedTests
                                  ? "Mid Term Test"
                                  : currentCourseType === "standards-course"
                                  ? "Standards Test I"
                                  : currentCourseType === "audit-course"
                                  ? "Audit Test I"
                                  : currentCourseType === "heritage-course"
                                  ? "CA 1"
                                  : undefined
                              }
                              isTwoTestCourse={isTwoTestCourse}
                              isSelfDevelopment={
                                breakdown.courseType === "self-development"
                              }
                              actNo={displayedSubject.act1No}
                              onActNoChange={(val) =>
                                updateCurrentSubject({ act1No: val })
                              }
                              actScores={displayedSubject.act1Scores}
                              onActScoresChange={(scores) =>
                                updateCurrentSubject({ act1Scores: scores })
                              }
                              actPoints={breakdown.act1_p}
                              actWeight={breakdown.actWeight}
                              actMaxPerBox={markMaximum("act1", 10)}
                              onActMaxPerBoxChange={(value) =>
                                updateMarkMaximum("act1", value, undefined, 10)
                              }
                              actStartIndex={1}
                              minimumActivityCount={
                                currentCourseType === "heritage-course" ? 1 : 0
                              }
                              maximumActivityCount={
                                currentCourseType === "heritage-course" ? 1 : 20
                              }
                              activityTitle={
                                currentCourseType === "heritage-course"
                                  ? "Activities"
                                  : undefined
                              }
                              activityScoreLabel={
                                currentCourseType === "heritage-course"
                                  ? "Activity"
                                  : undefined
                              }
                              labNo={displayedSubject.lab1No}
                              onLabNoChange={(val) =>
                                updateCurrentSubject({ lab1No: val })
                              }
                              labScores={displayedSubject.lab1Scores}
                              onLabScoresChange={(scores) =>
                                updateCurrentSubject({ lab1Scores: scores })
                              }
                              labPoints={breakdown.lab1_p}
                              labWeight={breakdown.labWeight}
                              labMaxPerBox={markMaximum("lab1", 10)}
                              onLabMaxPerBoxChange={(value) =>
                                updateMarkMaximum("lab1", value, undefined, 10)
                              }
                              labStartIndex={1}
                              estimatedMarks={currentSubjectUsesEstimates}
                              estimatePercentage={estimatePercentage}
                              onUncheckEstimate={() => updateEstimateSettings(false)}
                            />

                            {/* CA 2 Section */}
                            {!isUniversalHumanValues && (
                              <ContinuousAssessmentSection
                                number={2}
                                title={
                                  isIndustryOrientedTests
                                    ? "End-Course Test"
                                    : currentCourseType === "standards-course"
                                    ? "Standards Test II"
                                    : currentCourseType === "audit-course"
                                    ? "Audit Test II"
                                    : currentCourseType === "heritage-course"
                                    ? "Continuous Assessment 2"
                                    : "Continuous Assessment 2"
                                }
                                testMax={currentSubject.test2Max}
                                test={currentSubject.test2}
                                onTestMaxChange={(val) =>
                                  updateCurrentSubject({ test2Max: val })
                                }
                                onTestChange={(val) =>
                                  updateCurrentSubject({ test2: val })
                                }
                                testPoints={breakdown.test2_p}
                                testWeight={breakdown.testWeight}
                                allowCustomTestMax={
                                  isComputationalThinking || isTwoTestCourse
                                }
                                testDisplayName={
                                  isIndustryOrientedTests
                                    ? "End Course Test"
                                    : currentCourseType === "standards-course"
                                    ? "Standards Test II"
                                    : currentCourseType === "audit-course"
                                    ? "Audit Test II"
                                    : currentCourseType === "heritage-course"
                                    ? "CA 2"
                                    : undefined
                                }
                                isTwoTestCourse={isTwoTestCourse}
                                isSelfDevelopment={
                                  breakdown.courseType === "self-development"
                                }
                                actNo={displayedSubject.act2No}
                                onActNoChange={(val) =>
                                  updateCurrentSubject({ act2No: val })
                                }
                                actScores={displayedSubject.act2Scores}
                                onActScoresChange={(scores) =>
                                  updateCurrentSubject({ act2Scores: scores })
                                }
                                actPoints={breakdown.act2_p}
                                actWeight={breakdown.actWeight}
                                actMaxPerBox={markMaximum("act2", 10)}
                                onActMaxPerBoxChange={(value) =>
                                  updateMarkMaximum("act2", value, undefined, 10)
                                }
                                actStartIndex={
                                  (Number(displayedSubject.act1No) || 0) + 1
                                }
                                minimumActivityCount={
                                  currentCourseType === "heritage-course"
                                    ? 1
                                    : 0
                                }
                                maximumActivityCount={
                                  currentCourseType === "heritage-course"
                                    ? 1
                                    : 20
                                }
                                activityTitle={
                                  currentCourseType === "heritage-course"
                                    ? "Activities"
                                    : undefined
                                }
                                activityScoreLabel={
                                  currentCourseType === "heritage-course"
                                    ? "Activity"
                                    : undefined
                                }
                                labNo={displayedSubject.lab2No}
                                onLabNoChange={(val) =>
                                  updateCurrentSubject({ lab2No: val })
                                }
                                labScores={displayedSubject.lab2Scores}
                                onLabScoresChange={(scores) =>
                                  updateCurrentSubject({ lab2Scores: scores })
                                }
                                labPoints={breakdown.lab2_p}
                                labWeight={breakdown.labWeight}
                                labMaxPerBox={markMaximum("lab2", 10)}
                                onLabMaxPerBoxChange={(value) =>
                                  updateMarkMaximum("lab2", value, undefined, 10)
                                }
                                labStartIndex={
                                  (Number(displayedSubject.lab1No) || 0) + 1
                                }
                                estimatedMarks={currentSubjectUsesEstimates}
                                estimatePercentage={estimatePercentage}
                                onUncheckEstimate={() => updateEstimateSettings(false)}
                                isSimulatorReady={isCa2TargetSimulatorReady(
                                  currentSubject,
                                  currentSubjectUsesEstimates
                                )}
                                isCa2BlockedByEse={
                                  breakdown.eseTheoryWeight > 0 &&
                                  breakdown.eseLabWeight <= 0 &&
                                  currentSubject.ese !== "" &&
                                  Number(currentSubject.ese) <
                                    0.45 * (Number(currentSubject.markMaxima?.eseTheory) || 100) - 1e-9
                                }
                                totalWithoutTest={
                                  breakdown.total - breakdown.test2_p
                                }
                              />
                            )}

                            {/* End Semester Section */}
                            {breakdown.eseWeight > 0 && (
                              <EndSemesterSection
                                courseType={breakdown.courseType}
                                onCalculate={() => void handleCalculateMarks()}
                                calculationState={calculationState}
                                hasCalculated={hasCalculatedCurrentSubject}
                                savePending={Boolean(
        user &&
        (persistedSubjectsRef.current.get(currentSubject.id) !== JSON.stringify(currentSubject) ||
          Boolean(readOfflineDraft(user.uid)?.pendingGrades?.[currentSubject.id]))
      )}
                                guestMode={guestMode}
                                ese={currentSubject.ese}
                                onEseChange={(val) =>
                                  updateCurrentSubject({ ese: val })
                                }
                                eseTheoryMax={currentSubject.markMaxima?.eseTheory ?? 100}
                                onEseTheoryMaxChange={(value) =>
                                  updateMarkMaximum("eseTheory", value, "ese")
                                }
                                eseLab={currentSubject.eseLab}
                                onEseLabChange={(val) =>
                                  updateCurrentSubject({ eseLab: val })
                                }
                                eseLabMax={currentSubject.eseLabMax}
                                onEseLabMaxChange={(val) => {
                                  const nextMax = Math.max(1, Number(val) || 100);
                                  const currentLabMark = Number(currentSubject.eseLab);
                                  updateCurrentSubject({
                                    eseLabMax: val,
                                    ...(currentSubject.eseLab !== "" && Number.isFinite(currentLabMark)
                                      ? { eseLab: Math.min(nextMax, Math.max(0, currentLabMark)) }
                                      : {}),
                                  });
                                }}
                                esePoints={breakdown.ese_p}
                                eseTheoryPoints={breakdown.ese_theory_p}
                                eseLabPoints={breakdown.ese_lab_p}
                                eseTheoryWeight={breakdown.eseTheoryWeight}
                                eseLabWeight={breakdown.eseLabWeight}
                                internalTotal={breakdown.internal_total}
                                estimatedLabMark={
                                  currentSubjectUsesEstimates &&
                                  breakdown.eseLabWeight > 0 &&
                                  (currentSubject.eseLab === "" ||
                                    currentSubject.eseLab === undefined)
                                }
                                estimatePercentage={estimatePercentage}
                                isSimulatorReady={isTargetSimulatorReady(
                                  currentSubject,
                                  currentSubjectUsesEstimates
                                )}
                                isTourActive={isTourActive}
                              />
                            )}
                          </>
                        )}
                      </div>

                      {breakdown.eseWeight <= 0 && (
                      <div className="space-y-3 rounded-2xl border border-slate-300 bg-white p-4 sm:p-5 shadow-sm">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => void handleCalculateMarks()}
                            disabled={
                              calculationState === "calculating" ||
                              calculationState === "saving"
                            }
                            className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-xs font-bold bg-[#172554] text-white hover:bg-[#1e3a8a] disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {calculationState === "calculating" ||
                            calculationState === "saving" ? (
                              <LoaderCircle
                                className="w-4 h-4 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Calculator
                                className="w-4 h-4"
                                aria-hidden="true"
                              />
                            )}
                            {calculationState === "calculating"
                              ? "Calculating result…"
                              : calculationState === "saving"
                              ? "Saving result…"
                              : hasCalculatedCurrentSubject
                              ? "Recalculate Mark & Grade"
                              : "Calculate Mark & Grade"}
                          </button>
                          {(calculationState === "calculating" ||
                            calculationState === "saving" ||
                            (calculationState === "success" &&
                              hasCalculatedCurrentSubject)) && (
                            <p
                              className="text-xs font-semibold text-slate-600"
                              role="status"
                              aria-live="polite"
                            >
                              {calculationState === "calculating"
                                ? "Calculating result…"
                                : calculationState === "saving"
                                ? "Saving result to your account…"
                                : user &&
                                  (persistedSubjectsRef.current.get(currentSubject.id) !== JSON.stringify(currentSubject) ||
                                    Boolean(readOfflineDraft(user.uid)?.pendingGrades?.[currentSubject.id]))
                                ? "Grade calculated; waiting to sync your account."
                                : guestMode
                                ? "Result calculated for this temporary session only."
                                : "Result calculated and saved to your account."}
                            </p>
                          )}
                        </div>
                      </div>
                      )}

                      {/* Show the final marks and grade only after an explicit calculation. */}
                      {hasCalculatedCurrentSubject && (
                        <div id="results-summary-section" className="pt-2 scroll-mt-32">
                          <ResultsSummaryPanel
                            breakdown={breakdown}
                            subject={displayedSubject}
                          />
                        </div>
                      )}
                    </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                )}

                {activeScreenKey === "grades" && (
<div className="max-w-4xl mx-auto">
            <div className="bg-white border border-slate-300 p-4 sm:p-6 shadow-sm rounded-2xl">
              <h2 className="text-lg font-black text-[#172554] mb-2">
                Grading of Courses
              </h2>
              <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-950">
                These mark bands are indicative only. Official grades may
                differ.
              </p>
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full table-fixed text-left text-sm border-collapse">
                  <thead>
                    <tr className="bg-[#172554] text-white border-b-2 border-[#172554] text-xs font-extrabold">
                      <th className="w-[20%] py-2 px-2">Grade</th>
                      <th className="w-[50%] py-2 px-2">Description</th>
                      <th className="w-[30%] py-2 px-1 text-center text-xs leading-tight sm:px-2">
                        Grade Points
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                    {GRADE_SCALE.map((grade) => {
                      const isCurrent =
                        hasCalculatedCurrentSubject &&
                        hasSubjectSelected &&
                        breakdown.grade.letter === grade.letter;
                      return (
                        <tr
                          key={grade.letter}
                          className={
                            isCurrent
                              ? "bg-blue-50 font-bold text-[#172554]"
                              : "hover:bg-slate-50"
                          }
                        >
                          <td
                            className={`py-2 px-2 text-base font-black text-[#172554] ${
                              isCurrent
                                ? "bg-blue-100 ring-2 ring-inset ring-[#172554]"
                                : ""
                            }`}
                            aria-current={isCurrent ? "true" : undefined}
                          >
                            {grade.letter}
                            {isCurrent && (
                              <span className="sr-only"> — Current grade</span>
                            )}
                          </td>
                          <td
                            className={`py-2 px-2 font-semibold leading-tight text-slate-800 break-words ${
                              isCurrent
                                ? "bg-blue-50 font-black text-[#172554]"
                                : ""
                            }`}
                          >
                            {grade.label}
                          </td>
                          <td
                            className={`py-2 px-1 text-center font-bold text-[#172554] break-words sm:px-2 ${
                              isCurrent ? "bg-blue-50 font-black" : ""
                            }`}
                          >
                            {grade.gradePoint}
                          </td>
                        </tr>
                      );
                    })}
                    {/* Special grades from Table 11 */}
                    {SPECIAL_GRADES.map((sg) => (
                      <tr
                        key={sg.code}
                        className="hover:bg-slate-50 text-slate-600"
                      >
                        <td className="py-2 px-2 text-base font-black text-[#172554]">
                          {sg.code}
                        </td>
                        <td className="py-2 px-2 font-semibold leading-tight text-slate-700 break-words">
                          {sg.description}
                        </td>
                        <td className="py-2 px-1 text-center font-bold text-[#172554] break-words sm:px-2">
                          {sg.gradePoint}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
                )}

                {activeScreenKey === "gpa" && (
                  <GPACalculator
                    subjects={subjects}
                    calculatedSignatures={calculatedSignatures}
                    history={gpaHistory}
                    onCalculate={handleCalculateGpa}
                    initialSemester={selectedSemester ?? 1}
                    includeEstimates={includeEstimates}
                    estimatePercentage={estimatePercentage}
                    guestMode={guestMode}
                    department={currentDepartment}
                  />
                )}

                {activeScreenKey === "cgpa" && (
                  <React.Suspense fallback={null}>
                    <CGPAHub key={currentDepartment} department={currentDepartment} />
                  </React.Suspense>
                )}
              </motion.div>
            </AnimatePresence>
            </MobileSwipeNavigator>
          );
        })()}
      </main>

      <React.Suspense fallback={null}>
      <MobileCoursesSheet
        isOpen={isMobileCoursesOpen}
        semester={selectedSemester}
        courses={semesterCourseRows}
        electiveSlots={semesterElectiveRows}
        electiveOptions={mobileElectiveOptions}
        selectedSubjectId={isEditorOpen ? currentSubjectId : ""}
        allCoursesCalculated={allSemesterCoursesCalculated}
        onClose={closeMobileCourses}
        onSelectCourse={(course) => {
          setIsMobileCoursesOpen(false);
          handleOpenPresetCourse(course);
        }}
        onSelectElective={handleAssignElectiveCourse}
        onCalculateGpa={() => {
          setIsMobileCoursesOpen(false);
          setActiveTab("gpa");
        }}
      />
      </React.Suspense>

      <ProfileDrawer
        isOpen={isProfileOpen}
        onClose={closeProfileDrawer}
        profile={profile}
        initialSemester={selectedSemester}
        email={user?.email ?? ""}
        guestMode={guestMode}
        onSave={handleSaveAcademicProfile}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenGrades={handleOpenGrades}
        onOpenFeedback={handleOpenFeedbackHub}
        onOpenCredits={handleOpenCredits}
        onReplayTour={() => setIsTourActive(true)}
        onLogout={handleProfileLogout}
        logoutPending={signOutPending}
        appVersion={CURRENT_APP_VERSION}
      />

      {/* Subject Selection Modal Dialog Box */}
      <SubjectSelectionDialog
        isOpen={isDialogOpen}
        onClose={handleCloseSubjectDialog}
        onSelectCourse={handleOpenPresetCourse}
        initialSemester={selectedSemester}
        initialElectiveSlot={dialogElectiveSlot}
        department={currentDepartment}
      />

      {/* First Time User Tutorial Tour */}
      {isTourActive && (
        <TourErrorBoundary onClose={handleCloseTour}>
          <React.Suspense fallback={null}>
            <FirstTimeTour
              isOpen={isTourActive}
              onClose={handleCloseTour}
              theme={theme}
              openProfile={() => setIsProfileOpen(true)}
              closeProfile={() => setIsProfileOpen(false)}
              openFeedbackHub={handleOpenFeedbackHub}
              closeFeedbackHub={() => setShowFeedbackHub(false)}
              openCourseCalculator={handleOpenCourseCalculatorForTour}
              restoreTestMax={handleRestoreTestMaxForTour}
              openTargetSimulator={handleOpenTargetSimulatorForTour}
              goToTab={(tab) => {
                if (tab === "courses") {
                  setIsMobileCoursesOpen(true);
                  setIsDesktopCoursesOpen(true);
                  setShowFeedbackHub(false);
                  setShowCredits(false);
                } else {
                  setIsMobileCoursesOpen(false);
                  setIsDesktopCoursesOpen(false);
                  setShowFeedbackHub(false);
                  setShowCredits(false);
                  setActiveTab(tab);
                }
              }}
            />
          </React.Suspense>
        </TourErrorBoundary>
      )}
    </div>
  );
}
