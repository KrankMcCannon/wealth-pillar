import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../../messages/en.json';
import itMessages from '../../../../messages/it.json';
import { SimulatorLoading } from './simulator-loading';

describe('Simulator loading fallback', () => {
  it.each([
    ['en', en, 'Simulator', 'Loading simulator…'],
    ['it', itMessages, 'Simulatore', 'Caricamento del simulatore…'],
  ] as const)(
    'shows a labelled, announced loading state (%s)',
    (locale, messages, title, status) => {
      render(
        <NextIntlClientProvider
          locale={locale}
          timeZone="UTC"
          messages={{ InvestmentsContent: messages.InvestmentsContent }}
        >
          <SimulatorLoading />
        </NextIntlClientProvider>
      );
      expect(screen.getByRole('heading', { name: title })).toBeVisible();
      expect(screen.getByRole('status')).toHaveTextContent(status);
    }
  );
});
