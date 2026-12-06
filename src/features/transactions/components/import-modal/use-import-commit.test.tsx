import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useImportCommit } from './use-import-commit';
import type { ImportCommand } from './use-import-commit';
import { ActionTimeoutError } from '@/lib/utils/with-deadline';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  run: vi.fn(),
  verifyRegistered: vi.fn(),
  verifyByPayload: vi.fn(),
  replay: vi.fn(),
  write: vi.fn(),
}));

vi.mock('@/features/transactions/actions/import-actions', () => ({
  commitImportAction: mocks.write,
}));
vi.mock('@/lib/utils/pending-financial-operations', () => ({
  findPendingFinancialSlot: mocks.find,
  runPendingFinancialOperation: mocks.run,
  verifyRegisteredFinancialOperation: mocks.verifyRegistered,
  verifyPendingFinancialOperation: mocks.verifyByPayload,
  replayPendingFinancialOperation: mocks.replay,
  PendingFinancialSlotOccupiedError: class extends Error {
    constructor(readonly operation: { id: string; key: string; kind: string }) {
      super();
    }
  },
}));

const scope = 'group:member';
const command: ImportCommand = { group_id: 'group', rows: [] };
const receipt = { data: { inserted: 2, skipped: 1 }, error: null };
const pending = { id: 'existing-id', key: 'scope:digest', kind: 'commitImportAction' };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.find.mockResolvedValue(undefined);
});

describe('file import write recovery', () => {
  it('sends and settles one explicit import', async () => {
    mocks.write.mockResolvedValue(receipt);
    mocks.run.mockImplementation(async (_scope, _type, _args, execute, acquire) => {
      acquire('new-id');
      return execute('new-id');
    });
    const { result } = renderHook(() => useImportCommit(scope, true));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.run(command);
    });
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(command, 'new-id');
    expect(result.current.status).toBe('confirmed');
    expect(result.current.result).toEqual(receipt.data);
  });

  it('does not replace a confirmed import with an error when list refresh throws', async () => {
    mocks.run.mockResolvedValue(receipt);
    const refresh = vi.fn(() => {
      throw new Error('read failed');
    });
    const { result } = renderHook(() => useImportCommit(scope, true, refresh));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.run(command);
    });
    expect(refresh).toHaveBeenCalledOnce();
    expect(result.current.status).toBe('confirmed');
    expect(result.current.result).toEqual(receipt.data);
  });

  it('fails closed until the pending registry can be read, then allows a new import', async () => {
    mocks.find.mockRejectedValueOnce(new Error('storage blocked'));
    const { result } = renderHook(() => useImportCommit(scope, true));
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    await act(async () => {
      await result.current.run(command);
    });
    expect(mocks.run).not.toHaveBeenCalled();
    act(() => result.current.retryRegistry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('distinguishes a server rejection from an unknown outcome', async () => {
    mocks.run.mockResolvedValue({ data: null, error: 'invalid' });
    const { result } = renderHook(() => useImportCommit(scope, true));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.run(command);
    });
    expect(result.current.status).toBe('rejected');
    expect(result.current.canReplay).toBe(false);
  });

  it('recovers the exact payload and ID after a timeout, without acquiring a new ID', async () => {
    mocks.run.mockImplementation(async (_scope, _type, _args, _execute, acquire) => {
      acquire('same-id');
      throw new ActionTimeoutError();
    });
    mocks.verifyByPayload.mockResolvedValue({ status: 'unconfirmed' });
    mocks.replay.mockResolvedValue(receipt);
    const { result } = renderHook(() => useImportCommit(scope, true));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.run(command);
    });
    expect(result.current.status).toBe('uncertain');
    const changed = { ...command, group_id: 'changed' };
    await act(async () => {
      await result.current.run(changed);
    });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.verify();
    });
    expect(mocks.verifyByPayload).toHaveBeenCalledExactlyOnceWith(
      scope,
      'commitImportAction',
      [command],
      'same-id'
    );
    await act(async () => {
      await result.current.run();
    });
    expect(mocks.replay).toHaveBeenCalledExactlyOnceWith(
      scope,
      'commitImportAction',
      [command],
      'same-id',
      expect.any(Function)
    );
    expect(result.current.status).toBe('confirmed');
  });

  it('recovers a receipt after reopening without the original file and without a write', async () => {
    mocks.find.mockResolvedValueOnce(pending);
    mocks.verifyRegistered.mockResolvedValue({ status: 'committed', result: receipt });
    const { result } = renderHook(() => useImportCommit(scope, true));
    await waitFor(() => expect(result.current.status).toBe('uncertain'));
    expect(result.current.canReplay).toBe(false);
    await act(async () => {
      await result.current.run(command);
    });
    await act(async () => {
      await result.current.verify();
    });
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.verifyRegistered).toHaveBeenCalledExactlyOnceWith(pending);
    expect(result.current.result).toEqual(receipt.data);
  });
});
