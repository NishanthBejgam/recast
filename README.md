# ReCast — one post, every channel

Live: **https://recast.yourcardjourney.store**

Paste the post you wrote for X on the left, press **Convert**, and the right pane
shows the same post the way WhatsApp, Instagram, LinkedIn, Reddit and Threads each expect it —
drawn inside a mock of that platform so you always know which one you are copying for.

Everything runs in the browser. Nothing is uploaded; the draft and your sign-off
settings live in `localStorage` on your own device.

## What each version does

| Platform  | Formatting applied |
|-----------|--------------------|
| WhatsApp  | `*bold*` headline and labels, `*₹ / %*` figures, coupon codes in ```` ```mono``` ````, links on their own `👉` line, hashtags dropped, italic sign-off |
| Instagram | No links (replaced with "🔗 Link in bio"), `Label ➜ value`, `✔️` bullets, sign-off, then `. . .` and up to 30 hashtags (yours + defaults) |
| LinkedIn  | 𝗨𝗻𝗶𝗰𝗼𝗱𝗲-𝗯𝗼𝗹𝗱 hook line, `→` bullets, links kept, sign-off, at most 5 hashtags |
| Reddit    | Separate **title** (emoji and tags stripped) and Markdown **body**: `Label: value` runs become a table, `**bold**` figures, `` `CODE` ``, no hashtags, no sign-off |
| Threads   | Plain text cut into posts of up to 500 characters, links kept, one topic picked by `topics.js` (Credit Cards India, Travel Threads, Points and miles or Personal Finance India) |

The parser recognises: the first line as the headline, `Label: value` lines,
bullet lines (`-`, `•`, `✅`, `1.` …), bare link lines, hashtag-only lines,
`₹ / Rs / %` amounts and `Code: XXXX` coupons. `Ctrl+Enter` converts; keys `1–5`
switch tabs once converted.

## Files

- `index.html`, `style.css`, `app.js` — the whole app, no build step
- `favicon.svg`, `yourcardjourney.png` — branding
- `CNAME` — custom domain for GitHub Pages (do not delete)

## Deploy

GitHub Pages serves `main` at `/`. Push to `main` and it is live in about a minute.

## Cross-device sync (optional)

Set the same **Sync code** (⚙ → Sync code) on every device. The post, the lock and the
posted ✓s then follow you — convert on the desktop, open the phone and it is already
locked with the same progress. Backed by `worker/worker.js`, a Cloudflare Worker + KV at
`https://recast-sync.yourcardjourney.workers.dev` (deploy from `worker/` with
`npx wrangler deploy`). The code never leaves the device: its SHA-256 names the room.
Anyone who knows the code shares the room, so pick something private. Rooms expire after
30 days without a write. Leave the field blank to stay device-local.

## Post to Threads and LinkedIn (owner only)

`worker/post.js` (Worker `recast-post`) publishes through Buffer's API, with an optional
picture: the Threads chain to @ycjofficial and the LinkedIn version to the YourCardJourney page. One bar above the tabs sends to all the
ticked places at once. The Worker can also post to X, but the page does not offer it: X is
posted by hand. Deploy from `worker/` with
`npx wrangler deploy --config wrangler.post.toml`; the key is the secret `BUFFER_API_KEY`.
The bar appears only on devices that opened the private `#pair=` link once. The Worker
stores just the hash of that token, and refuses any channel that is not one of these three.
