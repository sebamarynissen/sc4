// # shop.ts
// A parametric little brick shop: a box with a gabled roof, a shopfront with an
// awning and painted brick/window/slate textures. Every face gets its own
// rectangle in a texture atlas so that directional shading can be baked per
// face for each of the four game rotations.
import { Bitmap, rng, type Rect, type RGB } from './bitmap.js';

export type Vec3 = [number, number, number];
export type ShopOptions = {
	width: number;       // x, in meters
	depth: number;       // z, in meters
	wallHeight: number;  // eaves height
	roofRise: number;    // ridge height above the eaves
	atlas: number;       // atlas size in pixels (square)
	pxPerMeter: number;
	seed: number;
};
export const defaults: ShopOptions = {
	width: 12, depth: 10, wallHeight: 7.2, roofRise: 2.6,
	atlas: 256, pxPerMeter: 10, seed: 1,
};

type Paint = (bmp: Bitmap, r: Rect, rand: () => number) => void;
export type Face = {
	name: string;
	// Points in reading order as seen from outside: bottom-left, bottom-right,
	// top-right, (top-left).
	points: Vec3[];
	size: [number, number]; // pixels
	paint: Paint;
	rect?: Rect;
};

const BRICK: RGB = [150, 64, 48];
const MORTAR: RGB = [196, 188, 172];

// ## Painters
function brick(b: Bitmap, r: Rect, rand: () => number) {
	b.fill(r.x, r.y, r.w, r.h, MORTAR);
	const ch = 4, bw = 10;
	for (let row = 0, y = 0; y < r.h; row++, y += ch) {
		let offset = row % 2 ? bw/2 : 0;
		for (let x = -offset; x < r.w; x += bw) {
			let j = (rand()-0.5)*34;
			let c: RGB = [BRICK[0]+j, BRICK[1]+j*0.5, BRICK[2]+j*0.4];
			for (let yy = 0; yy < ch-1; yy++) {
				for (let xx = 0; xx < bw-1; xx++) {
					let px = x+xx, py = y+yy;
					if (px >= 0 && px < r.w && py < r.h) b.set(r.x+px, r.y+py, c);
				}
			}
		}
	}
}

function windowAt(b: Bitmap, r: Rect, x: number, y: number, w: number, h: number) {
	const frame: RGB = [226, 224, 214];
	x += r.x; y += r.y;
	b.fill(x-2, y-2, w+4, 2, [120, 112, 104]);       // lintel
	b.fill(x-1, y+h, w+2, 2, [190, 184, 170]);       // sill
	b.fill(x, y, w, h, frame);
	for (let j = 0; j < h-2; j++) {
		let t = j/(h-2);
		b.fill(x+1, y+1+j, w-2, 1, [60+60*t, 92+58*t, 116+54*t]);
	}
	b.fill(x+Math.floor(w/2), y+1, 1, h-2, frame);   // mullion
	b.fill(x+1, y+Math.floor(h/3), w-2, 1, frame);   // transom
}

function paintFront(b: Bitmap, r: Rect, rand: () => number) {
	brick(b, r, rand);
	for (let cx of [20, 60, 100]) windowAt(b, r, cx-8, 8, 16, 20);
	// Ground floor: sign band, two display windows, a door and a plinth.
	b.fill(r.x, r.y+37, r.w, 10, [238, 228, 196]);
	b.fill(r.x, r.y+37, r.w, 1, [90, 70, 50]);
	b.fill(r.x, r.y+46, r.w, 1, [90, 70, 50]);
	for (let x = 14; x < 106; x += 5 + Math.floor(rand()*4)) {
		b.fill(r.x+x, r.y+40, 3, 4, [48, 44, 40]);
	}
	const wood: RGB = [44, 58, 50];
	for (let [x, w] of [[6, 44], [72, 42]]) {
		b.fill(r.x+x, r.y+49, w, 21, wood);
		for (let j = 0; j < 17; j++) {
			let t = j/17;
			b.fill(r.x+x+2, r.y+51+j, w-4, 1, [80+50*t, 110+40*t, 125+35*t]);
		}
		b.fill(r.x+x+Math.floor(w/2), r.y+51, 1, 17, wood);
	}
	b.fill(r.x+54, r.y+48, 16, 24, wood);
	b.fill(r.x+56, r.y+50, 12, 10, [110, 140, 155]);
	b.fill(r.x+56, r.y+62, 12, 9, [64, 84, 72]);
	b.fill(r.x+66, r.y+62, 1, 2, [220, 190, 90]);
	b.fill(r.x, r.y+70, r.w, 2, [92, 90, 88]);
}

function paintSide(b: Bitmap, r: Rect, rand: () => number) {
	brick(b, r, rand);
	for (let cx of [26, 74]) {
		windowAt(b, r, cx-7, 8, 14, 20);
		windowAt(b, r, cx-7, 44, 14, 18);
	}
	b.fill(r.x, r.y+70, r.w, 2, [92, 90, 88]);
}

function paintBack(b: Bitmap, r: Rect, rand: () => number) {
	brick(b, r, rand);
	for (let cx of [20, 60, 100]) windowAt(b, r, cx-6, 8, 12, 18);
	windowAt(b, r, 22-6, 44, 12, 14);
	b.fill(r.x+80, r.y+40, 14, 30, [64, 70, 78]);
	b.fill(r.x, r.y+70, r.w, 2, [92, 90, 88]);
}

function paintGable(b: Bitmap, r: Rect, rand: () => number) {
	brick(b, r, rand);
	b.fill(r.x+r.w/2-3, r.y+12, 6, 8, [226, 224, 214]);
	b.fill(r.x+r.w/2-2, r.y+13, 4, 6, [50, 60, 70]);
}

function paintRoof(b: Bitmap, r: Rect, rand: () => number) {
	for (let y = 0; y < r.h; y++) {
		for (let x = 0; x < r.w; x++) {
			let row = Math.floor(y/2), col = Math.floor((x+(row%2)*3)/6);
			let j = ((col*7+row*13)%9-4)*2.5 + (rand()-0.5)*6;
			let edge = y%2 === 1 || (x+(row%2)*3)%6 === 0 ? -16 : 0;
			b.set(r.x+x, r.y+y, [74+j+edge, 80+j+edge, 94+j+edge]);
		}
	}
}

function paintAwning(b: Bitmap, r: Rect) {
	for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
		let on = Math.floor(x/8) % 2 === 0;
		b.set(r.x+x, r.y+y, on ? [186, 38, 40] : [236, 232, 220]);
	}
}

// ## Faces
export function createFaces(o: ShopOptions): Face[] {
	const hw = o.width/2, hd = o.depth/2, h = o.wallHeight, top = h+o.roofRise;
	const px = o.pxPerMeter;
	const wpx = Math.round(o.width*px), dpx = Math.round(o.depth*px);
	const hpx = Math.round(h*px);
	const slope = Math.hypot(hd, o.roofRise);
	const ax = hw-0.5, ay = 2.5, ad = 1.1, drop = 0.5, val = 0.3;
	const apx = Math.round(2*ax*px);
	const awningDepth = Math.max(8, Math.round(Math.hypot(ad, drop)*px));
	const gableH = Math.round(o.roofRise*px);
	return [
		{ name: 'front', size: [wpx, hpx], paint: paintFront, points: [[-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd]] },
		{ name: 'right', size: [dpx, hpx], paint: paintSide, points: [[hw, 0, hd], [hw, 0, -hd], [hw, h, -hd], [hw, h, hd]] },
		{ name: 'back', size: [wpx, hpx], paint: paintBack, points: [[hw, 0, -hd], [-hw, 0, -hd], [-hw, h, -hd], [hw, h, -hd]] },
		{ name: 'left', size: [dpx, hpx], paint: paintSide, points: [[-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd]] },
		{ name: 'roofFront', size: [wpx, Math.round(slope*px/2)], paint: paintRoof, points: [[-hw, h, hd], [hw, h, hd], [hw, top, 0], [-hw, top, 0]] },
		{ name: 'roofBack', size: [wpx, Math.round(slope*px/2)], paint: paintRoof, points: [[hw, h, -hd], [-hw, h, -hd], [-hw, top, 0], [hw, top, 0]] },
		// Gables are triangles: bottom-left, bottom-right, apex.
		{ name: 'gableRight', size: [dpx, gableH], paint: paintGable, points: [[hw, h, hd], [hw, h, -hd], [hw, top, 0]] },
		{ name: 'gableLeft', size: [dpx, gableH], paint: paintGable, points: [[-hw, h, -hd], [-hw, h, hd], [-hw, top, 0]] },
		{ name: 'awningTop', size: [apx, awningDepth], paint: paintAwning, points: [[-ax, ay-drop, hd+ad], [ax, ay-drop, hd+ad], [ax, ay, hd], [-ax, ay, hd]] },
		{ name: 'awningUnder', size: [apx, awningDepth], paint: paintAwning, points: [[-ax, ay, hd], [ax, ay, hd], [ax, ay-drop, hd+ad], [-ax, ay-drop, hd+ad]] },
		{ name: 'valance', size: [apx, 4], paint: paintAwning, points: [[-ax, ay-drop-val, hd+ad], [ax, ay-drop-val, hd+ad], [ax, ay-drop, hd+ad], [-ax, ay-drop, hd+ad]] },
	];
}

// ## packAtlas()
// A simple shelf packer. Throws when things don't fit instead of silently
// producing a broken texture.
export function packAtlas(faces: Face[], size: number, gap = 3) {
	let x = 0, y = 0, shelf = 0;
	for (let face of faces) {
		let [w, h] = face.size;
		if (x+w > size) { x = 0; y += shelf+gap; shelf = 0; }
		if (y+h > size || w > size) throw new Error(`Face ${face.name} does not fit in the atlas`);
		face.rect = { x, y, w, h };
		x += w+gap;
		shelf = Math.max(shelf, h);
	}
}

export function paintAtlas(faces: Face[], o: ShopOptions) {
	let bmp = new Bitmap(o.atlas, o.atlas);
	bmp.fill(0, 0, o.atlas, o.atlas, [255, 0, 255]); // unused areas are obvious
	let rand = rng(o.seed);
	for (let face of faces) face.paint(bmp, face.rect!, rand);
	return bmp;
}

// ## Rotations & shading
// The game renders every rotation from a fixed camera, so rotating a building
// means rotating its geometry. One quarter turn maps (x, z) onto (-z, x).
export function rotate([x, y, z]: Vec3, quarterTurns: number): Vec3 {
	for (let i = 0; i < quarterTurns; i++) [x, z] = [-z, x];
	return [x, y, z];
}

function normal(points: Vec3[]): Vec3 {
	let [a, b, c] = points;
	let u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], v = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
	let n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
	let len = Math.hypot(...n);
	return [n[0]/len, n[1]/len, n[2]/len];
}

const LIGHT: Vec3 = (() => {
	let l = [-0.55, 0.75, 0.45], len = Math.hypot(...l);
	return [l[0]/len, l[1]/len, l[2]/len] as Vec3;
})();

export function shadeFor(face: Face, rotation: number) {
	let n = rotate(normal(face.points), rotation);
	let d = Math.max(0, n[0]*LIGHT[0]+n[1]*LIGHT[1]+n[2]*LIGHT[2]);
	return 0.55+0.5*d;
}

// ## buildMesh()
// Produces the vertices & indices for a given rotation, with UVs pointing into
// the atlas. Winding is verified: every face must be counter-clockwise when
// seen from outside, which we check against the direction from the center.
export function buildMesh(faces: Face[], o: ShopOptions, rotation: number) {
	let vertices: { x: number, y: number, z: number, u: number, v: number }[] = [];
	let indices: number[] = [];
	for (let face of faces) {
		let r = face.rect!;
		let n = face.points.length;
		let uv: [number, number][] = n === 4
			? [[r.x, r.y+r.h], [r.x+r.w, r.y+r.h], [r.x+r.w, r.y], [r.x, r.y]]
			: [[r.x, r.y+r.h], [r.x+r.w, r.y+r.h], [r.x+r.w/2, r.y]];
		let base = vertices.length;
		face.points.forEach((p, i) => {
			let [x, y, z] = rotate(p, rotation);
			let [px, py] = uv[i];
			// Inset half a texel so that bilinear filtering doesn't bleed.
			let ix = px === r.x ? 0.5 : px === r.x+r.w ? -0.5 : 0;
			let iy = py === r.y ? 0.5 : py === r.y+r.h ? -0.5 : 0;
			vertices.push({ x, y, z, u: (px+ix)/o.atlas, v: (py+iy)/o.atlas });
		});
		indices.push(base, base+1, base+2);
		if (n === 4) indices.push(base+2, base+3, base);
		let normalOut = rotate(normal(face.points), rotation);
		let c = face.points.reduce((s, p) => [s[0]+p[0]/n, s[1]+p[1]/n, s[2]+p[2]/n], [0, 0, 0]);
		let out = rotate(c as Vec3, rotation);
		let dot = normalOut[0]*out[0]+normalOut[1]*(out[1]-3)+normalOut[2]*out[2];
		if (dot < 0 && !face.name.startsWith('awningUnder')) {
			throw new Error(`Face ${face.name} appears to be inside out`);
		}
	}
	return { vertices, indices };
}
