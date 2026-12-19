// # exemplars.ts
// Creates the building exemplar (.SC4Desc) and the lot configuration exemplar
// (.SC4Lot) that make a BAT model show up in the game. The structure mirrors
// what the Lot Editor exports: the Desc holds the building exemplar, while the
// Lot holds the lot config *plus* a copy of the building exemplar whose
// instance is the lot's instance and which points back to the lot.
import { DBPF, Exemplar, FileType, LotObject } from '../../src/core/index.js';

// The game's own base texture, used by real lots for their tiles.
const BASE_TEXTURE = 0x25fb1000;
const LOT_CONFIG_GROUP = 0xa8fbd372;
const TILE = 16;

export type LotOptions = {
	// The name by which to find it in the game, both on the lot and building.
	name: string;
	description: string;
	// Model resource key: S3D type/group + base instance.
	modelGroup: number;
	modelInstance: number;
	// Building footprint in meters, relative to the model origin. The model's
	// origin ends up in the center of the lot.
	bounds: { minX: number, maxX: number, minZ: number, maxZ: number, height: number };
	buildingGroup: number;
	buildingInstance: number;   // instance for the Desc
	lotInstance: number;        // instance for the lot config
	guid: number;
	tiles?: [number, number];
};

function buildingExemplar(o: LotOptions, lotLinked: boolean) {
	const { minX, maxX, minZ, maxZ, height } = o.bounds;
	let e = new Exemplar();
	let add = (id: number, type: string, value: any) => {
		e.addProperty({ id, type, value } as any);
	};
	add(0x10, 'Uint32', [2]);
	add(0x20, 'String', o.name);
	add(0x099afacd, 'Sint64', [100n]);
	add(0x27812810, 'Float32', [maxX-minX, height, maxZ-minZ]);
	add(0x27812821, 'Uint32', [FileType.S3D, o.modelGroup, o.modelInstance]);
	add(0x27812832, 'Uint8', [0]);
	add(0x27812851, 'Sint32', [0, 0, 0, 0]);
	add(0x27812854, 'Uint32', [10]);
	add(0x29244db5, 'Uint8', [10]);
	add(0x2a499f85, 'Uint32', [o.guid]);
	add(0x2c8f8746, 'Uint32', [747617388]);
	add(0x49beda31, 'Uint8', [1]);
	add(0x49cac341, 'Sint64', [1000n]);
	add(0x68ee9764, 'Float32', [0, 0, 0, 0]);
	add(0x6a871b82, 'Uint32', [lotLinked ? o.lotInstance : o.guid]);
	add(0x88fcd877, 'Uint32', [0]);
	add(0x899afbad, 'String', o.name.replace(/_/g, ' '));
	add(0x8a2602a9, 'String', o.description);
	add(0x8a2602b8, 'Uint32', [lotLinked ? o.lotInstance : 0]);
	add(0x8a2602b9, 'Uint32', [1]);
	add(0xaa1dd396, 'Uint32', [0x150a]);          // Landmark
	add(0xc8ed2d84, 'Uint32', [0]);
	add(0xea260589, 'Uint32', [lotLinked ? o.lotInstance : 0]);
	return e;
}

function lotConfigExemplar(o: LotOptions) {
	const [w, h] = o.tiles ?? [1, 1];
	let e = new Exemplar();
	let add = (id: number, type: string, value: any) => {
		e.addProperty({ id, type, value } as any);
	};
	add(0x10, 'Uint32', [16]);
	add(0x20, 'String', o.name);
	add(0x27812837, 'Uint8', [255]);                 // growth stage
	add(0x4a4a88f0, 'Uint8', [8]);                   // required roads
	add(0x699b08a4, 'Float32', [0]);
	add(0x88edc789, 'Uint8', [2]);                   // lot config version
	add(0x88edc790, 'Uint8', [w, h]);
	add(0x88edc792, 'Float32', [0]);
	add(0x88edc793, 'Uint8', [0x0f]);                // plopped building
	add(0x88edc795, 'Uint8', []);
	add(0x88edc796, 'Uint8', []);
	add(0x88edc798, 'Uint32', [0xc96d2135]);

	let objects: LotObject[] = [];
	let { minX, maxX, minZ, maxZ } = o.bounds;
	let cx = w*TILE/2, cz = h*TILE/2;
	objects.push(new LotObject({
		type: LotObject.Building,
		x: cx, y: 0, z: cz,
		minX: cx+minX, maxX: cx+maxX, minZ: cz+minZ, maxZ: cz+maxZ,
		IID: o.lotInstance,
	}));
	for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) {
		objects.push(new LotObject({
			type: LotObject.Texture,
			x: (i+0.5)*TILE, z: (j+0.5)*TILE,
			minX: i*TILE, maxX: (i+1)*TILE, minZ: j*TILE, maxZ: (j+1)*TILE,
			IID: BASE_TEXTURE,
		}));
	}
	objects.forEach((obj, i) => {
		obj.OID = ((o.lotInstance & 0xffff0000) | 0x1000) + i;
		add(0x88edc900+i, 'Uint32', obj.toArray());
	});
	return e;
}

export function createLotFiles(o: LotOptions) {
	let desc = new DBPF();
	desc.add([FileType.Exemplar, o.buildingGroup, o.buildingInstance], buildingExemplar(o, false).toBuffer());

	let lot = new DBPF();
	lot.add([FileType.Exemplar, LOT_CONFIG_GROUP, o.lotInstance], lotConfigExemplar(o).toBuffer());
	lot.add([FileType.Exemplar, o.buildingGroup, o.lotInstance], buildingExemplar(o, true).toBuffer());
	return { desc, lot };
}
