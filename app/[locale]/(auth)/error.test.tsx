import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AuthError from './error';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/routing', () => ({ Link: 'a' }));
vi.mock('@/features/auth', () => ({
  AuthCard: ({ children }: { children: ReactNode }) => <>{children}</>,
  authStyles: { page: { wrapper: '' }, errorPage: { container: '', description: '' } },
}));

it('uses a localized fallback, retries the route and leaves sign-in as a recovery path', () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  const retry = vi.fn();
  render(<AuthError error={new Error('internal provider detail')} retry={retry} />);
  expect(screen.queryByText('internal provider detail')).not.toBeInTheDocument();
  expect(screen.getByText('fallbackMessage')).toBeInTheDocument();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/sign-in');
  fireEvent.click(screen.getByRole('button', { name: 'retry' }));
  expect(retry).toHaveBeenCalledOnce();
  consoleError.mockRestore();
});
