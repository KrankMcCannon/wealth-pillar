'use client';

import { useEffect, useState } from 'react';
import { withDeadline } from '@/lib/utils/with-deadline';
import { getCategoryManagementAction } from '../actions/category-actions';

export function useCategoryUsage(category: { id: string; key: string; groupId: string } | null) {
  const { id, key, groupId } = category ?? {};
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    id: string;
    key: string;
    groupId: string;
    attempt: number;
    status: 'used' | 'unused' | 'error';
  } | null>(null);

  useEffect(() => {
    if (!id || !key || !groupId) return;
    let active = true;
    const owner = { id, key, groupId, attempt };
    withDeadline(getCategoryManagementAction())
      .then(({ data }) => {
        if (!active) return;
        const verified = data?.categories.some(
          (entry) => entry.id === id && entry.key === key && entry.group_id === groupId
        );
        setResult({
          ...owner,
          status: !verified ? 'error' : data?.usedCategoryKeys.includes(key) ? 'used' : 'unused',
        });
      })
      .catch(() => {
        if (active) setResult({ ...owner, status: 'error' });
      });
    return () => {
      active = false;
    };
  }, [id, key, groupId, attempt]);

  const status =
    result &&
    result.id === id &&
    result.key === key &&
    result.groupId === groupId &&
    result.attempt === attempt
      ? result.status
      : 'checking';
  return { status, retry: () => setAttempt((value) => value + 1) };
}
