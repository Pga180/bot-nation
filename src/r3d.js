/* Bot Nation 3D view (three.js r159, vendored). Pure view: reads world state, never changes it. */
(function () {
'use strict';
const T3 = self.THREE;
function supported() {
  if (!T3) return false;
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
function create(canvas, BN) {
  const W = BN.W, H = BN.H;
  const mobile = matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
  const renderer = new T3.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance', alpha: false });
  let dprCap = mobile ? 1.5 : 2, shadows = !mobile;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, dprCap));
  renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = T3.PCFSoftShadowMap;
  const scene = new T3.Scene();
  const camera = new T3.PerspectiveCamera(40, 1, 0.3, 400);
  const fog = new T3.Fog(0x9fd0ff, 60, 160); scene.fog = fog;
  const hemi = new T3.HemisphereLight(0xdfefff, 0x4a5a3a, 1.1); scene.add(hemi);
  const sun = new T3.DirectionalLight(0xfff1d6, 2.2); sun.castShadow = shadows;
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 26, bottom: -26, near: 1, far: 140 }); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const wx = tx => tx - W / 2 + 0.5, wz = ty => ty - H / 2 + 0.5;
  const C = new T3.Color(), C2 = new T3.Color(), M4 = new T3.Matrix4(), Q = new T3.Quaternion(), V = new T3.Vector3(), Sc = new T3.Vector3(), E = new T3.Euler();
  const mats = {};
  const mat = (hex, opt) => { const k = hex + (opt ? JSON.stringify(opt) : ''); return mats[k] || (mats[k] = new T3.MeshLambertMaterial(Object.assign({ color: hex }, opt || {}))); };
  const hash = (a, b, s) => { let h = (a * 374761393 + b * 668265263 + (s || 0)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  /* ---------- terrain ---------- */
  let S = null, seed = -1, th = new Float32Array(W * H), ch = new Float32Array((W + 1) * (H + 1));
  const tGeo = new T3.BufferGeometry();
  const tPos = new Float32Array(W * H * 18), tCol = new Float32Array(W * H * 18);
  tGeo.setAttribute('position', new T3.BufferAttribute(tPos, 3)); tGeo.setAttribute('color', new T3.BufferAttribute(tCol, 3));
  const terrain = new T3.Mesh(tGeo, new T3.MeshLambertMaterial({ vertexColors: true })); terrain.receiveShadow = true; scene.add(terrain);
  const water = new T3.Mesh(new T3.PlaneGeometry(W + 0.02, H + 0.02), new T3.MeshPhongMaterial({ color: 0x3b7dd8, transparent: true, opacity: 0.82, shininess: 90, specular: 0x88aaff }));
  water.rotation.x = -Math.PI / 2; water.position.y = -0.14; water.receiveShadow = true; scene.add(water);
  const base = new T3.Mesh(new T3.BoxGeometry(W + 0.6, 2, H + 0.6), mat(0x4a3a2c)); base.position.y = -1.56; scene.add(base);
  const rim = new T3.Mesh(new T3.BoxGeometry(W + 0.9, 0.18, H + 0.9), mat(0x2e2620)); rim.position.y = -2.6; scene.add(rim);
  function stoneHill(x, y) { let k = 0, t = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; t++; if (S.ter[ny * W + nx] === BN.STONE) k++; } return k / t; }
  function buildHeights() {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, t = S.ter[i], h = hash(x, y, S.seed);
      th[i] = t === BN.WATER ? -0.55 : t === BN.STONE ? 0.3 + stoneHill(x, y) * 1.9 + h * 0.25 : t === BN.FOREST ? 0.12 + h * 0.12 : t === BN.FIELD ? 0.05 : 0.04 + h * 0.08; }
    for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) { let s = 0, k = 0, wet = false;
      for (const [dx, dy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const tx = x + dx, ty = y + dy; if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue; const v = th[ty * W + tx]; s += v; k++; if (S.ter[ty * W + tx] === BN.WATER) wet = true; }
      const edge = x === 0 || y === 0 || x === W || y === H;
      ch[y * (W + 1) + x] = edge ? Math.min(-0.05, s / k) : wet ? Math.min(s / k, -0.18) : s / k; }
    let p = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = [wx(x) - 0.5, ch[y * (W + 1) + x], wz(y) - 0.5], b = [wx(x) + 0.5, ch[y * (W + 1) + x + 1], wz(y) - 0.5], c = [wx(x) + 0.5, ch[(y + 1) * (W + 1) + x + 1], wz(y) + 0.5], d = [wx(x) - 0.5, ch[(y + 1) * (W + 1) + x], wz(y) + 0.5];
      for (const v of (x + y) % 2 ? [a, d, b, b, d, c] : [a, d, c, a, c, b]) { tPos[p++] = v[0]; tPos[p++] = v[1]; tPos[p++] = v[2]; }
    }
    tGeo.attributes.position.needsUpdate = true; tGeo.computeVertexNormals(); tGeo.computeBoundingSphere();
  }
  function hAt(fx, fy) { // continuous ground height at tile coords (tile centers at integer + 0.5)
    const x = Math.max(0, Math.min(W - 0.001, fx + 0.5)), y = Math.max(0, Math.min(H - 0.001, fy + 0.5)), ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy;
    const g = (a, b) => ch[Math.min(H, b) * (W + 1) + Math.min(W, a)];
    return (g(ix, iy) * (1 - u) + g(ix + 1, iy) * u) * (1 - v) + (g(ix, iy + 1) * (1 - u) + g(ix + 1, iy + 1) * u) * v;
  }
  const SEAS = { grass: ['#6db352', '#78b84f', '#b8a050', '#c9d2cf'], grass2: ['#5fa648', '#6aab45', '#a99146', '#bcc6c2'], leaf: ['#2f8a47', '#2a7d40', '#d0702c', '#6c8a7a'], field: ['#d8c25a', '#e3c94e', '#c79a45', '#cfc8b8'] };
  function tileColor(i, x, y, season, own, road) {
    const t = S.ter[i], r = S.res[i], h = hash(x, y, S.seed);
    if (t === BN.WATER) C.set('#5a7f7a'); else if (t === BN.STONE) { C.set(h < 0.5 ? '#8f9488' : '#9a9d93'); if (th[i] < 1.0) { C2.set(SEAS.grass2[season]); C.lerp(C2, 0.45 * (1 - th[i])); } if (th[i] > 1.4 && season === 3) C.set('#eef2f5'); }
    else if (t === BN.FIELD) { const f = Math.min(1, r / 8); C.set(SEAS.field[season]); C2.set('#8a6a42'); C.lerp(C2, season === 3 ? 0.2 : 1 - f); }
    else if (t === BN.FOREST) C.set(SEAS.grass2[season]).multiplyScalar(0.85);
    else C.set(h < 0.5 ? SEAS.grass[season] : SEAS.grass2[season]);
    if (road && t !== BN.WATER) C.set('#b9a27e');
    if (own) { C2.set(own); C.lerp(C2, 0.16); }
    return C;
  }
  function paintTerrain(own, roads) {
    const season = BN.seasonOf(S.t); let p = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, col = tileColor(i, x, y, season, own[i], roads[i]);
      for (let k = 0; k < 6; k++) { const sh = k < 3 ? 1 : 0.94; tCol[p++] = col.r * sh; tCol[p++] = col.g * sh; tCol[p++] = col.b * sh; }
    }
    tGeo.attributes.color.needsUpdate = true;
  }
  /* trees, rocks, crops */
  const treeTop = new T3.InstancedMesh(new T3.ConeGeometry(0.34, 0.85, 6), mat(0xffffff), 1800), treeTrunk = new T3.InstancedMesh(new T3.CylinderGeometry(0.05, 0.07, 0.3, 5), mat(0x6b4a2b), 1800);
  const rocks = new T3.InstancedMesh(new T3.DodecahedronGeometry(0.26, 0), mat(0xffffff), 900), crops = new T3.InstancedMesh(new T3.BoxGeometry(0.78, 0.14, 0.14), mat(0xffffff), 900);
  for (const m of [treeTop, treeTrunk, rocks]) { m.castShadow = shadows; m.receiveShadow = true; scene.add(m); } crops.receiveShadow = true; scene.add(crops);
  function placeFlora() {
    const season = BN.seasonOf(S.t); let nt = 0, nr = 0, nc = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, t = S.ter[i], r = S.res[i];
      if (t === BN.FOREST) { const n = r >= 12 ? 3 : r >= 5 ? 2 : r >= 1 ? 1 : 0;
        for (let k = 0; k < n && nt < 1800; k++) { const ox = (hash(x + k * 7, y, 11) - 0.5) * 0.62, oz = (hash(x, y + k * 5, 13) - 0.5) * 0.62, s = 0.75 + hash(x * 3 + k, y * 3, 17) * 0.55; const gx = wx(x) + ox, gz = wz(y) + oz, gy = hAt(x + ox, y + oz);
          V.set(gx, gy + 0.15 * s, gz); Sc.set(s, s, s); M4.compose(V, Q.identity(), Sc); treeTrunk.setMatrixAt(nt, M4);
          V.set(gx, gy + 0.6 * s, gz); M4.compose(V, Q.identity(), Sc); treeTop.setMatrixAt(nt, M4);
          C.set(SEAS.leaf[season]).offsetHSL((hash(x, y, k) - 0.5) * 0.05, 0, (hash(y, x, k) - 0.5) * 0.08); treeTop.setColorAt(nt, C); nt++; } }
      else if (t === BN.STONE && hash(x, y, 23) > 0.62 && nr < 900) { const s = 0.4 + Math.min(1, r / 25) * 0.45 + hash(x, y, 29) * 0.25; V.set(wx(x) + (hash(x, y, 31) - 0.5) * 0.4, hAt(x, y) + 0.08, wz(y) + (hash(x, y, 37) - 0.5) * 0.4); E.set(hash(x, y, 1) * 3, hash(x, y, 2) * 3, 0); Q.setFromEuler(E); Sc.set(s, s * 0.75, s); M4.compose(V, Q, Sc); rocks.setMatrixAt(nr, M4); C.set(hash(x, y, 41) < 0.5 ? '#7d8089' : '#9a9ca6'); rocks.setColorAt(nr, C); nr++; Q.identity(); }
      else if (t === BN.FIELD && season !== 3 && r >= 1 && nc < 898) { const f = Math.min(1, r / 8);
        for (let k = 0; k < 2; k++) { V.set(wx(x), hAt(x, y) + 0.06 * f + 0.02, wz(y) - 0.2 + k * 0.4); Sc.set(1, 0.4 + f, 1); M4.compose(V, Q.identity(), Sc); crops.setMatrixAt(nc, M4); C.set(season === 2 ? '#c99a3f' : f > 0.5 ? '#e9cf4a' : '#9fbf4a'); crops.setColorAt(nc++, C); } }
    }
    treeTop.count = treeTrunk.count = nt; rocks.count = nr; crops.count = nc;
    for (const m of [treeTop, treeTrunk, rocks, crops]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  /* territories and roads (view only) */
  function territory() {
    const own = new Array(W * H).fill(''), nats = Object.values(S.nats).filter(n => n.alive), sizes = {};
    for (const n of nats) sizes[n.id] = BN.members(n).length;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let best = null, bd = 9; for (const n of nats) { const r = 4 + Math.sqrt(sizes[n.id]) * 1.7, d = Math.hypot(x - n.cap.x, y - n.cap.y) / r; if (d <= 1 && d < bd) { bd = d; best = n; } } if (best) own[y * W + x] = best.col[0]; }
    return own;
  }
  function roadTiles() {
    const r = new Uint8Array(W * H);
    for (const id in S.nats) { const n = S.nats[id]; if (!n.alive || !BN.hasTech(n, 'roads')) continue;
      for (const bid in S.bld) { const b = S.bld[bid]; if (b.gone || !b.done) continue; const own = ownerNat(b); if (own !== n) continue;
        let x = n.cap.x, y = n.cap.y; for (let k = 0; k < 60 && (x !== b.x || y !== b.y); k++) { if (Math.abs(b.x - x) >= Math.abs(b.y - y)) x += Math.sign(b.x - x); else y += Math.sign(b.y - y); if (S.ter[y * W + x] !== BN.WATER) r[y * W + x] = 1; } } }
    return r;
  }
  function ownerNat(b) { const [k, id] = b.owner.split(':'); if (k === 'nat') return S.nats[id]; const hh = S.hh[id]; const m = hh && BN.byId(hh.members[0] || hh.kids[0]); return m && m.nat ? S.nats[m.nat] : null; }

  /* ---------- buildings ---------- */
  const G = { box: new T3.BoxGeometry(1, 1, 1), pyr: new T3.ConeGeometry(0.72, 1, 4), cyl: new T3.CylinderGeometry(0.5, 0.5, 1, 10), cone: new T3.ConeGeometry(0.5, 1, 10), dome: new T3.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), flag: new T3.PlaneGeometry(0.4, 0.26) };
  G.pyr.rotateY(Math.PI / 4);
  const winMat = new T3.MeshBasicMaterial({ vertexColors: true }), fireMat = new T3.MeshBasicMaterial({ color: 0xff8a2a }), scafMat = new T3.LineBasicMaterial({ color: 0xf4e3c1 });
  const bGroup = new T3.Group(); scene.add(bGroup);
  const townMat = new T3.MeshLambertMaterial({ vertexColors: true });
  let bSig = '', spinners = [], flames = [], winGeo = null, winRanges = [], chimneys = {}, pits = [];
  function part(g, geo, m, x, y, z, sx, sy, sz, ry) { const o = new T3.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); if (ry) o.rotation.y = ry; o.castShadow = shadows; o.receiveShadow = true; g.add(o); return o; }
  function levelOf(n) { return n && n.tech ? Object.keys(n.tech).length : 1; }
  function makeBuilding(b) { const g = makeBuilding0(b); g.traverse(o => { o.userData.bid = b.id; }); return g; }
  const CHIM = { home: [0.2, 0.9], hall: [0.45, 1.25], forge: [0.25, 1.1], school: [0.3, 1.0], library: [0.4, 1.1], mill: [0.2, 1.2], granary: [0, 1.1], market: [0, 0.8], monument: [0, 1.7], shrine: [0, 0.9] };
  function makeBuilding0(b) {
    const g = new T3.Group(), n = ownerNat(b), lvl = levelOf(n), nc = n ? n.col[0] : '#cccccc';
    g.position.set(wx(b.x), hAt(b.x, b.y), wz(b.y)); g.rotation.y = (hash(b.x, b.y, 3) < 0.5 ? 0 : Math.PI / 2);
    if (b.done) { const ch = CHIM[b.type] || [0, 0.9]; const r = g.rotation.y; chimneys[b.id] = [g.position.x + Math.cos(r) * ch[0], g.position.y + ch[1], g.position.z - Math.sin(r) * ch[0]]; }
    if (!b.done) { const p = Math.min(1, ((b.have.w + b.have.s) / Math.max(1, b.need.w + b.need.s)) * 0.5 + (b.work / b.workNeed) * 0.5);
      const fr = new T3.LineSegments(new T3.EdgesGeometry(new T3.BoxGeometry(0.8, 0.7, 0.8)), scafMat); fr.position.y = 0.35; g.add(fr);
      part(g, G.box, mat(0xc9a77a), 0, 0.35 * p, 0, 0.7, 0.7 * p + 0.02, 0.7); return g; }
    const wall = lvl >= 7 ? '#c2c5cc' : lvl >= 4 ? '#eadfc8' : '#c9a77a', roofBase = lvl >= 4 ? null : '#9b7b45';
    switch (b.type) {
      case 'home': { const hh = S.hh[b.owner.split(':')[1]], rc = roofBase || (hh ? hh.col : '#b55'); const tall = lvl >= 7 ? 0.62 : 0.46;
        part(g, G.box, mat(wall), 0, tall / 2, 0, 0.62, tall, 0.56); part(g, G.pyr, mat(rc), 0, tall + 0.2, 0, 0.62, 0.42, 0.56);
        part(g, G.box, winMat, 0.18, tall * 0.55, 0.285, 0.14, 0.12, 0.02); part(g, G.box, mat(0x6b4a2b), -0.12, 0.13, 0.285, 0.14, 0.26, 0.02);
        if (lvl >= 7) part(g, G.box, mat(0x8a8d96), 0.2, tall + 0.32, -0.1, 0.1, 0.3, 0.1); break; }
      case 'hall': { part(g, G.box, mat(wall), 0, 0.36, 0, 1.25, 0.72, 0.9); part(g, G.pyr, mat(lvl >= 4 ? '#7a4b33' : '#9b7b45'), 0, 0.98, 0, 1.3, 0.55, 0.95);
        if (lvl >= 5) for (let k = -2; k <= 2; k++) part(g, G.cyl, mat(0xf2efe6), k * 0.26, 0.36, 0.5, 0.08, 0.72, 0.08);
        for (let k = -1; k <= 1; k++) part(g, G.box, winMat, k * 0.35, 0.42, 0.455, 0.14, 0.16, 0.02);
        part(g, G.cyl, mat(0xdddddd), 0.5, 1.4, 0, 0.03, 1.1, 0.03); const f = part(g, G.flag, new T3.MeshLambertMaterial({ color: nc, side: T3.DoubleSide }), 0.71, 1.78, 0, 1, 1, 1); f.castShadow = false; break; }
      case 'granary': part(g, G.cyl, mat(0xd6b15e), 0, 0.35, 0, 0.55, 0.7, 0.55); part(g, G.cone, mat(0x9b6b2f), 0, 0.9, 0, 0.64, 0.42, 0.64); break;
      case 'school': part(g, G.box, mat(wall), 0, 0.3, 0, 1, 0.6, 0.66); part(g, G.pyr, mat(0x3c6e9f), 0, 0.82, 0, 1.05, 0.45, 0.7); part(g, G.cone, mat(0xffc914), 0, 1.15, 0, 0.16, 0.2, 0.16); for (let k = -1; k <= 1; k++) part(g, G.box, winMat, k * 0.3, 0.34, 0.335, 0.14, 0.14, 0.02); break;
      case 'market': for (const [x, z] of [[-0.4, -0.3], [0.4, -0.3], [-0.4, 0.3], [0.4, 0.3]]) part(g, G.box, mat(0x8b5a33), x, 0.3, z, 0.06, 0.6, 0.06);
        for (let k = 0; k < 4; k++) part(g, G.box, mat(k % 2 ? 0xffffff : nc), -0.36 + k * 0.24, 0.64, 0, 0.24, 0.06, 0.74); part(g, G.box, mat(0xd6b15e), 0, 0.2, 0, 0.6, 0.12, 0.3); break;
      case 'monument': part(g, G.box, mat(0x9a9ca6), 0, 0.08, 0, 0.6, 0.16, 0.6); part(g, G.box, mat(0xd9dce4), 0, 0.85, 0, 0.18, 1.4, 0.18); part(g, G.pyr, mat(0xffc914), 0, 1.64, 0, 0.2, 0.2, 0.2); break;
      case 'library': part(g, G.box, mat(0xf2efe6), 0, 0.35, 0, 1.2, 0.7, 0.8); for (let k = -2; k <= 2; k++) part(g, G.cyl, mat(0xffffff), k * 0.25, 0.35, 0.46, 0.08, 0.7, 0.08); part(g, G.box, mat(0xd9d3c3), 0, 0.74, 0.05, 1.3, 0.08, 0.95); part(g, G.dome, mat(0x5aa3a0), 0, 0.78, 0, 0.6, 0.5, 0.6); break;
      case 'mill': { part(g, G.box, mat(wall), 0, 0.4, 0, 0.6, 0.8, 0.6); part(g, G.pyr, mat(0x8a4b33), 0, 1, 0, 0.62, 0.4, 0.62); const hub = new T3.Group(); hub.position.set(0, 0.85, 0.34); g.add(hub);
        for (let k = 0; k < 4; k++) { const bl = part(hub, G.box, mat(0xf0e6d2), 0, 0, 0, 0.1, 0.9, 0.03); bl.rotation.z = k * Math.PI / 2; bl.position.set(Math.sin(k * Math.PI / 2) * 0.45, Math.cos(k * Math.PI / 2) * 0.45, 0); }
        spinners.push(hub); break; }
      case 'forge': { part(g, G.box, mat(0x5b5550), 0, 0.3, 0, 0.8, 0.6, 0.6); part(g, G.box, mat(0x3a3633), 0.25, 0.75, -0.1, 0.18, 0.6, 0.18); const fl = part(g, G.box, fireMat, 0, 0.22, 0.305, 0.3, 0.2, 0.02); flames.push(fl); break; }
      case 'shrine': { part(g, G.box, mat(0xb9b2a3), 0, 0.06, 0, 0.9, 0.12, 0.9); for (const [x, z] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) part(g, G.cyl, mat(0xefe9dc), x, 0.4, z, 0.07, 0.6, 0.07);
        part(g, G.pyr, mat(0x6d8f7a), 0, 0.85, 0, 0.95, 0.32, 0.95); const fl = part(g, G.cone, fireMat, 0, 0.22, 0, 0.1, 0.16, 0.1); flames.push(fl); break; }
      default: part(g, G.box, mat(wall), 0, 0.3, 0, 0.7, 0.6, 0.7);
    }
    return g;
  }
  // merge every static Lambert part (and every window) into one mesh each: ~2 draw calls for the whole town
  function mergeStatic(groups) {
    bGroup.updateMatrixWorld(true);
    const parts = { lam: [], win: [] }, kill = [];
    for (const g of groups) g.traverse(o => { if (!o.isMesh || o.parent.parent && spinners.includes(o.parent)) return; if (spinners.includes(o.parent)) return;
      if (o.material === winMat) { parts.win.push(o); kill.push(o); } else if (o.material.isMeshLambertMaterial && !flames.includes(o) && o.material.side !== T3.DoubleSide) { parts.lam.push(o); kill.push(o); } });
    const build = (list, colored, ranges) => { let n = 0; const gs = list.map(o => { const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()); g.applyMatrix4(o.matrixWorld); n += g.attributes.position.count; return [g, o]; });
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = colored ? new Float32Array(n * 3) : null; let k = 0;
      for (const [g, o] of gs) { if (ranges) ranges.push({ bid: o.userData.bid, s: k, n: g.attributes.position.count }); pos.set(g.attributes.position.array, k * 3); nor.set(g.attributes.normal.array, k * 3); if (col) { const c = o.material === winMat ? WIN.off : o.material.color; for (let i = 0; i < g.attributes.position.count; i++) { col[(k + i) * 3] = c.r; col[(k + i) * 3 + 1] = c.g; col[(k + i) * 3 + 2] = c.b; } } k += g.attributes.position.count; g.dispose(); }
      const geo = new T3.BufferGeometry(); geo.setAttribute('position', new T3.BufferAttribute(pos, 3)); geo.setAttribute('normal', new T3.BufferAttribute(nor, 3)); if (col) geo.setAttribute('color', new T3.BufferAttribute(col, 3)); return geo; };
    for (const o of kill) o.parent.remove(o);
    if (parts.lam.length) { const m = new T3.Mesh(build(parts.lam, true), townMat); m.castShadow = shadows; m.receiveShadow = true; bGroup.add(m); }
    winRanges = []; winGeo = null; if (parts.win.length) { winGeo = build(parts.win, true, winRanges); bGroup.add(new T3.Mesh(winGeo, winMat)); }
  }
  function syncBuildings() {
    const list = Object.values(S.bld).filter(b => !b.gone);
    const sig = list.map(b => `${b.id}${b.type[0]}${b.done ? 1 : 0}${b.done ? levelOf(ownerNat(b)) : Math.round((b.work / b.workNeed) * 5)}`).join(',') + '|' + Object.values(S.nats).map(n => n.alive && n.fest && S.t < n.fest.until ? n.id : '').join('');
    if (sig === bSig) return; bSig = sig;
    for (const c of bGroup.children.slice()) { bGroup.remove(c); c.traverse(o => { if (o.geometry && o.geometry.attributes.color && o.material === townMat) o.geometry.dispose(); if (o.isMesh && o.material === winMat && !o.geometry.index && o.geometry !== G.box) o.geometry.dispose(); }); }
    spinners = []; flames = []; chimneys = {}; pits = [];
    const tmp = []; for (const b of list) { const g = makeBuilding(b); bGroup.add(g); tmp.push(g); }
    mergeStatic(tmp); winSig = '';
    for (const id in S.nats) { const n = S.nats[id]; if (!n.alive) continue; // the town fire: lit in the evenings
      const g = new T3.Group(); g.position.set(wx(n.cap.x), hAt(n.cap.x, n.cap.y), wz(n.cap.y)); bGroup.add(g);
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2; part(g, G.box, mat(0x7d8089), Math.cos(a) * 0.26, 0.04, Math.sin(a) * 0.26, 0.11, 0.08, 0.11, a); }
      part(g, G.box, mat(0x6b4a2b), 0, 0.05, 0, 0.36, 0.06, 0.08, 0.6); const fl = part(g, G.cone, fireMat, 0, 0.2, 0, 0.22, 0.34, 0.22); fl.castShadow = false; flames.push(fl); pits.push({ fl, n: n.id, p: [g.position.x, g.position.y + 0.45, g.position.z] }); }
    for (const id in S.nats) { const n = S.nats[id]; if (!(n.alive && n.fest && S.t < n.fest.until)) continue; // festival: bonfire and bunting poles
      const g = new T3.Group(); g.position.set(wx(n.cap.x) + 1.2, hAt(n.cap.x + 1, n.cap.y), wz(n.cap.y) + 0.8); bGroup.add(g);
      flames.push(part(g, G.cone, fireMat, 0, 0.3, 0, 0.4, 0.6, 0.4)); part(g, G.box, mat(0x6b4a2b), 0, 0.05, 0, 0.6, 0.08, 0.12);
      const cols = [n.col[0], n.col[1], '#ffffff', '#ffc914', '#ff7eb6', '#29b6f6'];
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; part(g, G.cyl, mat(0xdddddd), Math.cos(a) * 1.2, 0.4, Math.sin(a) * 1.2, 0.03, 0.8, 0.03); part(g, G.box, mat(cols[k]), Math.cos(a) * 1.2, 0.75, Math.sin(a) * 1.2, 0.18, 0.12, 0.02, a); } }
  }

  /* ---------- lights in windows, chimney smoke ---------- */
  const WIN = { off: new T3.Color('#2a2f3a'), day: new T3.Color('#5c5546'), lit: new T3.Color('#ffd27a'), dim: new T3.Color('#6a5428') };
  let winSig = '';
  const occ = {}, occAwake = {}, occSmith = {};
  function occupancy() { for (const k in occ) delete occ[k]; for (const k in occAwake) delete occAwake[k]; for (const k in occSmith) delete occSmith[k];
    for (const c of BN.alive()) if (c.in) { occ[c.in] = (occ[c.in] || 0) + 1; if (!(c.act && c.act.k === 'sleep')) occAwake[c.in] = (occAwake[c.in] || 0) + 1; if (c.act && c.act.job === 'smith') occSmith[c.in] = 1; } }
  function updateWindows(hour) {
    if (!winGeo) return; const col = winGeo.attributes.color, night = nightK > 0.3; let sig = night ? 'n' : 'd';
    const pick = bid => !occ[bid] ? WIN.off : !night ? WIN.day : (occAwake[bid] || hour < 21.5 && hour > 12) ? WIN.lit : WIN.dim;
    for (const r of winRanges) sig += pick(r.bid) === WIN.lit ? 1 : pick(r.bid) === WIN.dim ? 2 : pick(r.bid) === WIN.day ? 3 : 0;
    if (sig === winSig) return; winSig = sig;
    for (const r of winRanges) { const c = pick(r.bid); for (let i = r.s; i < r.s + r.n; i++) col.setXYZ(i, c.r, c.g, c.b); }
    col.needsUpdate = true;
  }
  const MAXS = 420, smoke = new T3.InstancedMesh(new T3.IcosahedronGeometry(1, 0), new T3.MeshLambertMaterial({ color: 0xdedede, transparent: true, opacity: 0.5, depthWrite: false }), MAXS);
  smoke.frustumCulled = false; scene.add(smoke);
  let smokeSrc = [];
  function smokeSources(hour) {
    smokeSrc = [];
    for (const id in chimneys) { const b = S.bld[id]; if (!b || b.gone) continue; const cook = (hour >= 5.5 && hour < 8.5) || (hour >= 17 && hour < 21);
      if ((b.type === 'home' && occ[id] && (occAwake[id] || cook)) || (b.type === 'forge' && occSmith[id]) || (b.type !== 'home' && b.type !== 'forge' && occAwake[id] && nightK > 0.5)) smokeSrc.push([chimneys[id], b.type === 'forge' ? 1.4 : 1, +id]); }
    for (const p of pits) if (p.fl.visible) smokeSrc.push([p.p, 0.8, p.n * 7919]);
  }
  function placeSmoke(now) {
    let k = 0;
    for (const [p, big, id] of smokeSrc) for (let j = 0; j < 3 && k < MAXS; j++) { const ph = (now / 2600 + j / 3 + hash(id, j, 5)) % 1, s = (0.05 + ph * 0.13) * big;
      V.set(p[0] + ph * 0.35 + Math.sin(now / 700 + id + j) * 0.04, p[1] + ph * 1.1, p[2] + ph * 0.12); Sc.set(s, s, s); M4.compose(V, Q.identity(), Sc); smoke.setMatrixAt(k++, M4); }
    smoke.count = k; smoke.instanceMatrix.needsUpdate = true;
  }
  /* ---------- caravans and envoys ---------- */
  const MAXK = 48;
  const cartBody = new T3.InstancedMesh(new T3.BoxGeometry(0.5, 0.16, 0.3), mat(0x8b5a33), MAXK), cartTop = new T3.InstancedMesh(new T3.BoxGeometry(0.44, 0.2, 0.32), mat(0xffffff), MAXK);
  const wheels = new T3.InstancedMesh(new T3.CylinderGeometry(0.11, 0.11, 0.05, 10), mat(0x3a2a1c), MAXK * 2), ox = new T3.InstancedMesh(new T3.BoxGeometry(0.3, 0.2, 0.18), mat(0x9a7b5a), MAXK);
  const pole = new T3.InstancedMesh(new T3.BoxGeometry(0.03, 0.7, 0.03), mat(0xdddddd), MAXK), pennant = new T3.InstancedMesh(new T3.BoxGeometry(0.02, 0.16, 0.26), mat(0xffffff), MAXK);
  for (const m of [cartBody, cartTop, wheels, ox, pole, pennant]) { m.frustumCulled = false; m.castShadow = shadows; scene.add(m); }
  const cartYaw = {};
  function placeCarts(info) {
    let k = 0, kw = 0, kp = 0;
    for (const c of S.carts || []) { if (k >= MAXK) break;
      const [px, py] = info.cartPos ? info.cartPos(c) : [c.x, c.y], pv = info.cartPrev ? info.cartPrev(c) : null;
      if (pv && (pv[0] !== c.x || pv[1] !== c.y)) cartYaw[c.id] = Math.atan2(c.x - pv[0], c.y - pv[1]);
      const yaw = (cartYaw[c.id] || 0) + Math.PI / 2, gx = wx(px), gz = wz(py), gy = Math.max(-0.1, hAt(px, py)), n = S.nats[c.from];
      Q.setFromEuler(E.set(0, yaw, 0)); Sc.set(1, 1, 1);
      const fx = Math.sin(yaw - Math.PI / 2), fz = Math.cos(yaw - Math.PI / 2);
      V.set(gx, gy + 0.2, gz); M4.compose(V, Q, Sc); cartBody.setMatrixAt(k, M4);
      V.set(gx + fx * 0.42, gy + 0.14, gz + fz * 0.42); M4.compose(V, Q, Sc); ox.setMatrixAt(k, M4);
      const env = c.kind === 'envoy', g = Object.keys(c.goods || {})[0];
      V.set(gx, gy + 0.36, gz); Sc.set(1, env ? 0.4 : 1, 1); M4.compose(V, Q, Sc); cartTop.setMatrixAt(k, M4); C.set(env ? '#f4f1e8' : g === 'f' ? '#ffd166' : g === 's' ? '#c9ccd6' : g === 'w' ? '#a0703f' : (n ? n.col[0] : '#ddd')); cartTop.setColorAt(k, C); Sc.set(1, 1, 1);
      for (const side of [-1, 1]) { const rx = Math.cos(yaw - Math.PI / 2) * 0.17 * side, rz = -Math.sin(yaw - Math.PI / 2) * 0.17 * side; V.set(gx + rx, gy + 0.11, gz + rz); Q.setFromEuler(E.set(Math.PI / 2, yaw + Math.PI / 2, 0)); M4.compose(V, Q, Sc); wheels.setMatrixAt(kw++, M4); }
      Q.setFromEuler(E.set(0, yaw, 0));
      if (env || c.back === false) { V.set(gx - fx * 0.2, gy + 0.62, gz - fz * 0.2); M4.compose(V, Q, Sc); pole.setMatrixAt(kp, M4); V.set(gx - fx * 0.2 + Math.cos(yaw) * 0.0, gy + 0.88, gz - fz * 0.2 + 0.13 * 0); M4.compose(V, Q, Sc); pennant.setMatrixAt(kp, M4); C.set(n ? n.col[0] : '#fff'); pennant.setColorAt(kp++, C); }
      k++; }
    cartBody.count = cartTop.count = ox.count = k; wheels.count = kw; pole.count = pennant.count = kp;
    for (const m of [cartBody, cartTop, wheels, ox, pole, pennant]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  /* ---------- diplomacy arcs between capitals ---------- */
  const ARC_N = 20, MAXA = 30, arcPos = new Float32Array(MAXA * ARC_N * 6), arcCol = new Float32Array(MAXA * ARC_N * 6), arcGeo = new T3.BufferGeometry();
  arcGeo.setAttribute('position', new T3.BufferAttribute(arcPos, 3)); arcGeo.setAttribute('color', new T3.BufferAttribute(arcCol, 3)); arcGeo.setDrawRange(0, 0);
  const arcs = new T3.LineSegments(arcGeo, new T3.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, fog: false })); arcs.frustumCulled = false; scene.add(arcs);
  const arcDots = new T3.InstancedMesh(new T3.SphereGeometry(0.16, 8, 6), new T3.MeshBasicMaterial({ color: 0xffffff }), MAXA); arcDots.frustumCulled = false; scene.add(arcDots);
  const ARC_COL = { ally: '#5bd08a', rival: '#ff5d5d', trade: '#ffc914', share: '#5ab0ff', talk: '#f4f1e8', allied: '#3f8f5f', rivals: '#9a3b3b' };
  let arcList = [];
  function arcPoint(a, b, h, t) { const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t, y = a[1] + (b[1] - a[1]) * t + 4 * h * t * (1 - t); return [x, y, z]; }
  function syncArcs() {
    arcList = []; const ns = Object.values(S.nats).filter(n => n.alive), seen = {};
    for (const a of ns) { for (const d of a.dip || []) { const b = S.nats[d.to]; if (!b || !b.alive || S.t - d.t > 2 * BN.DAY) continue; const key = a.id + '>' + b.id + d.k; if (seen[key]) continue; seen[key] = 1; arcList.push({ a, b, k: d.k, live: true }); }
      for (const bid in a.ties || {}) { const b = S.nats[bid], tie = a.ties[bid]; if (!b || !b.alive || +bid < a.id || (tie !== 'allied' && tie !== 'rivals')) continue; arcList.push({ a, b, k: tie, live: false }); } }
    arcList = arcList.slice(0, MAXA); let p = 0;
    for (const r of arcList) { const A = [wx(r.a.cap.x), hAt(r.a.cap.x, r.a.cap.y) + 1.6, wz(r.a.cap.y)], B = [wx(r.b.cap.x), hAt(r.b.cap.x, r.b.cap.y) + 1.6, wz(r.b.cap.y)], L = Math.hypot(A[0] - B[0], A[2] - B[2]), h = 1.5 + L * 0.12 + (r.live ? 0.8 : 0);
      r.A = A; r.B = B; r.h = h; C.set(ARC_COL[r.k] || '#ffffff'); if (!r.live) C.multiplyScalar(0.75);
      for (let i = 0; i < ARC_N; i++) { if (!r.live && i % 2) continue; const u = arcPoint(A, B, h, i / ARC_N), v = arcPoint(A, B, h, (i + 1) / ARC_N); arcPos.set(u, p * 3); arcPos.set(v, p * 3 + 3); for (let j = 0; j < 2; j++) { arcCol[(p + j) * 3] = C.r; arcCol[(p + j) * 3 + 1] = C.g; arcCol[(p + j) * 3 + 2] = C.b; } p += 2; } }
    arcGeo.setDrawRange(0, p); arcGeo.attributes.position.needsUpdate = true; arcGeo.attributes.color.needsUpdate = true;
  }
  function placeArcDots(now) { let k = 0; for (const r of arcList) { if (!r.live) continue; const t = (now / 3200 + r.a.id * 0.37) % 1, q = arcPoint(r.A, r.B, r.h, t); V.set(q[0], q[1], q[2]); Sc.set(1, 1, 1); M4.compose(V, Q.identity(), Sc); arcDots.setMatrixAt(k, M4); C.set(ARC_COL[r.k] || '#fff'); arcDots.setColorAt(k++, C); }
    arcDots.count = k; arcDots.instanceMatrix.needsUpdate = true; if (arcDots.instanceColor) arcDots.instanceColor.needsUpdate = true; }

  /* ---------- citizens ---------- */
  // instanced bodies; the capacity grows with the population (no fixed cap)
  const CG = { body: new T3.CylinderGeometry(0.11, 0.15, 0.34, 8), head: new T3.BoxGeometry(0.26, 0.21, 0.23), visor: new T3.BoxGeometry(0.19, 0.06, 0.02), tip: new T3.SphereGeometry(0.035, 6, 4), crown: new T3.ConeGeometry(0.11, 0.12, 5), pack: new T3.BoxGeometry(0.14, 0.14, 0.1) };
  const visorMat = new T3.MeshBasicMaterial({ color: 0x11151c }), tipMat = new T3.MeshBasicMaterial({ color: 0xffffff }), crownMat = new T3.MeshLambertMaterial({ color: 0xffc914, emissive: 0x553300 });
  let MAXC = 0, body, head, visor, tip, crown, pack;
  function ensureCap(n) {
    if (n <= MAXC) return; const cap = Math.max(128, 1 << Math.ceil(Math.log2(n + 1)));
    for (const m of [body, head, visor, tip, crown, pack]) if (m) { scene.remove(m); m.dispose(); }
    body = new T3.InstancedMesh(CG.body, mat(0xffffff), cap); head = new T3.InstancedMesh(CG.head, mat(0xffffff), cap); visor = new T3.InstancedMesh(CG.visor, visorMat, cap);
    tip = new T3.InstancedMesh(CG.tip, tipMat, cap); crown = new T3.InstancedMesh(CG.crown, crownMat, 16); pack = new T3.InstancedMesh(CG.pack, mat(0xffffff), cap);
    for (const m of [body, head, crown, pack]) m.castShadow = shadows; for (const m of [body, head, visor, tip, crown, pack]) { m.frustumCulled = false; scene.add(m); }
    MAXC = cap;
  }
  ensureCap(90);
  const ring = new T3.Mesh(new T3.RingGeometry(0.3, 0.38, 24), new T3.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false })); ring.rotation.x = -Math.PI / 2; scene.add(ring);
  const yawOf = {}, yawCur = {}, spots = {};
  function placeCitizens(info, now) {
    let k = 0, kc = 0, kp = 0; const al = BN.alive(); ensureCap(al.length);
    for (const k0 in spots) delete spots[k0];
    for (const c of al) { if (k >= MAXC) break;
      if (c.in) continue; // inside a building: hidden, the windows show they are home
      const [px, py] = info.pos(c), moving = info.moving(c), a = c.act;
      const prev = info.prevOf(c); if (prev && (prev[0] !== c.x || prev[1] !== c.y)) yawOf[c.id] = Math.atan2(c.x - prev[0], c.y - prev[1]);
      const talking = c.wait > S.t && c.face, o = talking ? BN.byId(c.face) : null;
      if (o && (o.x !== c.x || o.y !== c.y)) yawOf[c.id] = Math.atan2(o.x - c.x, o.y - c.y);
      const lying = a && a.k === 'sleep' && !c.path.length && !moving, sitting = !moving && a && ((a.k === 'hobby' && /fire|story|fish|music|read|games/.test(a.h)) || (a.k === 'eat'));
      const working = !moving && a && a.k === 'work' && !c.path.length;
      const ty0 = yawOf[c.id] || 0; let cy = yawCur[c.id]; if (cy === undefined) cy = ty0; let dy = ty0 - cy; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; cy += dy * 0.18; yawCur[c.id] = cy;
      const yaw = cy, age = BN.ageOf(c), s = (age < 16 ? 0.62 + age / 16 * 0.2 : 1) * 1.35, gx = wx(px), gz = wz(py);
      const gy = Math.max(-0.1, hAt(px, py)) + (moving ? Math.abs(Math.sin(now / 110 + c.id)) * 0.06 : 0) + (a && a.k === 'fest' && !moving ? Math.abs(Math.sin(now / 160 + c.id)) * 0.08 : 0) - (sitting ? 0.06 * s : 0) - (lying ? 0.14 * s : 0);
      const tilt = lying ? Math.PI / 2 : working ? Math.sin(now / 180 + c.id) * 0.25 : 0;
      Q.setFromEuler(E.set(tilt, yaw, 0)); Sc.set(s, sitting ? s * 0.82 : s, s);
      V.set(gx, gy + 0.17 * s, gz); M4.compose(V, Q, Sc); body.setMatrixAt(k, M4);
      const n = c.nat ? S.nats[c.nat] : null; C.set(n && n.alive ? n.col[0] : '#9aa3ad'); body.setColorAt(k, C);
      V.set(gx, gy + 0.45 * s, gz); M4.compose(V, Q, Sc); head.setMatrixAt(k, M4); C.set(c.col); head.setColorAt(k, C);
      V.set(gx + Math.sin(yaw) * 0.118 * s, gy + 0.46 * s, gz + Math.cos(yaw) * 0.118 * s); M4.compose(V, Q, Sc); visor.setMatrixAt(k, M4);
      V.set(gx, gy + 0.62 * s, gz); M4.compose(V, Q, Sc); tip.setMatrixAt(k, M4); C.set(c.ai && c.ai.until >= S.t ? '#a78bfa' : '#ff4d4d'); tip.setColorAt(k, C);
      const inv = c.inv.f + c.inv.w + c.inv.s; if (inv > 0) { V.set(gx - Math.sin(yaw) * 0.16 * s, gy + 0.24 * s, gz - Math.cos(yaw) * 0.16 * s); M4.compose(V, Q, Sc); pack.setMatrixAt(kp, M4); C.set(c.inv.f >= c.inv.w && c.inv.f >= c.inv.s ? '#ffd166' : c.inv.w >= c.inv.s ? '#8b5a33' : '#c9ccd6'); pack.setColorAt(kp++, C); }
      if (info.leaders.has(c.id) && kc < 8) { V.set(gx, gy + 0.62 * s, gz); M4.compose(V, Q, Sc); crown.setMatrixAt(kc++, M4); }
      spots[c.id] = [gx, gy + 0.75 * s, gz];
      if (c.id === info.sel) { ring.visible = true; ring.position.set(gx, gy + 0.03, gz); const p = 1 + Math.sin(now / 240) * 0.08; ring.scale.set(p, p, p); }
      k++; }
    if (!spots[info.sel]) ring.visible = false;
    body.count = head.count = visor.count = tip.count = k; crown.count = kc; pack.count = kp;
    for (const m of [body, head, visor, tip, crown, pack]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  /* ---------- sky, day and night ---------- */
  const DAY_MS = 240000;
  const starGeo = new T3.BufferGeometry(), sp = new Float32Array(900);
  for (let i = 0; i < 300; i++) { const a = Math.random() * Math.PI * 2, e = 0.15 + Math.random() * 1.2, r = 150; sp[i * 3] = Math.cos(a) * Math.cos(e) * r; sp[i * 3 + 1] = Math.sin(e) * r; sp[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r; }
  starGeo.setAttribute('position', new T3.BufferAttribute(sp, 3));
  const stars = new T3.Points(starGeo, new T3.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0, fog: false })); scene.add(stars);
  const SKY = { day: new T3.Color('#9fd0ff'), dusk: new T3.Color('#f0a868'), night: new T3.Color('#0c1630') };
  let dayFrac = 0.35, nightK = 0;
  function lighting(now, fixed) {
    const t = fixed !== undefined && fixed !== null ? fixed : ((Date.now() / DAY_MS) + 0.25) % 1; dayFrac = t; // 0 = midnight, .25 sunrise, .5 noon, .75 sunset (the app passes the sim clock)
    const el = Math.sin((t - 0.25) * Math.PI * 2), day = Math.max(0, Math.min(1, el * 2.2 + 0.25)); nightK = 1 - day;
    const az = t * Math.PI * 2;
    sun.position.set(Math.cos(az) * 40, Math.max(6, el * 50 + 8), Math.sin(az) * 25 + 15); sun.target.position.set(0, 0, 0);
    sun.intensity = 0.25 + day * 2.1; sun.color.set(day < 0.6 ? 0xffc28a : 0xfff1d6);
    hemi.intensity = 0.45 + day * 0.75; hemi.color.set(day > 0.4 ? 0xdfefff : 0x8fa6d8);
    const dusk = Math.max(0, 1 - Math.abs(el) * 3.2) * 0.8;
    C.copy(SKY.night).lerp(SKY.day, day); C.lerp(SKY.dusk, dusk * (day > 0.05 ? 1 : 0.3)); scene.background = C.clone(); fog.color.copy(C);
    stars.material.opacity = Math.max(0, nightK - 0.3) * 1.2;
    water.material.color.set(nightK > 0.6 ? 0x24477a : 0x3b7dd8);
    const fl = 0.85 + Math.sin(now / 70) * 0.15; fireMat.color.setRGB(1, 0.45 * fl + 0.1, 0.1);
  }

  /* ---------- weather and sky events (view only) ---------- */
  const PN = 1400, pPos = new Float32Array(PN * 3), pGeo = new T3.BufferGeometry(); for (let i = 0; i < PN; i++) { pPos[i * 3] = (Math.random() - 0.5) * 60; pPos[i * 3 + 1] = Math.random() * 14; pPos[i * 3 + 2] = (Math.random() - 0.5) * 40; }
  pGeo.setAttribute('position', new T3.BufferAttribute(pPos, 3)); const pMat = new T3.PointsMaterial({ color: 0xaecbff, size: 0.09, transparent: true, opacity: 0.7, depthWrite: false }); const precip = new T3.Points(pGeo, pMat); precip.frustumCulled = false; scene.add(precip);
  const comet = new T3.Group(); { const head = new T3.Mesh(new T3.SphereGeometry(1.4, 12, 8), new T3.MeshBasicMaterial({ color: 0xf2fbff, fog: false })); comet.add(head); for (let i = 1; i < 14; i++) { const t = new T3.Mesh(new T3.SphereGeometry(1.3 - i * 0.08, 8, 6), new T3.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.5 - i * 0.034, fog: false, depthWrite: false })); t.position.set(i * 2.2, i * 0.5, 0); comet.add(t); } }
  comet.position.set(-50, 70, -90); comet.visible = false; scene.add(comet);
  let flash = 0;
  function weatherFx(now) {
    const k = (S.wx && S.wx.k) || 'clear', wet = k === 'rain' || k === 'storm', snow = k === 'snow';
    precip.visible = wet || snow; fogK = k === 'fog' ? 0.35 : wet ? 0.8 : 1;
    if (precip.visible) { pMat.color.set(snow ? 0xffffff : 0xaecbff); pMat.size = snow ? 0.16 : 0.08; const fall = snow ? 0.03 : k === 'storm' ? 0.5 : 0.32, a = pGeo.attributes.position.array;
      for (let i = 0; i < PN; i++) { a[i * 3 + 1] -= fall; if (snow) a[i * 3] += Math.sin(now / 900 + i) * 0.01; if (a[i * 3 + 1] < 0) a[i * 3 + 1] += 14; } pGeo.attributes.position.needsUpdate = true; precip.position.set(eye.tx, 0, eye.tz); }
    if (k === 'storm' && Math.random() < 0.004) flash = 1; flash *= 0.85;
    comet.visible = !!(S.fx && S.fx.comet > S.t) && nightK > 0.3; if (comet.visible) comet.position.set(eye.tx - 40, 60, eye.tz - 80);
    return { dim: wet ? (k === 'storm' ? 0.55 : 0.75) : k === 'fog' || k === 'cloud' ? 0.85 : 1, flash, heat: k === 'heat' };
  }
  /* ---------- camera and controls ---------- */
  const cam = { tx: 0, tz: 0, yaw: 0.55, pitch: 0.95, dist: 60, vw: 1, vh: 1 };
  let fogK = 1;
  function fit() { eye.snap = !eye.t; const asp = cam.vw / cam.vh; cam.tx = 0; cam.tz = 1; cam.yaw = 0.55; cam.pitch = 0.95; cam.dist = Math.max(38, (asp < 1 ? 62 / asp : 58 / Math.min(asp, 1.6) * 1.1)); cam.dist = Math.min(cam.dist, 110); }
  // smooth camera: 'cam' is where the user wants to be; 'eye' glides toward it every frame
  const eye = { tx: 0, tz: 0, yaw: 0.55, pitch: 0.95, dist: 60, t: 0 };
  function applyCam() {
    cam.pitch = Math.max(0.32, Math.min(1.45, cam.pitch)); cam.dist = Math.max(4, Math.min(120, cam.dist));
    cam.tx = Math.max(-W / 2, Math.min(W / 2, cam.tx)); cam.tz = Math.max(-H / 2, Math.min(H / 2, cam.tz));
    const now = performance.now(), dt = eye.t ? Math.min(0.1, (now - eye.t) / 1000) : 1; eye.t = now; const k = eye.snap ? 1 : 1 - Math.exp(-dt * 7); eye.snap = false;
    for (const f of ['tx', 'tz', 'yaw', 'pitch', 'dist']) eye[f] += (cam[f] - eye[f]) * k;
    const ty = 0.3, cp = Math.cos(eye.pitch);
    camera.position.set(eye.tx + eye.dist * cp * Math.sin(eye.yaw), ty + eye.dist * Math.sin(eye.pitch), eye.tz + eye.dist * cp * Math.cos(eye.yaw));
    camera.lookAt(eye.tx, ty, eye.tz); camera.far = eye.dist * 3 + 80; fog.near = eye.dist * 0.9 * fogK + 6; fog.far = eye.dist * 2.4 * fogK + 30; camera.updateProjectionMatrix();
  }
  function pan(dx, dy) { const k = 2 * cam.dist * Math.tan(camera.fov * Math.PI / 360) / cam.vh, s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
    cam.tx -= (c * dx) * k; cam.tz -= (-s * dx) * k; cam.tx -= (s * dy) * k / Math.max(0.5, Math.sin(cam.pitch)); cam.tz -= (c * dy) * k / Math.max(0.5, Math.sin(cam.pitch)); }
  function focusTile(px, py, lerp) { const x = wx(px), z = wz(py); cam.tx += (x - cam.tx) * lerp; cam.tz += (z - cam.tz) * lerp; }

  /* pointer gestures on the overlay element */
  const ptrs = new Map(); let mode = '', dragged = false, last = null, onTap = null;
  function down(e) { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); dragged = false;
    mode = ptrs.size >= 2 ? 'two' : (e.button === 2 || e.shiftKey || e.ctrlKey || e.altKey) ? 'rot' : 'pan';
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; last = { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; } }
  function move(e) { const p = ptrs.get(e.pointerId); if (!p) return false; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (Math.abs(p.x - p.x0) + Math.abs(p.y - p.y0) > 6) dragged = true;
    if (ptrs.size >= 2 && last) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      cam.dist *= last.d / Math.max(1, d); cam.yaw -= (ang - last.ang); pan(cx - last.cx, 0); cam.pitch += (cy - last.cy) * 0.006; last = { d, ang, cx, cy }; dragged = true; return true; }
    if (!dragged) return false;
    if (mode === 'rot') { cam.yaw -= dx * 0.008; cam.pitch += dy * 0.006; } else pan(dx, dy);
    return true; }
  function up(e) { const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId); if (ptrs.size < 2) last = null; if (p && !dragged && onTap && ptrs.size === 0) onTap(e); if (!ptrs.size) mode = ''; return dragged; }
  function wheel(e, rect) { cam.dist *= e.deltaY < 0 ? 1 / 1.12 : 1.12; }

  /* ---------- frame ---------- */
  let tvSeen = 0, terrainT = -999, season = -1, ownSig = '', frames = 0, slowSince = 0, tAcc = 0, tN = 0, lastNow = 0;
  function sync(force) {
    if (S.seed !== seed || force) { seed = S.seed; buildHeights(); terrainT = -999; bSig = ''; }
    const sz = BN.seasonOf(S.t), own = Object.values(S.nats).filter(n => n.alive).map(n => n.id + ':' + BN.members(n).length + ':' + BN.hasTech(n, 'roads')).join(',');
    if (S.t - terrainT >= 144 || sz !== season || own !== ownSig || (S.tv || 0) !== tvSeen || force) { terrainT = S.t; season = sz; ownSig = own; tvSeen = S.tv || 0; paintTerrain(territory(), roadTiles()); placeFlora(); }
    syncBuildings(); occupancy(); const hour = (S.t % BN.DAY) / BN.TPH;
    for (const p of pits) { const n = S.nats[p.n]; p.fl.visible = hour >= 17 || hour < 0.5 || !!(n && n.fest && S.t < n.fest.until); }
    updateWindows(hour); smokeSources(hour); syncArcs();
  }
  function render(state, now, info) {
    if (state !== S) { S = state; sync(true); } else if (frames % 10 === 0) sync(false);
    frames++;
    lighting(now, info.fixedTime !== undefined && info.fixedTime !== null ? info.fixedTime : info.dayFrac);
    { const w = weatherFx(now); sun.intensity *= w.dim; hemi.intensity = hemi.intensity * (0.6 + 0.4 * w.dim) + w.flash * 2.5; if (w.dim < 1) { C.copy(scene.background).lerp(C2.set('#7d8796'), (1 - w.dim) * 1.2); scene.background = C.clone(); fog.color.copy(C); } if (w.heat) sun.color.set(0xffd9a0); }
    if (info.follow) { const c = BN.byId(info.sel); if (c && c.alive) { const [px, py] = info.pos(c); focusTile(px, py, 0.08); } }
    applyCam();
    placeCitizens(info, now); placeCarts(info); placeSmoke(now); placeArcDots(now);
    for (const s of spinners) s.rotation.z += 0.02; for (const f of flames) f.scale.y = 0.85 + Math.sin(now / 60 + f.id) * 0.2;
    water.position.y = -0.14 + Math.sin(now / 900) * 0.015;
    renderer.render(scene, camera);
    // auto quality: drop shadows and resolution if the device struggles
    if (lastNow) { tAcc += now - lastNow; tN++; } lastNow = now;
    if (tN >= 90) { const ms = tAcc / tN; tAcc = 0; tN = 0; if (ms > 30 && (shadows || renderer.getPixelRatio() > 1)) { if (shadows) { shadows = false; renderer.shadowMap.enabled = false; sun.castShadow = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); } else renderer.setPixelRatio(1); } }
  }
  function resize(w, h) { cam.vw = w; cam.vh = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  const proj = new T3.Vector3();
  function project(id) { const s = spots[id]; if (!s) return null; proj.set(s[0], s[1], s[2]).project(camera); if (proj.z > 1) return null; return [(proj.x + 1) / 2 * cam.vw, (1 - proj.y) / 2 * cam.vh]; }
  function projectTile(x, y, up) { proj.set(wx(x), hAt(x, y) + (up || 0), wz(y)).project(camera); if (proj.z > 1) return null; return [(proj.x + 1) / 2 * cam.vw, (1 - proj.y) / 2 * cam.vh]; }
  function pick(sx, sy) { let best = 0, bd = 26; for (const id in spots) { const c = BN.byId(+id); if (!c || !c.alive) continue; const p = project(+id); if (!p) continue; const s2 = projectTile(c.x, c.y, 0.25); const d = Math.min(Math.hypot(p[0] - sx, p[1] - sy), s2 ? Math.hypot(s2[0] - sx, s2[1] - sy) : 99); if (d < bd) { bd = d; best = +id; } } return best; }
  return { render, resize, project, projectTile, pick, fit, cam, zoom: k => { cam.dist *= k; }, rotate: a => { cam.yaw += a; }, tilt: a => { cam.pitch += a; },
    focus: (x, y, d) => { focusTile(x, y, 1); if (d) cam.dist = d; }, followIn: () => { cam.dist = Math.min(cam.dist, 13); cam.pitch = Math.min(cam.pitch, 0.7); }, snap: () => { eye.snap = true; }, weather: () => ({ precip: precip.visible, comet: comet.visible, fog: fogK }), gestures: { down, move, up, wheel, set onTap(f) { onTap = f; } }, isNight: () => nightK > 0.5, dayFrac: () => dayFrac,
    info: () => ({ shadows, dpr: renderer.getPixelRatio(), calls: renderer.info.render.calls, tris: renderer.info.render.triangles }) };
}
self.BN3D = { supported, create };
})();
