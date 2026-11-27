/**
 * Public Azure application (client) ID used for Microsoft sign-in.
 *
 * This is NOT a secret: the launcher only uses the OAuth 2.0 device code flow
 * with a public client, so no client secret exists or is shipped. Embedding the
 * ID is what lets players sign in without creating Azure apps or editing .env.
 *
 * The value below is Prism Launcher's registered public client, the only one we
 * verified to accept the device code flow with the XboxLive.signin scope. It is
 * a stopgap: sign-ins are attributed to Prism's Azure app and could be revoked,
 * so replace it with Unknow Launcher's own registration as soon as possible.
 *
 * Maintainer setup for our own app (once per build):
 *   1. Azure Portal → Microsoft Entra ID → App registrations → New registration.
 *   2. Accounts: any organizational directory and personal Microsoft accounts.
 *   3. Authentication → Allow public client flows = Yes. No redirect URI needed.
 *   4. API permissions → Xbox Live → XboxLive.signin (delegated), grant consent.
 *   5. Paste the Application (client) ID here (public client, do not add a secret).
 *
 * Development builds may override this with MS_CLIENT_ID in .env instead.
 */
export const DEFAULT_MS_CLIENT_ID = 'c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb'
