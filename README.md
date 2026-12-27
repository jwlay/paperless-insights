# Paperless Insights

A general-purpose, read-only analytics frontend for
[Paperless-ngx](https://docs.paperless-ngx.com/). Paperless remains the single
source of truth for all documents — this app only reads metadata through the
Paperless REST API to make filtering, grouping, and charting your documents
easier than the stock Paperless UI.

It works with **whatever custom fields you've defined in Paperless** — text,
select, boolean, date, integer/float, or monetary — surfacing each one as a
grid column, a filter, and a dimension or metric you can chart. It doesn't
assume any particular field exists; if you have a monetary custom field (e.g.
for tracking invoice amounts), the grid and dashboard additionally get
currency-aware totals and expense-style charts for it, but that's one
capability among general-purpose ones, not the app's whole premise.

**There is no backend to run.** The container is a plain nginx that serves the
app and passes read-only requests on to your Paperless instance. Nothing is
sent anywhere else.

## Features

- **The archive edge**: a strip showing every document by month, like looking at
  a stack of paper from the side. Drag across it, or pick a year, to filter
  everything below. Searching lights up where the matches are
- Full document grid with sorting, column filters, search and CSV export. Click
  a row for all its metadata and a preview of the first page
- **Every custom field you've defined in Paperless becomes its own grid column**
  automatically. Columns your archive never fills start hidden, as do all but
  the four most used custom fields; the Columns menu remembers your changes
- Views for recent additions, the inbox and missing metadata, plus **saved
  views** that keep your filters, dates, sort order and search under a name
- Missing metadata means a document without a correspondent or type (if your
  archive uses them at all), or with a custom field attached but left empty
- Totals per monetary field and currency, always for the documents shown
- A Dashboard (charts via [Apache ECharts](https://echarts.apache.org/)) that
  follows the same filters, with the latest documents shown as page previews.
  The default charts are chosen from the metadata your archive actually uses
- **Dashboard charts are fully customizable, editable, and reorderable**: add
  a chart by picking what to group by (any built-in field — correspondent,
  tag, document type, storage path, year, month — or any custom field you've
  defined), what to measure (document count, or the sum of any numeric
  custom field), and a visual — bar, line, pie, a two-dimension stacked bar,
  or a GitHub-style activity calendar heatmap. A live chart preview and a
  plain-English summary sentence show exactly what you're about to get
  before you add it. Existing charts can be edited (same dialog, pre-filled)
  or reordered, not just added/removed
- Tag pills rendered with their actual Paperless colors
- Preserves original currencies — no forced conversion; any chart or total
  based on a monetary field is scoped to one currency at a time
- Dark mode, following your OS/browser preference automatically

## Local development

```bash
npm install
npm run dev
```

The dev server talks to Paperless straight from the browser, so add
`http://localhost:5173` to Paperless's `PAPERLESS_CORS_ALLOWED_HOSTS`.

## Configuration

| Env var | What it does |
|---|---|
| `PAPERLESS_URL` | Address of Paperless **as seen from the container**. In the same Docker network, use the service name, e.g. `http://paperless-webserver:8000` |
| `PAPERLESS_PUBLIC_URL` | Address you open Paperless with, used for links. Only needed if `PAPERLESS_URL` is internal |
| `PAPERLESS_API_TOKEN` | Optional. Skips signing in altogether, see below |
| `PAPERLESS_TLS_VERIFY` | Set to `false` if Paperless uses a self-signed certificate |

### Signing in

Sign in once with your Paperless username and password (and authenticator code,
if you use one), or with an API token. The password goes to Paperless and is not
stored. The resulting token is kept in an HttpOnly cookie, which lasts 400 days
and is renewed on every visit. Serve the app over HTTPS if it is reachable from
outside your network.

If you only sign in to Paperless through single sign-on, use an API token: open
your profile from the user menu in Paperless and copy it from there.

### Skipping the sign-in

With `PAPERLESS_API_TOKEN` set, the container signs in by itself. The token is
never sent to the browser, but **everyone who can open Paperless Insights can
then read the documents' metadata, previews and text**. Only use this behind
your own sign-in (Authelia, Authentik, tinyauth, ...) or on a private network,
preferably with the token of a Paperless user that has view permissions only.

### What the container passes on

GET requests for documents, correspondents, types, storage paths, tags, custom
fields and thumbnails, and Paperless's sign-in endpoint. Everything else is
refused, so the app cannot change anything in Paperless.

### Without PAPERLESS_URL

The browser then talks to Paperless directly and asks for its address. This
needs the app's origin in `PAPERLESS_CORS_ALLOWED_HOSTS`, needs `/api/*` to
bypass any auth proxy, and keeps the token in `localStorage`, which some
browsers clear (Safari after seven days without a visit).

### If it doesn't connect

The app says what went wrong. The usual causes:

- **Could not reach Paperless**: the container can't open `PAPERLESS_URL`. A
  public address often doesn't work from inside the network; put both containers
  in one Docker network and use the service name.
- **Paperless redirected the request**: an auth proxy sits in between. Use the
  internal address as above.
- **HTTP 400**: set `PAPERLESS_PUBLIC_URL` to the address Paperless knows itself by.

### Custom fields

No setup is required to get custom fields into the grid — every field
defined in Paperless (Settings → Custom Fields) shows up automatically as a
column, filterable and sortable like any other.

If you want currency-aware totals and money-flavored dashboard charts, create
a custom field with **type "Monetary"** (call it anything — "Total Amount",
"Invoice Amount", whatever). The app detects it **by its type**, not by name
or a hardcoded ID, so you can rename or add more than one. Populate it on
your documents with the amount, e.g. `25.11 USD` — Paperless stores this as a
currency + number pair (`USD25.11`), which is what this app parses. Fill it
in manually per document, or automate it with a Paperless workflow/
consumption template.

Other field types are handled too: boolean fields show as Yes/No, select
fields resolve to their option label, dates and text are shown as-is.

## Docker deployment

### Quickstart (published image)

Every push to `main` builds and publishes an image to GitHub Container
Registry via `.github/workflows/docker-publish.yml` —
`ghcr.io/jwlay/paperless-insights:latest`. You don't need the source on your
server at all, just the compose file:

```bash
curl -O https://raw.githubusercontent.com/jwlay/paperless-insights/main/docker-compose.yml
curl -O https://raw.githubusercontent.com/jwlay/paperless-insights/main/.env.example
mv .env.example .env   # set PAPERLESS_URL

docker compose pull
docker compose up -d
```

To update later: `docker compose pull && docker compose up -d`.

Tags published by the workflow:

| Tag | When |
|---|---|
| `latest` | Every push to `main` |
| `vX.Y.Z` | Pushing a `vX.Y.Z` git tag (e.g. `git tag v1.0.0 && git push --tags`) |
| `sha-<commit>` | Every build, for pinning to an exact commit |

If pulling fails with a permission error the first time, the package may need
its visibility set to public: repo → **Packages** → `paperless-insights` →
Package settings → Change visibility. This is usually only needed once.

### Building locally instead

If you're developing against the Dockerfile itself rather than pulling the
published image:

```bash
cp .env.example .env
docker compose build   # uses the `build: .` line — see docker-compose.yml
docker compose up -d
```

Either way, the image builds a static production bundle and serves it with
nginx (`Dockerfile`, `docker/nginx.conf`). `docker/entrypoint.sh` regenerates
the proxy settings at container start, so changing an env var only needs a container restart — not a rebuild or a re-pull.

`docker-compose.yml` maps port `8080` by default. If you sit services behind
a reverse proxy, `docker-compose.yml` includes a commented-out example for
Traefik with a forward-auth middleware — swap in whatever proxy and auth
setup (or none) you actually use; a plain `ports:` mapping with your own
reverse proxy config in front works just as well.

## Project layout

```
src/
  api/          Paperless REST client + pagination + TanStack Query hooks
  models/       Normalized document model (every custom field parsed generically)
  parsing/      Per-data-type custom field parsing (monetary/integer/boolean/select/...)
  components/   Shared UI (sign-in, archive edge, grid, document panel, menus)
  grid/         AG Grid column definitions (one per custom field, built dynamically), cell renderers, saved-views storage
  dashboard/    Grouping/aggregation, chart config + option builders, ECharts wrapper
  pages/        Top-level pages (Dashboard)
  context/      Filters and selection shared by the overview, grid and Dashboard
  lib/          Connection and sign-in, formatting, shadcn utils
```

## Tech stack

React, TypeScript, Vite, AG Grid Community, Tailwind CSS, shadcn/ui, TanStack
Query, Apache ECharts, nginx. No backend, no build-time coupling to any specific
Paperless instance or custom field.

## Limitations

- AG Grid Community doesn't include row grouping, pivoting, or Integrated
  Charts (all Enterprise-only) — the Dashboard tab's grouping/charts are
  computed client-side in plain TypeScript and rendered with ECharts, not
  native AG Grid features.
- No cross-currency conversion; any chart or total based on a monetary field
  is scoped to one currency, and only counts documents with a value in that
  currency for that field.
- Saved views capture dates, column filters, sort and search text, not a full custom query builder.
- Possible duplicates are not shown: Paperless only reports them for one
  document at a time, not in its document list.
