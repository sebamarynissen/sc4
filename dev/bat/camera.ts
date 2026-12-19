// # camera.ts
// The SimCity 4 camera, as recovered from a real BAT export: the UV
// coordinates of a BAT model are an exact affine function of the vertex
// positions (fit error < 0.7 px), which means they *are* screen coordinates of
// an orthographic camera. That camera has an azimuth of 22.5 degrees and an
// elevation of 45 degrees, and zoom 5 has 6.983 pixels per meter. Every zoom
// level below that halves the scale.
//
// Screen space: u points right, v points *down*, both in pixels, with the
// model origin at (0, 0).
export type Vec3 = [number, number, number];
// A rectangle of screen pixels (see above), at a given zoom's scale.
export type ScreenWindow = { u0: number, v0: number, width: number, height: number };

export const AZIMUTH = 22.5*Math.PI/180;
export const ELEVATION = 45*Math.PI/180;
export const SCALE_ZOOM_5 = 6.983;
export const ZOOMS = [1, 2, 3, 4, 5] as const;

// World directions that map to a screen step of one pixel-unit to the right
// (U) or downwards (V).
const sa = Math.sin(AZIMUTH), ca = Math.cos(AZIMUTH);
const se = Math.sin(ELEVATION), ce = Math.cos(ELEVATION);
export const U: Vec3 = [ca, 0, -sa];
export const V: Vec3 = [sa*se, -ce, ca*se];
// The direction pointing from the scene towards the camera.
export const TO_CAMERA: Vec3 = cross(U, [-V[0], -V[1], -V[2]]);

export function scaleForZoom(zoom: number) {
	return SCALE_ZOOM_5/2**(5-zoom);
}

export function project(p: Vec3, scale: number): [number, number] {
	return [
		scale*(U[0]*p[0]+U[1]*p[1]+U[2]*p[2]),
		scale*(V[0]*p[0]+V[1]*p[1]+V[2]*p[2]),
	];
}

// Rotates a point by the given number of quarter turns. This is how the game
// rotates a model: (x, z) becomes (-z, x), measured from the S3D files.
export function rotate([x, y, z]: Vec3, quarterTurns: number): Vec3 {
	for (let i = 0; i < quarterTurns; i++) [x, z] = [-z, x];
	return [x, y, z];
}

function cross(a: Vec3, b: Vec3): Vec3 {
	return [
		a[1]*b[2]-a[2]*b[1],
		a[2]*b[0]-a[0]*b[2],
		a[0]*b[1]-a[1]*b[0],
	];
}

// # Box
// An axis-aligned box. From the camera we always see its top, +x and +z face.
export type Box = { min: Vec3, max: Vec3 };

export type Face = {
	name: 'top' | 'east' | 'south';
	// The 4 corners in 3D, counter-clockwise when seen from outside.
	corners: Vec3[];
	// Plane: which coordinate is fixed (0 = x, 1 = y, 2 = z) and its value.
	axis: 0 | 1 | 2;
	value: number;
};

export function visibleFaces({ min, max }: Box): Face[] {
	const [x0, y0, z0] = min, [x1, y1, z1] = max;
	return [
		{
			name: 'top', axis: 1, value: y1,
			corners: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
		},
		{
			name: 'east', axis: 0, value: x1,
			corners: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
		},
		{
			name: 'south', axis: 2, value: z1,
			corners: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
		},
	];
}

// Lifts a screen position onto the plane of a face: solves for the two free
// coordinates, given the fixed one.
export function unproject(face: Face, X: number, Y: number, scale: number): Vec3 {
	const free = [0, 1, 2].filter(i => i !== face.axis);
	const [a, b] = free;
	const fixed = face.axis;
	const u = X/scale-U[fixed]*face.value;
	const v = Y/scale-V[fixed]*face.value;
	const det = U[a]*V[b]-U[b]*V[a];
	const out: Vec3 = [0, 0, 0];
	out[fixed] = face.value;
	out[a] = (u*V[b]-U[b]*v)/det;
	out[b] = (U[a]*v-V[a]*u)/det;
	return out;
}

export function boxCorners({ min, max }: Box): Vec3[] {
	let out: Vec3[] = [];
	for (let i = 0; i < 8; i++) {
		out.push([i&1 ? max[0] : min[0], i&2 ? max[1] : min[1], i&4 ? max[2] : min[2]]);
	}
	return out;
}
