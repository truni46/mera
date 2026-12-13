import { Link } from 'react-router-dom';
import LegalLayout, { LegalSection } from './LegalLayout';

/**
 * Placeholder privacy policy. Replace the copy below with the reviewed
 * version and keep the section numbering in sync with the published document.
 */
export default function PrivacyPolicyPage() {
  return (
    <LegalLayout
      title="Privacy Policy"
      updatedAt="December 14, 2026"
      intro={
        <p>
          <strong>Draft placeholder.</strong> This describes how Mera handles personal data today,
          but it has not been reviewed. Replace it with the approved policy before launch.
        </p>
      }
    >
      <LegalSection heading="1. Who we are">
        <p>
          [Placeholder] Mera is operated by [legal entity], located at [registered address]. For
          privacy questions, write to [privacy contact].
        </p>
      </LegalSection>

      <LegalSection heading="2. Information we collect">
        <ul>
          <li>
            <strong>Account data:</strong> email address, name, password hash, and the sessions
            created when you sign in.
          </li>
          <li>
            <strong>Content you provide:</strong> documents you upload, conversation messages, and
            any notes or memories you ask Mera to keep.
          </li>
          <li>
            <strong>Provider settings:</strong> the AI provider you choose, the model you select,
            and any API keys you add. Keys are encrypted before they are stored.
          </li>
          <li>
            <strong>Usage and technical data:</strong> request logs, error reports, and basic device
            information needed to keep the Service running.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="3. How we use information">
        <ul>
          <li>To authenticate you and keep your session secure.</li>
          <li>To answer your questions, including retrieving relevant document excerpts.</li>
          <li>To store your conversations so you can return to them later.</li>
          <li>To diagnose failures, prevent abuse, and improve answer quality.</li>
        </ul>
        <p>We do not sell personal data, and we do not use your documents for advertising.</p>
      </LegalSection>

      <LegalSection heading="4. Documents and embeddings">
        <p>
          Uploaded documents are stored with your account. To support retrieval, Mera splits
          documents into chunks and stores vector embeddings of those chunks. Embeddings are only
          used to find the passages that best match a question you ask.
        </p>
      </LegalSection>

      <LegalSection heading="5. Sharing with AI providers">
        <p>
          When you send a message, the content needed to answer it — typically your prompt plus the
          retrieved document excerpts — is sent to the AI provider configured for that model. The
          provider processes the request under its own terms. Model selection is visible in the
          composer, so you can tell which provider is in use.
        </p>
        <p>
          [Placeholder] List the sub-processors you rely on, their locations, and the safeguards
          used for transfers.
        </p>
      </LegalSection>

      <LegalSection heading="6. Cookies and local storage">
        <p>
          We use a session cookie to keep you signed in, and your browser may keep small preferences
          such as the last model you picked or a remembered email address. See the{' '}
          <Link to="/cookies" className="text-primary hover:underline">
            Cookie Policy
          </Link>{' '}
          for details.
        </p>
      </LegalSection>

      <LegalSection heading="7. Legal bases">
        <p>
          [Placeholder] If GDPR applies, describe the legal basis for each processing activity:
          performance of a contract for the Service itself, legitimate interests for security and
          diagnostics, and consent where required.
        </p>
      </LegalSection>

      <LegalSection heading="8. Retention and deletion">
        <p>
          Account data and content are kept while your account is active. Deleting a conversation or
          document removes it from your workspace; residual copies may remain in backups for a
          limited period. [Placeholder] State the backup window and the deletion request process.
        </p>
      </LegalSection>

      <LegalSection heading="9. Your rights">
        <p>
          Depending on where you live, you may be able to access, correct, export, or delete your
          personal data, and to object to or restrict certain processing. Contact us to make a
          request; we may need to verify your identity first.
        </p>
      </LegalSection>

      <LegalSection heading="10. Security">
        <p>
          Traffic is served over HTTPS, passwords are stored as hashes, provider API keys are
          encrypted at rest, and access to workspaces is scoped to the authenticated user. No system
          is completely secure, so please keep your credentials private.
        </p>
      </LegalSection>

      <LegalSection heading="11. Children">
        <p>
          The Service is not intended for children below the minimum age set by your jurisdiction.
          [Placeholder] Confirm the age threshold and the process for parental consent if you serve
          younger learners.
        </p>
      </LegalSection>

      <LegalSection heading="12. Changes to this policy">
        <p>
          We will update this page when our practices change and revise the date at the top.
          Material changes will be announced in the product or by email.
        </p>
      </LegalSection>

      <LegalSection heading="13. Contact">
        <p>
          [Placeholder] Add the privacy contact address and, if required, the data protection
          officer.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
