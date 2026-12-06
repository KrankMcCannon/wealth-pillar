import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
vi.mock('@/i18n/routing', () => ({
  Link: ({ prefetch: _prefetch, ...props }: React.ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a {...props} />
  ),
}));
import { renderToString } from 'react-dom/server';
import { SettingsRow } from './settings-row';

describe('SettingsRow', () => {
  it('does not present a client-only action as enabled before hydration', () => {
    const html = renderToString(<SettingsRow icon={<span />} label="Currency" onClick={vi.fn()} />);
    expect(html).toMatch(/<button[^>]+disabled=""/);
  });

  it('renders a button row and handles click', () => {
    const onClick = vi.fn();
    render(
      <SettingsRow
        icon={<span data-testid="icon" />}
        label="Currency"
        value="EUR"
        onClick={onClick}
      />
    );

    const button = screen.getByRole('button', { name: /Currency/i });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByText('EUR')).toBeInTheDocument();
  });

  it('renders a link row with href', () => {
    render(
      <SettingsRow
        icon={<span data-testid="icon" />}
        label="Help"
        href="https://example.com/help"
      />
    );

    const link = screen.getByRole('link', { name: /Help/i });
    expect(link).toHaveAttribute('href', 'https://example.com/help');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('includes the current value in the accessible name', () => {
    render(<SettingsRow icon={<span />} label="Currency" value="Euro (€)" onClick={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Currency, Euro (€)' })).toBeInTheDocument();
  });

  it('renders a static div when no href or onClick', () => {
    render(<SettingsRow icon={<span />} label="Static row" showChevron={false} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Static row')).toBeInTheDocument();
  });
  it('uses a same-tab link for directory navigation, including the row value in its accessible name', () => {
    render(
      <SettingsRow
        icon={<span />}
        label="Inviti"
        value="Gruppo A"
        internalHref="/settings/invitations"
      />
    );
    const link = screen.getByRole('link', { name: 'Inviti, Gruppo A' });
    expect(link).toHaveAttribute('href', '/settings/invitations');
    expect(link).not.toHaveAttribute('target');
  });
});
