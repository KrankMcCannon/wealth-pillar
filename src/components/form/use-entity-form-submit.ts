'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { withDeadline, ActionTimeoutError, isTechnicalError } from '@/lib/utils/with-deadline';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { toast } from '@/hooks/use-toast';
import { useCurrentUser } from '@/providers/user-provider';
import {
  runPendingFinancialOperation,
  verifyPendingFinancialOperation,
} from '@/lib/utils/pending-financial-operations';

// Retain in-flight ownership across closing/reopening a modal in this tab.
const pendingSubmissions = new Set<string>();

export type EntityFormActionResult<R> = {
  data: R | null;
  error: string | null;
  errorCode?: string;
};

export interface EntityFormSubmitToastMessages {
  success: { title: string; description: string };
  error: { title: string; description?: string };
}

export type EntityFormRecoveryState = 'none' | 'verify' | 'retry' | 'identity_missing';
type PendingCommand = { scope: string; kind: string; payload: unknown; verified: boolean };

export type EntityFormSubmitHandler<T extends FieldValues> = ((
  values: T,
  form: UseFormReturn<T>,
  signal?: AbortSignal
) => Promise<void>) & {
  recoveryState?: EntityFormRecoveryState;
  verifyPending?: (form: UseFormReturn<T>) => Promise<void>;
  retryPending?: (form: UseFormReturn<T>) => Promise<void>;
};

export interface UseEntityFormSubmitOptions<T extends FieldValues, Payload, Result, Handle = void> {
  isEditMode: boolean;
  submissionKey?: string;
  editId?: string | null | undefined;
  onClose: () => void;
  buildPayload: (values: T) => Payload;
  createAction: (payload: Payload, operationId?: string) => Promise<EntityFormActionResult<Result>>;
  updateAction: (
    id: string,
    payload: Payload,
    operationId?: string
  ) => Promise<EntityFormActionResult<Result>>;
  operationKinds?: { create: string; update: string };
  applyCreateOptimistic?: (payload: Payload) => Handle;
  commitCreate?: (handle: Handle, result: Result) => void;
  rollbackCreate?: (handle: Handle, error: string) => void;
  applyUpdateOptimistic?: (id: string, payload: Payload) => Handle;
  commitUpdate?: (handle: Handle, result: Result) => void;
  rollbackUpdate?: (handle: Handle, error: string) => void;
  getSuccessToast: (isEditMode: boolean) => EntityFormSubmitToastMessages['success'];
  errorToast: EntityFormSubmitToastMessages['error'];
  formatErrorDescription?: (error: string, isEditMode: boolean) => string | undefined;
  refreshAfterSuccess?: () => void;
  refreshAfterUncertain?: () => void;
  unknownErrorMessage: string;
  /** When true, modal closes before the server action runs. */
  closeBeforeSubmit?: boolean;
}

export function useEntityFormSubmit<T extends FieldValues, Payload, Result, Handle = void>({
  isEditMode,
  submissionKey,
  editId,
  onClose,
  buildPayload,
  createAction,
  updateAction,
  operationKinds,
  applyCreateOptimistic,
  commitCreate,
  rollbackCreate,
  applyUpdateOptimistic,
  commitUpdate,
  rollbackUpdate,
  getSuccessToast,
  errorToast,
  formatErrorDescription,
  refreshAfterSuccess,
  refreshAfterUncertain,
  unknownErrorMessage,
  closeBeforeSubmit = false,
}: UseEntityFormSubmitOptions<T, Payload, Result, Handle>) {
  const tStatus = useTranslations('FormStatus');
  const actor = useCurrentUser();
  const durableScope = actor?.group_id && operationKinds ? `${actor.group_id}:${actor.id}` : null;
  const scope = submissionKey ? `${submissionKey}:${isEditMode ? editId : 'create'}` : null;
  const currentScope = useRef(scope);
  const mounted = useRef(true);
  useEffect(() => {
    currentScope.current = scope;
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, [scope]);
  const localPending = useRef(false);
  const [recoveryState, setRecoveryState] = useState<EntityFormRecoveryState>('none');
  const pendingCommand = useRef<PendingCommand | null>(null);
  const submitRef = useRef<
    ((values: T, form: UseFormReturn<T>, allowRetry?: boolean) => Promise<void>) | null
  >(null);
  const submit = useCallback(
    async (values: T, form: UseFormReturn<T>, allowRetry = false) => {
      if (recoveryState === 'verify' || (recoveryState === 'retry' && !allowRetry)) {
        form.setError('root', { message: tStatus('pending') });
        return;
      }
      if (localPending.current || (scope && pendingSubmissions.has(scope))) {
        form.setError('root', { message: tStatus('pending') });
        return;
      }
      if (allowRetry) {
        setRecoveryState('none');
        form.clearErrors('root');
      }
      if (recoveryState === 'identity_missing') {
        setRecoveryState('none');
        pendingCommand.current = null;
        form.clearErrors('root');
      }
      let handle: Handle | undefined;
      let timedOut = false;
      const canUpdateForm = () => mounted.current && currentScope.current === scope;
      const rollback = (message: string) => {
        if (handle === undefined) return;
        if (isEditMode && editId) rollbackUpdate?.(handle, message);
        else rollbackCreate?.(handle, message);
      };
      const fail = (error: unknown) => {
        const raw = error instanceof Error ? error.message : unknownErrorMessage;
        const message = isTechnicalError(raw) ? tStatus('error') : raw;
        rollback(message);
        if (!closeBeforeSubmit && canUpdateForm()) form.setError('root', { message });
        toast({ title: errorToast.title, description: message, variant: 'destructive' });
      };
      let attemptCommand: PendingCommand | null = null;
      try {
        const payload = buildPayload(values);
        const operationKind = isEditMode ? operationKinds?.update : operationKinds?.create;
        if (durableScope && operationKind) {
          attemptCommand = {
            scope: durableScope,
            kind: operationKind,
            payload: { editId, payload },
            verified: false,
          };
          pendingCommand.current = attemptCommand;
        }
        localPending.current = true;
        if (scope) pendingSubmissions.add(scope);
        if (!durableScope) {
          handle =
            isEditMode && editId
              ? applyUpdateOptimistic?.(editId, payload)
              : applyCreateOptimistic?.(payload);
        }
        if (closeBeforeSubmit) onClose();

        // Observe the actual action until it settles, even after the UI deadline.
        const request = (async () => {
          try {
            const send = (operationId?: string) =>
              isEditMode && editId
                ? operationId
                  ? updateAction(editId, payload, operationId)
                  : updateAction(editId, payload)
                : operationId
                  ? createAction(payload, operationId)
                  : createAction(payload);
            const result =
              durableScope && operationKinds
                ? await runPendingFinancialOperation(
                    durableScope,
                    isEditMode ? operationKinds.update : operationKinds.create,
                    { editId, payload },
                    send,
                    (_operationId, reused) => {
                      if (reused) {
                        toast({
                          title: tStatus('recoveringTitle'),
                          description: tStatus('recovering'),
                        });
                        return;
                      }
                      handle =
                        isEditMode && editId
                          ? applyUpdateOptimistic?.(editId, payload)
                          : applyCreateOptimistic?.(payload);
                    }
                  )
                : await send();
            if (attemptCommand?.verified) return;
            if (result.error) {
              if (result.errorCode === 'OUTCOME_UNKNOWN') {
                timedOut = true;
                setRecoveryState('verify');
                if (!closeBeforeSubmit && canUpdateForm())
                  form.setError('root', { message: tStatus('pending') });
                toast({
                  title: errorToast.title,
                  description: tStatus('pending'),
                  variant: 'destructive',
                });
                return;
              }
              const message = isTechnicalError(result.error) ? tStatus('error') : result.error;
              setRecoveryState('none');
              pendingCommand.current = null;
              rollback(message);
              if (!closeBeforeSubmit && canUpdateForm()) form.setError('root', { message });
              toast({
                title: errorToast.title,
                description:
                  formatErrorDescription?.(message, isEditMode) ??
                  errorToast.description ??
                  message,
                variant: 'destructive',
              });
              return;
            }
            if (result.data && handle !== undefined) {
              if (isEditMode && editId) commitUpdate?.(handle, result.data);
              else commitCreate?.(handle, result.data);
            }
            if (!closeBeforeSubmit && canUpdateForm()) onClose();
            setRecoveryState('none');
            pendingCommand.current = null;
            toast({ ...getSuccessToast(isEditMode), variant: 'success' });
            if (!timedOut || ('reusedOperation' in result && result.reusedOperation))
              refreshAfterSuccess?.();
          } catch (error) {
            if (durableScope) {
              timedOut = true;
              setRecoveryState('verify');
              if (!closeBeforeSubmit && canUpdateForm())
                form.setError('root', { message: tStatus('pending') });
              toast({
                title: errorToast.title,
                description: tStatus('pending'),
                variant: 'destructive',
              });
            } else fail(error);
          } finally {
            localPending.current = false;
            if (scope) pendingSubmissions.delete(scope);
            // Refresh after a late failure too, to reconcile authoritative data.
            if (timedOut) (refreshAfterUncertain ?? refreshAfterSuccess)?.();
          }
        })();
        await withDeadline(request);
      } catch (error) {
        if (error instanceof ActionTimeoutError) {
          timedOut = true;
          setRecoveryState('verify');
          const message = tStatus('pending');
          // No rollback: a timeout does not establish that the write failed.
          if (!closeBeforeSubmit && canUpdateForm()) form.setError('root', { message });
          toast({ title: errorToast.title, description: message, variant: 'destructive' });
          (refreshAfterUncertain ?? refreshAfterSuccess)?.();
        } else {
          localPending.current = false;
          if (scope) pendingSubmissions.delete(scope);
          setRecoveryState('none');
          pendingCommand.current = null;
          fail(error);
        }
      }
    },
    [
      isEditMode,
      recoveryState,
      scope,
      editId,
      onClose,
      buildPayload,
      createAction,
      updateAction,
      operationKinds,
      durableScope,
      applyCreateOptimistic,
      commitCreate,
      rollbackCreate,
      applyUpdateOptimistic,
      commitUpdate,
      rollbackUpdate,
      getSuccessToast,
      errorToast,
      formatErrorDescription,
      refreshAfterSuccess,
      refreshAfterUncertain,
      unknownErrorMessage,
      closeBeforeSubmit,
      tStatus,
    ]
  );

  useEffect(() => {
    submitRef.current = submit;
  }, [submit]);
  const verifyPending = useCallback(
    async (form: UseFormReturn<T>) => {
      const pending = pendingCommand.current;
      if (!pending) {
        setRecoveryState('identity_missing');
        form.setError('root', { message: tStatus('checkStateBeforeRetry') });
        (refreshAfterUncertain ?? refreshAfterSuccess)?.();
        return;
      }

      const verified = await verifyPendingFinancialOperation<Result>(
        pending.scope,
        pending.kind,
        pending.payload
      );
      // The original request may settle while the receipt read is in flight.
      // Let that response own reconciliation if it already cleared this attempt.
      if (pendingCommand.current !== pending) return;
      if (verified.status === 'not_registered') {
        setRecoveryState('identity_missing');
        form.setError('root', { message: tStatus('checkStateBeforeRetry') });
        (refreshAfterUncertain ?? refreshAfterSuccess)?.();
        return;
      }
      if (verified.status === 'verification_failed') {
        setRecoveryState('verify');
        form.setError('root', { message: tStatus('pending') });
        return;
      }
      if (verified.status === 'unconfirmed') {
        setRecoveryState('retry');
        form.setError('root', { message: tStatus('pending') });
        return;
      }

      pending.verified = true;
      pendingCommand.current = null;
      setRecoveryState('none');
      if (verified.result.error) {
        const message = isTechnicalError(verified.result.error)
          ? tStatus('error')
          : verified.result.error;
        form.setError('root', { message });
        toast({
          title: errorToast.title,
          description:
            formatErrorDescription?.(message, isEditMode) ?? errorToast.description ?? message,
          variant: 'destructive',
        });
        return;
      }
      refreshAfterSuccess?.();
      onClose();
      toast({ ...getSuccessToast(isEditMode), variant: 'success' });
    },
    [
      errorToast,
      formatErrorDescription,
      getSuccessToast,
      isEditMode,
      onClose,
      refreshAfterSuccess,
      refreshAfterUncertain,
      tStatus,
    ]
  );
  const retryPending = useCallback(async (form: UseFormReturn<T>) => {
    await submitRef.current?.(form.getValues(), form, true);
  }, []);
  const submitPublic = useCallback(
    async (values: T, form: UseFormReturn<T>) => submit(values, form),
    [submit]
  );
  return useMemo(() => {
    // Attach state metadata to the callback; Object.assign does not invoke it.
    // eslint-disable-next-line react-hooks/refs
    return Object.assign(submitPublic, {
      recoveryState,
      verifyPending,
      retryPending,
    });
  }, [recoveryState, retryPending, submitPublic, verifyPending]);
}
