# BAT: from a true 3D scene to SimCity 4 cardboard boxes

SimCity 4 doesn't render real 3D buildings. A building is a plain rectangular
box, onto which a pre-rendered image of the *true* model is pasted, once for
every zoom level (1-5) and every rotation (4). This tool does exactly that:

1. A **scene** (`scenes/*.ts`) describes the true model with three.js: any
   geometry, procedural textures, materials, reflections.
2. For each rotation the scene is rendered with SimCity 4's camera
   (orthographic, azimuth 22.5 degrees, elevation 45 degrees, 6.983 px/m at
   zoom 5, halving per zoom level). Rendered 2x supersampled, then
   downsampled for each zoom.
3. The model is replaced by its bounding box, of which the camera sees three
   faces (top, east, south). The render is cut in tiles of at most 256 x 256
   pixels; the geometry of a tile is the part of those three faces that is on
   screen there, so every texel lands on exactly one screen pixel. Where the
   box isn't covered by the model the texture is transparent (the material
   alpha-tests it).
4. S3D models, FSH textures (32-bit, lossless, QFS compressed), a building
   exemplar (`.SC4Desc`) and a 1-tile-per-16-m lot (`.SC4Lot`) are written.
5. Verification: the written `.SC4Model` is read back through the sc4 parsers
   and rendered again with the same camera; the report compares it with the
   true render.

```sh
npm i --no-save three playwright esbuild   # one-off
npx tsx dev/bat/build.ts dev/bat/scenes/solow.ts      # -> dev/bat/out/
```

Copy the three `SolowBuilding.*` files to your SimCity 4 `Plugins` folder and
look for `BuildingPlop_SolowBuilding`. The `-true.png`, `-baked.png`,
`-compare.png` (true | baked | difference) and `-zooms.png` files are for
inspection.

## Writing a scene

A scene module exports `meta` (names and ids) and a default
`createScene(THREE) => ({ root })`. It runs in the browser, so `document` and
canvas textures are available. Put the model's ground level at y = 0 and its
center at the origin (the center of the lot), in meters. Lights and
environment are supplied by the renderer and are fixed to the screen, because
the shading can't change once it is baked.

## Where the numbers come from

The camera was recovered from a real BAT export (the Park Avenue model in
`test/files`): its UVs are an exact affine function of the vertex positions,
i.e. they are screen coordinates. The texture instance numbering (a second bank
at +0x40 after 16 textures) and the material flags (alpha test) are copied from
the same file.

## Not verified yet / limitations

- Nothing here has been seen in the game yet.
- A view is limited to 32 textures (about 4 x 8 tiles at zoom 5).
- No night lights, no shadows, no animation. Only boxes, no LOD meshes.
- The Solow Building's plan dimensions are estimates; its colonnade, lobby
  and roof are simplified.
