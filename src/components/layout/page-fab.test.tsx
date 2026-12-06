import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { PageFab } from './page-fab';

describe('PageFab', () => {
  it('does not expose an enabled action before hydration', () => {
    const html = renderToString(<PageFab onClick={vi.fn()} ariaLabel="Add" />);
    expect(html).toMatch(/<button[^>]+disabled=""/);
    render(<PageFab onClick={vi.fn()} ariaLabel="Add" />);
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it('focuses the opener before opening a drawer even if the click did not focus it', () => {
    const open = vi.fn(() => {
      expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus();
    });
    render(<PageFab onClick={open} ariaLabel="Add" />);
    const opener = screen.getByRole('button', { name: 'Add' });
    expect(opener).not.toHaveFocus();
    fireEvent.click(opener);
    expect(open).toHaveBeenCalledOnce();
  });

  it('uses the composer foreground fill instead of accent or primary', () => {
    render(<PageFab onClick={vi.fn()} ariaLabel="Add" testId="page-fab" />);
    const fab = screen.getByTestId('page-fab');
    expect(fab).toHaveClass('bg-foreground');
    expect(fab).not.toHaveClass('bg-accent');
    expect(fab).not.toHaveClass('bg-primary');
  });
});
