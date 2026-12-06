'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { commitImportAction } from '@/features/transactions/actions/import-actions';
import type { BulkImportResult } from '@/lib/import';
import {
  findPendingFinancialSlot,
  PendingFinancialSlotOccupiedError,
  replayPendingFinancialOperation,
  runPendingFinancialOperation,
  verifyPendingFinancialOperation,
  verifyRegisteredFinancialOperation,
  type PendingFinancialSlot,
} from '@/lib/utils/pending-financial-operations';
import { ActionTimeoutError, withDeadline } from '@/lib/utils/with-deadline';

export type ImportCommand = Parameters<typeof commitImportAction>[0];
const kind = 'commitImportAction';
const slot = 'file-import-commit';

type Status = 'checking' | 'unavailable' | 'ready' | 'uncertain' | 'rejected' | 'confirmed';

/** The registry persists only intent identity/hash metadata. The preview and proof stay in memory. */
export function useImportCommit(scope: string, open: boolean, onConfirmed?: () => void) {
  const [status, setStatus] = useState<Status>('checking');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<BulkImportResult | null>(null);
  const [isWorking, setWorking] = useState(false);
  const [canReplay, setCanReplay] = useState(false);
  const inFlight = useRef(false);
  const acquired = useRef<{ id: string; input: ImportCommand } | null>(null);
  const pending = useRef<PendingFinancialSlot | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    withDeadline(findPendingFinancialSlot(scope, slot)).then(
      (existing) => {
        if (!active) return;
        pending.current = existing ?? null;
        setStatus(existing || acquired.current ? 'uncertain' : 'ready');
      },
      () => {
        if (active) setStatus(acquired.current ? 'uncertain' : 'unavailable');
      }
    );
    return () => {
      active = false;
    };
  }, [scope, open, attempt]);

  const settle = useCallback(
    (data: BulkImportResult | null) => {
      acquired.current = null;
      pending.current = null;
      setCanReplay(false);
      setResult(data);
      setStatus(data ? 'confirmed' : 'rejected');
      if (data) {
        try {
          onConfirmed?.();
        } catch {
          // A failed refresh cannot supersede the authoritative import receipt.
        }
      }
    },
    [onConfirmed]
  );

  const run = useCallback(
    async (input?: ImportCommand) => {
      if (inFlight.current) return;
      const recovery = acquired.current;
      if (!input && !recovery) return;
      if (input && (pending.current || recovery || !['ready', 'rejected'].includes(status))) return;
      inFlight.current = true;
      setWorking(true);
      try {
        const confirmed = recovery?.input ?? structuredClone(input!);
        const execute = (id: string) => commitImportAction(confirmed, id);
        const response = await withDeadline(
          recovery
            ? replayPendingFinancialOperation(scope, kind, [confirmed], recovery.id, execute)
            : runPendingFinancialOperation(
                scope,
                kind,
                [confirmed],
                execute,
                (id) => {
                  acquired.current = { id, input: confirmed };
                  setCanReplay(true);
                },
                slot
              )
        );
        if (response.errorCode === 'OUTCOME_UNKNOWN') setStatus('uncertain');
        else settle(response.data);
      } catch (error) {
        if (error instanceof PendingFinancialSlotOccupiedError) {
          pending.current = error.operation;
          setStatus('uncertain');
        } else if (error instanceof ActionTimeoutError || acquired.current) {
          // A timeout does not cancel acquisition or the server command.
          setStatus('uncertain');
        } else {
          // A registry rejection before acquisition cannot have started the server command.
          setStatus('unavailable');
        }
      } finally {
        inFlight.current = false;
        setWorking(false);
      }
    },
    [scope, settle, status]
  );

  const verify = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(true);
    try {
      const recovery = acquired.current;
      const previous = recovery
        ? null
        : (pending.current ?? (await withDeadline(findPendingFinancialSlot(scope, slot))));
      const verified = recovery
        ? await withDeadline(
            verifyPendingFinancialOperation<BulkImportResult>(
              scope,
              kind,
              [recovery.input],
              recovery.id
            )
          )
        : previous
          ? await withDeadline(verifyRegisteredFinancialOperation<BulkImportResult>(previous))
          : null;
      if (verified?.status === 'committed') settle(verified.result.data);
      else {
        pending.current = previous ?? null;
        setStatus('uncertain');
      }
    } catch {
      setStatus('uncertain');
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  }, [scope, settle]);

  const reset = useCallback(() => {
    acquired.current = null;
    pending.current = null;
    setCanReplay(false);
    setResult(null);
    setStatus('checking');
    setAttempt((value) => value + 1);
  }, []);

  return {
    status,
    result,
    isWorking,
    canReplay,
    run,
    verify,
    reset,
    retryRegistry: () => {
      setStatus('checking');
      setAttempt((value) => value + 1);
    },
  };
}
