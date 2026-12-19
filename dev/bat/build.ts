// # build.ts
// Generates the small brick shop as a .SC4Model file: 5 zoom levels x 4
// rotations, each with its own S3D and FSH texture - the layout BAT exports.
// Usage: npx tsx dev/bat/build.ts [output.SC4Model]
import fs from 'node:fs';
import path from 'node:path';
import { DBPF, FileType } from '../../src/core/index.js';
import S3D, {
	VertexGroup, Vertex, PrimGroup, MaterialGroup, MaterialGroupTexture, AnimationGroup,
} from '../../src/core/s3d.js';
import FSH, { FSHEntry } from '../../src/core/fsh.js';
import {
	defaults, createFaces, packAtlas, paintAtlas, buildMesh, shadeFor,
} from './shop.js';

export const GROUP = 0x5bc4a1f0;
export const BASE = 0x00020000;
export const NAME = 'BrickShop';

export function build(opts = {}) {
	const o = { ...defaults, ...opts };
	const faces = createFaces(o);
	packAtlas(faces, o.atlas);
	const atlas = paintAtlas(faces, o);
	const dbpf = new DBPF();
	const previews: Record<string, Buffer> = { atlas: atlas.toPNG() };

	for (let rotation = 0; rotation < 4; rotation++) {
		// Bake the directional shading for this rotation into its own copy.
		let texture = atlas.clone();
		for (let face of faces) texture.shade(face.rect!, shadeFor(face, rotation));
		previews[`rot${rotation}`] = texture.toPNG();
		let mesh = buildMesh(faces, o, rotation);

		for (let zoom = 0; zoom < 5; zoom++) {
			let instance = BASE + zoom*0x100 + rotation*0x10;
			let tag = `${instance.toString(16).padStart(8, '0')}_${NAME}_Z${zoom+1}S\0`;

			let s3d = new S3D();
			let vg = new VertexGroup();
			vg.vertices = mesh.vertices.map(v => Object.assign(new Vertex(), v));
			s3d.vertexGroups = [vg];
			s3d.indexGroups = [mesh.indices];
			let prim = new PrimGroup();
			prim.numIndex = mesh.indices.length;
			s3d.primGroups = [[prim]];
			// These material settings are copied from a real BAT export.
			let mat = new MaterialGroup();
			Object.assign(mat, {
				flags: 0xab, alphaFunc: 4, depthFunc: 3, sourceBlend: 1,
				destBlend: 0, alphaThreshold: 0x7fff,
			});
			let tex = Object.assign(new MaterialGroupTexture(), {
				minor: 5, id: instance, wrapU: 3, wrapV: 3, animRate: 33,
				animMode: 2, name: tag,
			});
			mat.textures = [tex];
			s3d.materialGroups = [mat];
			let anim = new AnimationGroup();
			anim.name = `${NAME}_Z${zoom+1}S_0\0`;
			anim.blocks = [{ vertex: 0, index: 0, prim: 0, material: 0 }];
			s3d.animations.numFrames = 1;
			s3d.animations.playMode = 3;
			s3d.animations.groups = [anim];
			dbpf.add([FileType.S3D, GROUP, instance], s3d.toBuffer());

			let fsh = new FSH([FSHEntry.fromRGBA({
				name: 'FiSH', width: o.atlas, height: o.atlas, rgba: texture.data,
			})]);
			dbpf.add([FileType.FSH, GROUP, instance], fsh.toBuffer());
		}
	}
	return { dbpf, previews, faces, options: o };
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
	let out = process.argv[2] ?? 'BrickShop.SC4Model';
	let { dbpf, previews } = build();
	fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
	let buffer = dbpf.toBuffer();
	fs.writeFileSync(out, buffer);
	for (let [name, png] of Object.entries(previews)) {
		fs.writeFileSync(out.replace(/\.SC4Model$/i, `-${name}.png`), png);
	}
	console.log(`Wrote ${out} (${(buffer.length/1024).toFixed(0)} KiB, ${dbpf.entries.length} entries)`);
}
