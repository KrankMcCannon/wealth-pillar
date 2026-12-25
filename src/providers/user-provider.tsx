'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';
import type { GroupRoster } from '@/lib/auth/group-roster';
import { retryGroupRosterAction } from '@/features/settings/actions/group-roster-actions';
import type { User } from '@/lib/types';

// ============================================================================
// Types
// ============================================================================

export interface UserContextValue {
  currentUser: User;
  groupUsers: User[];
}

interface UserProviderProps {
  children: React.ReactNode;
  roster?: GroupRoster;
  currentUser: User;
  groupUsers: User[];
}

// ============================================================================
// Contexts (split so consumers can subscribe only to what they need)
// ============================================================================

const CurrentUserContext = createContext<User | null>(null);
const GroupUsersContext = createContext<User[] | null>(null);
const RosterContext = createContext<{
  status: GroupRoster['status'];
  retry: () => Promise<void>;
} | null>(null);

// ============================================================================
// Component
// ============================================================================

/**
 * User Provider
 *
 * Provides user and group data via separate contexts so components can
 * subscribe only to currentUser or only to groupUsers and avoid unnecessary
 * re-renders when the other slice changes.
 */
export function UserProvider({
  children,
  currentUser,
  groupUsers,
  roster,
}: Readonly<UserProviderProps>) {
  const source = roster ?? groupUsers;
  const [retried, setRetried] = useState<{
    source: GroupRoster | User[];
    value: GroupRoster;
  } | null>(null);
  const state =
    retried?.source === source
      ? retried.value
      : (roster ?? { status: 'available', users: groupUsers });
  const retry = useCallback(async () => {
    try {
      setRetried({ source, value: await retryGroupRosterAction() });
    } catch {
      setRetried({ source, value: { status: 'error', users: [currentUser] } });
    }
  }, [currentUser, source]);
  return (
    <CurrentUserContext.Provider value={currentUser}>
      <RosterContext.Provider value={{ status: state.status, retry }}>
        <GroupUsersContext.Provider value={state.users}>{children}</GroupUsersContext.Provider>
      </RosterContext.Provider>
    </CurrentUserContext.Provider>
  );
}

// ============================================================================
// Hooks / Accessors
// ============================================================================

/**
 * Subscribe only to currentUser. Use when the component does not need groupUsers
 * to avoid re-renders when groupUsers reference changes.
 */
export function useCurrentUser(): User | null {
  return useContext(CurrentUserContext);
}

/**
 * Subscribe only to groupUsers. Use when the component does not need currentUser
 * to avoid re-renders when currentUser reference changes.
 */
export function useGroupUsers(): User[] | null {
  return useContext(GroupUsersContext);
}

/**
 * Access both currentUser and groupUsers. Re-renders when either changes.
 * Prefer useCurrentUser() or useGroupUsers() when you only need one slice.
 */
export function useUserContext(): UserContextValue {
  const currentUser = useContext(CurrentUserContext);
  const groupUsers = useContext(GroupUsersContext);

  if (currentUser === null || groupUsers === null) {
    throw new Error('useUserContext must be used within a UserProvider');
  }

  return { currentUser, groupUsers };
}

export function useGroupRoster() {
  return useContext(RosterContext);
}
