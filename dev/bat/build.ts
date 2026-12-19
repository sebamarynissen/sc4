// # build.ts
// Bakes a "true" 3D scene into a SimCity 4 plugin: renders it with the game's
// camera, pastes the renders on cardboard boxes (S3D + FSH for 5 zooms x 4
// rotations), and writes a building exemplar (.SC4Desc) and a plopable lot
// (.SC4Lot) around it.
//
//   npx tsx dev/bat/build.ts [scene.ts] [out/Name]
//
// Needs: npm i --no-save three playwright esbuild
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DBPF, FileType } from '../../src/core/index.js';
import { Bitmap, Image } from './bitmap.js';
import { openSession } from './render.js';
import { bakeAll, fshFor, type BakedView } from './bake.js';
import { createLotFiles } from './exemplars.js';

const [scenePath = path.join(import.meta.dirname, 'scenes/solow.ts'), outArg] = process.argv.slice(2);
const { meta } = await import(pathToFileURL(path.resolve(scenePath)).href);
const stem = (outArg ?? `dev/bat/out/${meta.name}`).replace(/\.(SC4Model|SC4Lot|SC4Desc|dat)$/i, '');
fs.mkdirSync(path.dirname(path.resolve(stem)), { recursive: true });

const session = await openSession(scenePath);
console.log('Rendering & baking...');
const views = await bakeAll(session, { name: meta.name, base: meta.baseInstance });

// ## Model file
const model = new DBPF();
let textures = 0;
for (let view of views) {
	let instance = meta.baseInstance+(view.zoom-1)*0x100+view.rotation*0x10;
	let s3d = model.add([FileType.S3D, meta.modelGroup, instance], view.s3d.toBuffer());
	s3d.compressed = true;
	for (let tile of view.tiles) {
		let fsh = model.add([FileType.FSH, meta.modelGroup, tile.instance], fshFor(tile).toBuffer());
		fsh.compressed = true;
		textures++;
	}
}
const modelBuffer = model.toBuffer();
fs.writeFileSync(`${stem}.SC4Model`, modelBuffer);
const mb = (n: number) => (n/1024/1024).toFixed(1);
console.log(`Wrote ${stem}.SC4Model (${mb(modelBuffer.length)} MiB, ${views.length} S3D, ${textures} textures)`);

// ## Lot & building
const front = views.find(v => v.zoom === 5 && v.rotation === 0)!.box;
const tiles: [number, number] = [
	Math.max(1, Math.ceil(Math.max(-front.min[0], front.max[0])*2/16)),
	Math.max(1, Math.ceil(Math.max(-front.min[2], front.max[2])*2/16)),
];
const { desc, lot } = createLotFiles({
	name: meta.plopName,
	description: meta.description,
	modelGroup: meta.modelGroup,
	modelInstance: meta.baseInstance,
	bounds: {
		minX: front.min[0], maxX: front.max[0], minZ: front.min[2], maxZ: front.max[2],
		height: front.max[1],
	},
	buildingGroup: meta.buildingGroup,
	buildingInstance: meta.buildingInstance,
	lotInstance: meta.lotInstance,
	guid: meta.guid,
	tiles,
});
for (let [ext, file] of [['SC4Desc', desc], ['SC4Lot', lot]] as const) {
	let buffer = file.toBuffer();
	fs.writeFileSync(`${stem}.${ext}`, buffer);
	console.log(`Wrote ${stem}.${ext} (${buffer.length} bytes)`);
}
console.log(`Lot size ${tiles[0]}x${tiles[1]}. Look for "${meta.plopName}" in the game.`);

// ## Verification
// Read the written model back through the sc4 parsers and render the boxes
// with the same camera as the true render. They should be identical apart
// from antialiasing on the silhouette.
function groupsFrom(dbpf: DBPF, instance: number) {
	let s3d: any = dbpf.find({ type: FileType.S3D, instance })!.read();
	return s3d.vertexGroups.map((vg: any, g: number) => {
		let id = s3d.materialGroups[g].textures[0].id;
		let img = (dbpf.find({ type: FileType.FSH, instance: id })!.read() as any).image;
		return {
			positions: vg.vertices.flatMap((v: any) => [v.x, v.y, v.z]),
			uvs: vg.vertices.flatMap((v: any) => [v.u, v.v]),
			indices: s3d.indexGroups[g],
			texture: {
				width: img.width, height: img.height,
				data: Buffer.from(img.decompress()).toString('base64'),
			},
		};
	});
}
const reread = new DBPF(modelBuffer);
const composite = (img: Image) => img.toBitmap([190, 196, 200]);
function diffOf(a: Image, b: Image) {
	let out = new Bitmap(a.width, a.height), sum = 0, n = 0, bad = 0;
	for (let i = 0; i < a.width*a.height; i++) {
		let ia = a.data[i*4+3], ib = b.data[i*4+3];
		let used = ia > 0.02 || ib > 0.02;
		let d = 0;
		for (let c = 0; c < 3; c++) {
			let va = 255*a.data[i*4+c]+190*(1-ia), vb = 255*b.data[i*4+c]+190*(1-ib);
			d = Math.max(d, Math.abs(va-vb));
		}
		if (used) { sum += d; n++; if (d > 32) bad++; }
		let v = Math.min(255, d*4);
		out.data.set([v, v, v, 255], i*4);
	}
	return { bitmap: out, mean: sum/n, bad: bad/n };
}
function sideBySide(bitmaps: Bitmap[], gap = 8, bg = [255, 255, 255]) {
	let w = bitmaps.reduce((s, b) => s+b.width, 0)+gap*(bitmaps.length-1);
	let h = Math.max(...bitmaps.map(b => b.height));
	let out = new Bitmap(w, h);
	for (let i = 0; i < w*h; i++) out.data.set([...bg, 255], i*4);
	let x0 = 0;
	for (let b of bitmaps) {
		for (let y = 0; y < b.height; y++) {
			out.data.set(b.data.subarray(y*b.width*4, (y+1)*b.width*4), (y*w+x0)*4);
		}
		x0 += b.width+gap;
	}
	return out;
}

console.log('Verifying the baked boxes against the true render...');
const trueShots: Bitmap[] = [], bakedShots: Bitmap[] = [], diffShots: Bitmap[] = [];
for (let view of views) {
	if (view.zoom !== 5 && view.zoom !== 3) continue;
	let instance = meta.baseInstance+(view.zoom-1)*0x100+view.rotation*0x10;
	let baked = await session.renderBaked(view.zoom, view.window, groupsFrom(reread, instance));
	let { bitmap, mean, bad } = diffOf(view.image, baked);
	console.log(`  zoom ${view.zoom} rotation ${view.rotation}: ${view.tiles.length} textures, mean error ${mean.toFixed(2)}/255, ${(100*bad).toFixed(2)}% of pixels off by more than 32`);
	if (view.zoom === 5) {
		trueShots.push(composite(view.image));
		bakedShots.push(composite(baked));
		diffShots.push(bitmap);
	}
}
fs.writeFileSync(`${stem}-true.png`, sideBySide(trueShots).toPNG());
fs.writeFileSync(`${stem}-baked.png`, sideBySide(bakedShots).toPNG());
fs.writeFileSync(`${stem}-compare.png`, sideBySide([trueShots[0], bakedShots[0], diffShots[0]]).toPNG());
// The same box at every zoom level, to see the lower detail levels.
fs.writeFileSync(`${stem}-zooms.png`, sideBySide(
	views.filter(v => v.rotation === 0).reverse().map(v => composite(v.image)),
).toPNG());
await session.close();
console.log('Done.');
