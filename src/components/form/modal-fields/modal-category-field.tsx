'use client';

import { useController, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import type { Category } from '@/lib/types';
import { CategorySelect } from '@/components/form/category-select';
import type { CategoryPickerStep } from '@/components/form/category-picker';
import { ModalFieldError } from './modal-field-error';
import { useFieldFeedback } from '../field-feedback';

export interface ModalCategoryFieldProps<T extends FieldValues, TOutput extends FieldValues = T> {
  control: Control<T, unknown, TOutput>;
  name: FieldPath<T>;
  categories: Category[];
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  pickerStep?: CategoryPickerStep | undefined;
}

export function ModalCategoryField<T extends FieldValues, TOutput extends FieldValues = T>({
  control,
  name,
  categories,
  label,
  placeholder,
  disabled,
  pickerStep,
}: Readonly<ModalCategoryFieldProps<T, TOutput>>) {
  const {
    field,
    fieldState: { error },
  } = useController({ control, name });

  const { errorId, attributes } = useFieldFeedback(error?.message);

  return (
    <div>
      <CategorySelect
        value={field.value ?? ''}
        onValueChange={field.onChange}
        triggerBinding={{ ref: field.ref, onBlur: field.onBlur, ...attributes }}
        categories={categories}
        pickerStep={pickerStep}
        {...(placeholder !== undefined ? { placeholder } : {})}
        {...(disabled !== undefined ? { disabled } : {})}
        {...(label !== undefined ? { captionLabel: label } : {})}
      />
      {error?.message ? <ModalFieldError id={errorId} message={error.message} /> : null}
    </div>
  );
}
