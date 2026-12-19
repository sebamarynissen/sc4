// # bitmap.ts
// Tiny RGBA raster helpers and a PNG encoder, just enough to paint procedural
// textures without pulling in an image library.
import zlib from 'node:zlib';

export type Rect = { x: number, y: number, w: number, h: number };
export type RGB = [number, number, number];

export class Bitmap {
	data: Uint8Array;
	constructor(public width: number, public height: number) {
		this.data = new Uint8Array(width*height*4);
	}
	set(x: number, y: number, [r, g, b]: RGB, a = 255) {
		x |= 0; y |= 0;
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
		let i = (y*this.width+x)*4;
		this.data[i] = r; this.data[i+1] = g; this.data[i+2] = b; this.data[i+3] = a;
	}
	get(x: number, y: number): RGB {
		let i = (y*this.width+x)*4;
		return [this.data[i], this.data[i+1], this.data[i+2]];
	}
	fill(x: number, y: number, w: number, h: number, color: RGB) {
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x+i, y+j, color);
	}
	// Multiplies the colors in a rectangle, used to bake in directional shading.
	shade({ x, y, w, h }: Rect, factor: number) {
		for (let j = y; j < y+h; j++) {
			for (let i = x; i < x+w; i++) {
				let k = (j*this.width+i)*4;
				for (let c = 0; c < 3; c++) {
					this.data[k+c] = Math.min(255, Math.round(this.data[k+c]*factor));
				}
			}
		}
	}
	clone() {
		let copy = new Bitmap(this.width, this.height);
		copy.data.set(this.data);
		return copy;
	}
	toPNG(): Buffer {
		let { width, height } = this;
		let raw = Buffer.alloc((width*4+1)*height);
		for (let y = 0; y < height; y++) {
			raw[y*(width*4+1)] = 0;
			Buffer.from(this.data.buffer, y*width*4, width*4).copy(raw, y*(width*4+1)+1);
		}
		let chunk = (type: string, body: Buffer) => {
			let len = Buffer.alloc(4); len.writeUInt32BE(body.length);
			let crc = Buffer.alloc(4);
			crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), body])));
			return Buffer.concat([len, Buffer.from(type), body, crc]);
		};
		let ihdr = Buffer.alloc(13);
		ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
		ihdr[8] = 8; ihdr[9] = 6;
		return Buffer.concat([
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			chunk('IHDR', ihdr),
			chunk('IDAT', zlib.deflateSync(raw)),
			chunk('IEND', Buffer.alloc(0)),
		]);
	}
}

// Deterministic random numbers so that a given building always gets the same
// texture.
export function rng(seed: number) {
	return () => {
		seed |= 0; seed = seed + 0x6D2B79F5 | 0;
		let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
