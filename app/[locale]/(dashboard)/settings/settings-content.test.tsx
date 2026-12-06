import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SettingsContent from './settings-content';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'it',
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: 'dark', setTheme: vi.fn(), resolvedTheme: 'dark' }),
}));

vi.mock('@/hooks', () => ({
  useMounted: () => true,
  useRequiredCurrentUser: () => currentUser,
}));

vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: null }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

const refresh = vi.fn();

vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const openModal = vi.fn();

vi.mock('@/lib/navigation/url-state', () => ({
  useModalState: () => ({
    modal: null,
    openModal,
    closeModal: vi.fn(),
  }),
}));

vi.mock('@/hooks/use-page-header', () => ({
  usePageHeader: vi.fn(),
}));

vi.mock('@/features/settings/context/settings-modals-context', () => ({
  SettingsModalsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/features/settings/components/settings-modal-renderer', () => ({
  default: () => null,
}));

vi.mock('@/hooks/use-required-user', () => ({
  useRequiredCurrentUser: () => currentUser,
}));

vi.mock('@/stores/reference-data-store', () => ({
  useAccounts: () => [],
  useCategories: () => [],
  useUsedCategoryKeys: () => [],
}));

vi.mock('@/features/settings/utils/preference-options', () => ({
  usePreferenceOptions: () => ({
    currencyOptions: [{ value: 'EUR', label: 'Euro', description: '' }],
    languageOptions: [{ value: 'it-IT', label: 'Italiano', description: '' }],
    timezoneOptions: [{ value: 'Europe/Rome', label: 'Rome', description: '' }],
  }),
}));

const currentUser = {
  id: 'u1',
  name: 'Alex Mercer',
  email: 'alex@example.com',
  role: 'admin',
  group_id: 'g1',
} as const;

const preferences = {
  id: 'pref-1',
  user_id: 'u1',
  currency: 'EUR',
  language: 'it-IT',
  timezone: 'Europe/Rome',
  notifications_push: true,
  notifications_email: false,
  notifications_budget_alerts: true,
  created_at: new Date(),
  updated_at: new Date(),
};

describe('SettingsContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders all sections and wires profile edit', () => {
    render(
      <SettingsContent
        currentUser={currentUser as never}
        initialPreferences={preferences as never}
        initialGroupName="Famiglia Rossi"
      />
    );

    expect(screen.getByText('Alex Mercer')).toBeInTheDocument();
    expect(screen.getByText('alex@example.com')).toBeInTheDocument();
    expect(screen.getByText('manageTitle')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'editButton' }));
    expect(openModal).toHaveBeenCalledWith('settings:profile');

    fireEvent.click(screen.getByRole('button', { name: /manageGroupTitle/ }));
    expect(openModal).toHaveBeenCalledWith('settings:group');

    expect(screen.getByRole('link', { name: 'manageTitle' })).toHaveAttribute(
      'href',
      '/settings/categories'
    );
    expect(screen.getByRole('link', { name: 'invitationsTitle' })).toHaveAttribute(
      'href',
      '/settings/invitations'
    );

    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-settings');
  });

  it('does not expose group invitations to members', () => {
    render(
      <SettingsContent
        currentUser={{ ...currentUser, role: 'member' } as never}
        initialPreferences={null}
      />
    );
    expect(screen.queryByRole('link', { name: 'invitationsTitle' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'manageTitle' })).toBeVisible();
  });

  it('does not present guessed values and allows retry while unrelated settings remain usable', () => {
    const { rerender } = render(
      <SettingsContent currentUser={currentUser as never} initialPreferences={null} />
    );
    expect(screen.getByText('savedPreferencesUnavailable')).toHaveAttribute('role', 'status');
    expect(
      screen.queryByRole('button', { name: /currencyLabel|languageLabel|timezoneLabel/ })
    ).toBeNull();
    expect(screen.queryByText('Euro')).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'darkModeLabel', checked: true })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'retrySavedPreferences' }));
    expect(refresh).toHaveBeenCalledOnce();

    rerender(
      <SettingsContent
        currentUser={currentUser as never}
        initialPreferences={{ ...preferences, timezone: 'Europe/London' }}
      />
    );
    expect(screen.queryByText('savedPreferencesUnavailable')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /timezoneLabel.*Europe\/London/ })).toBeEnabled();
  });
});
