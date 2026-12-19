// # solow.ts
// A "true" 3D model of the Solow Building (9 West 57th Street, New York, SOM,
// 1974): a ~210 m, 50 floor tower with a dark bronze glass curtain wall whose
// curved north and south elevations taper towards the top, standing on a
// colonnade above a recessed glass lobby.
//
// The facts used: height ~210 m, 50 floors, curved & tapering north/south
// facades, flat east/west facades, set back from both streets, columns
// carrying the tower above the plaza. The exact plan dimensions are estimates.
//
// This module runs in the browser (it gets passed three.js), but the `meta`
// is read by node as well.
import type * as THREE_NS from 'three';

export const meta = {
	name: 'SolowBuilding',
	plopName: 'BuildingPlop_SolowBuilding',
	description: 'Solow Building (9 West 57th Street), baked from a true 3D model.',
	modelGroup: 0x2a6f81c5,
	baseInstance: 0x00040000,
	buildingGroup: 0x6e3b1d43,
	buildingInstance: 0x7a15c3da,
	lotInstance: 0x4c8e2b18,
	guid: 0x3f7a9c22,
};

// Dimensions in meters.
const HALF_WIDTH = 20;       // east-west, constant over the height
const LOBBY = 10;            // height of the colonnade/lobby
const HEIGHT = 210;          // roof
const FLOORS = 50;
const D_BASE = 17.5;         // half depth at the base of the tower
const D_TOP = 10;            // half depth at the roof
const BULGE_BASE = 2.6;      // how far the curved facades bulge in the middle
const BULGE_TOP = 1.4;
const BAY = 1.5;

const lerp = (a: number, b: number, t: number) => a+(b-a)*t;
function halfDepth(t: number) { return lerp(D_BASE, D_TOP, t); }
function bulge(x: number, t: number) {
	let k = x/HALF_WIDTH;
	return lerp(BULGE_BASE, BULGE_TOP, t)*(1-k*k);
}

export default function createScene(THREE: typeof THREE_NS) {
	const root = new THREE.Group();
	// Deterministic noise.
	let seed = 7;
	const rand = () => (seed = (seed*16807)%2147483647)/2147483647;

	// ## Facade material
	// One texture covers a bay (1.5 m) by a floor (4 m): bronze glass above a
	// darker spandrel panel, divided by mullions.
	function facadeTexture() {
		const c = document.createElement('canvas');
		c.width = 96; c.height = 256;
		const g = c.getContext('2d')!;
		g.fillStyle = '#2a2420';
		g.fillRect(0, 0, 96, 256);
		const glass = g.createLinearGradient(0, 0, 0, 186);
		glass.addColorStop(0, '#b39777');
		glass.addColorStop(0.45, '#75604a');
		glass.addColorStop(1, '#43352a');
		g.fillStyle = glass;
		g.fillRect(4, 6, 88, 178);
		// Spandrel: opaque, a little lighter at its top edge.
		const spandrel = g.createLinearGradient(0, 192, 0, 256);
		spandrel.addColorStop(0, '#4a3f35');
		spandrel.addColorStop(1, '#2d2620');
		g.fillStyle = spandrel;
		g.fillRect(0, 192, 96, 64);
		g.fillStyle = '#17120f';
		g.fillRect(0, 186, 96, 6);        // sill
		g.fillRect(0, 0, 96, 6);          // head
		g.fillRect(0, 0, 4, 256);         // mullion
		g.fillRect(92, 0, 4, 256);
		g.fillStyle = 'rgba(255,235,210,0.10)';
		g.fillRect(4, 6, 2, 178);          // glint
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.anisotropy = 8;
		tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
		return tex;
	}
	const facade = new THREE.MeshStandardMaterial({
		map: facadeTexture(), vertexColors: true,
		metalness: 0.3, roughness: 0.25, envMapIntensity: 1.3, side: THREE.DoubleSide,
	});

	// A curtain wall made of one flat panel per bay and floor, like the real
	// thing. `at(i, j)` is the position of grid corner (i, j).
	function wall(cols: number, rows: number, at: (i: number, j: number) => [number, number, number], flip: boolean) {
		const pos: number[] = [], uv: number[] = [], col: number[] = [];
		for (let j = 0; j < rows; j++) {
			// Every floor reflects a little differently.
			const floorTint = 0.93+rand()*0.14;
			for (let i = 0; i < cols; i++) {
				const t = j/rows;
				const sky = 0.85+0.45*t;      // upper floors mirror more sky
				const tint = floorTint*sky*(0.97+rand()*0.06);
				const corners = [at(i, j), at(i+1, j), at(i+1, j+1), at(i, j+1)];
				const uvs = [[0, 1], [1, 1], [1, 0], [0, 0]];
				const order = flip ? [0, 3, 2, 0, 2, 1] : [0, 1, 2, 0, 2, 3];
				for (const k of order) {
					pos.push(...corners[k]);
					uv.push(...uvs[k]);
					col.push(tint, tint*0.99, tint*0.97);
				}
			}
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
		geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
		geo.computeVertexNormals();
		return new THREE.Mesh(geo, facade);
	}

	const cols = Math.round(2*HALF_WIDTH/BAY);
	const yAt = (j: number) => LOBBY+(HEIGHT-LOBBY)*j/FLOORS;
	const tAt = (j: number) => j/FLOORS;
	const xAt = (i: number) => -HALF_WIDTH+2*HALF_WIDTH*i/cols;

	// South (+z) and north (-z) elevations: curved, leaning back.
	root.add(wall(cols, FLOORS, (i, j) => {
		const x = xAt(i), t = tAt(j);
		return [x, yAt(j), halfDepth(t)+bulge(x, t)];
	}, false));
	root.add(wall(cols, FLOORS, (i, j) => {
		const x = xAt(i), t = tAt(j);
		return [x, yAt(j), -(halfDepth(t)+bulge(x, t))];
	}, true));
	// East & west: flat, but narrowing at the top. The bays have a constant
	// width, counted from the middle, so that the mullions stay vertical; the
	// outermost bays follow the tapering edge.
	const K = Math.ceil(D_BASE/BAY);
	for (const side of [1, -1]) {
		for (let i = -K; i < K; i++) {
			root.add(wall(1, FLOORS, (c, j) => {
				const clamp = (z: number, t: number) => Math.max(-halfDepth(t), Math.min(halfDepth(t), z));
				const z = (i+c)*BAY;
				return [side*HALF_WIDTH, yAt(j), clamp(z, tAt(j))];
			}, side < 0));
		}
	}

	// ## Roof
	// The plan of the tower at a given height: straight east/west sides and
	// curved north/south sides.
	function plan(t: number) {
		const shape = new THREE.Shape();
		const N = 24;
		for (let i = 0; i <= N; i++) {
			const x = -HALF_WIDTH+2*HALF_WIDTH*i/N;
			const z = halfDepth(t)+bulge(x, t);
			if (i === 0) shape.moveTo(x, -z); else shape.lineTo(x, -z);
		}
		for (let i = N; i >= 0; i--) {
			const x = -HALF_WIDTH+2*HALF_WIDTH*i/N;
			shape.lineTo(x, halfDepth(t)+bulge(x, t));
		}
		return shape;
	}
	const roofMat = new THREE.MeshStandardMaterial({ color: 0x55544f, roughness: 0.9, metalness: 0 });
	const roof = new THREE.Mesh(new THREE.ShapeGeometry(plan(1)), roofMat);
	roof.rotation.x = -Math.PI/2;
	roof.position.y = HEIGHT;
	root.add(roof);
	// Mechanical penthouse and a few details on the roof.
	const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE_NS.Material) => {
		const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
		m.position.set(x, y+h/2, z);
		root.add(m);
	};
	const penthouse = new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 0.8 });
	box(24, 5, 9, 0, HEIGHT, 0, penthouse);
	box(8, 2.5, 5, -9, HEIGHT+5, 0, penthouse);
	box(3, 1.8, 3, 8, HEIGHT+5, 1, penthouse);

	// ## Colonnade and lobby
	const stone = new THREE.MeshStandardMaterial({ color: 0xbdb7ac, roughness: 0.75 });
	const slab = new THREE.MeshStandardMaterial({ color: 0x2b2824, roughness: 0.6 });
	const lobby = new THREE.MeshStandardMaterial({
		color: 0x1d1a17, roughness: 0.15, metalness: 0.6,
		emissive: 0x6b4a22, emissiveIntensity: 0.35,
	});
	// The underside of the tower follows its curved plan.
	const soffit = new THREE.Mesh(
		new THREE.ExtrudeGeometry(plan(0), { depth: 0.8, bevelEnabled: false }), slab);
	soffit.rotation.x = -Math.PI/2;
	soffit.position.y = LOBBY-0.8;
	root.add(soffit);
	// The recessed lobby, set back behind the columns.
	box(2*HALF_WIDTH-6, LOBBY-0.8, 2*(D_BASE-3), 0, 0, 0, lobby);
	const colGeo = new THREE.CylinderGeometry(0.75, 0.75, LOBBY-0.8, 16);
	for (const x of [-18, -9, 0, 9, 18]) {
		for (const s of [1, -1]) {
			const m = new THREE.Mesh(colGeo, stone);
			m.position.set(x, (LOBBY-0.8)/2, s*(D_BASE+bulge(x, 0)-1.2));
			root.add(m);
		}
	}
	for (const s of [1, -1]) {
		for (const z of [-8, 8]) {
			const m = new THREE.Mesh(colGeo, stone);
			m.position.set(s*(HALF_WIDTH-1.2), (LOBBY-0.8)/2, z);
			root.add(m);
		}
	}
	return { root };
}
