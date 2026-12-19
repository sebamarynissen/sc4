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

// ## Premultiplied float images
// The renderer hands us premultiplied RGBA. All resampling happens in that
// space, and only at the very end do we convert to straight alpha for the FSH.
export class Image {
	constructor(
		public width: number,
		public height: number,
		public data: Float32Array = new Float32Array(width*height*4),
	) {}

	static fromPremultipliedBytes(width: number, height: number, bytes: Uint8Array) {
		let data = new Float32Array(bytes.length);
		for (let i = 0; i < bytes.length; i++) data[i] = bytes[i]/255;
		return new Image(width, height, data);
	}

	// Box-filters down by an integer factor.
	downsample(factor: number) {
		if (factor === 1) return this;
		let w = Math.floor(this.width/factor), h = Math.floor(this.height/factor);
		let out = new Image(w, h);
		let norm = 1/(factor*factor);
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				let acc = [0, 0, 0, 0];
				for (let j = 0; j < factor; j++) {
					for (let i = 0; i < factor; i++) {
						let k = ((y*factor+j)*this.width+(x*factor+i))*4;
						acc[0] += this.data[k]; acc[1] += this.data[k+1];
						acc[2] += this.data[k+2]; acc[3] += this.data[k+3];
					}
				}
				let o = (y*w+x)*4;
				for (let c = 0; c < 4; c++) out.data[o+c] = acc[c]*norm;
			}
		}
		return out;
	}

	// Cuts out a rectangle, converting to straight-alpha 8-bit RGBA into a
	// texture of the given (power of two) size. Anything outside the image is
	// transparent. Colors of transparent texels are smeared out from their
	// opaque neighbours so that bilinear filtering doesn't create dark edges.
	crop(x0: number, y0: number, w: number, h: number, texW: number, texH: number) {
		let out = new Uint8Array(texW*texH*4);
		let filled = new Uint8Array(texW*texH);
		for (let y = 0; y < Math.min(h, texH); y++) {
			for (let x = 0; x < Math.min(w, texW); x++) {
				let sx = x0+x, sy = y0+y;
				if (sx < 0 || sy < 0 || sx >= this.width || sy >= this.height) continue;
				let k = (sy*this.width+sx)*4, o = (y*texW+x)*4;
				let a = this.data[k+3];
				if (a <= 0.002) continue;
				for (let c = 0; c < 3; c++) {
					out[o+c] = Math.round(Math.min(1, this.data[k+c]/a)*255);
				}
				out[o+3] = Math.round(Math.min(1, a)*255);
				filled[y*texW+x] = 1;
			}
		}
		for (let pass = 0; pass < 4; pass++) {
			let next = filled.slice();
			for (let y = 0; y < texH; y++) {
				for (let x = 0; x < texW; x++) {
					if (filled[y*texW+x]) continue;
					let r = 0, g = 0, b = 0, n = 0;
					for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
						let nx = x+i, ny = y+j;
						if (nx < 0 || ny < 0 || nx >= texW || ny >= texH || !filled[ny*texW+nx]) continue;
						let o = (ny*texW+nx)*4;
						r += out[o]; g += out[o+1]; b += out[o+2]; n++;
					}
					if (!n) continue;
					let o = (y*texW+x)*4;
					out[o] = r/n; out[o+1] = g/n; out[o+2] = b/n;
					next[y*texW+x] = 1;
				}
			}
			filled = next;
		}
		return out;
	}

	// Straight 8-bit RGBA over a plain background, for previews.
	toBitmap(background: RGB = [223, 230, 234]) {
		let bmp = new Bitmap(this.width, this.height);
		for (let i = 0; i < this.width*this.height; i++) {
			let a = Math.min(1, this.data[i*4+3]);
			for (let c = 0; c < 3; c++) {
				bmp.data[i*4+c] = Math.round(Math.min(255, 255*this.data[i*4+c]+background[c]*(1-a)));
			}
			bmp.data[i*4+3] = 255;
		}
		return bmp;
	}
}
