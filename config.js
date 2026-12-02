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

  /* Advertising.
   *
   * Four Monetag formats, each with its own switch so one can be turned off
   * without touching the others. Set enabled:false to load none of them.
   *
   *   push     — asks the visitor for notification permission and registers a
   *              service worker. That worker competes with ours for the site
   *              scope, so if offline mode stops working, this is the switch.
   *   inpage   — the banner that sits inside the page. Least intrusive.
   *   vignette — full-screen interstitial. Covers the whole viewport.
   *   direct   — a sponsored link; opens in a new tab, never embedded.
   */
  ads: {
    enabled: true,
    push: { on: true, src: 'https://5gvci.com/act/files/tag.min.js?z=12404392' },
    inpage: { on: true, zone: '12404397', src: 'https://nap5k.com/tag.min.js' },
    vignette: { on: true, zone: '12404398', src: 'https://n6wxm.com/vignette.min.js' },
    direct: 'https://uplcm.com/4/12404400',

    /* Any other network's tags go here — Adsterra, PropellerAds, whatever.
       Each entry is injected exactly like the Monetag ones, with the same
       retry and the same ?ads=debug readout. Paste as many as you need:
         extra: [{ key: 'adsterra-socialbar', src: 'https://...' }]
       key only has to be unique; it is what the debug panel shows. */
    extra: [],
  },
};
