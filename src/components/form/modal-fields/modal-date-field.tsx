'use client';

import {
  useController,
  useFormState,
  type Control,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';
import { DateField } from '@/components/ui/fields/date-field';

export interface ModalDateFieldProps<T extends FieldValues, TOutput extends FieldValues = T> {
  control: Control<T, unknown, TOutput>;
  name: FieldPath<T>;
  label: string;
  required?: boolean;
  presentation?: 'drawer' | 'inline';
}

export function ModalDateField<T extends FieldValues, TOutput extends FieldValues = T>({
  control,
  name,
  label,
  required,
  presentation = 'inline',
}: Readonly<ModalDateFieldProps<T, TOutput>>) {
  const {
    field,
    fieldState: { error },
  } = useController({ control, name });
  const { isSubmitting } = useFormState({ control });

  return (
    <DateField
      value={field.value ?? ''}
      onChange={field.onChange}
      disabled={isSubmitting}
      triggerBinding={{ ref: field.ref, onBlur: field.onBlur }}
      label={label}
      presentation={presentation}
      {...(error?.message !== undefined ? { error: error.message } : {})}
      {...(required !== undefined ? { required } : {})}
    />
  );
}
