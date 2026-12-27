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
app and passes read-only requests on to your Paperless instance. Nothing about
your documents is sent anywhere else.

> [!WARNING]
> **With `PAPERLESS_API_TOKEN` set, anyone who can reach the container can read
> and download all your documents without signing in.**
> Leave it unset and sign in instead, or put a login (Authelia, Authentik,
> tinyauth, ...) in front of the container and use the token of a Paperless user
> who may only view. See [Skipping the sign-in](#skipping-the-sign-in).

## Features

**Finding documents**

- **The archive edge**: a strip showing every document by month, like looking at
  a stack of paper from the side. Drag across it, or pick a year, to filter
- One set of filters above both tabs: any field, tags and options picked from
  lists with counts, alternatives with "or", exact days or periods such as "this
  year". Filters are part of the address, so reload, back and bookmarks work
- **Saved views** keep filters, search, sorting and, if you like, columns
- A table with a column for every custom field, totals per currency for
  everything or for the rows you tick, and a CSV export with plain numbers. On a
  phone it becomes a list
- Search titles and metadata at once, and the text inside documents with one more
  click. It forgives typos in names and understands amounts as you write them
- A click opens the document with all its pages, its key facts on top. Related
  documents, tags and categories in there can be clicked too, and every sender
  has a page of their own
- **Inbox review**: one document at a time, with what is missing or unusual, and
  a link to edit it in Paperless
- Shortcuts for the keyboard; `?` lists them

**Dashboards**

- Several dashboards, each with its own cards and, if you like, its own filter.
  The first ones are chosen from the metadata your archive actually uses
- Cards: bars, lines, areas and pies, a single number compared with the previous
  period, pivot tables, this year against last year, largest documents, lists,
  an activity calendar, metadata quality, and text
- **What needs attention**: overdue and due soon, the inbox, missing metadata,
  possible duplicates, missing receipts and unusual amounts, most urgent first
- **Recurring costs** with the months that have no receipt, **deadlines** with
  notice periods and a calendar file, and **budgets** per category
- Cards only change after *Edit dashboard*, and every change can be undone
- Group by any field, by day, week, month, quarter or year, by ranges of a
  number, or by a **tag set** you define. Split by a second one
- **Every number opens the documents behind it**, "Other" and "No value"
  included. Every chart can be shown as a table and exported as CSV or image

**Honest totals**

- Different currencies are never added up. Show the most common one, each one
  separately, or convert with exchange rates you enter, paste or load from the
  European Central Bank
- Say which documents are income, and cards show income, expenses or the difference
- What a number leaves out is written next to it: documents without a value, in
  another currency, without a rate, or excluded by you
- Leave copies out of all totals, and count linked documents (an invoice, its
  receipt, its reminder) only once
- A report of the current selection to print, save as PDF or export as CSV, also
  as one ZIP file with all original documents, for example for a tax adviser

Nothing about your archive is built in: no field, tag, category or currency is
assumed to exist.

## Try it without your documents

```bash
npm install
npm run demo
```

opens an invented archive at `http://localhost:9100`.

## Local development

```bash
npm install
npm run dev
npm test            # calculations, on an invented archive
npx playwright install chromium-headless-shell   # once
npm run test:e2e    # the app in a browser, including accessibility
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
then read and download the documents**, with no sign-in of their own. Only use this behind your own login or on a network where everyone may read
everything, and use the token of a Paperless user that has view permissions only.

### Sharing a setup

Dashboards, views, columns, rules and currencies are kept in the browser.
Settings, *Export and import* writes them to one JSON file, which any other
browser can load after showing what would change. The file refers to fields and
tags by name, holds no documents and never contains a token.

To give every browser the same starting point, mount that file as
`/config/insights.json`:

```yaml
    volumes:
      - ./config:/config:ro
```

- A person's own changes win over the mounted file, which wins over the defaults.
  When the file changes, the app shows what is new and lets them take it over
- That goes setting by setting: whoever changes one dashboard keeps their own
  set of dashboards, but still gets new views from the file
- *Reset* returns to the mounted file
- Names not found in Paperless are listed when the app opens, the rest still works
- Everyone who can reach the container can read this file, signed in or not

The format is described by [docs/insights.schema.json](docs/insights.schema.json),
which editors use for completion and checking. A short example:

```json
{
  "$schema": "https://raw.githubusercontent.com/jwlay/paperless-insights/main/docs/insights.schema.json",
  "version": 1,
  "baseCurrency": "EUR",
  "rates": [{ "currency": "USD", "period": "2025", "rate": 0.89 }],
  "excluded": [{ "field": "Tags", "op": "anyOf", "values": ["Copy"] }],
  "tagSets": [{ "name": "Topics", "tags": ["House", "Car", "Health"] }],
  "requiredMetadata": [
    { "when": [{ "field": "Type", "op": "anyOf", "values": ["Invoice"] }], "fields": ["Amount"] }
  ],
  "dashboards": [
    {
      "name": "Spending",
      "cards": [
        {
          "kind": "chart",
          "title": "By topic",
          "groupBy": { "field": "set:Topics" },
          "measure": { "agg": "sum", "field": "Amount" }
        }
      ]
    }
  ]
}
```

### What the container passes on

GET requests for documents, correspondents, types, storage paths, tags, custom
fields, thumbnails, previews and the document files (for the ZIP file), and
Paperless's sign-in endpoint. Everything else is refused, so the app cannot change anything in Paperless.
[docker/test-proxy.sh](docker/test-proxy.sh) checks this against a running container.

There is one optional exception to "nothing is sent anywhere": the button *Load
monthly averages from the European Central Bank* in the currency settings. Your
browser then asks the bank's public website directly, naming currency codes and
the first month needed, nothing about documents. It never happens by itself.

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

Every field defined in Paperless shows up by itself as a column, a filter and
something to group by. For totals and money charts, use a field of the type
"Monetary". It is recognised by its type, so it can have any name and there can
be several.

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
  api/          Paperless REST client, pagination, loading the archive
  models/       Normalized document model
  parsing/      Custom field values by data type
  core/         Everything that calculates, without any interface: filters,
                totals, grouping, metadata quality, settings and their schema
  context/      Settings, filters and selection shared by the whole app
  components/   Sign-in, archive edge, filter bar, table, document panel, dialogs
  dashboard/    Cards, their dialog, and chart drawing with ECharts
  grid/         Table columns
  pages/        The dashboard page
  lib/          Connection and sign-in, formatting
e2e/            Browser tests and the invented archive they use
docker/         Container configuration and its test
```

## Tech stack

React, TypeScript, Vite, AG Grid Community, Tailwind CSS, shadcn/ui, TanStack
Query, Apache ECharts, nginx. No backend, no build-time coupling to any specific
Paperless instance or custom field.

## Limitations

- The interface is in English. Dates, numbers and the first day of the week
  follow the browser or your choice in the settings.
- Typos are forgiven in the names of senders and tags, not in the text of documents.
- The report inside the ZIP file consists of pictures of its pages, so its text
  can't be searched. The CSV file next to it can.
- The ZIP file is put together in the browser's memory, so do large archives year
  by year. 4 GB is the limit.
- The app can be installed on a phone but needs a connection; no documents are
  stored on the device.
- Setups are kept per browser. The app cannot write to the mounted file, so
  sharing a change means exporting it and replacing that file.
- Possible duplicates and recurring costs are recognised from metadata, so treat
  them as hints.
