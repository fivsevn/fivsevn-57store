# Store entrance

The portrait display starts at System (05,07) in the store. Receipt and CCTV are local. The FS-57 terminal opens L1 and L2. Both are virtual. The centre of L2 is empty. Leaving the terminal retains the last reading in memory until the page is reloaded.

Blog opens the three-month Persistence view. Each peak corresponds to an exact public publication time, in UTC+8. The build embeds `store/persistence.json` in the home page, with no client requests to GitHub or external services. The existing publishing workflow attempts one refresh per week from Monday 08:00 Asia/Shanghai. A failed read retains the previous snapshot and the next run retries. For a local refresh from the four checked-out blog repositories run `python scripts/persistence.py --root "$HOME/Documents/GitHub" --force`. Normal local builds work offline.

The interior assets remain available for the street. The street template references its own 672 × 1708 PNG, with the first 12 hex digits of its SHA-256 digest in its file name.

## Build and browser checks

Use the root Python requirements. Build outside the source tree if the checkout
is in a cloud-synced folder:

```sh
python scripts/build.py --output /tmp/57store-preview
python scripts/check.py --output /tmp/57store-preview
npm ci --ignore-scripts
npx playwright install chromium
STORE_PREVIEW_DIR=/tmp/57store-preview npm run test:store
python -m http.server 8057 --directory /tmp/57store-preview
```

Browser checks cover the terminal at phone and desktop sizes, the street return link and direct access to the receipt, SYS and CCTV. CI also builds a project-path preview.
