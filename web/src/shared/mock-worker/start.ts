import { setupWorker } from 'msw/browser';

import { createHandlers, createLexikonDb } from '@/shared/mocks';

const SESSION_KEY = 'lexikon-mock-session';

/** Starts the mock service worker; requests without a handler go to the network. */
export async function startMockWorker(baseUrl: string): Promise<void> {
  // Words reset on reload; the signed-in state lasts for the tab, like a session cookie.
  const db = createLexikonDb(undefined, (signedIn) => {
    sessionStorage.setItem(SESSION_KEY, String(signedIn));
  });
  db.reset({ signedIn: sessionStorage.getItem(SESSION_KEY) === 'true' });
  const worker = setupWorker(...createHandlers(db, baseUrl));
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
}
