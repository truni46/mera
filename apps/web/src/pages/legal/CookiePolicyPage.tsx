import LegalLayout, { LegalSection } from './LegalLayout';

/**
 * Placeholder cookie policy. Keep the storage table in sync with the keys the
 * app actually uses: Better Auth's session cookie plus the two local-storage
 * preferences below.
 */
export default function CookiePolicyPage() {
  return (
    <LegalLayout
      title="Cookie Policy"
      updatedAt="December 14, 2026"
      intro={
        <p>
          <strong>Draft placeholder.</strong> This page lists what Mera keeps in your browser today.
          Update it whenever you add analytics, a consent banner, or a new preference.
        </p>
      }
    >
      <LegalSection heading="1. What cookies and local storage are">
        <p>
          Cookies are small files a site stores in your browser so it can recognise you between
          requests. Local storage works similarly but is read only by the page itself. Mera uses
          both to keep you signed in and to remember a few display choices.
        </p>
      </LegalSection>

      <LegalSection heading="2. Strictly necessary">
        <p>
          Without these, signing in and staying signed in would not work. They are always active.
        </p>
        <div className="border-border mt-2 overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 text-text-secondary">
              <tr>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Purpose</th>
                <th className="px-3 py-2 font-medium">Lifetime</th>
              </tr>
            </thead>
            <tbody className="text-text-secondary divide-border divide-y">
              <tr>
                <td className="px-3 py-2 font-mono whitespace-nowrap">better-auth.session_token</td>
                <td className="px-3 py-2">Keeps your signed-in session valid.</td>
                <td className="px-3 py-2">Session, or until you sign out</td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-mono whitespace-nowrap">better-auth.session_data</td>
                <td className="px-3 py-2">Caches session details to reduce server lookups.</td>
                <td className="px-3 py-2">Short-lived</td>
              </tr>
            </tbody>
          </table>
        </div>
      </LegalSection>

      <LegalSection heading="3. Preferences stored locally">
        <p>
          These never leave your browser. Clearing them only resets the related convenience
          behaviour.
        </p>
        <div className="border-border mt-2 overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 text-text-secondary">
              <tr>
                <th className="px-3 py-2 font-medium">Key</th>
                <th className="px-3 py-2 font-medium">Purpose</th>
                <th className="px-3 py-2 font-medium">Set when</th>
              </tr>
            </thead>
            <tbody className="text-text-secondary divide-border divide-y">
              <tr>
                <td className="px-3 py-2 font-mono whitespace-nowrap">mera.login.email</td>
                <td className="px-3 py-2">
                  Remembers your email address so the sign-in form is prefilled. Passwords are never
                  stored.
                </td>
                <td className="px-3 py-2">
                  You tick &quot;Save email and login method on this device&quot;
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-mono whitespace-nowrap">mera:model-selection</td>
                <td className="px-3 py-2">
                  Remembers the model and reasoning effort you last chose in the composer.
                </td>
                <td className="px-3 py-2">You switch models</td>
              </tr>
            </tbody>
          </table>
        </div>
      </LegalSection>

      <LegalSection heading="4. Analytics and advertising">
        <p>
          The current build ships no analytics or advertising cookies. [Placeholder] If you add
          measurement tools later, list each one here, state whether it needs consent, and update
          the banner accordingly.
        </p>
      </LegalSection>

      <LegalSection heading="5. Third-party cookies">
        <p>
          Signing in with Google, Apple, or GitHub takes you to that provider&apos;s domain, where
          its own cookie and privacy policies apply. Mera itself sets no third-party cookies.
        </p>
      </LegalSection>

      <LegalSection heading="6. Managing what we store">
        <ul>
          <li>
            Untick &quot;Save email and login method&quot; before continuing to drop the remembered
            email.
          </li>
          <li>Signing out ends the session; the session cookie is cleared.</li>
          <li>
            Your browser settings let you review and delete cookies and site data. Removing the
            session cookie signs you out, which is expected.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="7. Changes to this policy">
        <p>
          We will revise this page when the storage we use changes. The date at the top shows the
          current version.
        </p>
      </LegalSection>

      <LegalSection heading="8. Contact">
        <p>[Placeholder] Add the address to use for privacy or cookie questions.</p>
      </LegalSection>
    </LegalLayout>
  );
}
