'use client';

import { useController, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { ChoiceRadios, type ChoiceRadioOption } from './choice-radios';
import { ModalFieldError } from './modal-field-error';

export type ModalRadioOption = ChoiceRadioOption;

export interface ModalRadioFieldProps<T extends FieldValues, TOutput extends FieldValues = T> {
  control: Control<T, unknown, TOutput>;
  name: FieldPath<T>;
  label: string;
  options: readonly ModalRadioOption[];
  disabled?: boolean | undefined;
  variant?: 'rows' | 'cards' | 'segments';
  onValueChange?: ((value: string) => void) | undefined;
}

export function ModalRadioField<T extends FieldValues, TOutput extends FieldValues = T>({
  control,
  name,
  label,
  options,
  disabled,
  variant = 'rows',
  onValueChange,
}: Readonly<ModalRadioFieldProps<T, TOutput>>) {
  const {
    field,
    fieldState: { error },
  } = useController({ control, name });
  const errorId = `${String(name)}-error`;
  const handleChange = (value: string) => {
    field.onChange(value);
    onValueChange?.(value);
  };

  return (
    <div>
      <ChoiceRadios
        name={String(name)}
        value={field.value ?? ''}
        onChange={handleChange}
        options={options}
        label={label}
        variant={variant}
        disabled={disabled}
        invalid={Boolean(error?.message)}
        {...(error?.message ? { errorId } : {})}
      />
      {error?.message ? <ModalFieldError id={errorId} message={error.message} /> : null}
    </div>
  );
}
