import { useState } from 'react';
import { AuthPortal } from './components/AuthPortal';
import {
  BackgroundThemeId,
  loadSavedBackgroundTheme,
  saveBackgroundTheme,
} from './components/BackgroundBackdrop';
import { MailWorkspace } from './components/MailWorkspace';
import { PublicAccount } from './shared/msndigital';

export interface SavedSession {
  token: string;
  account: PublicAccount;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [savedSessions, setSavedSessions] = useState<SavedSession[]>([]);
  const [authInitialMode, setAuthInitialMode] = useState<'register' | 'login'>(
    'login',
  );
  const [backgroundTheme, setBackgroundTheme] = useState<BackgroundThemeId>(() =>
    loadSavedBackgroundTheme(),
  );

  const handleChangeBackgroundTheme = (nextTheme: BackgroundThemeId) => {
    setBackgroundTheme(nextTheme);
    saveBackgroundTheme(nextTheme);
  };

  const upsertSavedSession = (nextToken: string, nextAccount: PublicAccount) => {
    setSavedSessions((prev) => {
      const filtered = prev.filter((item) => item.account.id !== nextAccount.id);
      return [{ token: nextToken, account: nextAccount }, ...filtered];
    });
  };

  const handleAuthenticated = (nextToken: string, nextAccount: PublicAccount) => {
    upsertSavedSession(nextToken, nextAccount);
    setToken(nextToken);
    setAccount(nextAccount);
  };

  const handleAccountUpdated = (updatedAccount: PublicAccount) => {
    setAccount(updatedAccount);
    if (token) {
      upsertSavedSession(token, updatedAccount);
    }
  };

  const handleSwitchAccount = (nextToken: string, nextAccount: PublicAccount) => {
    setToken(nextToken);
    setAccount(nextAccount);
  };

  const handleOpenAuthPortal = (mode: 'register' | 'login') => {
    setAuthInitialMode(mode);
    setToken(null);
    setAccount(null);
  };

  const handleLogout = (redirectMode: 'login' | 'register' = 'login') => {
    const activeToken = token;
    const activeAccountId = account?.id;
    if (activeToken) {
      void fetch('/api/msndigital/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeToken}` },
      }).catch(() => undefined);
    }
    if (activeAccountId) {
      setSavedSessions((prev) =>
        prev.filter((item) => item.account.id !== activeAccountId),
      );
    }
    setAuthInitialMode(redirectMode);
    setToken(null);
    setAccount(null);
  };

  if (!token || !account) {
    return (
      <AuthPortal
        initialMode={authInitialMode}
        savedSessions={savedSessions}
        onSwitchToSession={handleSwitchAccount}
        onAuthenticated={handleAuthenticated}
        backgroundTheme={backgroundTheme}
        onChangeBackgroundTheme={handleChangeBackgroundTheme}
      />
    );
  }

  return (
    <MailWorkspace
      token={token}
      account={account}
      savedSessions={savedSessions}
      onAccountUpdated={handleAccountUpdated}
      onSwitchAccount={handleSwitchAccount}
      onCreateAnotherAccount={() => handleOpenAuthPortal('register')}
      onLoginAnotherAccount={() => handleOpenAuthPortal('login')}
      onLogout={() => handleLogout('login')}
      backgroundTheme={backgroundTheme}
    />
  );
}
