// Assembly library: shared helpers for the home, family and model pages.
// Everything is loaded with plain <script> tags so the site opens by double-click (file://) with no server and no internet.
window.LIB = {
  families: [],
  catalog: [],
  model: null,
  files: null,
  esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  },
  param(k) {
    return new URLSearchParams(location.search).get(k);
  },
  status(s) {
    return { sample: ['نموذج تجريبي', 'sample'], draft: ['مسودة', 'draft'], review: ['تحت المراجعة', 'review'], approved: ['معتمد', 'approved'] }[s] || ['مسودة', 'draft'];
  },
  family(id) {
    return this.families.find((f) => f.id === id);
  },
  modelsOf(id) {
    return this.catalog.filter((m) => m.family === id);
  },
  // called by models/<family>/<id>/model.js
  register(model, files) {
    this.model = model;
    this.files = files || {};
  },
  icon(id) {
    const I = {
      cooker: '<rect x="10" y="14" width="44" height="44" rx="3"/><line x1="10" y1="26" x2="54" y2="26"/><rect x="17" y="32" width="30" height="20" rx="2"/><circle cx="18" cy="20" r="2"/><circle cx="26" cy="20" r="2"/><circle cx="38" cy="20" r="2"/><circle cx="46" cy="20" r="2"/><line x1="14" y1="8" x2="50" y2="8"/><line x1="22" y1="14" x2="22" y2="8"/><line x1="42" y1="14" x2="42" y2="8"/>',
      microwave: '<rect x="6" y="16" width="52" height="34" rx="3"/><rect x="12" y="22" width="30" height="22" rx="2"/><line x1="48" y1="20" x2="48" y2="46"/><circle cx="53" cy="26" r="1.8"/><circle cx="53" cy="33" r="1.8"/><line x1="12" y1="50" x2="12" y2="54"/><line x1="52" y1="50" x2="52" y2="54"/>',
      oven: '<rect x="8" y="12" width="48" height="40" rx="3"/><line x1="8" y1="22" x2="56" y2="22"/><rect x="14" y="27" width="36" height="19" rx="2"/><circle cx="16" cy="17" r="2.2"/><circle cx="48" cy="17" r="2.2"/><line x1="24" y1="17" x2="40" y2="17"/>',
      hob: '<rect x="6" y="18" width="52" height="28" rx="3"/><circle cx="20" cy="27" r="5"/><circle cx="44" cy="27" r="5"/><circle cx="32" cy="38" r="4"/><line x1="6" y1="46" x2="58" y2="46"/>',
      builtin: '<rect x="8" y="8" width="48" height="48" rx="2"/><rect x="14" y="14" width="36" height="8" rx="1"/><rect x="14" y="27" width="36" height="22" rx="2"/><line x1="20" y1="31" x2="44" y2="31"/>',
      hood: '<path d="M24 6h16v18l14 14H10l14-14z"/><line x1="10" y1="38" x2="54" y2="38"/><line x1="14" y1="42" x2="50" y2="42"/><circle cx="22" cy="31" r="1.6"/><circle cx="28" cy="31" r="1.6"/>',
      acstand: '<path d="M10 10v44"/><path d="M10 18h38l-38 26"/><path d="M10 34h22"/><rect x="20" y="10" width="34" height="8" rx="1"/><circle cx="10" cy="14" r="2"/><circle cx="10" cy="48" r="2"/>',
    };
    return `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[id] || I.cooker}</svg>`;
  },

  // ---------- home page: one tab per product family ----------
  renderHome() {
    const tabs = document.getElementById('tabs');
    const panel = document.getElementById('panel');
    const pick = () => {
      const id = decodeURIComponent(location.hash.slice(1)) || this.families[0].id;
      const f = this.family(id) || this.families[0];
      tabs.innerHTML = this.families
        .map((x) => {
          const n = this.modelsOf(x.id).length;
          return `<a role="tab" class="tab ${x.id === f.id ? 'on' : ''}" aria-selected="${x.id === f.id}" href="#${encodeURIComponent(x.id)}"><span class=ic>${this.icon(x.icon || x.id)}</span><span>${this.esc(x.name)}</span><small>${n}</small></a>`;
        })
        .join('');
      const ms = this.modelsOf(f.id);
      panel.innerHTML = `<h2>موديلات ${this.esc(f.name)}</h2>` + (ms.length
        ? `<div class=list>${ms.map((m) => this.modelRow(m)).join('')}</div>`
        : `<div class=empty><p>لسه مفيش موديلات في ${this.esc(f.name)}.</p><p>أول ما موديل يتجهز، فولدره بيتحط في <code dir=ltr>models/${this.esc(f.id)}/</code> ويظهر هنا. الطريقة في <a href="help.html">صفحة الشرح</a>.</p></div>`);
    };
    addEventListener('hashchange', pick);
    pick();
    const q = document.getElementById('q');
    const out = document.getElementById('results');
    q.oninput = () => {
      const v = q.value.trim().toLowerCase();
      out.hidden = !v;
      panel.hidden = !!v;
      if (!v) return;
      const hits = this.catalog.filter((m) => [m.name, m.code, m.brand, m.id].join(' ').toLowerCase().includes(v));
      out.innerHTML = hits.length ? hits.map((m) => this.modelRow(m)).join('') : '<p class=empty>مفيش موديل بالاسم ده</p>';
    };
  },

  // tabs and model picker in the bar of the model page
  renderModelBar() {
    const id = this.param('m') || this.defaultModel || '';
    const cur = this.catalog.find((m) => m.id === id);
    const fam = cur ? cur.family : id.split('/')[0];
    document.getElementById('ftabs').innerHTML = this.families
      .map((x) => `<a class="${x.id === fam ? 'on' : ''}" href="index.html#${encodeURIComponent(x.id)}">${this.esc(x.name)}</a>`)
      .join('');
    const sel = document.getElementById('msel');
    const ms = this.modelsOf(fam);
    sel.innerHTML = ms.map((m) => `<option value="${this.esc(m.id)}" ${m.id === id ? 'selected' : ''}>${this.esc(m.name)}${m.code ? ' · ' + this.esc(m.code) : ''}</option>`).join('');
    sel.hidden = ms.length < 2;
    sel.onchange = () => (location.search = 'm=' + encodeURIComponent(sel.value).replace('%2F', '/'));
  },

  modelRow(m) {
    const [st, cls] = this.status(m.status);
    const fam = this.family(m.family);
    const href = m.page ? `models/${m.id}/${m.page}` : `model.html?m=${encodeURIComponent(m.id).replace('%2F', '/')}`;
    return `<a class=mrow href="${this.esc(href)}">
      <span class=ic>${this.icon(fam ? fam.icon || fam.id : m.family)}</span>
      <span class=mt><b>${this.esc(m.name)}</b><small dir=ltr>${this.esc(m.code || '')}</small></span>
      <span class="badge ${cls}">${st}</span>
      <span class=facts><span><b>${m.steps}</b> خطوة</span>${m.page ? '' : `<span><b>${m.stations}</b> محطة</span>`}${m.updated ? `<span>آخر تحديث <b dir=ltr>${this.esc(m.updated)}</b></span>` : ''}</span>
      <span class=go>افتح</span></a>`;
  },

  // ---------- model page ----------
  loadModel() {
    const id = this.param('m') || this.defaultModel || '';
    const fail = (msg) => {
      const l = document.getElementById('load');
      l.innerHTML = `<div class=err><b>مش قادر أفتح الموديل</b><p>${this.esc(msg)}</p><a href="index.html">ارجع للمكتبة</a></div>`;
    };
    if (this.model) return window.AssemblyViewer.start(this.model, this.files).catch((e) => fail(e.message));
    if (!/^[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(id)) return fail('اسم الموديل في اللينك مش صحيح.');
    const s = document.createElement('script');
    s.src = `models/${id}/model.js`;
    s.onload = () => {
      if (!this.model) return fail('ملف model.js اتحمّل بس مفيهوش بيانات.');
      window.AssemblyViewer.start(this.model, this.files).catch((e) => {
        console.error(e);
        fail(e.message);
      });
    };
    s.onerror = () => fail(`الملف models/${id}/model.js مش موجود. اتأكد إن الفولدر اتنسخ صح وإن build اتشغّل.`);
    document.head.append(s);
  },
};
