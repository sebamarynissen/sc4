// # fsh.ts
import FileType from './file-types.js';
import Stream from './stream.js';
import { kFileType } from './symbols.js';
import {
	decompress8bit,
	decompress32bit,
	decompress24bit,
	decompressDXT1,
	decompressDXT3,
	decompress1555,
	decompress565,
	decompress444,
} from './bitmap-decompression.js';

// # FSH
// A parser for the FSH format. Note that by default we don't decompress the 
// images contained in it. We only parse all "entries" in the FSH, and if you 
// want to get the raw decompressed data, you'll have to call the `decompress()` 
// method on this.
export class FSH {
	static [kFileType] = FileType.FSH;
	size = 0;
	directoryId = 'G264';
	entries: FSHEntry[] = [];
	constructor(entries: FSHEntry[] = []) {
		this.entries = entries;
	}
	parse(streamOrBuffer: Stream | Uint8Array) {
		let rs = new Stream(streamOrBuffer);
		const id = rs.string(4);
		if (id !== 'SHPI') {
			throw new Error('Invalid FSH file');
		}
		this.size = rs.uint32();
		const numImages = rs.uint32();
		this.directoryId = rs.string(4);

		// Read in the directory.
		const index: ({ name: string, offset: number })[] = [];
		for (let i = 0; i < numImages; i++) {
			const name = rs.string(4);
			const offset = rs.uint32();
			index.push({ name, offset });
		}

		// From the directory, we can read in all entries.
		this.entries = [];
		for (let { name, offset } of index) {
			let entry = new FSHEntry({ name });
			let stream = new Stream(rs.internalUint8Array.subarray(offset));
			entry.parse(stream);
			this.entries.push(entry);
		}
		return this;

	}

	// ## toBuffer()
	// Serializes the FSH. Only the base image of every entry is written, 
	// mipmaps are not supported when writing (yet).
	toBuffer(): Uint8Array {
		let chunks = this.entries.map(entry => entry.toBuffer());
		let headerSize = 16 + 8*this.entries.length;
		let total = headerSize + chunks.reduce((sum, c) => sum + c.length, 0);
		let out = new Uint8Array(total);
		let view = new DataView(out.buffer);
		let enc = new TextEncoder();
		out.set(enc.encode('SHPI'), 0);
		view.setUint32(4, total, true);
		view.setUint32(8, this.entries.length, true);
		out.set(enc.encode(this.directoryId.padEnd(4, ' ').slice(0, 4)), 12);
		let offset = headerSize;
		this.entries.forEach((entry, i) => {
			let pos = 16 + 8*i;
			out.set(enc.encode(entry.name.padEnd(4, ' ').slice(0, 4)), pos);
			view.setUint32(pos+4, offset, true);
			out.set(chunks[i], offset);
			offset += chunks[i].length;
		});
		return out;
	}

	// ## get image()
	// For convenience, the `.image` accessor can be used to read the image 
	// ata. Note that an FSH can contain multiple images though, in which case 
	// you can read them with `entries`.
	get image() {
		return this.entries[0].image;
	}

	*[Symbol.iterator]() {
		yield* this.entries;
	}
}
export default FSH;

type FSHEntryOptions = {
	name?: string;
};

export class FSHEntry {
	name = '0000';
	id = 0x00;
	size = 0;
	width = 0;
	height = 0;
	center = [0, 0];
	offset = [0, 0];
	mipmaps: FSHImageData[] = [];
	constructor(opts: FSHEntryOptions) {
		this.name = opts.name ?? '0000';
	}

	// ## static fromRGBA(opts)
	// Creates an FSH entry from a raw RGBA bitmap, stored as an uncompressed 
	// 32-bit (0x7d) image. That's lossless and trivial to produce, at the cost 
	// of file size compared to DXT.
	static fromRGBA(opts: { name?: string, width: number, height: number, rgba: Uint8Array }) {
		let { width, height, rgba } = opts;
		if (rgba.length !== width*height*4) {
			throw new RangeError('RGBA buffer does not match the dimensions');
		}
		let data = new Uint8Array(rgba.length);
		for (let i = 0; i < rgba.length; i += 4) {
			data[i] = rgba[i+2];
			data[i+1] = rgba[i+1];
			data[i+2] = rgba[i];
			data[i+3] = rgba[i+3];
		}
		let entry = new FSHEntry({ name: opts.name });
		entry.id = 0x7d;
		entry.width = width;
		entry.height = height;
		entry.mipmaps = [new FSHImageData({ code: 0x7d, width, height, data })];
		return entry;
	}

	// ## toBuffer()
	// Serializes the entry header and the base image data.
	toBuffer(): Uint8Array {
		let image = this.image;
		if (!image.data) {
			throw new Error('Cannot write an FSH image without encoded data');
		}
		let out = new Uint8Array(16 + image.data.length);
		let view = new DataView(out.buffer);
		out[0] = image.code;
		// The 3 bytes size field is 0 for uncompressed images.
		view.setUint16(4, image.width, true);
		view.setUint16(6, image.height, true);
		view.setUint16(8, this.center[0], true);
		view.setUint16(10, this.center[1], true);
		view.setUint16(12, this.offset[0] & 0xffff, true);
		view.setUint16(14, this.offset[1] & 0xffff, true);
		out.set(image.data, 16);
		return out;
	}

	// ## get image()
	// Image is just an alias for the first image data in the mipmaps array, 
	// which is normally always present.
	get image() {
		return this.mipmaps[0];
	}

	// ## get code()
	get code() {
		return this.id & 0x7f;
	}

	// ## get format()
	// Alias for .code
	get format() {
		return this.code;
	}

	// ## *[Symbol.iterator]()
	*[Symbol.iterator]() {
		yield* this.mipmaps;
	}

	// ## parse(rs)
	parse(rs: Stream) {
		this.id = rs.byte();
		this.size = rs.byte() + (rs.byte() << 8) + (rs.byte() << 16);
		let width = this.width = rs.uint16();
		let height = this.height = rs.uint16();
		this.center = [rs.uint16(), rs.uint16()];
		let ox = rs.uint16();
		let oy = rs.uint16();
		this.offset = [(ox & 0xffffff) >>> 0, (oy & 0xffffff) >>> 0]

		// The size of the image data that follows depends on the id of the 
		// entry.
		let { code } = this;
		let sizeFactor = getSizeFactor(code);
		let image = new FSHImageData({
			code,
			width,
			height,
			data: rs.readUint8Array(width*height*sizeFactor),
		});

		// Read in all mipmaps too.
		let numMipMaps = oy >>> 24;
		this.mipmaps = [image];
		for (let i = 0; i < numMipMaps; i++) {
			let factor = 2**(i+1);
			let width = this.width/factor;
			let height = this.height/factor;
			let mipmap = new FSHImageData({
				code,
				width,
				height,
				data: rs.readUint8Array(width*height*sizeFactor),
			});
			this.mipmaps.push(mipmap);
		}
		return this;

	}
}

function getSizeFactor(code: number) {
	switch (code) {
		case 0x7b: return 1;
		case 0x7d: return 4;
		case 0x7f: return 3;
		case 0x60: return 0.5;
		case 0x61: return 1;
	}
	throw new Error(`Unknown FSH format 0x${code.toString(16)}`);
}

type FSHImageDataOptions = {
	code: number;
	width: number;
	height: number;
	data?: Uint8Array;
	bitmap?: Uint8Array;
};

// # FSHImageData
// The FSHImageData class contains the raw, encoded and potentially compressed 
// image data. This is the entry point for actually getting the raw bitmap.
// Note: if we're rendering a texture with Three.js, we don't need to decompress 
// it to a bitmap first because Three.js has support for decompressing textures 
// on the GPU. This can be done by creating a CompressedTexture in Three.js!
class FSHImageData {
	code = 0x00;
	width = 0;
	height = 0;
	data?: Uint8Array;
	bitmap?: Uint8Array;
	constructor(opts: FSHImageDataOptions) {
		this.code = opts.code;
		this.width = opts.width;
		this.height = opts.height;
		this.data = opts.data;
		this.bitmap = opts.bitmap;
	}
	get format() {
		return this.code;
	}
	decompress(): Uint8Array {
		let { width, height } = this;
		if (this.bitmap) return this.bitmap;
		let data = this.data!;
		switch (this.code) {
			case 0x07b: return this.bitmap = decompress8bit(data);
			case 0x07d: return this.bitmap = decompress32bit(data);
			case 0x07f: return this.bitmap = decompress24bit(data);
			case 0x07e: return this.bitmap = decompress1555(data);
			case 0x78: return this.bitmap = decompress565(data);
			case 0x6d: return this.bitmap = decompress444(data);
			case 0x60: return this.bitmap = decompressDXT1(data, width, height);
			case 0x61: return this.bitmap = decompressDXT3(data, width, height);
		}
		throw new Error(`Unknown bitmap format 0x${this.code.toString(16)}`);
	}
}
