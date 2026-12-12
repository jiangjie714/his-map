# stats.deanchen.me — anonymous click counter

A write-only Cloudflare Worker that receives batched counts from `js/atlas_track.js` and stores them in Workers Analytics Engine (dataset `jiangshan_clicks`).

## What is collected

Each data point is one counter from one page view:

| Column | Meaning | Example |
| :-- | :-- | :-- |
| `blob1` | kind (see below) | `btn` |
| `blob2` | name | `act-step-next`, `story:anshi` |
| `blob3` | UI language | `zh`, `zh-tw`, `en` |
| `blob4` | viewport bucket | `d` (> 900 px), `t` (≤ 900 px), `m` (≤ 640 px) |
| `blob5` | country from Cloudflare (`request.cf.country`) | `CN` |
| `blob6` | traffic source — a fixed referrer bucket, or a slug from `utm_source` (never a raw URL) | `baidu`, `wechat`, `direct`, `github` |
| `blob7` | entry kind (what kind of link the visitor landed on) | `home`, `person`, `year`, `quiz` |
| `double1` | count in that batch | `2` |

`blob6` / `blob7` are optional in the request for backward compatibility with older cached tracker files; missing or malformed values are stored as `unknown`. `utm_source` takes precedence over the referrer bucket, so campaign links such as `?utm_source=xhs` are attributable.

The three kinds:

- **`btn`** — clicks on a named control inside `#atlas-shell`, `#quiz-poster-modal`, or `#feedback-modal` (ignoring external browser-extension DOM). The name is the element's `data-track`, else its `id`, else `c.<first class>`, else `<tag>.<id of the nearest ancestor>` (e.g. `li.milestone-list` for a row in the chronicle pane). High-volume close/clear controls (`c.ep-close`, `act-close-*`, `act-clear-search`, `c.sg-close`) and buttons duplicated by `feat` hooks (`c.band-cell`, `act-challenge`, `c.tt-trace-btn`) are ignored, and drags (panning the map, scrubbing the timeline) are not counted.
- **`feat`** — a feature was opened: `person:<key>`, `multi:<keys>`, `story:<key>`, `relic:<key>`, `place_card`, `polity:<key>` / `polity:other` / `polity:era`, `timeline_zoom`, `dyn:<key>` (intentional timeline dynasty visit, deduplicated once per page session and ignoring landing default, autoplay, quiz jumps, and mid-drag pass-throughs), `quiz_start`, `quiz_finish`, `search:<result kind>`. Counted once per open, not per internal call: the app re-invokes these methods when lazy bundles finish loading and on every year change. Returning to a chronicle from a place card is not a new open. A view restored from a deep link counts as one open.
- **`entry`** — what kind of link the visitor landed on: `home`, `year`, `person`, `multi`, `event`, `place`, `polity`, `quiz`, `search`, `embed`.

No cookies, no local storage, no IP addresses, no search text, no coordinates, no raw referrer URLs. Referrers are reduced to a fixed bucket list in the browser before transmission; anything unrecognised becomes `other`. Tallies flush on `visibilitychange` (`hidden`) and `pagehide` (with a 10-minute safety timer) so long sessions do not split rows every minute. The tracker is off outside `deanchen.me` and when Do Not Track or Global Privacy Control is enabled. Visitors with a content blocker may not be counted.

## Who can reach it

The endpoint is public by necessity (every visitor's browser posts to it), but it is write-only:

- Only `POST /e` is accepted; everything else returns 404, so nothing can be read through it.
- Requests whose `Origin` (or, if absent, `Referer`) is not `deanchen.me` get 403.
- Bodies over 4 KB, more than 60 events, malformed names, or unknown kinds are dropped; one event's count is capped at 200.
- Reading the data requires a Cloudflare API token with **Account Analytics: Read**.

Like any client-side analytics, someone determined could still forge counts by replaying requests with a spoofed `Origin`. For extra protection, add a Cloudflare WAF rate-limiting rule on `stats.deanchen.me` (e.g. 30 requests / 10 s per IP).

## Test

```bash
node workers/stats/test.js   # zero dependencies; also runs in CI
```

## Deploy

```bash
cd workers/stats
npx wrangler login      # once, opens the browser
npx wrangler deploy     # creates stats.deanchen.me (Custom Domain); the dataset appears on first write
```

Until the Worker is deployed the site's beacons simply fail; nothing on the page depends on them.

## Query

```bash
curl "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  --data "SELECT blob1 AS kind, blob2 AS name, SUM(_sample_interval * double1) AS clicks
          FROM jiangshan_clicks
          WHERE timestamp > NOW() - INTERVAL '7' DAY
          GROUP BY kind, name ORDER BY clicks DESC LIMIT 50"

# Which channels bring visitors, and what do they do?
curl "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  --data "SELECT blob6 AS source, blob7 AS entry, blob1 AS kind, blob2 AS name,
                 SUM(_sample_interval * double1) AS clicks
          FROM jiangshan_clicks
          WHERE timestamp > NOW() - INTERVAL '30' DAY
          GROUP BY source, entry, kind, name
          ORDER BY clicks DESC LIMIT 100"
```

## Weekly operating report

The three numbers worth tracking every week, per the growth plan. Column mapping:
`blob1` kind (`btn`/`feat`/`entry`), `blob2` name, `blob3` lang, `blob4` width(`d`/`t`/`m`),
`blob5` country, `blob6` source, `blob7` entry, `double1` count.

**1. Where do visits land?** (`entry` share)

```sql
SELECT blob7 AS entry,
       SUM(_sample_interval * double1) AS visits,
       ROUND(100 * SUM(_sample_interval * double1) /
             SUM(SUM(_sample_interval * double1)) OVER (), 1) AS pct
FROM jiangshan_clicks
WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob1 = 'entry'
GROUP BY entry ORDER BY visits DESC
```

**2. Quiz funnel** — the only multi-step conversion we have.

```sql
SELECT SUM(CASE WHEN blob2 = 'quiz_start' THEN _sample_interval * double1 ELSE 0 END) AS starts,
       SUM(CASE WHEN blob2 = 'quiz_finish' THEN _sample_interval * double1 ELSE 0 END) AS finishes,
       ROUND(100 * SUM(CASE WHEN blob2 = 'quiz_finish' THEN _sample_interval * double1 ELSE 0 END) /
             NULLIF(SUM(CASE WHEN blob2 = 'quiz_start' THEN _sample_interval * double1 ELSE 0 END), 0), 1) AS finish_pct
FROM jiangshan_clicks
WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob1 = 'feat'
```

**3. Feature pulls per visitor by channel** — is a channel's traffic actually engaged?

```sql
WITH v AS (
  SELECT blob6 AS source, SUM(_sample_interval * double1) AS visitors
  FROM jiangshan_clicks
  WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob1 = 'entry'
  GROUP BY source
), f AS (
  SELECT blob6 AS source, SUM(_sample_interval * double1) AS feats
  FROM jiangshan_clicks
  WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob1 = 'feat'
  GROUP BY source
)
SELECT v.source, v.visitors, IFNULL(f.feats, 0) AS feats,
       ROUND(IFNULL(f.feats, 0) / NULLIF(v.visitors, 0), 2) AS feats_per_visit
FROM v LEFT JOIN f USING (source) ORDER BY feats_per_visit DESC
```

**Breakdown of which features get used** (find what to double down on):

```sql
SELECT blob2 AS feature, SUM(_sample_interval * double1) AS uses
FROM jiangshan_clicks
WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob1 = 'feat'
GROUP BY feature ORDER BY uses DESC LIMIT 30
```

> `entry` counts page visits (not unique people — there are no cookies or IDs, by design),
> so "per visitor" above really means "per visit". Mobile vs. desktop: `blob4` `d`/`t`/`m`.

## Limits

Analytics Engine keeps 90 days of data. The Workers Free plan includes 100k requests per day, and Analytics Engine 100k data points written and 10k queries per day. A page view sends one request per flush and writes one data point per distinct name it touched, so a busy day can exceed the free write allowance; check usage in the Cloudflare dashboard after the first few days.
