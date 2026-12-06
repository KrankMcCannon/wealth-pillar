import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CategoriesSection } from './CategoriesSection';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

describe('CategoriesSection', () => {
  it('links to the directory in the same tab, without loading catalog rows', () => {
    render(<CategoriesSection />);
    const link = screen.getByRole('link', { name: 'manageTitle' });
    expect(link).toHaveAttribute('href', '/settings/categories');
    expect(link).not.toHaveAttribute('target');
    expect(screen.queryByText('customTitle')).not.toBeInTheDocument();
  });
});
