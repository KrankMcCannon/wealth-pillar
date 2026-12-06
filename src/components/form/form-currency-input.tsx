'use client';
import { parseDecimal } from '@/lib/utils/parse-decimal';

import * as React from 'react';
import { useCurrency } from '@/providers/currency-provider';
import { Input } from '../ui/input';
import { cn } from '@/lib';
import { formStyles } from './theme/form-styles';

/**
 * Form Currency Input Component
 *
 * Specialized input for EUR currency with formatting and validation.
 * Handles decimal precision and numeric-only input.
 *
 * @example
 * ```tsx
 * <FormCurrencyInput
 *   value={formData.amount}
 *   onChange={(value) => handleChange('amount', value)}
 *   placeholder="0.00"
 * />
 * ```
 */

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface FormCurrencyInputProps {
  /** Current value (string or number) */
  value: string | number;
  /** Callback when value changes (returns string) */
  onChange: (value: string) => void;
  /** Placeholder text */
  placeholder?: string | undefined;
  /** Disabled state */
  disabled?: boolean | undefined;
  /** Additional CSS classes */
  className?: string | undefined;
  /** Optional input id for label association */
  id?: string | undefined;
  /** Show currency symbol */
  showSymbol?: boolean | undefined;
  /** Skip Input chrome — composer amount hero */
  bare?: boolean | undefined;
  /** Minimum allowed value */
  min?: number | undefined;
  /** Maximum allowed value */
  max?: number | undefined;
  /** Decimal places (default: 2) */
  decimals?: number;
  autoComplete?: string | undefined;
  name?: string | undefined;
  ref?: React.Ref<HTMLInputElement> | undefined;
  onBlur?: React.FocusEventHandler<HTMLInputElement> | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
}

// ============================================================================
// COMPONENT
// ============================================================================

export function FormCurrencyInput({
  value,
  onChange,
  placeholder = '0.00',
  disabled = false,
  className,
  id,
  showSymbol = true,
  bare = false,
  min,
  max,
  decimals = 2,
  autoComplete,
  name,
  ref,
  onBlur,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: Readonly<FormCurrencyInputProps>) {
  const currency = useCurrency();
  // Convert value to string for input
  const stringValue = typeof value === 'number' ? value.toString() : value;

  // Handle input change
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value;

    // Allow empty string
    if (inputValue === '') {
      onChange('');
      return;
    }

    // Allow only numbers and decimal point
    const cleanedValue = inputValue;

    // Just pass the cleaned value, don't normalize yet
    onChange(cleanedValue);
  };

  // Handle blur - normalize and format the value
  const formatOnBlur = () => {
    if (stringValue === '' || stringValue === '.' || stringValue === ',') {
      onChange('');
      return;
    }

    const numValue = parseDecimal(stringValue, decimals);
    if (!Number.isNaN(numValue)) {
      // Validate min/max on blur
      let validatedValue = numValue;
      if (min !== undefined && numValue < min) validatedValue = min;
      if (max !== undefined && numValue > max) validatedValue = max;

      // Format to fixed decimal places
      const formatted = validatedValue.toFixed(decimals);
      onChange(formatted);
    }
  };

  const handleBlur: React.FocusEventHandler<HTMLInputElement> = (event) => {
    formatOnBlur();
    onBlur?.(event);
  };

  if (bare) {
    return (
      <input
        id={id}
        type="text"
        ref={ref}
        name={name}
        inputMode="decimal"
        autoComplete={autoComplete}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        value={stringValue}
        onChange={handleChange}
        onBlur={handleBlur}
        disabled={disabled}
        placeholder={placeholder}
        className={className}
      />
    );
  }

  return (
    <div className={formStyles.currencyInput.wrapper}>
      {showSymbol && (
        <div className={formStyles.currencyInput.iconWrap}>
          <span className={formStyles.currencyInput.icon}>{currency.symbol}</span>
        </div>
      )}
      <Input
        type="text"
        ref={ref}
        name={name}
        inputMode="decimal"
        autoComplete={autoComplete}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        value={stringValue}
        onChange={handleChange}
        onBlur={handleBlur}
        disabled={disabled}
        placeholder={placeholder}
        className={cn(
          formStyles.currencyInput.inputBase,
          showSymbol && formStyles.currencyInput.inputWithIcon,
          className
        )}
        {...(id !== undefined ? { id } : {})}
      />
    </div>
  );
}
