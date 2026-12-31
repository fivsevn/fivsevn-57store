# 57 Store entrance

The shop exterior is a 1902 × 827 WebP illustration. The street's automatic doors still look onto a separate 672 × 1708 PNG of the interior. Each file name includes the first 12 hex digits of its SHA-256 digest. The source URLs live in `store/page.html` and `street/page.html` respectively. The build checks them before replacing the output.

Each native link in the illustrated guide has two hit areas, a labelled icon and a landmark in the scene. The landmark is a child of the link, so keyboard users encounter each destination only once. The labels form a single column on narrow screens. Reduced motion turns off transitions. JavaScript only updates the visitor's local clock.

| Landmark | Label | Destination |
|---|---|---|
| Bicycle | 街道 · Street | `/street/` |
| Glass doors | 小票 · Receipt | `/receipt/` |
| Swallows | 随记 · Flux | https://flux.fivsevn.com/ |
| Coffee board | 食记 · Savour | https://savour.fivsevn.com/ |
| Vending machine | 日志 · SYS | `/sys/` |

The coordinates in `style.css` use the width of the illustrated guide as their unit on both axes. Update the independent landmark coordinates in `tests/test_store.mjs` when changing the composition.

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

Browser checks cover the links, street round trip, reduced motion, keyboard and touch at mobile and desktop sizes. CI also builds a project-path preview.
