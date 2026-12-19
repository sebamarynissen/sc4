// # render.ts
// Node-side driver for the headless Chromium that renders the true scene and
// the baked boxes. Needs `three`, `playwright` and `esbuild` to be installed.
import path from 'node:path';
import { createRequire } from 'node:module';
import { Image } from './bitmap.js';
import type { Box, ScreenWindow as Window } from './camera.js';

const require = createRequire(import.meta.url);

export type Session = Awaited<ReturnType<typeof openSession>>;

function decode(result: { width: number, height: number, data: string }) {
	let bytes = new Uint8Array(Buffer.from(result.data, 'base64'));
	return Image.fromPremultipliedBytes(result.width, result.height, bytes);
}

export async function openSession(scenePath: string) {
	const { build } = require('esbuild');
	const { chromium } = require('playwright');
	const bundled = await build({
		stdin: {
			contents: [
				`import scene from ${JSON.stringify(path.resolve(scenePath))};`,
				`import { install } from './browser.ts';`,
				`install(scene);`,
			].join('\n'),
			resolveDir: import.meta.dirname,
			loader: 'ts',
		},
		bundle: true, format: 'iife', write: false, minify: true,
		// camera.ts is shared with node and uses .js import specifiers.
		resolveExtensions: ['.ts', '.js'],
	});
	const browser = await chromium.launch({
		args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	const page = await browser.newPage();
	page.on('pageerror', (e: Error) => console.error('[page error]', e.message));
	page.on('console', (m: any) => { if (m.type() === 'error') console.error('[page]', m.text()); });
	await page.setContent('<body style="margin:0"></body>');
	await page.addScriptTag({ content: bundled.outputFiles[0].text });
	return {
		async bounds(rotation: number): Promise<Box> {
			return page.evaluate((r: number) => (globalThis as any).bat.bounds(r), rotation);
		},
		async renderTrue(rotation: number, window: Window, supersample: number) {
			let result = await page.evaluate(
				(opts: any) => (globalThis as any).bat.renderTrue(opts),
				{ rotation, window, supersample },
			);
			return decode(result).downsample(supersample);
		},
		async renderBaked(zoom: number, window: Window, groups: any[]) {
			let result = await page.evaluate(
				(opts: any) => (globalThis as any).bat.renderBaked(opts),
				{ zoom, window, groups },
			);
			return decode(result);
		},
		close: () => browser.close(),
	};
}
