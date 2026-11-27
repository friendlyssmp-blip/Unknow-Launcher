/**
 * Unknow Launcher's public Azure application (client) ID.
 *
 * This is NOT a secret: the launcher only uses the OAuth 2.0 device code flow
 * with a public client, so no client secret exists or is shipped. Embedding the
 * ID is what lets players sign in without creating Azure apps or editing .env,
 * the same model Prism Launcher uses.
 *
 * Maintainer setup (once per build):
 *   1. Azure Portal → Microsoft Entra ID → App registrations → New registration.
 *   2. Accounts: any organizational directory and personal Microsoft accounts.
 *   3. Authentication → Allow public client flows = Yes. No redirect URI needed.
 *   4. Paste Unknow's Application (client) ID here (public client, do not add a secret).
 *
 * Development builds may override this with MS_CLIENT_ID in .env instead.
 */
export const DEFAULT_MS_CLIENT_ID = ''
