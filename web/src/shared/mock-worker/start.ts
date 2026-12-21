import { setupWorker } from 'msw/browser';

import { apiSchemas } from '@/shared/api';
import { createHandlers, createLexikonDb, mockUser } from '@/shared/mocks';

const SESSION_KEY = 'lexikon-mock-session';
const PREFERENCES_KEY = 'lexikon-mock-preferences';

function readPreferences(): typeof mockUser.preferences {
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(PREFERENCES_KEY) ?? 'null');
    const profile = apiSchemas.zUserResponse.safeParse({ ...mockUser, preferences: data });
    return profile.success ? profile.data.preferences : mockUser.preferences;
  } catch {
    return mockUser.preferences;
  }
}

/** Starts the mock service worker; requests without a handler go to the network. */
export async function startMockWorker(baseUrl: string): Promise<void> {
  // Words reset on reload; the signed-in state lasts for the tab, like a session cookie.
  const db = createLexikonDb(
    undefined,
    (signedIn) => {
      sessionStorage.setItem(SESSION_KEY, String(signedIn));
    },
    {
      initial: readPreferences(),
      onChange: (preferences) => {
        sessionStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
      },
    },
  );
  db.reset({ signedIn: sessionStorage.getItem(SESSION_KEY) === 'true' });
  const worker = setupWorker(...createHandlers(db, baseUrl));
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
}
