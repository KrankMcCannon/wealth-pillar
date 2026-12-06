import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

function TestTabs() {
  return (
    <Tabs defaultValue="recorded" activationMode="manual">
      <TabsList aria-label="Ledger">
        <TabsTrigger value="recorded">Recorded</TabsTrigger>
        <TabsTrigger value="recurring">Recurring</TabsTrigger>
        <TabsTrigger value="disabled" disabled>
          Disabled
        </TabsTrigger>
      </TabsList>
      <TabsContent value="recorded">First panel</TabsContent>
      <TabsContent value="recurring">Second panel</TabsContent>
    </Tabs>
  );
}

describe('TabsTrigger', () => {
  it('does not present a live trigger in unhydrated HTML', () => {
    const doc = new DOMParser().parseFromString(renderToString(<TestTabs />), 'text/html');
    const tabs = Array.from(doc.querySelectorAll('button[role=tab]'));
    expect(tabs).toHaveLength(3);
    expect(tabs.every((tab) => tab.hasAttribute('disabled'))).toBe(true);
  });

  it('switches with the keyboard after mount without enabling an explicitly disabled tab', async () => {
    const user = userEvent.setup();
    render(<TestTabs />);
    const recorded = screen.getByRole('tab', { name: 'Recorded' });
    const recurring = screen.getByRole('tab', { name: 'Recurring' });
    expect(recorded).toBeEnabled();
    expect(recurring).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'Disabled' })).toBeDisabled();
    recorded.focus();
    await user.keyboard('{ArrowRight}');
    expect(recurring).toHaveFocus();
    expect(recorded).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('tabpanel', { name: 'Recurring' })).toHaveTextContent('Second panel');
  });
});
