// # bake.ts
// Turns a "true" 3D scene into SimCity 4's cardboard-box models.
//
// For every rotation and zoom level we render the true scene with the game's
// camera. The model is replaced by its bounding box, of which the camera sees
// 3 faces (top, east, south). The rendered image is cut into tiles of at most
// 256 x 256 pixels, and each tile becomes one texture. The geometry in a tile
// is the part of the 3 box faces that is on screen in that tile, so that every
// texel lands on exactly one pixel of the screen. Where the box isn't covered
// by the model, the texture is transparent and the material alpha-tests it.
import S3D, {
	VertexGroup, Vertex, PrimGroup, MaterialGroup, MaterialGroupTexture, AnimationGroup,
} from '../../src/core/s3d.js';
import FSH, { FSHEntry } from '../../src/core/fsh.js';
import { Image } from './bitmap.js';
import {
	ZOOMS, SCALE_ZOOM_5, scaleForZoom, project, visibleFaces, unproject, boxCorners,
	type Box, type Face, type Vec3,
} from './camera.js';
import type { Session } from './render.js';

export const TILE = 256;
const SUPERSAMPLE = 2;
// The box is made a hair bigger than the model so that antialiased edges
// survive the clipping.
const MARGIN = 1/SCALE_ZOOM_5;

export type BakedTile = {
	zoom: number;
	rotation: number;
	index: number;
	instance: number;
	// Texture and geometry in the form the browser verification expects.
	width: number;
	height: number;
	rgba: Uint8Array;
	positions: number[];
	uvs: number[];
	indices: number[];
};

export type BakedView = {
	zoom: number;
	rotation: number;
	box: Box;
	// Screen window in pixels of this zoom, and the true render inside it.
	window: { u0: number, v0: number, width: number, height: number };
	image: Image;
	tiles: BakedTile[];
	s3d: S3D;
};

type Point = [number, number];

// Sutherland-Hodgman clip of a convex polygon against an axis-aligned
// rectangle.
function clip(poly: Point[], x0: number, y0: number, x1: number, y1: number) {
	const edges: ((p: Point) => number)[] = [
		p => p[0]-x0, p => x1-p[0], p => p[1]-y0, p => y1-p[1],
	];
	for (let inside of edges) {
		let out: Point[] = [];
		for (let i = 0; i < poly.length; i++) {
			let a = poly[i], b = poly[(i+1)%poly.length];
			let da = inside(a), db = inside(b);
			if (da >= 0) out.push(a);
			if ((da >= 0) !== (db >= 0)) {
				let t = da/(da-db);
				out.push([a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])]);
			}
		}
		poly = out;
		if (!poly.length) break;
	}
	return poly;
}

function area(poly: Point[]) {
	let s = 0;
	for (let i = 0; i < poly.length; i++) {
		let a = poly[i], b = poly[(i+1)%poly.length];
		s += a[0]*b[1]-b[0]*a[1];
	}
	return s/2;
}

const pow2 = (n: number) => Math.max(8, 2**Math.ceil(Math.log2(n)));

// The texture instance for the n-th tile of a view. A view can have up to 32
// textures: the first 16 count up from the S3D's own instance, after which
// BAT switches to a second "bank" (+0x40), as seen in real exports.
export function textureInstance(base: number, zoom: number, rotation: number, index: number) {
	if (index < 16) return base+(zoom-1)*0x100+rotation*0x10+index;
	if (index < 32) return base+(zoom-1)*0x100+(rotation+4)*0x10+(index-16);
	throw new Error(`View needs ${index+1} textures, but the maximum is 32`);
}

export function bakeView(opts: {
	name: string;
	base: number;
	zoom: number;
	rotation: number;
	box: Box;
	// The render at zoom 5 resolution, and its window in zoom 5 pixels.
	master: Image;
	masterWindow: { u0: number, v0: number, width: number, height: number };
}): BakedView {
	const { name, base, zoom, rotation, box, master, masterWindow: mw } = opts;
	const factor = 2**(5-zoom);
	const image = master.downsample(factor);
	const window = {
		u0: mw.u0/factor, v0: mw.v0/factor, width: image.width, height: image.height,
	};
	const scale = scaleForZoom(zoom);
	const faces = visibleFaces(box);
	const polys = faces.map(face => ({
		face,
		screen: face.corners.map(c => project(c, scale)) as Point[],
	}));

	const s3d = new S3D();
	const tiles: BakedTile[] = [];
	for (let ty = 0; ty < window.height; ty += TILE) {
		for (let tx = 0; tx < window.width; tx += TILE) {
			let w = Math.min(TILE, window.width-tx), h = Math.min(TILE, window.height-ty);
			let texW = pow2(w), texH = pow2(h);
			let rgba = image.crop(tx, ty, w, h, texW, texH);
			let visible = false;
			for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 8) { visible = true; break; }
			if (!visible) continue;

			// Global screen rectangle of this tile.
			let X0 = window.u0+tx, Y0 = window.v0+ty;
			let positions: number[] = [], uvs: number[] = [], indices: number[] = [];
			for (let { face, screen } of polys) {
				let poly = clip(screen, X0, Y0, X0+w, Y0+h);
				if (poly.length < 3 || Math.abs(area(poly)) < 1e-6) continue;
				let pts = poly.map(([X, Y]) => unproject(face, X, Y, scale));
				// Make sure the winding is counter-clockwise from outside.
				if (!facesOutside(pts, face)) { pts.reverse(); poly.reverse(); }
				let first = positions.length/3;
				pts.forEach((p, i) => {
					positions.push(...p);
					uvs.push((poly[i][0]-X0)/texW, (poly[i][1]-Y0)/texH);
				});
				for (let i = 1; i < pts.length-1; i++) indices.push(first, first+i, first+i+1);
			}
			if (!indices.length) continue;
			let index = tiles.length;
			let instance = textureInstance(base, zoom, rotation, index);
			tiles.push({
				zoom, rotation, index, instance, width: texW, height: texH,
				rgba, positions, uvs, indices,
			});
		}
	}

	tiles.forEach((tile, i) => {
		let vg = new VertexGroup();
		for (let k = 0; k < tile.positions.length/3; k++) {
			let v = new Vertex();
			[v.x, v.y, v.z] = tile.positions.slice(k*3, k*3+3);
			[v.u, v.v] = tile.uvs.slice(k*2, k*2+2);
			vg.vertices.push(v);
		}
		s3d.vertexGroups.push(vg);
		s3d.indexGroups.push(tile.indices);
		let prim = new PrimGroup();
		prim.numIndex = tile.indices.length;
		s3d.primGroups.push([prim]);
		let mat = new MaterialGroup();
		// Settings copied from a real BAT export: alpha test, no blending.
		Object.assign(mat, {
			flags: 0xab, alphaFunc: 4, depthFunc: 3, sourceBlend: 1,
			destBlend: 0, alphaThreshold: 0x7fff,
		});
		mat.textures = [Object.assign(new MaterialGroupTexture(), {
			minor: 5, id: tile.instance, wrapU: 3, wrapV: 3, animRate: 33,
			animMode: 2,
			name: `${tile.instance.toString(16).padStart(8, '0')}_${name}_Z${zoom}S\0`,
		})];
		s3d.materialGroups.push(mat);
		let anim = new AnimationGroup();
		anim.name = `${name}_Z${zoom}S_${i}\0`;
		anim.blocks = [{ vertex: i, index: i, prim: i, material: i }];
		s3d.animations.groups.push(anim);
	});
	s3d.animations.numFrames = 1;
	s3d.animations.playMode = 3;
	return { zoom, rotation, box, window, image, tiles, s3d };
}

function facesOutside(pts: Vec3[], face: Face) {
	let [a, b, c] = pts;
	let u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], v = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
	let n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
	return n[face.axis] > 0;
}

export function fshFor(tile: BakedTile) {
	return new FSH([FSHEntry.fromRGBA({
		name: 'FiSH', width: tile.width, height: tile.height, rgba: tile.rgba,
	})]);
}

// # bakeAll()
// Renders & bakes all rotations and zooms of a scene.
export async function bakeAll(session: Session, opts: { name: string, base: number }) {
	const views: BakedView[] = [];
	for (let rotation = 0; rotation < 4; rotation++) {
		let bounds = await session.bounds(rotation);
		let box: Box = {
			min: bounds.min.map(x => x-MARGIN) as Vec3,
			max: bounds.max.map(x => x+MARGIN) as Vec3,
		};
		box.min[1] = Math.max(0, bounds.min[1]);
		let us = boxCorners(box).map(c => project(c, SCALE_ZOOM_5));
		let u0 = Math.floor(Math.min(...us.map(p => p[0]))/32)*32;
		let v0 = Math.floor(Math.min(...us.map(p => p[1]))/32)*32;
		let u1 = Math.ceil(Math.max(...us.map(p => p[0]))/32)*32;
		let v1 = Math.ceil(Math.max(...us.map(p => p[1]))/32)*32;
		let masterWindow = { u0, v0, width: u1-u0, height: v1-v0 };
		let master = await session.renderTrue(rotation, masterWindow, SUPERSAMPLE);
		for (let zoom of ZOOMS) {
			views.push(bakeView({ ...opts, zoom, rotation, box, master, masterWindow }));
		}
	}
	return views;
}
