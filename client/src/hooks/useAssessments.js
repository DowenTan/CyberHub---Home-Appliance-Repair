import { useState, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getDiagnosticsQueue,
  getDiagnosticDetail,
  reviewDiagnostic,
  repriceDiagnostic,
  rerunDiagnostic,
  convertDiagnosticToQuote,
  submitDiagnosticFeedback,
} from '../lib/api.js';

export function useAssessments(initialFilters = {}) {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState({
    status: 'all',
    category: 'all',
    minConfidence: 0,
    maxConfidence: 1,
    urgency: 'all',
    search: '',
    cursor: null,
    limit: 25,
    ...initialFilters,
  });

  const [selectedId, setSelectedId] = useState(null);
  const [toast, setToast] = useState(null); // { message, type: 'success' | 'error' }

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((cur) => (cur?.message === message ? null : cur));
    }, 4000);
  }, []);

  // 1. Queue Query with 15s polling (paused when backgrounded)
  const queueQuery = useQuery({
    queryKey: ['diagnosticsQueue', filters],
    queryFn: () => getDiagnosticsQueue(filters),
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
    staleTime: 5000,
  });

  // Automatically select the first item if none is selected
  const items = queueQuery.data?.items || [];
  const effectiveSelectedId = selectedId || (items.length > 0 ? items[0].id : null);

  // 2. Detail Query for selected item
  const detailQuery = useQuery({
    queryKey: ['diagnosticDetail', effectiveSelectedId],
    queryFn: () => getDiagnosticDetail(effectiveSelectedId),
    enabled: Boolean(effectiveSelectedId),
    staleTime: 10000,
  });

  // 3. Review Mutation (Optimistic Update)
  const reviewMutation = useMutation({
    mutationFn: ({ id, review_status, review_notes, changes }) =>
      reviewDiagnostic(id, { review_status, review_notes, changes }),
    onMutate: async ({ id, review_status, review_notes }) => {
      await queryClient.cancelQueries({ queryKey: ['diagnosticDetail', id] });
      await queryClient.cancelQueries({ queryKey: ['diagnosticsQueue'] });

      const prevDetail = queryClient.getQueryData(['diagnosticDetail', id]);
      const prevQueue = queryClient.getQueryData(['diagnosticsQueue', filters]);

      if (prevDetail) {
        queryClient.setQueryData(['diagnosticDetail', id], {
          ...prevDetail,
          review_status,
          review_notes: review_notes || prevDetail.review_notes,
          reviewed_at: new Date().toISOString(),
        });
      }

      if (prevQueue) {
        queryClient.setQueryData(['diagnosticsQueue', filters], {
          ...prevQueue,
          items: prevQueue.items.map((it) =>
            it.id === id ? { ...it, review_status } : it
          ),
        });
      }

      return { prevDetail, prevQueue };
    },
    onError: (err, { id }, context) => {
      if (context?.prevDetail) {
        queryClient.setQueryData(['diagnosticDetail', id], context.prevDetail);
      }
      if (context?.prevQueue) {
        queryClient.setQueryData(['diagnosticsQueue', filters], context.prevQueue);
      }
      showToast(err.message || 'Review action failed to apply.', 'error');
    },
    onSuccess: (data, { review_status }) => {
      queryClient.invalidateQueries({ queryKey: ['diagnosticsQueue'] });
      queryClient.invalidateQueries({ queryKey: ['diagnosticDetail', effectiveSelectedId] });
      showToast(`Assessment marked as ${review_status}.`, 'success');
    },
  });

  // 4. Live Reprice Mutation
  const repriceMutation = useMutation({
    mutationFn: ({ id, causes, parts, labor_hours }) =>
      repriceDiagnostic(id, { causes, parts, labor_hours }),
  });

  // 5. Rerun Mutation
  const rerunMutation = useMutation({
    mutationFn: ({ id, reason }) => rerunDiagnostic(id, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['diagnosticsQueue'] });
      queryClient.invalidateQueries({ queryKey: ['diagnosticDetail', effectiveSelectedId] });
      showToast('Assessment re-queued for processing.', 'success');
    },
    onError: (err) => {
      showToast(err.message || 'Failed to re-run assessment.', 'error');
    },
  });

  // 6. Convert to Quote Mutation
  const quoteMutation = useMutation({
    mutationFn: (id) => convertDiagnosticToQuote(id),
    onSuccess: (data) => {
      showToast(`Draft quote created: ${data.invoice_number || 'INV-DRAFT'}`, 'success');
      queryClient.invalidateQueries({ queryKey: ['diagnosticDetail', effectiveSelectedId] });
    },
    onError: (err) => {
      showToast(err.message || 'Failed to generate quote.', 'error');
    },
  });

  // 7. Feedback Mutation
  const feedbackMutation = useMutation({
    mutationFn: ({ id, feedback }) => submitDiagnosticFeedback(id, feedback),
    onSuccess: () => {
      showToast('Evaluation feedback recorded. Thank you!', 'success');
    },
    onError: (err) => {
      showToast(err.message || 'Failed to submit feedback.', 'error');
    },
  });

  const updateFilters = useCallback((newFilters) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
  }, []);

  return {
    filters,
    updateFilters,
    selectedId: effectiveSelectedId,
    setSelectedId,
    // Queue state
    queueItems: items,
    nextCursor: queueQuery.data?.next_cursor,
    isQueueLoading: queueQuery.isLoading,
    isQueueError: queueQuery.isError,
    queueError: queueQuery.error,
    refetchQueue: queueQuery.refetch,
    // Detail state
    selectedDetail: detailQuery.data,
    isDetailLoading: detailQuery.isLoading,
    isDetailError: detailQuery.isError,
    detailError: detailQuery.error,
    refetchDetail: detailQuery.refetch,
    // Actions & mutations
    reviewMutation,
    repriceMutation,
    rerunMutation,
    quoteMutation,
    feedbackMutation,
    // Toasts
    toast,
    showToast,
    clearToast: () => setToast(null),
  };
}
