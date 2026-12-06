'use client';

import { useId, type ComponentProps, type RefCallback } from 'react';

/** All controls associate their own validation message, not their layout wrapper. */
export function useFieldFeedback(error?: string, hint?: string) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  return {
    id,
    errorId,
    hintId,
    attributes: {
      'aria-invalid': error ? true : undefined,
      'aria-describedby': joinDescriptionIds(
        hint ? hintId : undefined,
        error ? errorId : undefined
      ),
    },
  };
}

export function joinDescriptionIds(...ids: Array<string | undefined>): string | undefined {
  return ids.filter(Boolean).join(' ') || undefined;
}

/** Pass RHF focus and blur to the actual button used by a picker. */
export type PickerFieldBinding = Pick<
  ComponentProps<'button'>,
  'onBlur' | 'aria-invalid' | 'aria-describedby'
> & { ref?: RefCallback<HTMLButtonElement> };
