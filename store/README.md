# Store entrance

The root page shows only “Under renovation” on a dark background. The receipt is available directly at `/receipt/`. The interior assets remain available for the street and for future use. The street template references its own 672 × 1708 PNG, with the first 12 hex digits of its SHA-256 digest in its file name.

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

Browser checks cover the notice at phone and desktop sizes, the street return link and direct access to the receipt, SYS and CCTV. CI also builds a project-path preview.
