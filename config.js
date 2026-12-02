/* Vitar Edit runtime config — edit this file after deploying.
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
window.VITAR_CONFIG = {
  driveClientId: '',

  /* Advertising (optional).
   *
   * Left off on purpose: an ad script runs third-party code in every visitor's
   * browser and changes what the privacy policy has to say, so it is not
   * something to switch on by accident.
   *
   * To enable: open your ad network dashboard, copy the on-page tag it gives
   * you, and paste its src here. For Monetag the tag looks like
   *   https://<your-domain>/act/files/tag.min.js?z=<your-zone-id>
   * but use the exact line from your dashboard — do not guess it.
   * The privacy policy already describes what happens when this is on.
   */
  ads: {
    enabled: false,
    src: '',
  },
};
