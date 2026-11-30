import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabaseClient.js';
import { useAuthStore } from '../store/useAuthStore.js';

/**
 * RLS-Aware Realtime Subscription Hook (C12)
 *
 * Subscribes to database changes on public tables using the authenticated user's JWT.
 * Never uses the service role key on the client.
 * Handles reconnection with exponential backoff.
 *
 * @param {string} table - Table to subscribe to (e.g. 'repair_requests', 'ai_assessments')
 * @param {Function} onPayload - Callback invoked on INSERT, UPDATE, or DELETE events
 * @param {string} [event='*'] - Event filter ('*', 'INSERT', 'UPDATE', 'DELETE')
 */
export function useRealtimeSubscription(table, onPayload, event = '*') {
  const session = useAuthStore((state) => state.session);
  const onPayloadRef = useRef(onPayload);
  const reconnectAttemptsRef = useRef(0);
  const channelRef = useRef(null);

  useEffect(() => {
    onPayloadRef.current = onPayload;
  }, [onPayload]);

  useEffect(() => {
    // Only subscribe when authenticated user session exists (RLS-aware)
    if (!session || !supabase) return;

    let isMounted = true;
    const channelName = `realtime:${table}:${event}`;

    const setupSubscription = () => {
      try {
        const channel = supabase
          .channel(channelName)
          .on(
            'postgres_changes',
            {
              event,
              schema: 'public',
              table,
            },
            (payload) => {
              if (isMounted && typeof onPayloadRef.current === 'function') {
                onPayloadRef.current(payload);
              }
            }
          )
          .subscribe((status, err) => {
            if (status === 'SUBSCRIBED') {
              reconnectAttemptsRef.current = 0;
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              if (isMounted) {
                const backoff = Math.min(1000 * 2 ** reconnectAttemptsRef.current, 15000);
                reconnectAttemptsRef.current += 1;
                setTimeout(() => {
                  if (isMounted) setupSubscription();
                }, backoff);
              }
            }
          });

        channelRef.current = channel;
      } catch (err) {
        console.warn(`[Realtime] Subscription error on ${table}:`, err);
      }
    };

    setupSubscription();

    return () => {
      isMounted = false;
      if (channelRef.current && supabase) {
        supabase.removeChannel(channelRef.current).catch(() => {});
      }
    };
  }, [table, event, session]);
}
