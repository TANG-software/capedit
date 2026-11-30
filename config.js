/* Patralekh runtime config — edit this file after deploying.
 *
 * Google Drive (optional). Projects and their media are always saved in the
 * browser; connecting Drive adds a second home for them, inside the user's own
 * account. To enable it:
 *
 *   1. console.cloud.google.com -> create a project
 *   2. APIs & Services -> enable "Google Drive API"
 *   3. OAuth consent screen -> External, add yourself as a test user
 *   4. Credentials -> Create credentials -> OAuth client ID -> Web application
 *   5. Authorised JavaScript origins: your site (e.g. https://tang-software.github.io
 *      and http://localhost:8787). Leave redirect URIs empty — this flow has none.
 *   6. Paste the client id below.
 *
 * Scope used: drive.file — the app can only see files it created itself.
 */
window.PATRALEKH_CONFIG = {
  driveClientId: '',
};
