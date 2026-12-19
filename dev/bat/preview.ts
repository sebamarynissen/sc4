// # preview.ts
// Renders the S3D models in a .SC4Model with their FSH textures using
// three.js in headless Chromium, to eyeball a generated building without
// starting the game. It reads the model back through the sc4 parsers, so it
// also verifies that what we wrote can be read again.
// Usage: npx tsx dev/bat/preview.ts <file.SC4Model> <out.png> [options]
//   --base=0x..  base instance of the model (default: first S3D found)
// Requires: npm i --no-save three playwright
//   --zoom=4 --az=45 --el=30 --flipV --double --radius=14 --target=4 --cell=400
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DBPF, FileType } from '../../src/core/index.js';

const args = process.argv.slice(2);
const [file, out] = args.filter(a => !a.startsWith('--'));
const flag = (name: string, def: number) => {
	let a = args.find(a => a.startsWith(`--${name}=`));
	return a ? Number(a.split('=')[1]) : def;
};
const has = (name: string) => args.includes(`--${name}`);

const dbpf = new DBPF(file);
const s3ds = dbpf.findAll({ type: FileType.S3D });
const zoom = flag('zoom', 4);
const base = flag('base', s3ds[0].instance & ~0xfff);
const views = [];
for (let rotation = 0; rotation < 4; rotation++) {
	let instance = base + zoom*0x100 + rotation*0x10;
	let entry = dbpf.find({ type: FileType.S3D, instance });
	if (!entry) throw new Error(`No S3D ${instance.toString(16)}`);
	let s3d: any = entry.read();
	let groups = s3d.indexGroups.map((indices: number[], g: number) => {
		let vg = s3d.vertexGroups[g];
		let mat = s3d.materialGroups[g];
		let texId = mat.textures[0].id;
		let fsh: any = dbpf.find({ type: FileType.FSH, instance: texId })!.read();
		let img = fsh.image;
		return {
			vertices: vg.vertices.flatMap((v: any) => [v.x, v.y, v.z, v.u, v.v]),
			indices,
			tex: { w: img.width, h: img.height, rgba: Buffer.from(img.decompress()).toString('base64') },
		};
	});
	views.push({ groups });
}

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
// three.js isn't a dependency of sc4, install it on demand with
// `npm i --no-save three`.
const { build } = require('esbuild');
const bundled = await build({
	entryPoints: [path.join(import.meta.dirname, 'viewer.js')],
	bundle: true, format: 'iife', write: false, minify: true,
});
const bundle = bundled.outputFiles[0].text;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e: Error) => console.error('page error', e.message));
await page.setContent('<body style="margin:0"></body>');
await page.addScriptTag({ content: bundle });
const cell = flag('cell', 400);
await page.evaluate(([data, opts]: any) => (window as any).render(data, opts), [
	{ views },
	{
		cell, flipV: has('flipV'), doubleSided: has('double'),
		azimuth: flag('az', 45), elevation: flag('el', 30),
		radius: flag('radius', 14), target: flag('target', 4),
	},
]);
await page.locator('canvas').screenshot({ path: out });
await browser.close();
console.log('Wrote', out);
