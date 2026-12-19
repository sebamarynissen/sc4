import * as THREE from 'three';
// data: { views: [{ vertices:[x,y,z,u,v...], groups:[{indices, tex:{w,h,rgba(base64)}}] }], options }
window.render = function(data, opts) {
  const W = opts.cell, H = opts.cell;
  const canvas = document.createElement('canvas');
  canvas.width = W*data.views.length; canvas.height = H;
  document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setScissorTest(true);
  renderer.setClearColor(0xdfe6ea);
  data.views.forEach((view, i) => {
    const scene = new THREE.Scene();
    for (const g of view.groups) {
      const geo = new THREE.BufferGeometry();
      const n = g.vertices.length/5;
      const pos = new Float32Array(n*3), uv = new Float32Array(n*2);
      for (let k = 0; k < n; k++) {
        pos.set(g.vertices.slice(k*5, k*5+3), k*3);
        uv[k*2] = g.vertices[k*5+3];
        uv[k*2+1] = opts.flipV ? 1-g.vertices[k*5+4] : g.vertices[k*5+4];
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(g.indices);
      const bin = Uint8Array.from(atob(g.tex.rgba), c => c.charCodeAt(0));
      const tex = new THREE.DataTexture(bin, g.tex.w, g.tex.h, THREE.RGBAFormat);
      tex.flipY = false; tex.needsUpdate = true;
      tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      const mat = new THREE.MeshBasicMaterial({ map: tex, side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide });
      scene.add(new THREE.Mesh(geo, mat));
    }
    const r = opts.radius, a = opts.azimuth*Math.PI/180, e = opts.elevation*Math.PI/180;
    const aspect = W/H;
    const cam = new THREE.OrthographicCamera(-r*aspect, r*aspect, r, -r, 1, 5000);
    const d = 1000;
    cam.position.set(d*Math.cos(e)*Math.sin(a), opts.target+d*Math.sin(e), d*Math.cos(e)*Math.cos(a));
    cam.lookAt(0, opts.target, 0);
    renderer.setViewport(i*W, 0, W, H);
    renderer.setScissor(i*W, 0, W, H);
    renderer.render(scene, cam);
  });
  return true;
};
