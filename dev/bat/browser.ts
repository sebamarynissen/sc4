// # browser.ts
// Runs inside headless Chromium. Provides two things:
//  - renderTrue(): renders the "true" 3D scene with the exact SimCity 4 camera.
//  - renderBaked(): renders the finished cardboard box models (S3D + textures)
//    with that same camera, to verify the bake.
// Both return premultiplied RGBA, top row first, as base64.
import * as THREE from 'three';
import { U, V, TO_CAMERA, SCALE_ZOOM_5, scaleForZoom, type ScreenWindow as Window } from './camera.js';

export type SceneFactory = (three: typeof THREE) => { root: THREE.Object3D };

function createCamera(w: Window, scale: number) {
	const cam = new THREE.OrthographicCamera(
		w.u0/scale, (w.u0+w.width)/scale,
		-w.v0/scale, -(w.v0+w.height)/scale,
		1, 6000,
	);
	cam.up.set(-V[0], -V[1], -V[2]);
	cam.position.set(...TO_CAMERA.map(c => c*3000) as [number, number, number]);
	cam.lookAt(0, 0, 0);
	cam.updateMatrixWorld();
	return cam;
}

function createRenderer(width: number, height: number, antialias: boolean) {
	const canvas = document.createElement('canvas');
	canvas.width = width; canvas.height = height;
	document.body.appendChild(canvas);
	const renderer = new THREE.WebGLRenderer({
		canvas, antialias, alpha: true, premultipliedAlpha: true,
		preserveDrawingBuffer: true,
	});
	renderer.setPixelRatio(1);
	renderer.setSize(width, height, false);
	renderer.setClearColor(0x000000, 0);
	return renderer;
}

function readPixels(renderer: THREE.WebGLRenderer, width: number, height: number) {
	const gl = renderer.getContext();
	const buf = new Uint8Array(width*height*4);
	gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
	const out = new Uint8Array(buf.length);
	for (let y = 0; y < height; y++) {
		out.set(buf.subarray((height-1-y)*width*4, (height-y)*width*4), y*width*4);
	}
	let bin = '';
	for (let i = 0; i < out.length; i += 0x8000) {
		bin += String.fromCharCode(...out.subarray(i, i+0x8000));
	}
	return btoa(bin);
}

// A soft sky gradient, prefiltered for use as an environment map so that
// glass actually reflects something.
function createEnvironment(renderer: THREE.WebGLRenderer) {
	const sky = new THREE.Scene();
	const geo = new THREE.SphereGeometry(50, 32, 16);
	const colors: number[] = [];
	const pos = geo.attributes.position;
	const top = new THREE.Color(0x9fc4e8), mid = new THREE.Color(0xf2f4f6), bottom = new THREE.Color(0x6d675f);
	for (let i = 0; i < pos.count; i++) {
		const t = pos.getY(i)/50;
		const c = t > 0 ? mid.clone().lerp(top, Math.pow(t, 0.6)) : mid.clone().lerp(bottom, Math.pow(-t, 0.5));
		colors.push(c.r, c.g, c.b);
	}
	geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	sky.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
	const pmrem = new THREE.PMREMGenerator(renderer);
	const target = pmrem.fromScene(sky, 0.02);
	pmrem.dispose();
	return target.texture;
}

function renderTrue(factory: SceneFactory, opts: {
	rotation: number, window: Window, supersample: number,
}) {
	const { rotation, window: w, supersample: ss } = opts;
	const W = w.width*ss, H = w.height*ss;
	const renderer = createRenderer(W, H, true);
	const scene = new THREE.Scene();
	const { root } = factory(THREE);
	// The game rotates the model, not the camera: (x, z) -> (-z, x).
	root.rotation.y = -rotation*Math.PI/2;
	scene.add(root);
	scene.environment = createEnvironment(renderer);
	scene.environmentIntensity = 0.8;

	const camera = createCamera(w, SCALE_ZOOM_5);
	// Lights are fixed to the screen, since the baked shading can't change.
	const toWorld = (x: number, y: number, z: number) =>
		new THREE.Vector3(x, y, z).transformDirection(camera.matrixWorld);
	const sun = new THREE.DirectionalLight(0xfff3e0, 2.4);
	sun.position.copy(toWorld(-0.55, 0.65, 0.75).multiplyScalar(500));
	scene.add(sun);
	scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x777064, 0.9));

	renderer.render(scene, camera);
	const data = readPixels(renderer, W, H);
	renderer.dispose();
	document.body.removeChild(renderer.domElement);
	return { width: W, height: H, data };
}

type BakedGroup = {
	positions: number[];   // x, y, z per vertex
	uvs: number[];
	indices: number[];
	texture: { width: number, height: number, data: string };
};
function renderBaked(opts: { zoom: number, window: Window, groups: BakedGroup[] }) {
	const { zoom, window: w, groups } = opts;
	const scale = scaleForZoom(zoom);
	const renderer = createRenderer(w.width, w.height, false);
	const scene = new THREE.Scene();
	for (const g of groups) {
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.Float32BufferAttribute(g.positions, 3));
		geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uvs, 2));
		geo.setIndex(g.indices);
		const bytes = Uint8Array.from(atob(g.texture.data), c => c.charCodeAt(0));
		const tex = new THREE.DataTexture(bytes, g.texture.width, g.texture.height, THREE.RGBAFormat);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.minFilter = tex.magFilter = THREE.LinearFilter;
		tex.generateMipmaps = false;
		tex.flipY = false;
		tex.needsUpdate = true;
		// This mirrors the material of the game: alpha test, no blending.
		const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.FrontSide });
		scene.add(new THREE.Mesh(geo, mat));
	}
	renderer.render(scene, createCamera(w, scale));
	const data = readPixels(renderer, w.width, w.height);
	renderer.dispose();
	document.body.removeChild(renderer.domElement);
	return { width: w.width, height: w.height, data };
}

export function install(factory: SceneFactory) {
	(window as any).bat = {
		renderTrue: (opts: any) => renderTrue(factory, opts),
		renderBaked,
		bounds(rotation: number) {
			const { root } = factory(THREE);
			root.rotation.y = -rotation*Math.PI/2;
			root.updateMatrixWorld(true);
			const box = new THREE.Box3().setFromObject(root);
			return { min: box.min.toArray(), max: box.max.toArray() };
		},
	};
}
export { U };
