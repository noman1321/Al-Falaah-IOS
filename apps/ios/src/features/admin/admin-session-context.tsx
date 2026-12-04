import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';

import { createAdminApi, type AdminApi } from '@/data/admin/admin-api';
import type { AdminCapability, AdminMeDto } from '@/data/admin/admin-dto';
import { describeAdminError, type AdminFailure } from '@/data/admin/admin-errors';
import { getSupabaseAuthConfig } from '@/data/auth/auth-config';
import { adminSessionStorage } from '@/data/auth/secure-session-storage';
import { SessionManager } from '@/data/auth/session-manager';
import { AuthError, createAuthClient, type AuthClient } from '@/data/auth/supabase-auth';

export type AdminStatus =
  /** Reading the saved session from the Keychain. */
  | 'restoring'
  | 'signed-out'
  /** Signed in to Supabase; asking the database whether this is an active admin. */
  | 'verifying'
  /** The role check could not be completed (offline or server problem). */
  | 'verify-failed'
  | 'signed-in';

export type AdminNotice = 'not-authorized' | 'session-expired' | null;

interface AdminServices {
  client: AuthClient;
  manager: SessionManager;
  api: AdminApi;
}

let services: AdminServices | null | undefined;

/** Built once. Null when this build has no Supabase project configured. */
function getAdminServices(): AdminServices | null {
  if (services === undefined) {
    const config = getSupabaseAuthConfig();
    if (!config) {
      services = null;
    } else {
      const client = createAuthClient(config.url, config.publishableKey);
      const manager = new SessionManager(client, adminSessionStorage);
      services = { client, manager, api: createAdminApi(config, () => manager.getAccessToken()) };
    }
  }
  return services;
}

interface AdminSessionValue {
  /** False when this build cannot offer admin sign-in at all. */
  isConfigured: boolean;
  status: AdminStatus;
  /** The database's answer about who is signed in. Present only when `signed-in`. */
  me: AdminMeDto | null;
  /** Why the admin was returned to the sign-in screen, if they were. */
  notice: AdminNotice;
  verifyError: string | null;
  api: AdminApi | null;
  /** For showing or hiding controls only. The database enforces every permission. */
  can: (capability: AdminCapability) => boolean;
  signIn: (email: string, password: string) => Promise<AdminFailure | null>;
  retryVerify: () => void;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<AdminFailure | null>;
  completePasswordReset: (email: string, code: string, newPassword: string) => Promise<AdminFailure | null>;
  changePassword: (newPassword: string) => Promise<AdminFailure | null>;
  /** Screens report failed calls here so an expired or revoked sign-in ends the session. */
  reportFailure: (failure: AdminFailure) => void;
}

const AdminSessionContext = createContext<AdminSessionValue | null>(null);

interface State {
  status: AdminStatus;
  me: AdminMeDto | null;
  notice: AdminNotice;
  verifyError: string | null;
}

export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const admin = getAdminServices();
  const [state, setState] = useState<State>({
    status: admin ? 'restoring' : 'signed-out',
    me: null,
    notice: null,
    verifyError: null,
  });

  const endSession = async (notice: AdminNotice) => {
    await admin?.manager.signOut();
    setState({ status: 'signed-out', me: null, notice, verifyError: null });
  };

  /** Asks the database who this is. Only an active admin of this masjid gets in. */
  const verify = async (): Promise<AdminFailure | null> => {
    if (!admin) {
      return describeAdminError(new AuthError('not_configured'));
    }
    setState((current) => ({ ...current, status: 'verifying', verifyError: null }));
    try {
      const me = await admin.api.getMe();
      setState({ status: 'signed-in', me, notice: null, verifyError: null });
      return null;
    } catch (error) {
      const failure = describeAdminError(error);
      if (failure.kind === 'forbidden') {
        await endSession('not-authorized');
        return {
          kind: 'not-authorized',
          message: 'This account does not have admin access to this masjid.',
        };
      }
      if (failure.kind === 'signed-out') {
        await endSession('session-expired');
        return failure;
      }
      setState((current) => ({ ...current, status: 'verify-failed', me: null, verifyError: failure.message }));
      return failure;
    }
  };

  /**
   * Re-reads the role without leaving the current screen, so a form in
   * progress is not lost. Ends the session only if the database says this
   * account is no longer an admin.
   */
  const recheck = async (): Promise<void> => {
    if (!admin) {
      return;
    }
    try {
      const me = await admin.api.getMe();
      setState((current) => (current.status === 'signed-in' ? { ...current, me } : current));
    } catch (error) {
      const failure = describeAdminError(error);
      if (failure.kind === 'forbidden') {
        await endSession('not-authorized');
      } else if (failure.kind === 'signed-out') {
        await endSession('session-expired');
      }
    }
  };

  const verifyRef = useRef(verify);
  useEffect(() => {
    verifyRef.current = verify;
  });

  // Launch: an ordinary worshipper has no saved session, so nothing is sent.
  useEffect(() => {
    if (!admin) {
      return;
    }
    let cancelled = false;
    void admin.manager.restore().then((session) => {
      if (cancelled) {
        return;
      }
      if (session) {
        void verifyRef.current();
      } else {
        setState((current) => ({ ...current, status: 'signed-out' }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [admin]);

  const value: AdminSessionValue = {
    isConfigured: admin !== null,
    status: state.status,
    me: state.me,
    notice: state.notice,
    verifyError: state.verifyError,
    api: state.status === 'signed-in' ? (admin?.api ?? null) : null,

    can: (capability) => state.me?.capabilities.includes(capability) ?? false,

    signIn: async (email, password) => {
      if (!admin) {
        return describeAdminError(new AuthError('not_configured'));
      }
      try {
        await admin.manager.signIn(email, password);
      } catch (error) {
        return describeAdminError(error);
      }
      return verify();
    },

    retryVerify: () => {
      void verify();
    },

    signOut: () => endSession(null),

    requestPasswordReset: async (email) => {
      if (!admin) {
        return describeAdminError(new AuthError('not_configured'));
      }
      try {
        await admin.client.requestPasswordReset(email);
        return null;
      } catch (error) {
        return describeAdminError(error);
      }
    },

    completePasswordReset: async (email, code, newPassword) => {
      if (!admin) {
        return describeAdminError(new AuthError('not_configured'));
      }
      try {
        const session = await admin.client.verifyResetCode(email, code);
        await admin.client.updatePassword(session.accessToken, newPassword);
        await admin.manager.adopt({ ...session, email: session.email || email.trim().toLowerCase() });
      } catch (error) {
        return describeAdminError(error);
      }
      return verify();
    },

    changePassword: async (newPassword) => {
      if (!admin) {
        return describeAdminError(new AuthError('not_configured'));
      }
      try {
        await admin.client.updatePassword(await admin.manager.getAccessToken(), newPassword);
        return null;
      } catch (error) {
        const failure = describeAdminError(error);
        if (failure.kind === 'signed-out') {
          await endSession('session-expired');
        }
        return failure;
      }
    },

    reportFailure: (failure) => {
      if (failure.kind === 'signed-out') {
        void endSession('session-expired');
      } else if (failure.kind === 'forbidden') {
        // The role may have been changed or the account deactivated since
        // sign-in: ask the database again rather than trusting the cached role.
        void recheck();
      }
    },
  };

  return <AdminSessionContext value={value}>{children}</AdminSessionContext>;
}

export function useAdminSession(): AdminSessionValue {
  const value = use(AdminSessionContext);
  if (!value) {
    throw new Error('useAdminSession must be used inside AdminSessionProvider');
  }
  return value;
}
