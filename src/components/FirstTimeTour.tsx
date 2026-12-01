import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import type { AppTheme } from './ThemeToggle';
import {
  TOUR_STORAGE_KEY,
  lockTourScroll,
  forceUnlockTourScroll,
} from './TourErrorBoundary';

export interface FirstTimeTourProps {
  isOpen: boolean;
  onClose: () => void;
  theme?: AppTheme;
  openProfile?: () => void;
  closeProfile?: () => void;
  openFeedbackHub?: () => void;
  closeFeedbackHub?: () => void;
  openCourseCalculator?: () => void;
  restoreTestMax?: () => void;
  openTargetSimulator?: () => void;
  goToTab?: (tab: 'calculator' | 'courses' | 'gpa' | 'cgpa') => void;
}

export type TourStep =
  | 'welcome'
  | 'profile_icon'          // Step 1 of 11
  | 'edit_profile'          // Step 2 of 11
  | 'refer_friend'          // Step 3 of 11
  | 'feedback_drawer'       // Step 4 of 11
  | 'feedback_screen'       // Step 5 of 11
  | 'semester_selector'     // Step 6 of 11
  | 'estimated_lab'         // Step 7 of 11
  | 'marks_entry'           // Step 8 of 11
  | 'change_total_marks'    // Step 9 of 12 (2 beats)
  | 'ca2_target_simulator'  // Step 10 of 12
  | 'target_simulator'      // Step 11 of 12
  | 'grades_of_choice'      // Step 12 of 12
  | 'finish';

interface TargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CardPosition {
  top: number;
  left: number;
  placement: 'above' | 'below';
  arrowX: number;
}

const TOTAL_STEPS = 12;

// Brand colors from official CalCredit logo
// Light theme: stroke="#E23B22"
// Dark theme: stroke="#FF5440"
const PEN_COLOR_LIGHT = '#E23B22';
const PEN_COLOR_DARK = '#FF5440';

function safeScrollIntoView(el: HTMLElement, options?: ScrollIntoViewOptions) {
  try {
    el.scrollIntoView(options ?? { block: 'center', behavior: 'auto' });
  } catch {
    try {
      el.scrollIntoView(true);
    } catch {}
  }
}

function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  let parent = el.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = window.getComputedStyle(parent);
    if (
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      parent.scrollHeight > parent.clientHeight + 2
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function findVisibleTarget(selector: string): HTMLElement | null {
  try {
    const candidates = document.querySelectorAll<HTMLElement>(selector);
    for (const element of candidates) {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        element.getClientRects().length > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0
      ) {
        return element;
      }
    }
  } catch {}
  return null;
}

/** Computes non-overlapping tooltip positioning and arrow alignment */
function computeCardPosition(
  target: TargetRect | null,
  step?: TourStep,
  cardHeight: number = 150
): CardPosition {
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 400;
  const cardWidth = Math.min(320, vw - 32);

  if (!target) {
    let defaultTop = Math.round(vh * 0.22);
    let defaultLeft = Math.max(16, Math.round((vw - cardWidth) / 2));
    let placement: 'above' | 'below' = 'below';
    let arrowX = Math.round(cardWidth / 2);

    if (step === 'semester_selector') {
      defaultTop = 64;
      defaultLeft = Math.max(16, vw - cardWidth - 16);
      arrowX = cardWidth - 45;
    } else if (step === 'grades_of_choice') {
      defaultTop = 140;
      defaultLeft = Math.max(16, Math.round((vw - cardWidth) / 2));
      placement = 'below';
      arrowX = Math.round(cardWidth / 2);
    }

    return {
      top: defaultTop,
      left: defaultLeft,
      placement,
      arrowX,
    };
  }

  const targetCenterX = target.x + target.width / 2;
  const spaceBelow = vh - (target.y + target.height);
  const spaceAbove = target.y;

  // Prefer side with ample clearance, strictly ensuring the element is NEVER covered
  let placement: 'above' | 'below' = 'below';
  if (step === 'semester_selector' || step === 'feedback_screen' || step === 'grades_of_choice') {
    // Strictly position below header dropdown, heading, or top action button
    placement = spaceBelow >= cardHeight + 20 ? 'below' : 'above';
  } else if (spaceBelow >= cardHeight + 20) {
    placement = 'below';
  } else if (spaceAbove >= cardHeight + 20) {
    placement = 'above';
  } else {
    placement = spaceBelow >= spaceAbove ? 'below' : 'above';
  }

  let top: number;
  if (placement === 'below') {
    // Top of card is at least 14px below bottom of target
    top = Math.round(target.y + target.height + 14);
  } else {
    // Bottom of card is at least 14px above top of target
    top = Math.round(target.y - cardHeight - 14);
  }

  // Ensure card never overlaps the target element
  if (placement === 'below' && top < target.y + target.height + 8) {
    top = Math.round(target.y + target.height + 8);
  } else if (placement === 'above' && top + cardHeight > target.y - 8) {
    top = Math.round(target.y - cardHeight - 8);
  }

  // Strictly clamp inside visible viewport so card is never cut off
  top = Math.max(12, Math.min(top, vh - cardHeight - 12));

  // Horizontally position card:
  // For semester selector, align card towards right so arrow points into the pill button
  let left: number;
  if (step === 'semester_selector') {
    left = Math.max(16, vw - cardWidth - 16);
  } else {
    left = Math.round(targetCenterX - cardWidth / 2);
    left = Math.max(16, Math.min(left, vw - cardWidth - 16));
  }

  // Arrow offset relative to card left, clamped to keep inside card curves
  const arrowX = Math.max(24, Math.min(Math.round(targetCenterX - left), cardWidth - 24));

  return {
    top,
    left,
    placement,
    arrowX,
  };
}

export const FirstTimeTour: React.FC<FirstTimeTourProps> = ({
  isOpen,
  onClose,
  theme,
  openProfile = () => {},
  closeProfile = () => {},
  openFeedbackHub = () => {},
  closeFeedbackHub = () => {},
  openCourseCalculator = () => {},
  restoreTestMax = () => {},
  openTargetSimulator = () => {},
  goToTab = () => {},
}) => {
  const reduceMotion = useReducedMotion();
  const [currentStep, setCurrentStep] = useState<TourStep>('welcome');
  const [totalMarksBeat, setTotalMarksBeat] = useState<1 | 2>(1);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [penDrawn, setPenDrawn] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState(150);
  const [cardPosition, setCardPosition] = useState<CardPosition>(() =>
    computeCardPosition(null, 'welcome', 150)
  );

  useLayoutEffect(() => {
    const node = cardRef.current;
    if (!node) return;
    const syncHeight = () => {
      const h = Math.round(node.offsetHeight);
      if (h > 0) {
        setCardHeight((prev) => (Math.abs(h - prev) > 2 ? h : prev));
      }
    };
    syncHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(syncHeight);
      observer.observe(node);
      return () => observer.disconnect();
    }
  }, [currentStep, totalMarksBeat, isOpen]);

  // Exact theme-matching pen color
  const isDark =
    theme === 'dark' ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));
  const penColor = isDark ? PEN_COLOR_DARK : PEN_COLOR_LIGHT;

  const pollTimerRef = useRef<number | null>(null);
  const penDrawTimerRef = useRef<number | null>(null);
  const refineTimerRef = useRef<number | null>(null);
  const currentStepRef = useRef<TourStep>('welcome');

  // Keep currentStepRef in sync with currentStep state
  useEffect(() => {
    currentStepRef.current = currentStep;
  }, [currentStep]);

  // Helper to close total marks editor and restore 50
  const closeMaxEditor = useCallback(() => {
    try {
      const cancelBtn = document.querySelector(
        '#tour-test-max-cancel-1, [data-tour="test-max-cancel"]'
      ) as HTMLButtonElement | null;
      if (cancelBtn) {
        cancelBtn.click();
      } else {
        const pencilBtn = document.querySelector(
          '#tour-test-max-pencil-1, [data-tour="test-max-pencil"]'
        ) as HTMLButtonElement | null;
        const editor = document.querySelector(
          '#tour-test-max-editor-1, [data-tour="test-max-editor"]'
        );
        if (pencilBtn && editor) pencilBtn.click();
      }
      restoreTestMax();
    } catch (err) {
      console.warn('Error closing max editor:', err);
    }
  }, [restoreTestMax]);

  // Cleanup all timers on unmount or step change
  const clearAllTimers = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (penDrawTimerRef.current !== null) {
      window.clearTimeout(penDrawTimerRef.current);
      penDrawTimerRef.current = null;
    }
    if (refineTimerRef.current !== null) {
      window.clearTimeout(refineTimerRef.current);
      refineTimerRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    clearAllTimers();
    closeMaxEditor();
    forceUnlockTourScroll();
    closeProfile();
    closeFeedbackHub();
    goToTab('calculator');
    if (typeof document !== 'undefined') {
      document.body.removeAttribute('data-tour-active');
    }
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    } catch {}
    onClose();
  }, [clearAllTimers, closeMaxEditor, closeProfile, closeFeedbackHub, goToTab, onClose]);

  // Clean unlock on unmount
  useEffect(() => {
    if (isOpen && typeof document !== 'undefined') {
      document.body.setAttribute('data-tour-active', 'true');
    }
    return () => {
      clearAllTimers();
      closeMaxEditor();
      forceUnlockTourScroll();
      if (typeof document !== 'undefined') {
        document.body.removeAttribute('data-tour-active');
      }
    };
  }, [isOpen, clearAllTimers, closeMaxEditor]);

  // Window-level scroll blocking while tour is active
  useEffect(() => {
    if (!isOpen) {
      forceUnlockTourScroll();
      return;
    }

    lockTourScroll();

    const handleWheel = (e: WheelEvent) => {
      if (e.cancelable) e.preventDefault();
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };

    const scrollKeys = new Set([
      'ArrowUp',
      'ArrowDown',
      'PageUp',
      'PageDown',
      'Home',
      'End',
      ' ',
      'Spacebar',
    ]);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (scrollKeys.has(e.key)) {
        e.preventDefault();
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleClose]);

  // Target element selector mapping
  const getStepTargetSelector = useCallback(
    (step: TourStep, marksBeat: 1 | 2): string | null => {
      switch (step) {
        case 'profile_icon':
          return '#tour-profile-button, [data-tour="profile-button"]';
        case 'edit_profile':
          return '#tour-edit-profile, [data-tour="edit-profile"]';
        case 'feedback_drawer':
          return '#tour-profile-feedback, [data-tour="profile-feedback"]';
        case 'refer_friend':
          return '#tour-profile-refer, [data-tour="profile-refer"]';
        case 'feedback_screen':
          return '#feedback-hub-heading, [data-tour="feedback-hub-text"], #tour-feedback-header h1, #tour-feedback-header';
        case 'semester_selector':
          return '#tour-semester-selector, [data-tour="semester-selector"]';
        case 'estimated_lab':
          return '#tour-estimated-lab-checkbox, [data-tour="estimated-lab-checkbox"]';
        case 'marks_entry':
          return '#test-scored-1, [data-tour="marks-entry"]';
        case 'change_total_marks':
          if (marksBeat === 1) {
            return '#tour-test-max-pencil-1, [data-tour="test-max-pencil"]';
          }
          return '#tour-test-max-input-1, [data-tour="test-max-input"], #tour-test-max-editor-1, [data-tour="test-max-editor"]';
        case 'ca2_target_simulator':
          return '#tour-ca2-target-grade-simulator, [data-tour="ca2-target-grade-simulator"]';
        case 'target_simulator':
          return '#tour-target-grade-simulator-text, [data-tour="target-grade-simulator-text"], #tour-target-grade-simulator h4, #tour-target-grade-simulator';
        case 'grades_of_choice':
          return '#tour-grades-of-choice-button, [data-tour="grades-of-choice-button"]';
        default:
          return null;
      }
    },
    []
  );

  // Measure target position with resilient polling & smooth scrolling
  const measureTarget = useCallback(
    (step: TourStep, marksBeat: 1 | 2) => {
      const selector = getStepTargetSelector(step, marksBeat);
      if (!selector) {
        setTargetRect(null);
        setPenDrawn(true);
        return;
      }

      let attempt = 0;
      const maxAttempts = 80; // Allow drawers and tab content time to finish rendering

      const applyTargetMeasurement = (element: HTMLElement, sel: string, st: TourStep) => {
        const finalRect = element.getBoundingClientRect();
        if (finalRect.width > 0 && finalRect.height > 0) {
          const nextTargetRect = {
            x: Math.round(finalRect.left),
            y: Math.round(finalRect.top),
            width: Math.round(finalRect.width),
            height: Math.round(finalRect.height),
          };
          const measuredCardHeight = cardRef.current?.offsetHeight || cardHeight;
          setTargetRect(nextTargetRect);
          setCardPosition(computeCardPosition(nextTargetRect, st, measuredCardHeight));

          // Lock scrolling after element is in position
          lockTourScroll();

          setPenDrawn(true);

          // Refine measurement after ongoing animations/scroll settle
          if (refineTimerRef.current !== null) {
            window.clearTimeout(refineTimerRef.current);
          }
          refineTimerRef.current = window.setTimeout(() => {
            if (currentStepRef.current !== st) return;
            try {
              const refinedEl = findVisibleTarget(sel);
              if (refinedEl) {
                const r = refinedEl.getBoundingClientRect();
                if (r.width > 0 && r.height > 0) {
                  const refinedTargetRect = {
                    x: Math.round(r.left),
                    y: Math.round(r.top),
                    width: Math.round(r.width),
                    height: Math.round(r.height),
                  };
                  setTargetRect(refinedTargetRect);
                  setCardPosition(
                    computeCardPosition(
                      refinedTargetRect,
                      st,
                      cardRef.current?.offsetHeight || cardHeight
                    )
                  );
                }
              }
            } catch {}
          }, 260);
        }
      };

      const pollForElement = () => {
        attempt += 1;
        if (currentStepRef.current !== step) return;

        try {
          const element = findVisibleTarget(selector);
          if (element) {
            if (step === 'target_simulator') {
              const details = element.closest('details') || element.querySelector('details');
              if (details instanceof HTMLDetailsElement) details.open = true;
            }
            const isHeader = element.closest('header') !== null;
            const curRect = element.getBoundingClientRect();
            const scrollParent = isHeader ? null : findScrollableAncestor(element);
            const containerRect = scrollParent ? scrollParent.getBoundingClientRect() : null;
            const visibleTop = Math.max(20, containerRect ? containerRect.top + 16 : 20);
            const visibleBottom = Math.min(
              (window.innerHeight || 800) - 20,
              containerRect ? containerRect.bottom - 16 : (window.innerHeight || 800) - 20
            );
            const inViewport =
              curRect.top >= visibleTop &&
              curRect.bottom <= visibleBottom &&
              curRect.left >= 0 &&
              curRect.right <= (window.innerWidth || 400);

            const needsScroll = !isHeader && !inViewport;

            if (needsScroll) {
              if (document.activeElement instanceof HTMLElement) {
                document.activeElement.blur();
              }
              safeScrollIntoView(element, {
                block: 'center',
                behavior: reduceMotion ? 'auto' : 'smooth',
              });

              const initialScrollParent = findScrollableAncestor(element);
              let prevTop = Math.round(curRect.top);
              let prevScroll = initialScrollParent ? initialScrollParent.scrollTop : window.scrollY;
              let stableChecks = 0;
              const waitForScrollSettle = (checks = 0) => {
                if (currentStepRef.current !== step) return;
                const settledEl = findVisibleTarget(selector);
                if (!settledEl) {
                  if (attempt < maxAttempts) {
                    pollTimerRef.current = window.setTimeout(pollForElement, 50);
                  }
                  return;
                }
                const r = settledEl.getBoundingClientRect();
                const curTop = Math.round(r.top);
                const sParent = findScrollableAncestor(settledEl);
                const scrollPos = sParent ? sParent.scrollTop : window.scrollY;
                const sRect = sParent ? sParent.getBoundingClientRect() : null;
                const vTop = Math.max(12, sRect ? sRect.top + 12 : 12);
                const vBottom = Math.min(
                  (window.innerHeight || 800) - 12,
                  sRect ? sRect.bottom - 12 : (window.innerHeight || 800) - 12
                );
                const nowInView = curTop >= vTop && r.bottom <= vBottom;
                if (curTop === prevTop && Math.abs(scrollPos - prevScroll) < 1 && nowInView) {
                  stableChecks += 1;
                } else {
                  stableChecks = 0;
                }
                prevTop = curTop;
                prevScroll = scrollPos;

                if (stableChecks >= 2 || checks >= 16) {
                  applyTargetMeasurement(settledEl, selector, step);
                } else {
                  pollTimerRef.current = window.setTimeout(() => waitForScrollSettle(checks + 1), 80);
                }
              };

              pollTimerRef.current = window.setTimeout(() => waitForScrollSettle(0), reduceMotion ? 60 : 240);
              return;
            }

            // Element is already in visible viewport
            applyTargetMeasurement(element, selector, step);
            return;
          }
        } catch (err) {
          console.warn('Tour measuring error:', err);
        }

        if (attempt < maxAttempts) {
          pollTimerRef.current = window.setTimeout(pollForElement, 50);
        } else {
          lockTourScroll();
          setPenDrawn(true);
        }
      };

      pollForElement();
    },
    [cardHeight, getStepTargetSelector, reduceMotion]
  );

  // Navigate to real screens for each step and measure
  const navigateToStep = useCallback(
    (nextStep: TourStep) => {
      currentStepRef.current = nextStep;
      clearAllTimers();
      setTargetRect(null);
      setPenDrawn(false);
      setCurrentStep(nextStep);

      // Temporarily release scroll lock so programmatic scrolling operates cleanly
      forceUnlockTourScroll();

      switch (nextStep) {
        case 'welcome':
        case 'profile_icon':
          closeMaxEditor();
          closeProfile();
          closeFeedbackHub();
          goToTab('calculator');
          break;

        case 'edit_profile':
          closeMaxEditor();
          openProfile();
          break;

        case 'feedback_drawer':
        case 'refer_friend':
          closeMaxEditor();
          openProfile();
          break;

        case 'feedback_screen':
          closeMaxEditor();
          closeProfile();
          openFeedbackHub();
          break;

        case 'semester_selector':
          closeMaxEditor();
          closeFeedbackHub();
          closeProfile();
          goToTab('calculator');
          break;

        case 'estimated_lab':
          closeMaxEditor();
          closeFeedbackHub();
          closeProfile();
          openCourseCalculator();
          break;

        case 'marks_entry':
          closeMaxEditor();
          closeFeedbackHub();
          closeProfile();
          openCourseCalculator();
          break;

        case 'change_total_marks':
          closeFeedbackHub();
          closeProfile();
          openCourseCalculator();
          setTotalMarksBeat(1);
          break;

        case 'ca2_target_simulator':
          closeMaxEditor();
          closeFeedbackHub();
          closeProfile();
          openCourseCalculator();
          break;

        case 'target_simulator':
          closeMaxEditor();
          closeFeedbackHub();
          closeProfile();
          openTargetSimulator();
          break;

        case 'grades_of_choice':
          closeMaxEditor();
          closeFeedbackHub();
          closeProfile();
          goToTab('gpa');
          break;

        case 'finish':
          closeMaxEditor();
          closeFeedbackHub();
          closeProfile();
          goToTab('calculator');
          setTargetRect(null);
          return;
      }

    },
    [
      clearAllTimers,
      closeMaxEditor,
      closeProfile,
      openProfile,
      closeFeedbackHub,
      openFeedbackHub,
      openCourseCalculator,
      openTargetSimulator,
      goToTab,
      measureTarget,
    ]
  );

  // Measure after each step has rendered its destination screen. Keeping this
  // tied to step state avoids losing the target outline during batched updates.
  useEffect(() => {
    if (!isOpen || currentStep === 'welcome' || currentStep === 'finish') return;
    const timer = window.setTimeout(() => {
      measureTarget(currentStep, totalMarksBeat);
    }, 75);
    return () => window.clearTimeout(timer);
  }, [isOpen, currentStep, totalMarksBeat, measureTarget]);

  // Resize / orientation listener to recalculate position smoothly
  useEffect(() => {
    const handleResize = () => {
      measureTarget(currentStep, totalMarksBeat);
    };
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [currentStep, totalMarksBeat, measureTarget]);

  // Initial measurement when tour opens
  useEffect(() => {
    if (!isOpen) return;
    navigateToStep('welcome');
    return () => clearAllTimers();
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;

  // Viewport bounds for safe coordinate clamping
  const vw = typeof window !== 'undefined' ? window.innerWidth : 400;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  // Hand-drawn organic SVG pen paths matching CalCredit logo
  // Clamped inside visible viewport so strokes are never cut off by screen edges
  const ringPadX = currentStep === 'estimated_lab' ? 12 : 8;
  const ringPadY = currentStep === 'estimated_lab' ? 12 : 8;
  const circlePath = targetRect
    ? (() => {
        const minX = Math.max(3, targetRect.x - ringPadX);
        const maxX = Math.min(vw - 3, targetRect.x + targetRect.width + ringPadX);
        const minY = Math.max(3, targetRect.y - ringPadY);
        const maxY = Math.min(vh - 3, targetRect.y + targetRect.height + ringPadY);

        const startX = Math.max(3, targetRect.x + targetRect.width * 0.1);
        const startY = Math.max(3, targetRect.y + targetRect.height * 0.15);
        const topMidX = targetRect.x + targetRect.width * 0.5;
        const bottomMidX = targetRect.x + targetRect.width * 0.45;
        const overlapX = Math.min(maxX, targetRect.x + targetRect.width * 0.85);
        const overlapY = Math.max(3, targetRect.y + 2);

        return (
          `M ${startX} ${startY} ` +
          `C ${topMidX} ${minY}, ${maxX} ${targetRect.y + targetRect.height * 0.25}, ${maxX - 1} ${targetRect.y + targetRect.height * 0.65} ` +
          `C ${maxX - 2} ${maxY}, ${bottomMidX} ${maxY}, ${minX} ${targetRect.y + targetRect.height * 0.65} ` +
          `C ${minX} ${targetRect.y + targetRect.height * 0.25}, ${targetRect.x + targetRect.width * 0.3} ${minY}, ${overlapX} ${overlapY}`
        );
      })()
    : '';

  // Use last settled cardPosition during brief step transitions so card glides smoothly instead of snapping
  const cardPos = targetRect ? computeCardPosition(targetRect, currentStep, cardHeight) : cardPosition;

  const smoothEase: [number, number, number, number] = [0.22, 1, 0.36, 1];
  const cardSpring = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 300, damping: 32, mass: 0.85 };

  const handleStepNext = (next: TourStep) => navigateToStep(next);

  const renderStepMeta = (): {
    stepNumber: number;
    title: string;
    subtitle?: string;
    compactTitle?: boolean;
    onNext: () => void;
  } | null => {
    switch (currentStep) {
      case 'profile_icon':
        return { stepNumber: 1, title: 'Your profile lives here.', onNext: () => handleStepNext('edit_profile') };
      case 'edit_profile':
        return { stepNumber: 2, title: 'Edit your profile. Keep your details up to date.', onNext: () => handleStepNext('refer_friend') };
      case 'refer_friend':
        return {
          stepNumber: 3,
          title: 'Share CalCredit with classmates.',
          subtitle: 'Copy the invite message or share directly on WhatsApp and Instagram.',
          onNext: () => handleStepNext('feedback_drawer'),
        };
      case 'feedback_drawer':
        return { stepNumber: 4, title: 'Feedback is here.', onNext: () => handleStepNext('feedback_screen') };
      case 'feedback_screen':
        return { stepNumber: 5, title: 'Tell us what to improve or report a problem.', onNext: () => handleStepNext('semester_selector') };
      case 'semester_selector':
        return { stepNumber: 6, title: 'Choose or change your semester here.', onNext: () => handleStepNext('estimated_lab') };
      case 'estimated_lab':
        return {
          stepNumber: 7,
          title: 'Preview your grade before lab & activity marks come out.',
          subtitle: 'Check this to estimate missing labs and activities at your chosen percentage.',
          compactTitle: true,
          onNext: () => handleStepNext('marks_entry'),
        };
      case 'marks_entry':
        return { stepNumber: 8, title: 'Enter your marks here. Your grade updates live.', onNext: () => handleStepNext('change_total_marks') };
      case 'change_total_marks':
        return {
          stepNumber: 9,
          title:
            totalMarksBeat === 1
              ? 'Maximum marks not out of 50?'
              : 'Teachers set different totals. Match it to your paper.',
          onNext: () => {
            if (totalMarksBeat === 1) {
              const pencilBtn = document.querySelector(
                '#tour-test-max-pencil-1, [data-tour="test-max-pencil"]'
              ) as HTMLButtonElement | null;
              const editor = document.querySelector(
                '#tour-test-max-editor-1, [data-tour="test-max-editor"]'
              );
              if (pencilBtn && !editor) {
                pencilBtn.click();
              }
              setTotalMarksBeat(2);
              setPenDrawn(false);
              if (pollTimerRef.current !== null) {
                window.clearTimeout(pollTimerRef.current);
              }
              pollTimerRef.current = window.setTimeout(() => {
                if (!isOpen || currentStepRef.current !== 'change_total_marks') return;
                measureTarget('change_total_marks', 2);
              }, 80);
            } else {
              closeMaxEditor();
              navigateToStep('ca2_target_simulator');
            }
          },
        };
      case 'ca2_target_simulator':
        return {
          stepNumber: 10,
          title: 'Plan your CA 2 score with Target Grade Simulator.',
          subtitle: 'See the exact CA 2 test mark needed for S, A+, or A once CA 1 and ESE are entered.',
          onNext: () => handleStepNext('target_simulator'),
        };
      case 'target_simulator':
        return {
          stepNumber: 11,
          title: 'Pick a target grade. See the ESE marks you need.',
          subtitle: 'Calculates the exact exam score required based on your continuous assessment.',
          onNext: () => handleStepNext('grades_of_choice'),
        };
      case 'grades_of_choice':
        return {
          stepNumber: 12,
          title: 'Already know your grades? Enter them here.',
          subtitle: 'Get your semester GPA without entering any marks.',
          onNext: () => handleStepNext('finish'),
        };
      default:
        return null;
    }
  };

  const activeStepMeta = renderStepMeta();

  return (
    <div
      className="fixed inset-0 z-[80] pointer-events-auto select-none font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome Tour"
    >
      {/* Background layer */}
      <motion.div
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduceMotion ? 0 : 0.25, ease: smoothEase }}
        className="absolute inset-0 bg-slate-900/25 pointer-events-none"
      />

      {/* SVG Canvas for the Hand-Drawn Red Pen matching CalCredit logo stroke */}
      <AnimatePresence>
        {targetRect && (
          <motion.svg
            key={`${currentStep}-${totalMarksBeat}-ring`}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.18, ease: smoothEase }}
            className="fixed inset-0 w-full h-full pointer-events-none z-[85]"
            aria-hidden="true"
          >
            <motion.path
              key={`${currentStep}-${totalMarksBeat}`}
              d={circlePath}
              fill="none"
              stroke={penColor}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduceMotion ? false : { pathLength: 0, opacity: 0.45 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : {
                      pathLength: { duration: 0.58, ease: smoothEase },
                      opacity: { duration: 0.16 },
                    }
              }
            />
          </motion.svg>
        )}
      </AnimatePresence>

      {/* Main Tour Content Card container */}
      <div className="fixed inset-0 pointer-events-none z-[90]">
        <AnimatePresence mode="wait">
          {/* STEP 0: Welcome Card */}
          {currentStep === 'welcome' && (
            <motion.div
              key="tour-welcome"
              initial={reduceMotion ? false : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, scale: 0.97, y: -8 }}
              transition={{ duration: reduceMotion ? 0 : 0.26, ease: smoothEase }}
              className="pointer-events-auto absolute inset-0 flex items-center justify-center p-4"
            >
              <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1e1e22] p-6 shadow-2xl text-left">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 dark:bg-red-950/40"
                  style={{ color: penColor }}
                >
                  <Sparkles className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="mt-4 font-heading text-lg font-black text-[#172554] dark:text-[#f1f1f3] leading-snug">
                  Your CEG GPA, calculated the right way.
                </h2>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 font-semibold">
                  Take a quick tour.
                </p>
                <div className="mt-6 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigateToStep('profile_icon')}
                    className="flex-1 min-h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-[#172554] px-4 text-xs font-bold text-white hover:bg-[#1e3a8a] active:scale-98 transition-transform cursor-pointer"
                  >
                    <span>Show me</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="min-h-11 px-4 text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Skip
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {/* STEPS 1-11: Smooth gliding tooltip card with cross-fading step copy */}
          {activeStepMeta && (
            <motion.div
              key="tour-tooltip-shell"
              ref={cardRef}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.96, top: cardPos.top, left: cardPos.left }}
              animate={{
                opacity: targetRect ? 1 : 0,
                scale: targetRect ? 1 : 0.97,
                top: cardPos.top,
                left: cardPos.left,
              }}
              exit={reduceMotion ? undefined : { opacity: 0, scale: 0.96 }}
              transition={cardSpring}
              className="pointer-events-auto absolute max-w-xs w-[calc(100%-2rem)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1e1e22] p-5 shadow-2xl text-left"
              style={{ willChange: 'top, left, opacity' }}
            >
              {/* Visual Pointer Arrow pointing directly into the circled target button */}
              {targetRect && (
                <motion.div
                  animate={{ left: cardPos.arrowX - 7 }}
                  transition={cardSpring}
                  className={`absolute w-3.5 h-3.5 rotate-45 border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1e1e22] shadow-xs ${
                    cardPos.placement === 'below'
                      ? '-top-2 border-t border-l'
                      : '-bottom-2 border-b border-r'
                  }`}
                  aria-hidden="true"
                />
              )}

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`${currentStep}-${totalMarksBeat}`}
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={{ duration: reduceMotion ? 0 : 0.18, ease: smoothEase }}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className="mt-1.5 flex h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: penColor }}
                    />
                    <div>
                      <p
                        className={`font-heading font-black text-[#172554] dark:text-[#f1f1f3] leading-snug ${
                          activeStepMeta.compactTitle ? 'text-xs' : 'text-sm'
                        }`}
                      >
                        {activeStepMeta.title}
                      </p>
                      {activeStepMeta.subtitle && (
                        <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                          {activeStepMeta.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleClose}
                      className="min-h-11 px-1 text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Skip tour
                    </button>
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        Step <span className="font-numeric tabular-nums">{activeStepMeta.stepNumber}</span> of{' '}
                        <span className="font-numeric tabular-nums">{TOTAL_STEPS}</span>
                      </span>
                      <button
                        type="button"
                        onClick={activeStepMeta.onNext}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#172554] px-3.5 text-xs font-bold text-white hover:bg-[#1e3a8a] active:scale-95 transition-transform cursor-pointer"
                      >
                        <span>Next</span>
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>
            </motion.div>
          )}

          {/* FINISH CARD: Appears after final step */}
          {currentStep === 'finish' && (
            <motion.div
              key="tour-finish"
              initial={reduceMotion ? false : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, scale: 0.97, y: -8 }}
              transition={{ duration: reduceMotion ? 0 : 0.26, ease: smoothEase }}
              className="pointer-events-auto absolute inset-0 flex items-center justify-center p-4"
            >
              <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1e1e22] p-6 shadow-2xl text-left">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600">
                  <Check className="h-6 w-6 stroke-[3]" aria-hidden="true" />
                </div>

                <h2 className="mt-4 font-heading text-lg font-black text-[#172554] dark:text-[#f1f1f3] leading-snug">
                  You're set. Replay this tour anytime from Profile.
                </h2>

                <div className="mt-6">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-[#172554] px-4 text-xs font-bold text-white hover:bg-[#1e3a8a] active:scale-98 transition-transform cursor-pointer"
                  >
                    <span>Start calculating</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default FirstTimeTour;
