// Assembly library: timeline and visibility logic (no rendering).
// Works in the browser and in Node for testing.

export const VIEWS = {
  front: [0, -1, 0.35],
  back: [0, 1, 0.35],
  left: [-1, -0.25, 0.35],
  right: [1, -0.25, 0.35],
  top: [0, -0.25, 1],
  bottom: [0.15, -0.35, -1],
  iso: [-0.75, -1, 0.65],
  isoback: [0.75, 1, 0.65],
  spin: [-0.75, -1, 0.5],
};

export const ease = (x) => {
  x = Math.max(0, Math.min(1, x));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const T = {
  camIn: 0.5, // camera move at the start of a step
  fly: 1.0, // one part flying in
  stagger: 0.55, // gap between parts of one step
  screwFly: 0.7,
  screwStagger: 0.18,
  hold: 1.3, // pause at the end of a step
  empty: 2.6,
  spin: 6.5,
};

function vec3(v, def = [0, 0, 0]) {
  if (!Array.isArray(v) || v.length !== 3) return def.slice();
  return v.map((x) => +x || 0);
}

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// Turns model.json into a ready timeline. Throws an Error with an Arabic message on bad data.
export function prepare(model) {
  if (!model || typeof model !== 'object') throw new Error('ملف الموديل فاضي أو مش مقروء');
  const parts = model.parts || {};
  const problems = [];
  const steps = [];
  const home = {}; // part id -> group name of the step that adds it
  const addedIn = {}; // part id -> step index
  const screwParts = {}; // screw id -> screw data
  let t = 0;

  (model.steps || []).forEach((raw, i) => {
    const s = {
      i,
      station: String(raw.station ?? i + 1),
      title: raw.title || 'خطوة ' + (i + 1),
      text: raw.text || '',
      group: raw.group || 'main',
      view: raw.view || 'iso',
      tool: raw.tool || '',
      torque: raw.torque || '',
      time: raw.time || '',
      image: raw.image || '',
      note: raw.note || '',
      add: [],
      join: [],
      move: [],
      screws: [],
      remove: (raw.remove || []).slice(),
    };
    (raw.add || []).forEach((a) => {
      const [id, from] = Array.isArray(a) ? a : [a.part, a.from];
      if (!parts[id]) problems.push(`خطوة ${i + 1}: القطعة "${id}" مش موجودة في parts`);
      else if (addedIn[id] !== undefined) problems.push(`خطوة ${i + 1}: القطعة "${id}" اتركبت قبل كده في خطوة ${addedIn[id] + 1}`);
      else {
        addedIn[id] = i;
        home[id] = s.group;
        s.add.push({ id, from: vec3(from, [0, 0, 150]) });
      }
    });
    (raw.join || []).forEach((j) => {
      const g = typeof j === 'string' ? j : j.group;
      s.join.push({ group: g, from: vec3(j.from, [0, -400, 0]) });
    });
    (raw.move || []).forEach((m) => {
      const [id, by] = Array.isArray(m) ? m : [m.part, m.by];
      if (!parts[id]) problems.push(`خطوة ${i + 1}: القطعة "${id}" في move مش موجودة`);
      else s.move.push({ id, by: vec3(by) });
    });
    (raw.screws || []).forEach((sc, k) => {
      const list = sc.node ? [null] : Array.isArray(sc.at && sc.at[0]) ? sc.at : [sc.at];
      list.forEach((at, n) => {
        const id = `scr:${i}:${k}:${n}`;
        const d = {
          id,
          code: sc.code || '',
          name: sc.name || 'مسمار',
          node: sc.node || null,
          mesh: sc.mesh || null,
          at: at ? vec3(at) : null,
          dir: norm(vec3(sc.dir, [0, 0, -1])),
          len: +sc.len || 12,
          d: +sc.d || 4,
          travel: +sc.travel || 80,
        };
        screwParts[id] = d;
        home[id] = s.group;
        addedIn[id] = i;
        s.screws.push(d);
      });
    });

    // timing
    let u = T.camIn;
    const flying = s.add.length + s.join.length + s.move.length;
    const stag = flying > 6 ? Math.max(0.12, 3 / flying) : T.stagger;
    [...s.add, ...s.join, ...s.move].forEach((x, n) => {
      x.t = u + n * stag;
    });
    if (flying) u += (flying - 1) * stag + T.fly;
    const sstag = s.screws.length > 12 ? Math.max(0.04, 2.2 / s.screws.length) : T.screwStagger;
    s.screws.forEach((x, n) => {
      x.t = u + 0.1 + n * sstag;
    });
    if (s.screws.length) u += 0.1 + (s.screws.length - 1) * sstag + T.screwFly;
    s.dur = s.view === 'spin' ? T.spin : flying || s.screws.length ? u + T.hold : T.empty;
    s.t0 = t;
    t += s.dur;
    steps.push(s);
  });

  if (!steps.length) problems.push('الموديل مفيهوش ولا خطوة (steps)');

  // visibility per step
  const joined = new Set(['main']);
  const removed = new Set();
  steps.forEach((s, i) => {
    const before = new Set();
    for (let j = 0; j < i; j++) {
      const p = steps[j];
      const ids = [...p.add.map((a) => a.id), ...p.screws.map((x) => x.id)];
      ids.forEach((id) => {
        if (removed.has(id)) return;
        const g = home[id];
        if (s.group === 'main' ? joined.has(g) : g === s.group) before.add(id);
      });
    }
    // groups joined in this step: their parts animate in
    s.joinParts = [];
    s.join.forEach((j) => {
      Object.keys(home).forEach((id) => {
        if (home[id] === j.group && addedIn[id] < i && !removed.has(id)) {
          s.joinParts.push({ id, j });
          before.delete(id);
        }
      });
    });
    s.before = before;
    s.nodes = new Set([...s.add.map((a) => a.id), ...s.screws.map((x) => x.id), ...s.joinParts.map((x) => x.id)]);
    s.join.forEach((j) => joined.add(j.group));
    s.remove.forEach((id) => removed.add(id));
  });

  // cumulative displacements from "move": disp[i] = displacement map at start of step i
  const disp = [];
  let cur = {};
  steps.forEach((s, i) => {
    disp[i] = { ...cur };
    s.move.forEach((m) => {
      const o = cur[m.id] || [0, 0, 0];
      cur[m.id] = [o[0] + m.by[0], o[1] + m.by[1], o[2] + m.by[2]];
    });
  });

  return { model, steps, total: t, screwParts, home, addedIn, disp, problems, stations: model.stations || {} };
}

export function stepAt(prep, t) {
  const i = prep.steps.findIndex((s) => t < s.t0 + s.dur - 1e-6);
  return i < 0 ? prep.steps.length - 1 : i;
}

// Pose at time t: which parts are visible, how far each is from its final place, and which are highlighted.
export function poseAt(prep, t) {
  const i = stepAt(prep, t);
  const s = prep.steps[i];
  const u = t - s.t0;
  const visible = new Set(s.before);
  const offset = {}; // id -> [dx,dy,dz] added to the part's base position
  const glow = {}; // id -> 0..1
  const base = prep.disp[i] || {};
  for (const id in base) offset[id] = base[id].slice();
  const add = (id, v) => {
    const o = offset[id] || [0, 0, 0];
    offset[id] = [o[0] + v[0], o[1] + v[1], o[2] + v[2]];
  };
  const fade = 1 - ease((u - (s.dur - 0.45)) / 0.4);

  s.add.forEach((a) => {
    const k = ease((u - a.t) / T.fly);
    visible.add(a.id);
    add(a.id, a.from.map((x) => x * (1 - k)));
    glow[a.id] = fade;
  });
  s.joinParts.forEach(({ id, j }) => {
    const k = ease((u - j.t) / T.fly);
    visible.add(id);
    add(id, j.from.map((x) => x * (1 - k)));
    glow[id] = fade * 0.6;
  });
  s.move.forEach((m) => {
    const k = ease((u - m.t) / T.fly);
    add(m.id, m.by.map((x) => x * k));
    glow[m.id] = fade * 0.6;
  });
  s.screws.forEach((sc) => {
    if (u < sc.t - 0.05) return; // screw not out yet
    const k = ease((u - sc.t) / T.screwFly);
    visible.add(sc.id);
    add(sc.id, sc.dir.map((x) => -x * sc.travel * (1 - k)));
    glow[sc.id] = fade;
  });
  return { i, s, u, visible, offset, glow };
}

// Short label for a station heading
export function stationInfo(prep, station) {
  const st = prep.stations[station] || {};
  return { name: st.name || '', off: st.line === 'offline' || st.offline === true };
}
