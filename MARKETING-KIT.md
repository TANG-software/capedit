# Vitar Edit — launch copy, ready to paste

Written to be posted as-is. Each platform has its own norms; do not cross-post the
same text, it reads as spam and gets you removed.

## The one-line positioning

> A free video editor that opens in your browser. No account, no watermark, works
> offline, and your footage never leaves your device.

## Show HN (Hacker News)

**Title:** Show HN: Vitar Edit – a video editor that runs in the browser

**First comment:**
I built this because every editor I tried wanted either a subscription, a
watermark, or a phone good enough to run it. This one is a single page of
JavaScript: multi-track timeline, auto captions with word-level highlighting,
transitions, picture-in-picture, and 1080p export.

Two things were technically interesting. Captions run on-device with Whisper
compiled to WASM, so the audio is never uploaded. And noise removal needed more
than spectral subtraction — a high-pass plus a gated expander took it from 72% to
93% noise removed.

Known gaps: export is real-time (WebCodecs support is built but not wired yet),
there is no keyframe UI beyond the properties panel, and the content library is
empty. Happy to answer anything.

## r/VideoEditing

**Title:** I built a free browser editor — no watermark, no signup, works offline

I'm 14 and I built this after school because every free editor either watermarks
the export or needs an account. It runs entirely in the browser:

- multi-track timeline with filmstrips and waveforms
- auto captions with word-level highlighting you can edit
- 40 transitions, picture-in-picture, crop with draggable corners
- noise removal on device
- 1080p export, no watermark

Everything stays on your device — no upload, no account. It installs as an app
(Android APK or Add to Home Screen on iPhone).

Would genuinely like feedback on what is missing. [link]

*Check the sub's self-promo rules before posting; many require a comment history
first. Post the honest version, answer every reply.*

## r/IndianStartups

**Title:** Built a free video editor at 14 — looking for honest feedback

Context: mid-range Android, Indian data. Every editor I tried was unusable or
wanted a subscription. So I built one that runs in a browser tab.

It is free, has no watermark, works offline, and collects nothing. The bet is
that Indian-language captions are the gap nobody has filled properly.

What I want: people to break it. [link]

## Discord

> **Vitar Edit** — free video editor that runs in your browser
> No signup, no watermark, works offline. Captions on device, 40 transitions,
> picture-in-picture, 1080p export.
> Try it: [link]
> Feedback welcome — especially if something breaks.

## Product Hunt

**Tagline:** The free video editor that opens in your browser
**Description:** Multi-track timeline, on-device auto captions, 40 transitions,
picture-in-picture and 1080p export — no account, no watermark, no install. Works
offline, and your footage never leaves your device.
**First comment:** Built by a 14-year-old in India, after school, because every
alternative wanted a subscription or a watermark. Ask me anything about how the
on-device captions work.

## 60-second demo video script

1. **0–5s** — open the site, project appears instantly. "No install, no signup."
2. **5–15s** — drag in a phone video, trim by dragging the edge.
3. **15–30s** — Auto caption. Point at the word highlight moving as it plays.
   "Captions run on your device. Nothing is uploaded."
4. **30–45s** — pick a 1:1 crop, drag a corner, add a transition, add a PiP.
5. **45–55s** — Export, toggle the watermark off. "Free, no watermark."
6. **55–60s** — "Vitar Edit. In your browser."

## What not to do

- Do not post the same text to five subreddits on the same day. It gets flagged.
- Do not ask for upvotes anywhere. It gets the post removed and the account banned.
- Do not claim "best editor in the world". Claim what is true: free, private,
  offline, no watermark.

---

# Discord launch — video editors server

**Read #rules and the pinned "BEFORE YOU POST — ROLES & RULES" message first.** Most
servers like this one restrict self-promo to a single channel, once, and some require
you to pick a tag. Posting the same text in several servers on the same day gets you
kicked.

**Know the room:** #editor-ads in a 155k editor server is full of editors selling
their own services. They are not your buyer — but they are the people who get asked
"what do you edit with?", so pitch it as a tool for their workflow, not as a job ad.

## Main post

> **I built a free browser video editor — no watermark, no signup, works offline**
>
> I'm 14 and I built this after school because every free editor either watermarks the
> export or makes you sign up for an account. It runs in a browser tab, nothing to install.
>
> What it actually does:
> • Multi-track timeline with filmstrips and waveforms
> • Auto captions with word-level highlighting you can edit — runs on your device, nothing uploaded
> • 40 transitions, picture-in-picture, crop with draggable corners
> • Face-tracking auto-reframe, the camera-lock effect Shorts use
> • Noise removal, 1080p export, no watermark
>
> Free, and it stays free. Everything stays on your device — no account, no upload, works offline.
>
> 🔗 https://tang-software.github.io/capedit/
>
> Happy to hear what's missing. I'm actively building it.

## Short version (for servers that dislike walls of text)

> **Free browser video editor — no watermark, no signup, works offline**
> Multi-track timeline, auto captions with word-level highlighting, 40 transitions,
> picture-in-picture, face-tracking auto-reframe. Runs in a tab, nothing to install,
> nothing uploaded. https://tang-software.github.io/capedit/

## One-liner (for #general or a link drop)

> Made a free browser video editor — no watermark, no signup, works offline:
> https://tang-software.github.io/capedit/

## Replies you will get, and what to say

**"Is it really free / what's the catch?"**
> No catch and no account. No watermark, no export limit. There are small ads on the
> home screen, and you can turn them off for 14 days by inviting two friends. That is
> the whole business model.

**"How is this different from CapCut?"**
> It runs in the browser, so there's nothing to install, it works offline, and nothing
> you import is uploaded. CapCut is more powerful — it has a stock library and a plugin
> store I can't match. Mine is faster to open and private.

**"Does it do 4K?"**
> 1080p today. 4K depends on the device; it's on the list.

**"Can I use it for client work?"**
> Yes. No watermark, no attribution required, no licence fee.

**"It's slow / it broke"**
> Tell me what device and what you were doing and I'll fix it — I'm the only developer,
> so it goes straight to me.
