import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { APP_NAME } from '@/shared/config';

import styles from './privacy-page.module.css';

const CONTACT = 'privacy@uye.rocks';
const contact = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

/**
 * Privacy policy of Lexikon and of the UYE account behind its log-in. Public: the sign-up page and
 * Google link here. Change the date with the text.
 */
export function PrivacyPage(): ReactNode {
  return (
    <main className={styles.page}>
      <Link to="/">{APP_NAME}</Link>
      <h1 className={styles.title}>Privacy policy</h1>
      <p className={styles.updated}>
        Last updated: <time dateTime="2026-12-24">24 December 2026</time>
      </p>
      <p>
        This policy covers the UYE account (auth.uye.rocks) and Lexikon (lexikon.uye.rocks). Both
        are run by UYE, Russia. Contact: {contact}.
      </p>

      <h2>What we store</h2>
      <h3>Your account</h3>
      <ul>
        <li>Your email address and whether you confirmed it.</li>
        <li>Your password, only as a hash. We cannot read it.</li>
        <li>
          Passkeys (the public part only), authenticator app settings and recovery codes, if you set
          them up.
        </li>
        <li>
          If you use Google: your Google account ID and email address. We never see your Google
          password.
        </li>
        <li>When you accepted this policy.</li>
      </ul>
      <h3>Lexikon</h3>
      <ul>
        <li>The words you save, with translations, notes, tags and examples.</li>
        <li>The sentence around a word and the app or web page it came from, if you save them.</li>
        <li>Your review history and settings.</li>
      </ul>
      <h3>Security records</h3>
      <ul>
        <li>Log-ins and failed log-ins, with time and IP address.</li>
        <li>Server logs: IP address, browser type, the page requested and the time.</li>
      </ul>

      <h2>Why</h2>
      <ul>
        <li>To provide the account and Lexikon to you.</li>
        <li>To protect them from abuse and to find faults. This is our legitimate interest.</li>
      </ul>
      <p>We show no advertising, use no analytics and do not sell your data.</p>

      <h2>Who else receives data</h2>
      <ul>
        <li>
          <strong>Brevo</strong> delivers our emails and receives your address and the text of the
          message.
        </li>
        <li>
          <strong>Cloudflare Turnstile</strong> checks that sign-ups and password resets come from
          people. It receives your IP address and technical data about your browser.
        </li>
        <li>
          <strong>Google</strong> takes part only if you choose to continue with Google.
        </li>
        <li>
          <strong>DeepL</strong> translates. It receives the word and the sentence around it, but
          not who you are.
        </li>
        <li>
          <strong>Online dictionaries</strong> (Wiktionary, kaikki.org, Tatoeba, Datamuse) receive
          the word you look up, but not who you are. If you play a pronunciation, your browser loads
          it from the site that hosts the recording, which sees your IP address.
        </li>
      </ul>
      <p>Some of these companies may process data outside your country.</p>

      <h2>Cookies</h2>
      <p>
        We use only the cookies needed to keep you logged in and to protect the log-in. Lexikon also
        keeps the colour theme and your last language in your browser.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Account and words: until you delete them or ask us to.</li>
        <li>Log-in sessions: up to 30 days.</li>
        <li>Security records and server logs: 30 days.</li>
        <li>Backups: 14 days. Deleted data disappears from them after that.</li>
      </ul>

      <h2>Your rights</h2>
      <p>
        You can ask for a copy of your data, correct it, delete it, or object to its use. Write to{' '}
        {contact} from the address of your account. We answer within 30 days. You can also complain
        to the data protection authority of your country.
      </p>
      <p>You can delete words in Lexikon yourself. To delete the whole account, write to us.</p>

      <h2>Changes</h2>
      <p>
        If this policy changes, we publish the new version here with a new date. We tell you by
        email about important changes.
      </p>
    </main>
  );
}
