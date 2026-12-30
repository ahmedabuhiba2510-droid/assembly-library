// Assembly library: 3D viewer page (model.html). Bundled with esbuild into assets/viewer.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { prepare, poseAt, stepAt, stationInfo, VIEWS, ease } from './core.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const DEFAULT_MATS = {
  steel: { color: '#b9c0c8', metal: 0.55, rough: 0.42 },
  inox: { color: '#d4d8dc', metal: 0.75, rough: 0.3 },
  enamel: { color: '#33383f', metal: 0.1, rough: 0.35 },
  black: { color: '#202326', metal: 0.1, rough: 0.5 },
  white: { color: '#eef0f2', metal: 0.05, rough: 0.45 },
  glass: { color: '#1c2a33', metal: 0.2, rough: 0.08, opacity: 0.55 },
  plastic: { color: '#2b2f34', metal: 0, rough: 0.6 },
  brass: { color: '#d6aa50', metal: 0.7, rough: 0.35 },
  alu: { color: '#d0d4d8', metal: 0.7, rough: 0.35 },
  copper: { color: '#c47a4a', metal: 0.7, rough: 0.35 },
  rubber: { color: '#111214', metal: 0, rough: 0.9 },
  foam: { color: '#f2f2ee', metal: 0, rough: 0.95 },
  carton: { color: '#b98a55', metal: 0, rough: 0.9 },
  screw: { color: '#6f7780', metal: 0.8, rough: 0.35 },
};

// ---------- files embedded in model.js (gzip + base64) ----------
async function fileBytes(files, name) {
  const f = files && files[name];
  if (!f) throw new Error(`الملف "${name}" مش موجود جوه model.js. شغّل tools/build.py تاني.`);
  const bin = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
  if (!f.gz) return bin.buffer;
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).arrayBuffer();
}

// The custom binary written for the Tornado page: [u32 header length][JSON header][data].
// header = { scale, nodes: [[name, [[mat, nVerts, posOff, normOff, nIdx, idxOff] | [nLineVerts, off], ...]], ...], mats: {name: [[r,g,b], rough, metal]} }
export function readElarabyBin(buf, unitToMm) {
  const dv = new DataView(buf);
  const hl = dv.getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const c = 4 + hl;
  const k = unitToMm / h.scale;
  const mats = {};
  for (const m in h.mats) {
    const [rgb, rough, metal] = h.mats[m];
    mats[m] = new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
    mats[m].rough = rough;
    mats[m].metal = metal;
    mats[m].glass = m === 'smoke';
  }
  const nodes = {};
  for (const [name, list] of h.nodes) {
    const g = new THREE.Group();
    for (const e of list) {
      if (e.length === 2) {
        const q = new Int16Array(buf.slice(c + e[1], c + e[1] + e[0] * 6));
        const p = new Float32Array(q.length);
        q.forEach((v, n) => (p[n] = v * k));
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
        const ln = new THREE.LineSegments(geo, LINE_MAT);
        ln.userData.edge = true;
        g.add(ln);
        continue;
      }
      const [mat, nv, po, no, ni, io] = e;
      const q = new Int16Array(buf.slice(c + po, c + po + nv * 8));
      const p = new Float32Array(nv * 3);
      for (let n = 0; n < nv; n++) {
        p[n * 3] = q[n * 4] * k;
        p[n * 3 + 1] = q[n * 4 + 1] * k;
        p[n * 3 + 2] = q[n * 4 + 2] * k;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf.slice(c + no, c + no + nv * 4)), 4, true));
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array(buf.slice(c + io, c + io + ni * 4)), 1));
      const col = mats[mat] || new THREE.Color('#999');
      g.add(new THREE.Mesh(geo, makeMat({ color: col, rough: col.rough ?? 0.4, metal: (col.metal ?? 0.3) * 0.7, opacity: col.glass ? 0.55 : 1 })));
    }
    nodes[name] = g;
  }
  return { nodes, dirs: h.sd || {} };
}

const LINE_MAT = new THREE.LineBasicMaterial({ color: 0x1b2633, transparent: true, opacity: 0.55 });

function makeMat(m) {
  const col = m.color instanceof THREE.Color ? m.color.clone() : new THREE.Color(m.color || '#9aa3ad');
  const op = m.opacity ?? 1;
  return new THREE.MeshStandardMaterial({
    color: col,
    roughness: Math.max(0.12, m.rough ?? 0.45),
    metalness: m.metal ?? 0.3,
    transparent: op < 1,
    opacity: op,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

function axisQuat(axis) {
  const to = typeof axis === 'string' ? { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis] || [0, 0, 1] : axis;
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...to).normalize());
}

function primitive(p) {
  const s = p.shape;
  if (s === 'box') {
    const [x, y, z] = p.size || [100, 100, 100];
    return new THREE.BoxGeometry(x, y, z);
  }
  if (s === 'cylinder' || s === 'tube' || s === 'cone') {
    const r = +p.r || 20;
    const h = +p.h || 50;
    let geo;
    if (s === 'tube') {
      const shape = new THREE.Shape();
      shape.absarc(0, 0, r, 0, Math.PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, +p.ri || r * 0.8, 0, Math.PI * 2, true);
      shape.holes.push(hole);
      geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 32 });
      geo.translate(0, 0, -h / 2);
      geo.rotateX(-Math.PI / 2);
    } else geo = new THREE.CylinderGeometry(s === 'cone' ? +p.r2 || 0 : r, r, h, 40);
    geo.applyQuaternion(axisQuat(p.axis || 'z'));
    return geo;
  }
  if (s === 'sphere') return new THREE.SphereGeometry(+p.r || 20, 32, 16);
  return null;
}

function screwObject(sc) {
  const g = new THREE.Group();
  const mat = makeMat(DEFAULT_MATS.screw);
  const body = new THREE.CylinderGeometry(sc.d / 2, sc.d / 2, sc.len, 12);
  body.translate(0, sc.len / 2, 0);
  const hh = Math.max(1.5, sc.d * 0.55);
  const head = new THREE.CylinderGeometry(sc.d, sc.d, hh, 18);
  head.translate(0, -hh / 2, 0);
  g.add(new THREE.Mesh(body, mat));
  g.add(new THREE.Mesh(head, mat.clone()));
  g.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...sc.dir)));
  g.position.set(...sc.at);
  return g;
}

function addEdges(group) {
  group.traverse((o) => {
    if (!o.isMesh || o.geometry.attributes.position.count > 20000) return;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), LINE_MAT);
    e.userData.edge = true;
    o.add(e);
  });
}

// ---------- build all 3D objects from the model ----------
export async function buildScene(prep, files) {
  const model = prep.model;
  const mats = { ...DEFAULT_MATS, ...(model.materials || {}) };
  const meshes = {};
  for (const m of model.meshes || []) {
    const buf = await fileBytes(files, m.file);
    const fmt = m.format || (m.file.toLowerCase().endsWith('.glb') ? 'glb' : 'elaraby-bin');
    if (fmt === 'glb') {
      const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
      const sc = gltf.scene;
      sc.scale.multiplyScalar(+m.scale || 1);
      sc.updateMatrixWorld(true);
      meshes[m.id] = { kind: 'glb', scene: sc };
    } else {
      meshes[m.id] = { kind: 'bin', ...readElarabyBin(buf, +m.scale || 100) };
    }
  }

  const objs = {};
  const approx = new Set();
  for (const id in model.parts) {
    const p = model.parts[id];
    let obj = new THREE.Group();
    const mat = makeMat(p.color ? { ...(mats[p.mat] || {}), color: p.color } : mats[p.mat] || mats.steel);
    const geo = primitive(p);
    if (geo) {
      obj.add(new THREE.Mesh(geo, mat));
      addEdges(obj);
    } else if (Array.isArray(p.shapes)) {
      // a part made of several simple shapes, each with its own place
      p.shapes.forEach((sh) => {
        const g2 = primitive(sh);
        if (!g2) return;
        const m = new THREE.Mesh(g2, sh.mat || sh.color ? makeMat(sh.color ? { ...(mats[sh.mat] || {}), color: sh.color } : mats[sh.mat]) : mat);
        if (sh.rot) m.rotation.set(...sh.rot.map((d) => (d * Math.PI) / 180));
        if (sh.at) m.position.set(...sh.at);
        obj.add(m);
      });
      addEdges(obj);
    } else if (p.file) {
      const buf = await fileBytes(files, p.file);
      if (p.file.toLowerCase().endsWith('.stl')) {
        const g2 = new STLLoader().parse(buf);
        if (p.scale) g2.scale(p.scale, p.scale, p.scale);
        g2.computeVertexNormals();
        obj.add(new THREE.Mesh(g2, mat));
        addEdges(obj);
      } else {
        const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
        if (p.scale) gltf.scene.scale.multiplyScalar(p.scale);
        obj.add(gltf.scene);
      }
    } else if (p.mesh && meshes[p.mesh]) {
      const M = meshes[p.mesh];
      if (M.kind === 'bin') {
        const n = M.nodes[p.node || id];
        if (n) obj = n;
      } else {
        const n = M.scene.getObjectByName(p.node || id);
        if (n) {
          const c = n.clone(true);
          n.updateWorldMatrix(true, false);
          c.matrix.copy(n.matrixWorld);
          c.matrix.decompose(c.position, c.quaternion, c.scale);
          obj.add(c);
        }
      }
    }
    if (p.at || p.rot) {
      const inner = obj;
      obj = new THREE.Group();
      obj.add(inner);
      if (p.rot) inner.rotation.set(...p.rot.map((d) => (d * Math.PI) / 180));
      if (p.at) inner.position.set(...p.at);
    }
    if (p.approx) approx.add(id);
    obj.userData.id = id;
    objs[id] = obj;
  }
  for (const id in prep.screwParts) {
    const sc = prep.screwParts[id];
    let obj;
    if (sc.node) {
      const M = meshes[sc.mesh || (model.meshes && model.meshes[0] && model.meshes[0].id)];
      const n = M && (M.kind === 'bin' ? M.nodes[sc.node] : M.scene.getObjectByName(sc.node));
      obj = new THREE.Group();
      if (n) obj.add(M.kind === 'bin' ? n : n.clone(true));
      if (M && M.dirs && M.dirs[sc.node] && !model.steps.some((s) => (s.screws || []).some((x) => x.node === sc.node && x.dir))) sc.dir = M.dirs[sc.node];
    } else obj = screwObject(sc);
    const holder = new THREE.Group();
    holder.add(obj);
    holder.userData.id = id;
    objs[id] = holder;
  }
  for (const id in objs) {
    objs[id].traverse((o) => {
      if (o.isMesh) {
        if (Array.isArray(o.material)) o.material = o.material[0];
        if (!o.material.emissive) o.material = new THREE.MeshStandardMaterial({ color: o.material.color || 0x999999, side: THREE.DoubleSide });
        o.material = o.material.clone();
        o.userData.base = { col: o.material.color.clone(), op: o.material.opacity, tr: o.material.transparent };
        o.userData.pid = id;
      }
    });
    objs[id].updateMatrixWorld(true);
    objs[id].userData.box = new THREE.Box3().setFromObject(objs[id]);
  }
  return { objs, approx };
}

// ---------- page ----------
export async function start(model, files) {
  const params = new URLSearchParams(location.search);
  const onlyStation = params.get('station');
  const prep = prepare(model);
  if (prep.problems.length) console.warn('مشاكل في ملف الموديل:\n' + prep.problems.join('\n'));
  const all = prep.steps;
  const shown = onlyStation ? all.filter((s) => s.station === onlyStation) : all;
  if (!shown.length) throw new Error(`مفيش خطوات للمحطة رقم ${onlyStation} في الموديل ده`);

  document.title = `${model.name || model.id} - تعليمات التجميع`;
  $('mname').textContent = model.name || model.id;
  $('mcode').textContent = [model.code, model.revision ? 'Rev ' + model.revision : ''].filter(Boolean).join(' · ');
  if (model.status === 'sample' || model.note) {
    $('banner').hidden = false;
    $('banner').textContent = model.note || 'نموذج تجريبي';
  }
  if (onlyStation) {
    document.body.classList.add('station');
    $('stationTag').hidden = false;
    $('stationTag').textContent = `وضع المحطة ${onlyStation}`;
  }
  const back = $('backlink');
  if (back && model.family) back.href = `index.html#${encodeURIComponent(model.family)}`;

  const view = $('view');
  const canvas = $('gl');
  const R = window.__testRenderer ? window.__testRenderer(canvas) : new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  R.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eef1f4');
  if (!window.__testRenderer) scene.environment = new THREE.PMREMGenerator(R).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa4b2, 0.5));

  const { objs, approx } = await buildScene(prep, files);
  for (const id in objs) scene.add(objs[id]);

  // floor grid under the whole product
  const totalBox = new THREE.Box3();
  for (const id in objs) totalBox.union(objs[id].userData.box);
  const size = totalBox.getSize(new THREE.Vector3());
  const grid = new THREE.GridHelper(Math.max(size.x, size.y) * 2.2, 22, 0xb8c2cd, 0xd3dae2);
  grid.rotation.x = Math.PI / 2;
  grid.position.set((totalBox.min.x + totalBox.max.x) / 2, (totalBox.min.y + totalBox.max.y) / 2, totalBox.min.z - 1);
  scene.add(grid);


  const cam = new THREE.PerspectiveCamera(28, 1, 1, 100000);
  cam.up.set(0, 0, 1);
  const ctl = new OrbitControls(cam, canvas);
  ctl.enableDamping = false;
  $('load').remove();

  // camera target per step: box of what is on screen
  const boxOf = (ids) => {
    const b = new THREE.Box3();
    ids.forEach((id) => objs[id] && b.union(objs[id].userData.box));
    return b;
  };
  all.forEach((s) => {
    const ids = [...s.before, ...s.nodes];
    let b = boxOf(ids);
    if (b.isEmpty()) b = totalBox.clone();
    const focusIds = (model.steps[s.i].focus || []).filter((id) => objs[id]);
    let c = b.getCenter(new THREE.Vector3());
    let r = b.getSize(new THREE.Vector3()).length() / 2;
    if (focusIds.length || (s.nodes.size && model.steps[s.i].zoom)) {
      const fb = boxOf(focusIds.length ? focusIds : [...s.nodes]);
      c = fb.getCenter(new THREE.Vector3());
      r = Math.max(fb.getSize(new THREE.Vector3()).length() / 2, 30);
    }
    r *= +model.steps[s.i].zoom || 1;
    s.c = c;
    s.r = r;
    const v = Array.isArray(s.view) ? s.view : VIEWS[s.view] || VIEWS.iso;
    s.dir = new THREE.Vector3(...v).normalize();
  });
  const sph = (d) => [Math.atan2(d.y, d.x), Math.asin(Math.max(-1, Math.min(1, d.z)))];
  function camAt(t) {
    const i = stepAt(prep, t);
    const s = all[i];
    const p = all[Math.max(0, i - 1)];
    const u = t - s.t0;
    const jump = s.group !== p.group;
    const k = i === 0 || jump ? 1 : ease(u / 0.8);
    let [a1, e1] = sph(s.dir);
    let [a0, e0] = sph(p.dir);
    if (p.view === 'spin') a0 = a1;
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    let az = a0 + da * k;
    const el = e0 + (e1 - e0) * k;
    if (s.view === 'spin') az += (Math.max(0, u - 0.5) / (s.dur - 0.8)) * 2 * Math.PI;
    const c = p.c.clone().lerp(s.c, k);
    const r = p.r + (s.r - p.r) * k;
    const fov = THREE.MathUtils.degToRad(cam.fov);
    const fit = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * cam.aspect));
    const dist = (r / Math.sin(fit / 2)) * 1.02;
    return { c, dist, az, el };
  }

  // ---------- step list (right side) ----------
  const list = $('list');
  let lastKey = null;
  shown.forEach((s) => {
    const key = s.station + '|' + s.group;
    if (key !== lastKey) {
      const info = stationInfo(prep, s.station);
      const h = document.createElement('div');
      h.className = 'sh';
      h.innerHTML = `<b>محطة <span class=n>${esc(s.station)}</span></b><span class="ln ${info.off || s.group !== 'main' ? 'off' : ''}">${info.off || s.group !== 'main' ? 'خارج الخط' : 'على الخط'}</span>${info.name ? `<small>${esc(info.name)}</small>` : ''}`;
      list.append(h);
      lastKey = key;
    }
    const b = document.createElement('button');
    b.className = 'it';
    b.innerHTML = `<span class=k>${s.i + 1}</span><span>${esc(s.title)}</span>`;
    b.onclick = () => {
      go(s.i, true);
      document.body.classList.remove('open');
    };
    s.el = b;
    list.append(b);
  });

  // ---------- state ----------
  let t = 0;
  let playing = false;
  let speed = 1;
  let userCam = false;
  let dirty = true;
  let ghost = false;
  let picked = null;
  let stopAt = null;
  let shownIdx = -1;
  const loopStation = !!onlyStation;
  const firstT = shown[0].t0;
  const lastT = shown[shown.length - 1].t0 + shown[shown.length - 1].dur;
  const holdT = (s) => s.t0 + s.dur - 0.5;

  function setPlay(v) {
    playing = v;
    $('play').textContent = v ? '❚❚' : '▶';
    $('play').setAttribute('aria-label', v ? 'إيقاف' : 'تشغيل');
  }
  function go(i, play) {
    const s = all[Math.max(0, Math.min(all.length - 1, i))];
    userCam = false;
    picked = null;
    showInfo();
    if (play) {
      t = s.t0;
      stopAt = loopStation ? null : s.i;
      setPlay(true);
    } else {
      t = holdT(s);
      stopAt = null;
      setPlay(false);
    }
    dirty = true;
  }
  const curShown = () => {
    const i = stepAt(prep, t);
    const k = shown.findIndex((s) => s.i === i);
    return k < 0 ? 0 : k;
  };

  // ---------- card ----------
  function partsHtml(s) {
    const rows = [];
    s.add.forEach((a) => {
      const p = model.parts[a.id];
      rows.push(`<li><button data-p="${esc(a.id)}">${esc(p.name || a.id)}</button><i dir=ltr>${esc(p.code || '')}</i>${approx.has(a.id) ? '<em>تقريبي</em>' : ''}${p.qty > 1 ? `<b>× ${p.qty}</b>` : ''}</li>`);
    });
    const byCode = {};
    s.screws.forEach((x) => {
      const k = x.code + '|' + x.name;
      byCode[k] = byCode[k] || { ...x, n: 0 };
      byCode[k].n++;
    });
    Object.values(byCode).forEach((x) => rows.push(`<li class=sc><span>${esc(x.name)}</span><i dir=ltr>${esc(x.code)}</i><b>× ${x.n}</b></li>`));
    s.join.forEach((j) => rows.push(`<li class=jn><span>تركيب مجموعة: ${esc(groupName(j.group))}</span></li>`));
    return rows.join('');
  }
  const groupName = (g) => (model.groups && model.groups[g]) || g;
  function meta(s) {
    const m = [];
    if (s.tool) m.push(`<span><b>العدة:</b> ${esc(s.tool)}</span>`);
    if (s.torque) m.push(`<span><b>العزم:</b> ${esc(s.torque)}</span>`);
    if (s.time) m.push(`<span><b>الزمن:</b> ${esc(s.time)} ث</span>`);
    return m.join('');
  }
  function showCard(s) {
    const info = stationInfo(prep, s.station);
    const off = info.off || s.group !== 'main';
    $('num').textContent = s.i + 1;
    $('st').textContent = `محطة ${s.station}`;
    $('ln').textContent = off ? 'خارج الخط' : 'على الخط';
    $('ln').className = off ? 'off' : '';
    $('cnt').textContent = `${shown.indexOf(s) + 1} من ${shown.length}`;
    $('ti').textContent = s.title;
    $('de').textContent = s.text;
    $('note').hidden = !s.note;
    $('note').textContent = s.note;
    $('meta').innerHTML = meta(s);
    $('parts').innerHTML = partsHtml(s);
    const img = $('photo');
    if (s.image && files && files[s.image]) {
      img.hidden = false;
      img.src = `data:${files[s.image].mime || 'image/jpeg'};base64,${files[s.image].b64}`;
    } else img.hidden = true;
  }

  function showInfo() {
    const box = $('info');
    if (!picked) {
      box.hidden = true;
      return;
    }
    const sp = prep.screwParts[picked];
    const p = sp ? { name: sp.name, code: sp.code } : model.parts[picked];
    const si = prep.addedIn[picked];
    const s = all[si];
    box.innerHTML = `<button id=cl aria-label="اقفل">✕</button><h3>${esc(p.name || picked)}</h3><p dir=ltr>${esc(p.code || '')}</p>${approx.has(picked) ? '<p class=ap>شكل تقريبي، محتاج رسمة أو تأكيد</p>' : ''}${p.desc ? `<p>${esc(p.desc)}</p>` : ''}<p>بتتركب في <b>خطوة ${si + 1}</b>: ${esc(s.title)}</p><button id=gg class=pr>شوف تركيبها</button>`;
    box.hidden = false;
    $('cl').onclick = () => {
      picked = null;
      showInfo();
      dirty = true;
    };
    $('gg').onclick = () => go(si, true);
  }

  // ---------- controls ----------
  $('play').onclick = () => {
    if (!playing && t >= lastT - 0.6) t = firstT;
    stopAt = null;
    setPlay(!playing);
  };
  $('prev').onclick = () => go(shown[Math.max(0, curShown() - 1)].i, true);
  $('next').onclick = () => go(shown[Math.min(shown.length - 1, curShown() + 1)].i, true);
  $('again').onclick = () => go(shown[curShown()].i, true);
  $('sp').onchange = (e) => (speed = +e.target.value);
  const bar = $('bar');
  bar.min = firstT;
  bar.max = lastT;
  bar.oninput = () => {
    t = +bar.value;
    setPlay(false);
    stopAt = null;
    dirty = true;
  };
  $('xr').onclick = () => {
    ghost = !ghost;
    $('xr').setAttribute('aria-pressed', ghost);
    dirty = true;
  };
  $('cam').onclick = () => {
    userCam = false;
    dirty = true;
  };
  const sel = $('stsel');
  const stations = [...new Set(all.map((x) => x.station))];
  sel.innerHTML = `<option value="">${onlyStation ? 'كل المحطات' : 'افتح محطة لوحدها'}</option>` + stations.map((x) => `<option value="${esc(x)}" ${x === onlyStation ? 'selected' : ''}>محطة ${esc(x)}</option>`).join('');
  sel.onchange = () => {
    const q = new URLSearchParams(location.search);
    q.delete('step');
    if (sel.value) q.set('station', sel.value);
    else q.delete('station');
    location.search = q.toString();
  };
  $('menu').onclick = () => document.body.classList.toggle('open');
  $('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
  $('parts').onclick = (e) => {
    const id = e.target.dataset.p;
    if (id) {
      picked = id;
      showInfo();
      dirty = true;
    }
  };
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      $('play').click();
    }
    if (e.code === 'ArrowLeft') $('next').click();
    if (e.code === 'ArrowRight') $('prev').click();
  });
  ctl.addEventListener('start', () => (userCam = true));
  ctl.addEventListener('change', () => (dirty = true));
  let down = null;
  canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1), cam);
    const meshes = [];
    for (const id in objs) if (objs[id].visible) objs[id].traverse((o) => o.isMesh && meshes.push(o));
    const hit = ray.intersectObjects(meshes, false)[0];
    picked = hit ? hit.object.userData.pid : null;
    showInfo();
    dirty = true;
  });

  function resize() {
    const w = view.clientWidth;
    const h = view.clientHeight;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    // keep the product clear of the step card: shift the picture left on wide screens, down on phones
    if (w > 820) cam.setViewOffset(w, h, Math.round(Math.min(170, w * 0.12)), 0, w, h);
    else cam.setViewOffset(w, h, 0, -Math.round(h * 0.12), w, h);
    cam.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(resize).observe(view);
  resize();

  const ORANGE = new THREE.Color('#ff8a1e');
  const BLUE = new THREE.Color('#1f7cff');
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) {
      t += dt * speed;
      if (stopAt != null && t >= holdT(all[stopAt])) {
        t = holdT(all[stopAt]);
        stopAt = null;
        setPlay(false);
      }
      if (t >= lastT - 0.02) {
        if (loopStation) t = firstT;
        else {
          t = lastT - 0.02;
          setPlay(false);
        }
      }
      // in station mode, skip steps of other stations
      if (onlyStation) {
        const i = stepAt(prep, t);
        if (all[i].station !== onlyStation) {
          const nx = shown.find((s) => s.i > i);
          t = nx ? nx.t0 : firstT;
        }
      }
      dirty = true;
    }
    if (dirty) {
      dirty = false;
      const pose = poseAt(prep, t);
      const s = pose.s;
      if (!userCam) {
        const c = camAt(t);
        cam.position.set(c.c.x + c.dist * Math.cos(c.el) * Math.cos(c.az), c.c.y + c.dist * Math.cos(c.el) * Math.sin(c.az), c.c.z + c.dist * Math.sin(c.el));
        cam.near = Math.max(1, c.dist / 200);
        cam.far = c.dist * 20;
        cam.updateProjectionMatrix();
        ctl.target.copy(c.c);
        cam.lookAt(c.c);
      }
      sun.position.copy(new THREE.Vector3(-0.55, 0.75, 0.9).applyQuaternion(cam.quaternion).multiplyScalar(5000).add(ctl.target));
      sun.target.position.copy(ctl.target);
      for (const id in objs) {
        const o = objs[id];
        const vis = pose.visible.has(id);
        o.visible = vis;
        if (!vis) continue;
        const off = pose.offset[id] || [0, 0, 0];
        o.position.set(off[0], off[1], off[2]);
        const g = pose.glow[id] || 0;
        const faded = ghost && !s.nodes.has(id) && id !== picked;
        o.traverse((m) => {
          if (m.userData.edge) {
            m.visible = !faded;
            return;
          }
          if (!m.isMesh) return;
          const b = m.userData.base;
          m.material.color.copy(b.col);
          m.material.emissive.setRGB(0, 0, 0);
          if (g > 0) {
            m.material.color.lerp(ORANGE, g * 0.45);
            m.material.emissive.copy(ORANGE).multiplyScalar(g * 0.12);
          }
          if (id === picked) {
            m.material.color.lerp(BLUE, 0.55);
            m.material.emissive.copy(BLUE).multiplyScalar(0.18);
          }
          const tr = faded || b.tr;
          if (m.material.transparent !== tr) {
            m.material.transparent = tr;
            m.material.needsUpdate = true;
          }
          m.material.opacity = faded ? 0.12 : b.op;
          m.material.depthWrite = !faded;
        });
      }
      R.render(scene, cam);
      bar.value = t;
      if (pose.i !== shownIdx) {
        if (shownIdx >= 0 && all[shownIdx].el) all[shownIdx].el.classList.remove('on');
        shownIdx = pose.i;
        if (s.el) {
          s.el.classList.add('on');
          const L = $('list');
          if (s.el.offsetTop < L.scrollTop + 60 || s.el.offsetTop > L.scrollTop + L.clientHeight - 80) L.scrollTop = s.el.offsetTop - L.clientHeight / 2;
        }
        showCard(s);
      }
    }
    requestAnimationFrame(frame);
  }
  const startStep = +params.get('step');
  if (startStep && all[startStep - 1]) go(startStep - 1, false);
  else if (onlyStation) {
    t = firstT;
    setPlay(true);
  } else go(shown[0].i, false);
  requestAnimationFrame(frame);
  window.assembly = { prep, go, objs, get t() { return t; } };
}

window.AssemblyViewer = { start };
