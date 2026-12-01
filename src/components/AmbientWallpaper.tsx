import React, { useEffect } from "react";
import { App as CapacitorApp } from "@capacitor/app";

const WALLPAPER_FADE_MS = 560;
const LIGHT_POSTER = "/warm-scholar-bg.webp";
const DARK_POSTER = "/dark-scholar-bg.webp";

export const AmbientWallpaper: React.FC = React.memo(() => {
  useEffect(() => {
    const background = document.getElementById("calcredit-ambient-bg");
    const firstVideo = background?.querySelector<HTMLVideoElement>(".wallpaper-video");
    if (!background || !firstVideo) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let appActive = true;
    let disposed = false;
    let videoReadyForNetwork = false;
    let removeAppListener: (() => void) | undefined;
    let unlockHandler: (() => void) | undefined;
    let transitionTimer: number | undefined;
    let idleHandle: number | undefined;
    let fallbackTimer: number | undefined;

    const configureVideo = (video: HTMLVideoElement, poster: string) => {
      video.className = "wallpaper-video";
      video.setAttribute("aria-hidden", "true");
      video.tabIndex = -1;
      video.controls = false;
      video.removeAttribute("controls");
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      video.disablePictureInPicture = true;
      video.disableRemotePlayback = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.setAttribute("controlslist", "nodownload noplaybackrate noremoteplayback");
      video.preload = "none";
      video.poster = poster;
    };

    const ensureVideoSrc = (video: HTMLVideoElement, src: string) => {
      if (src && video.getAttribute("src") !== src) {
        video.setAttribute("src", src);
      }
    };

    const lightSrc = firstVideo.dataset.lightSrc ?? "";
    const darkSrc = firstVideo.dataset.darkSrc ?? "";

    // firstVideo is permanently dedicated to light theme; defer src until after first paint
    configureVideo(firstVideo, LIGHT_POSTER);

    // Lazily create standbyVideo for dark theme only when needed
    let standbyVideo: HTMLVideoElement | null = null;
    const getStandbyVideo = () => {
      if (!standbyVideo) {
        standbyVideo = document.createElement("video");
        configureVideo(standbyVideo, DARK_POSTER);
        background.append(standbyVideo);
      }
      return standbyVideo;
    };

    const isCurrentDark = () =>
      document.documentElement.dataset.theme === "dark" ||
      document.documentElement.classList.contains("dark");

    if (isCurrentDark()) {
      getStandbyVideo();
    }

    let lastDark = isCurrentDark();
    let lastLaunchPending = document.documentElement.classList.contains("launch-pending");

    const shouldPlay = () =>
      !disposed &&
      videoReadyForNetwork &&
      appActive &&
      !document.hidden &&
      !reducedMotion.matches &&
      !document.documentElement.classList.contains("launch-pending");

    const clearTransitionTimer = () => {
      if (transitionTimer !== undefined) {
        window.clearTimeout(transitionTimer);
        transitionTimer = undefined;
      }
    };

    const syncPlayback = () => {
      if (!shouldPlay()) {
        clearTransitionTimer();
        firstVideo.classList.remove("is-visible");
        standbyVideo?.classList.remove("is-visible");
        firstVideo.pause();
        standbyVideo?.pause();
        return;
      }

      const isDark = isCurrentDark();
      const darkEl = isDark ? getStandbyVideo() : standbyVideo;
      const targetVideo = isDark ? darkEl! : firstVideo;
      const outgoingVideo = isDark ? firstVideo : darkEl;

      ensureVideoSrc(targetVideo, isDark ? darkSrc : lightSrc);

      clearTransitionTimer();

      // 1. Immediately initiate smooth GPU opacity crossfade
      targetVideo.classList.add("is-visible");
      outgoingVideo?.classList.remove("is-visible");

      // 2. Ensure target video is playing smoothly
      if (targetVideo.preload !== "auto") {
        targetVideo.preload = "auto";
      }
      if (targetVideo.paused) {
        const playback = targetVideo.play();
        if (playback) {
          playback
            .then(() => {
              background.dataset.playback = "playing";
            })
            .catch(() => {
              if (disposed) return;
              background.dataset.playback = "waiting";
              if (unlockHandler) {
                window.removeEventListener("pointerdown", unlockHandler);
                window.removeEventListener("touchstart", unlockHandler);
              }
              const unlock = () => {
                window.removeEventListener("pointerdown", unlock);
                window.removeEventListener("touchstart", unlock);
                if (unlockHandler === unlock) unlockHandler = undefined;
                syncPlayback();
              };
              unlockHandler = unlock;
              window.addEventListener("pointerdown", unlock, { once: true, passive: true });
              window.addEventListener("touchstart", unlock, { once: true, passive: true });
            });
        }
      } else {
        background.dataset.playback = "playing";
      }

      // 3. Pause outgoing video only AFTER crossfade completes to conserve decoder & GPU memory bandwidth
      transitionTimer = window.setTimeout(() => {
        if (targetVideo.classList.contains("is-visible")) {
          outgoingVideo?.pause();
        }
        transitionTimer = undefined;
      }, WALLPAPER_FADE_MS + 40);
    };

    const onVisibilityChange = () => syncPlayback();
    const onReducedMotionChange = () => syncPlayback();
    const launchObserver = new MutationObserver(() => {
      const currentDark = isCurrentDark();
      const currentLaunchPending = document.documentElement.classList.contains("launch-pending");
      if (currentDark !== lastDark || currentLaunchPending !== lastLaunchPending) {
        lastDark = currentDark;
        lastLaunchPending = currentLaunchPending;
        syncPlayback();
      }
    });

    launchObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", syncPlayback);
    window.addEventListener("pagehide", onVisibilityChange);
    reducedMotion.addEventListener("change", onReducedMotionChange);

    void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
      appActive = isActive;
      syncPlayback();
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeAppListener = () => void handle.remove();
        }
      })
      .catch(() => {
        // The listener is unavailable in a regular browser; page visibility still applies.
      });

    const enableVideoNetwork = () => {
      if (disposed || videoReadyForNetwork) return;
      videoReadyForNetwork = true;
      syncPlayback();
    };

    const requestIdle = (window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }).requestIdleCallback;

    if (typeof requestIdle === "function") {
      idleHandle = requestIdle(enableVideoNetwork, { timeout: 1200 });
    } else {
      fallbackTimer = window.setTimeout(enableVideoNetwork, 600);
    }

    return () => {
      disposed = true;
      if (idleHandle !== undefined) {
        const cancelIdle = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        cancelIdle?.(idleHandle);
      }
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
      }
      clearTransitionTimer();
      if (unlockHandler) {
        window.removeEventListener("pointerdown", unlockHandler);
        window.removeEventListener("touchstart", unlockHandler);
        unlockHandler = undefined;
      }
      firstVideo.pause();
      standbyVideo?.pause();
      launchObserver.disconnect();
      standbyVideo?.remove();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", syncPlayback);
      window.removeEventListener("pagehide", onVisibilityChange);
      reducedMotion.removeEventListener("change", onReducedMotionChange);
      removeAppListener?.();
    };
  }, []);

  return null;
});

AmbientWallpaper.displayName = "AmbientWallpaper";

export default AmbientWallpaper;
