# Procedural BAT proof of concept

Generates a small brick shop as a complete, installable set of plugin files.

```sh
npx tsx dev/bat/build.ts out/BrickShop.SC4Model
```

This writes, next to each other:

| File | Contents |
| --- | --- |
| `BrickShop.SC4Model` | 20 S3D models + 20 FSH textures (5 zooms x 4 rotations) |
| `BrickShop.SC4Desc`  | the building exemplar |
| `BrickShop.SC4Lot`   | a 1x1 lot config (plopped building) + a lot-linked copy of the building exemplar |
| `BrickShop-rot*.png` | the texture atlas per rotation, for inspection |

Copy the three SimCity 4 files into your `Plugins` folder. In the game, search
for **`BuildingPlop_BrickShop`** (the exemplar name of both lot and building).

To preview without the game (needs `npm i --no-save three playwright`):

```sh
npx tsx dev/bat/preview.ts out/BrickShop.SC4Model preview.png --base=0x20000 --radius=11 --target=4
```

Files: `shop.ts` (geometry + textures), `exemplars.ts` (Desc/Lot), `build.ts`
(S3D/FSH/DBPF assembly), `preview.ts` + `viewer.js` (three.js preview).
