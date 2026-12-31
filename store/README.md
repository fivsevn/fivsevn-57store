# Store interior

The two 672 × 1708 image exports in `store/assets/` share one projection and five link positions. The GIF loops at 120 ms per frame. The still PNG also supplies the view through the shop doors on the street. File names include the first 12 hex digits of the SHA-256 digest. When replacing either export, update its path in `store/page.html`.

The browser respects reduced motion unless the URL explicitly ends in `#motion`. The room scales up to 920 CSS pixels wide, with vertical scrolling. Its native links work with touch, keyboard and JavaScript disabled. CSS places each link by its centre as a percentage of the image.

| Object | Centre in source pixels | Destination |
| --- | --- | --- |
| Automatic doors | 341, 99 | `/street/` |
| Receipt printer | 128, 347 | `/receipt/` |
| Freezer packet | 426, 435 | https://flux.fivsevn.com/ |
| Noodle cup | 311, 748 | https://savour.fivsevn.com/ |
| Office computer | 198, 1428 | `/sys/` |

The packet and cup lid use the homepage link colour `#6BECAE`. The small electronic indicators are part of the image. No product descriptions or scripts are required.

The original Python geometry is retained as a reference for the layout tests. The production build reads the approved exports directly. Keep working models and source renders private.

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

## Construction references

Fresh physical reference photographs and diagrams informed construction only;
no reference art ships with the scene. Consulted sources include FamilyMart's
Famima concept/store photographs, Lawson's equipment/energy pages, Okamura
retail gondola and book racks, Fuji FCMD300ML coffee equipment, Panasonic
NE-1802 microwaves, Toshiba WILLPOS A20, SDRS cold cases, TOTO toilet/small-room
construction guidance and EIZO T966 front/side drawings. Their fixture designs
were reduced to original neutral geometry in the site's own palette.
