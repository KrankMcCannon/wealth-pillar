import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '@/lib/types';
import { getCategoryManagementAction } from '../actions/category-actions';
import { useCategoryUsage } from './use-category-usage';

vi.mock('../actions/category-actions', () => ({ getCategoryManagementAction: vi.fn() }));

const owner = { id: 'my-category', key: 'food', groupId: 'my-group' };
const category = { id: owner.id, key: owner.key, group_id: owner.groupId } as Category;

describe('category usage check', () => {
  beforeEach(() => vi.resetAllMocks());

  it('only treats a confirmed in-group category without references as removable', async () => {
    vi.mocked(getCategoryManagementAction).mockResolvedValue({
      data: { categories: [category], usedCategoryKeys: [] },
      error: null,
    });
    const { result } = renderHook(() => useCategoryUsage(owner));
    await waitFor(() => expect(result.current.status).toBe('unused'));
  });

  it('blocks deletion for a confirmed category in use', async () => {
    vi.mocked(getCategoryManagementAction).mockResolvedValue({
      data: { categories: [category], usedCategoryKeys: [owner.key] },
      error: null,
    });
    const { result } = renderHook(() => useCategoryUsage(owner));
    await waitFor(() => expect(result.current.status).toBe('used'));
  });

  it('keeps deletion unavailable after a read failure or wrong group and supports retry', async () => {
    vi.mocked(getCategoryManagementAction)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        data: { categories: [{ ...category, group_id: 'another-group' }], usedCategoryKeys: [] },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { categories: [category], usedCategoryKeys: [] },
        error: null,
      });
    const { result } = renderHook(() => useCategoryUsage(owner));
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    expect(result.current.status).toBe('checking');
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('unused'));
  });

  it('does not use a stale response for a different category', async () => {
    const first = Promise.withResolvers<Awaited<ReturnType<typeof getCategoryManagementAction>>>();
    const next = { ...owner, id: 'transport', key: 'transport' };
    vi.mocked(getCategoryManagementAction)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({
        data: {
          categories: [{ ...category, id: next.id, key: next.key }],
          usedCategoryKeys: [next.key],
        },
        error: null,
      });
    const { result, rerender } = renderHook(useCategoryUsage, { initialProps: owner });
    rerender(next);
    await waitFor(() => expect(result.current.status).toBe('used'));
    await act(async () =>
      first.resolve({ data: { categories: [category], usedCategoryKeys: [] }, error: null })
    );
    expect(result.current.status).toBe('used');
  });
});
