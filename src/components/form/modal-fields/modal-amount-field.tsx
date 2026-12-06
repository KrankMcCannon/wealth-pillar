'use client';

import { useController, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormCurrencyInput } from '@/components/form/form-currency-input';
import { parseDecimal } from '@/lib/utils/parse-decimal';
import { ConvertedCurrencyInput } from '@/components/form/converted-currency-input';
import { useCurrency } from '@/providers/currency-provider';
import { formModalStyles as s } from '@/components/form/form-modal-styles';
import { ModalFormField } from './modal-form-field';
import { ModalFieldError } from './modal-field-error';
import { useFieldFeedback } from '../field-feedback';

export interface ModalAmountFieldProps<T extends FieldValues, TOutput extends FieldValues = T> {
  control: Control<T, unknown, TOutput>;
  name: FieldPath<T>;
  label?: string;
  currency?: string;
  /** EUR inputs are never converted; only their read-only counterpart follows preferences. */
  inputCurrency?: 'EUR' | 'preferred';
  variant?: 'hero' | 'inline';
  disabled?: boolean;
  placeholder?: string;
  decimals?: number;
}

export function ModalAmountField<T extends FieldValues, TOutput extends FieldValues = T>({
  control,
  name,
  label,
  currency,
  inputCurrency = 'preferred',
  variant = 'hero',
  disabled,
  placeholder,
  decimals,
}: Readonly<ModalAmountFieldProps<T, TOutput>>) {
  const preferred = useCurrency();
  const {
    field: { value, onChange, onBlur, name: fieldName, ref: registerInput },
    fieldState: { error },
  } = useController({ control, name });
  const accountingInput = inputCurrency === 'EUR';
  const inputCode = accountingInput ? 'EUR' : preferred.currency;
  const resolvedLabel = `${label ?? ''}${accountingInput && preferred.currency !== 'EUR' ? ' (EUR)' : ''}`;
  const Input = accountingInput ? FormCurrencyInput : ConvertedCurrencyInput;
  const amount = parseDecimal(String(value ?? ''));
  const counterpart =
    accountingInput && preferred.currency !== 'EUR' && Number.isFinite(amount) ? (
      <p className="px-4 pb-2 text-xs text-muted-foreground" aria-live="polite">
        ≈ {preferred.format(amount)}
      </p>
    ) : null;
  const { id: fieldId, errorId, attributes } = useFieldFeedback(error?.message);

  const input = (
    <Input
      id={fieldId}
      value={value ?? ''}
      onChange={onChange}
      placeholder={placeholder}
      disabled={disabled}
      className={variant === 'inline' ? s.field.textInput : s.amountInput}
      showSymbol={false}
      bare
      autoComplete="off"
      {...attributes}
      ref={registerInput}
      name={fieldName}
      onBlur={onBlur}
      {...(decimals !== undefined ? { decimals } : {})}
    />
  );

  if (variant === 'inline') {
    return (
      <div>
        <div className={s.field.textShell}>
          {resolvedLabel ? (
            <label htmlFor={fieldId} className={s.field.textLabel}>
              {resolvedLabel}
              {!accountingInput && inputCode !== 'EUR' ? ` (${inputCode})` : ''}
            </label>
          ) : null}
          {input}
        </div>
        {counterpart}
        {error?.message ? <ModalFieldError id={errorId} message={error.message} /> : null}
      </div>
    );
  }

  return (
    <ModalFormField variant="hero">
      <section className={s.amountSection}>
        <div className={s.amountEyebrow}>
          {resolvedLabel ? (
            <label htmlFor={fieldId} id={`${fieldId}-label`}>
              {resolvedLabel}
            </label>
          ) : null}
          {!(accountingInput && preferred.currency !== 'EUR') ? (
            <span aria-hidden className="font-semibold">
              {currency ?? (accountingInput ? '€' : preferred.symbol)}
            </span>
          ) : null}
        </div>
        <div className={s.amountRow}>{input}</div>
      </section>
      {counterpart}
      {error?.message ? <ModalFieldError id={errorId} message={error.message} /> : null}
    </ModalFormField>
  );
}
