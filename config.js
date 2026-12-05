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

    /* Adsterra. Each unit keeps its own switch. */
    adsterra: {
      on: true,
      socialBar: { on: true, src: 'https://bauval.org/14/4c9c11fbf7c40e13fe062d43f81a7481' },
      /* Back on — it was the only unit actually filling. The creatives it served
         were dating and gambling spam, so ask your Adsterra manager to exclude
         the adult and gambling categories for this zone. */
      native: {
        on: true,
        src: 'https://bauval.org/21/20ccb25145042dccf777bb0e88884196',
        container: 'container-20ccb25145042dccf777bb0e88884196',
      },
      banner: {
        on: true,
        key: 'b2ae43dc84a514bcced812a29ec35f79',
        src: 'https://bauval.org/22/b2ae43dc84a514bcced812a29ec35f79',
        width: 300,
        height: 250,
      },
      /* Two smartlinks. They alternate on every placement so both collect
         traffic, and every one is labelled "Try this". */
      smartlinks: [
        'https://araplhn.org/4/359b2b6dccca1f1b1e2805cdc7d85484',
        'https://asiafilm.org/4/0dc3f256ec7ff6493ed6070fd47a3fbc',
      ],
      smartlink: 'https://araplhn.org/4/359b2b6dccca1f1b1e2805cdc7d85484',

      /* stack a native banner directly under the sticky "Try this" strip */
      nativeStrip: true,

      /* an ad card inside the media grid, always in the second slot */
      mediaCard: true,
    },

    /* How often the ad slots rebuild themselves, in seconds.
       30 is the floor the code will accept. 60 is the safe setting; 120 is the
       conservative one. Rebuilding an ad generates a fresh impression, so a
       short interval is exactly what fraud detection looks for — Adsterra and
       every other network can treat it as invalid traffic and close the account.
       Leave this at 60 unless your account manager tells you otherwise. */
    refreshSeconds: 60,

    /* Monetag — off now that Adsterra is in. Flip back any time. */
    push: { on: false, src: 'https://5gvci.com/act/files/tag.min.js?z=12404392' },
    inpage: { on: false, zone: '12404397', src: 'https://nap5k.com/tag.min.js' },
    vignette: { on: false, zone: '12404398', src: 'https://n6wxm.com/vignette.min.js' },
    direct: 'https://araplhn.org/4/359b2b6dccca1f1b1e2805cdc7d85484',

    /* Any other network's tags go here — Adsterra, PropellerAds, whatever.
       Each entry is injected exactly like the Monetag ones, with the same
       retry and the same ?ads=debug readout. Paste as many as you need:
         extra: [{ key: 'adsterra-socialbar', src: 'https://...' }]
       key only has to be unique; it is what the debug panel shows. */
    extra: [],
  },
};
