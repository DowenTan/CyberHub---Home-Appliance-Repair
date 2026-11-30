import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../store/useAuthStore.js';

export const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_WARNING_MS = 13 * 60 * 1000; // 13 minutes (warn 2 min before logout)

export function useIdleTimeout({
  timeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
  warningMs = DEFAULT_WARNING_MS,
  onTimeout = null,
} = {}) {
  const { session, signOut } = useAuthStore();
  const [isWarningOpen, setIsWarningOpen] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(Math.round((timeoutMs - warningMs) / 1000));

  const isWarningOpenRef = useRef(false);
  const warningTimerRef = useRef(null);
  const logoutTimerRef = useRef(null);
  const countdownIntervalRef = useRef(null);
  const lastActivityRef = useRef(0);
  const onTimeoutRef = useRef(onTimeout);
  const signOutRef = useRef(signOut);

  useEffect(() => {
    onTimeoutRef.current = onTimeout;
    signOutRef.current = signOut;
    if (!lastActivityRef.current) {
      lastActivityRef.current = Date.now();
    }
  });

  const setWarningState = useCallback((val) => {
    isWarningOpenRef.current = val;
    setIsWarningOpen(val);
  }, []);

  const clearTimers = useCallback(() => {
    if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
    if (logoutTimerRef.current) clearTimeout(logoutTimerRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    warningTimerRef.current = null;
    logoutTimerRef.current = null;
    countdownIntervalRef.current = null;
  }, []);

  const handleLogout = useCallback(() => {
    clearTimers();
    setWarningState(false);
    if (typeof onTimeoutRef.current === 'function') {
      onTimeoutRef.current();
    } else if (typeof signOutRef.current === 'function') {
      signOutRef.current('idle_timeout');
    }
  }, [clearTimers, setWarningState]);

  const startTimers = useCallback(() => {
    clearTimers();
    if (!session) return;

    lastActivityRef.current = Date.now();
    setWarningState(false);

    // Schedule Warning (e.g. at 13 minutes)
    warningTimerRef.current = setTimeout(() => {
      setWarningState(true);
      const totalWarnSeconds = Math.max(1, Math.round((timeoutMs - warningMs) / 1000));
      setSecondsRemaining(totalWarnSeconds);

      countdownIntervalRef.current = setInterval(() => {
        setSecondsRemaining((prev) => {
          if (prev <= 1) {
            clearInterval(countdownIntervalRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }, warningMs);

    // Schedule Hard Logout (e.g. at 15 minutes)
    logoutTimerRef.current = setTimeout(() => {
      handleLogout();
    }, timeoutMs);
  }, [clearTimers, handleLogout, session, setWarningState, timeoutMs, warningMs]);

  const staySignedIn = useCallback(() => {
    setWarningState(false);
    startTimers();
  }, [setWarningState, startTimers]);

  useEffect(() => {
    if (!session) {
      clearTimers();
      setWarningState(false);
      return;
    }

    startTimers();

    const activityEvents = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];
    const handleActivity = () => {
      if (!isWarningOpenRef.current) {
        const now = Date.now();
        if (now - lastActivityRef.current > 2000) {
          startTimers();
        }
      }
    };

    activityEvents.forEach((evt) => {
      window.addEventListener(evt, handleActivity, { passive: true });
    });

    return () => {
      clearTimers();
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, handleActivity);
      });
    };
  }, [clearTimers, session, setWarningState, startTimers]);

  return {
    isWarningOpen,
    secondsRemaining,
    staySignedIn,
    signOutNow: handleLogout,
  };
}
