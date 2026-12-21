/* MR-TADF 스펙 스크랩북 — page logic (schema v2)
   DATA comes from data.js (same folder). Pure helpers are exported for tests. */
const D = (typeof DATA !== 'undefined') ? DATA : require('./data.js');

const KO_STATE = { solution: '용액', film: '필름', device: '소자' };
const KO_FLAG = { verified_table: '표 대조', verified_text: '본문 대조', abstract_only: '초록만', auto_extract: '자동 추출' };
const KO_TANDEM = '탠덤';

const BAND_KEYS = ['Blue', 'Green', 'Red'];
const BLUE_MAX = (D.band_rule && Number(D.band_rule.blue_max)) || 490;
const GREEN_MAX = (D.band_rule && Number(D.band_rule.green_max)) || 570;

/* sort key -> natural direction and label */
const SORT_DEF = {
  fwhm: { dir: 1, label: 'FWHM' },
  lt95: { dir: -1, label: '수명 LT95' },
  eqe: { dir: -1, label: 'EQE' },
  em: { dir: 1, label: 'λEL' },
  year: { dir: -1, label: '연도' },
  pubym: { dir: -1, label: '출판 년월' },
  name: { dir: 1, label: '이름' }
};

/* 분자량 계산 출처 — 상세 영역에 그대로 적는다 */
const MWSRC = {
  smiles: 'SMILES 계산',
  mol: 'mol 파일 계산',
  'mol-name': 'mol 파일 계산 (이름만 일치)',
  formula: '분자식 합산'
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* 137.0 -> "137", 13.80 -> "13.8", 42.10 -> "42.1", null -> "–" */
function fmt(v) {
  if (v == null) return '–';
  const n = Number(v);
  if (!isFinite(n)) return '–';
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return String(+n.toFixed(2));
}

/* CIE 좌표: 소수 셋째 자리까지 그대로 (0.14 -> "0.14", 0.124 -> "0.124") */
function cieFmt(v) {
  if (v == null) return '–';
  const n = Number(v);
  if (!isFinite(n)) return '–';
  return String(Math.round(n * 1000) / 1000);
}

/* 탠덤 소자(직렬 2유닛 등) — 소자 구성 표시. 없는 행은 단일 소자로 본다. */
function isTandem(r) {
  return !!(r && r.is_tandem === true);
}
function tandemRows(m) {
  return (m.rows || []).filter(r => r.state === 'device' && isTandem(r));
}
function hasTandem(m) {
  return tandemRows(m).length > 0;
}

/* best device row = the one with the highest EQE (the headline device) */
function bestDevice(rows) {
  const dev = rows.filter(r => r.state === 'device');
  if (!dev.length) return null;
  return dev.slice().sort((a, b) => (b.eqe ?? -1) - (a.eqe ?? -1))[0];
}

/* representative value of one field: EL device first, then solution, then film */
function pick(rows, field) {
  const dev = bestDevice(rows);
  if (dev && dev[field] != null) return { v: dev[field], st: 'device' };
  for (const st of ['solution', 'film']) {
    const r = rows.find(x => x.state === st && x[field] != null);
    if (r) return { v: r[field], st };
  }
  return null;
}

function headline(m) {
  const fwhm = pick(m.rows, 'fwhm');
  const em = pick(m.rows, 'em');
  const dev = bestDevice(m.rows);
  const eqe = dev ? dev.eqe : null;
  const devRows = m.rows.filter(r => r.state === 'device');
  let lt = null, lt95 = null;
  const l95 = devRows.filter(r => r.lt95 != null).sort((a, b) => b.lt95 - a.lt95)[0];
  if (l95) { lt = { v: l95.lt95, k: 'LT95' }; lt95 = l95.lt95; }
  else {
    const l90 = devRows.filter(r => r.lt90 != null).sort((a, b) => b.lt90 - a.lt90)[0];
    if (l90) lt = { v: l90.lt90, k: 'LT90' };
  }
  const paper = D.papers.find(p => p.doi === m.doi) || {};
  return { fwhm, em, eqe, lt, lt95, dev, paper };
}

/* representative emission wavelength: EL row first, then solution/film */
function repLambda(m) {
  const el = bestDevice(m.rows);
  if (el && el.em != null) return el.em;
  const p = pick(m.rows, 'em');
  return p ? p.v : null;
}

function bandFromLambda(lam) {
  if (lam == null || !isFinite(lam)) return null;
  return lam <= BLUE_MAX ? 'Blue' : lam <= GREEN_MAX ? 'Green' : 'Red';
}

/* RGB band of a molecule: explicit field if present, otherwise derived from λ */
function bandOf(m) {
  if (m.emission_band) return m.emission_band;
  return bandFromLambda(repLambda(m));
}

function bandCounts() {
  const c = { Blue: 0, Green: 0, Red: 0, unknown: 0 };
  D.molecules.forEach(m => {
    const b = bandOf(m);
    if (c[b] == null) c.unknown++;
    else c[b]++;
  });
  return c;
}

function stats() {
  const all = [];
  D.molecules.forEach(m => {
    if (m.excluded_by_criteria === 'Y') return;
    m.rows.forEach(r => all.push({ m, r }));
  });
  const minF = all.filter(x => x.r.fwhm != null).sort((a, b) => a.r.fwhm - b.r.fwhm)[0];
  const maxE = all.filter(x => x.r.eqe != null).sort((a, b) => b.r.eqe - a.r.eqe)[0];
  const maxL = all.filter(x => x.r.lt95 != null).sort((a, b) => b.r.lt95 - a.r.lt95)[0];
  return { minF, maxE, maxL };
}

/* value used for sorting; null means "not reported" and always sinks to the end */
function sortVal(item, key) {
  const { m, h } = item;
  switch (key) {
    case 'fwhm': return h.fwhm ? h.fwhm.v : null;
    case 'eqe': return h.eqe != null ? h.eqe : null;
    case 'lt95': return h.lt95 != null ? h.lt95 : null;
    case 'em': return h.em ? h.em.v : null;
    case 'year': return h.paper.year || null;
    case 'pubym': return h.paper.pub_ym || (h.paper.year ? String(h.paper.year) : null);
    case 'name': return m.name;
    default: return null;
  }
}

function compareItems(a, b, key, dir) {
  const va = sortVal(a, key), vb = sortVal(b, key);
  const aMiss = (va == null), bMiss = (vb == null);
  if (aMiss && bMiss) return a.m.name.localeCompare(b.m.name);
  if (aMiss) return 1;
  if (bMiss) return -1;
  if (typeof va === 'string' || typeof vb === 'string') {
    const c = String(va).localeCompare(String(vb));
    return c !== 0 ? c * dir : a.m.name.localeCompare(b.m.name);
  }
  if (va !== vb) return (va - vb) * dir;
  return a.m.name.localeCompare(b.m.name);
}

function sortList(items, key, dir) {
  const d = dir === 'desc' ? -1 : 1;
  return items.slice().sort((a, b) => compareItems(a, b, key, d));
}

const TAG = { device: 'EL', solution: 'PL', film: '필름' };

function metric(label, pickV, unit, opts) {
  opts = opts || {};
  if (!pickV) {
    return `<div class="m"><span class="k">${esc(label)}</span><span class="v miss">–</span>` +
      `<div class="track"><i style="width:0"></i></div></div>`;
  }
  const tag = opts.hideTag ? '' : `<span class="tg">${TAG[pickV.st] || ''}</span>`;
  const bar = opts.bar ? `<div class="track"><i class="${opts.bar.wide ? 'wide' : ''}" style="width:${Math.max(3, Math.min(100, opts.bar.pct))}%"></i></div>` : '';
  return `<div class="m"><span class="k">${esc(label)}${tag}</span>` +
    `<span class="v">${fmt(pickV.v)}<small>${unit}</small></span>${bar}</div>`;
}

function devClass(t) {
  if (!t) return '';
  if (t.indexOf('미기재') === 0) return 'unk';
  if (t === 'TSF' || t === 'PSF' || t === '하이퍼형광') return 'sens';
  return '';
}

function rowHtml(r) {
  const v = (k, val, unit) => {
    const miss = val == null;
    return `<div class="rv"><span class="k">${k}</span><span class="v${miss ? ' miss' : ''}">${fmt(val)}${miss ? '' : `<small> ${unit}</small>`}</span></div>`;
  };
  const dtag = (r.state === 'device' && r.device_type)
    ? `<span class="devtype ${devClass(r.device_type)}">${esc(r.device_type)}</span>` : '';
  const ttag = isTandem(r) ? `<span class="devtype tan">${KO_TANDEM} 소자</span>` : '';
  const dnote = r.device_note
    ? `<p class="dnote"><b>소자 각주</b>${esc(r.device_note)}</p>` : '';
  const cxx = (r.cie_x != null) ? r.cie_x : null;
  const cyy = (r.cie_y != null) ? r.cie_y : null;
  const ciexy = (cxx != null && cyy != null) ? `(${cieFmt(cxx)}, ${cieFmt(cyy)})`
    : (cyy != null ? `y = ${cieFmt(cyy)}` : `x = ${cieFmt(cxx)}`);
  const cieline = (cxx != null || cyy != null)
    ? `<p class="cieline"><b>CIE</b><span class="ciexy">${ciexy}</span>` +
      (r.cie_system ? `<span class="ciesys">${esc(r.cie_system)}</span>` : '') +
      (r.cie_basis ? `<span class="ciebasis">${esc(r.cie_basis)}</span>` : '') +
      `</p>` : '';
  return `<div class="row">
    <div class="rhead"><span class="st ${r.state}">${KO_STATE[r.state] || r.state}</span>${dtag}${ttag}<span class="cond">${esc(r.cond)}</span></div>
    ${dnote}
    <div class="rvals">
      ${v('λabs', r.abs, 'nm')}${v('λem', r.em, 'nm')}${v('FWHM', r.fwhm, 'nm')}
      ${v('EQE', r.eqe, '%')}${v('LT95', r.lt95, 'h')}${v('LT90', r.lt90, 'h')}
    </div>
    ${cieline}
    <p class="note">${esc(r.note)}</p>
    <div class="rfoot"><span class="src">${esc(r.src)}</span><span class="flag">${KO_FLAG[r.flag] || esc(r.flag)}</span></div>
  </div>`;
}

function cardHtml(m, h, o) {
  const fw = h.fwhm;
  const band = bandOf(m);
  const badge = fw && fw.v <= 15 ? `<span class="badge">FWHM &lt; 15 nm</span>`
    : fw && fw.v <= 30 ? `<span class="badge">FWHM &lt; 30 nm</span>` : '';
  const pill = band
    ? `<span class="bandpill" data-band="${esc(band)}" title="${esc(m.band_note || '')}"><i></i>${esc(band)}</span>` : '';
  const tanBadge = hasTandem(m) ? `<span class="badge tandem" title="탠덤(직렬 다중 유닛) 소자로 보고된 화합물">${KO_TANDEM} 소자</span>` : '';
  const warnBadge = (m.figure_checked === 'N' && !m.struct_status) ? `<span class="badge warn" title="논문 구조 그림과 미대조">⚠️ 확인 필요</span>` : '';
  const st = m.struct_status;
  const structBadge = st === '분자식일치(대조 전)'
    ? `<span class="badge need" title="분자식만 일치 — 원문 도판과 아직 대조하지 않음">구조 확인 필요 · 분자식만 일치</span>`
    : st === '미검증'
    ? `<span class="badge need" title="도판 대조를 마치지 않은 구조">구조 확인 필요 · 미검증</span>`
    : '';
  const layBadge = m.struct_layout
    ? `<span class="badge lay" title="mol 2D 좌표에서 원자 겹침·결합 교차가 감지됨 — 구조 자체는 그대로 그렸음">도면 겹침</span>` : '';
  const exclBadge = m.excluded_by_criteria === 'Y' ? `<span class="badge excl" title="${esc(m.exclusion_reason || '카보닐·포스핀옥사이드 기준 제외')}">🚫 대상 밖</span>` : '';
  const ss = m.substruct || {};
  const subBadges = [
    ss.jk_1N ? '<span class="badge sub">ICz-1N</span>' : '',
    ss.ic_2N ? '<span class="badge sub">ICz-2N</span>' : '',
    ss.cz ? '<span class="badge sub">Cz</span>' : '',
    ss.dbf ? '<span class="badge sub">DBF</span>' : '',
    ss.dbt ? '<span class="badge sub">DBT</span>' : ''
  ].join('');
  const paperMeta = [h.paper.journal, h.paper.year, h.paper.vol].filter(Boolean).join(', ');
  const pubYm = h.paper.pub_ym || '';
  const mwLine = m.mw != null
    ? `<p class="mwline"><b>MW</b>${fmt(m.mw)}<span>g/mol</span>` +
      (m.mw_src === 'mol-name'
        ? `<span class="mwq" title="같은 이름의 다른 논문 mol 파일에서 계산 — 원문 대조 전">†</span>` : '') +
      `</p>`
    : '';
  return `<article class="mol${o.open ? ' open' : ''}" data-id="${esc(m.id)}" data-band="${esc(band || '')}">
  <div class="c-head">
    <div class="c-title">
      <div class="nameline"><h2>${esc(m.name)}</h2>${pill}${badge}${tanBadge}${warnBadge}${structBadge}${layBadge}${exclBadge}${subBadges}</div>
      ${(m.skel || m.sub) ? `<p class="skel">${esc(m.skel)}${m.skel && m.sub ? ' · ' : ''}<span class="sub2">${esc(m.sub)}</span></p>` : ''}
      ${m.role ? `<p class="role">${esc(m.role)}</p>` : ''}
      ${mwLine}
      ${m.img ? `<button class="struct" data-act="zoom" data-id="${esc(m.id)}" aria-label="${esc(m.name)} 2D 구조 크게 보기"><img src="${esc(m.img)}" alt="${esc(m.name)} 2D 분자 구조" loading="lazy" decoding="async"><span class="stsrc">${esc(m.img_src || '')}</span></button>` : ''}
    </div>
    <button class="star${o.fav ? ' on' : ''}" data-act="fav" data-id="${esc(m.id)}"
      aria-pressed="${o.fav ? 'true' : 'false'}" aria-label="${esc(m.name)} 즐겨찾기" title="즐겨찾기">★</button>
  </div>

  <div class="metrics">
    ${metric(h.em && h.em.st === 'device' ? 'λEL' : 'λem', h.em, 'nm', { hideTag: !!(h.em && h.em.st === 'device') })}
    ${fw ? metric('FWHM', fw, 'nm', { bar: { pct: fw.v / 45 * 100, wide: fw.v > 30 } })
         : metric('FWHM', null, 'nm', {})}
    ${h.eqe != null ? `<div class="m"><span class="k">EQE<span class="tg">${isTandem(h.dev) ? KO_TANDEM : 'EL'}</span></span><span class="v">${fmt(h.eqe)}<small>%</small></span><div class="track"><i style="width:${Math.min(100, h.eqe / 45 * 100)}%"></i></div></div>`
      : `<div class="m"><span class="k">EQE</span><span class="v miss">–</span><div class="track"><i style="width:0"></i></div></div>`}
    ${h.lt ? `<div class="m"><span class="k">${h.lt.k}<span class="tg">EL</span></span><span class="v">${fmt(h.lt.v)}<small>h</small></span></div>`
      : `<div class="m"><span class="k">수명</span><span class="v miss">–</span></div>`}
  </div>

  <div class="c-meta">
    <span class="jrn">${esc(h.paper.js || '')} <span>${esc(h.paper.year || '')}</span></span>
    ${pubYm ? `<span class="pubym" title="출판 년월${h.paper.pub_src ? ' · ' + (h.paper.pub_src === 'openalex' ? 'OpenAlex' : 'Crossref') : ''}">${esc(pubYm)}</span>` : ''}
    <a class="doi" href="https://doi.org/${esc(m.doi)}">${esc(m.doi)}</a>
    <button class="more" data-act="open" data-id="${esc(m.id)}" aria-expanded="${o.open ? 'true' : 'false'}">
      측정 ${m.rows.length}행 · 메모<span class="caret">▾</span></button>
  </div>

  <div class="c-detail"${o.open ? '' : ' hidden'}>
    <p class="ptitle">원문 · ${esc(h.paper.title || '')} <span style="color:var(--ink-3)">(${esc(paperMeta)}${pubYm ? ' · 출판 ' + esc(pubYm) : ''})</span></p>
    ${m.band_note ? `<p class="bandnote">색역 <b>${esc(band || '–')}</b> — ${esc(m.band_note)}</p>` : ''}
    ${m.exclusion_reason ? `<p class="bandnote">🚫 <b>대상 밖</b> — ${esc(m.exclusion_reason)} · MR-TADF 집계·최고 기록에서 제외</p>` : ''}
    ${(m.struct_status || m.struct_pack) ? `<p class="structinfo"><b>2D 구조</b>${esc(m.struct_pack || '')} · 상태 ${esc(m.struct_status || '–')}${m.struct_layout ? ` · ⚠️ 도면 겹침(원자 최근접 ${fmt(m.struct_layout.min_contact)} Å, 결합 교차 ${fmt(m.struct_layout.bond_crossings)}곳)` : ''}</p>` : ''}
    ${m.smiles ? `<p class="smil"><b>SMILES</b><code>${esc(m.smiles)}</code></p>${m.formula ? `<p class="smil fm2"><b>분자식</b>${esc(m.formula)}</p>` : ''}</p>`
      : (m.img ? '' : `<p class="smil nomol"><b>2D 구조</b>미등록 — 원문 도판·mol 좌표 확보 전</p>`)}
    ${m.mw != null ? `<p class="smil fm2"><b>분자량</b>${fmt(m.mw)} g/mol<span class="prov">${esc(MWSRC[m.mw_src] || '')}</span></p>` : ''}
    ${m.rows.map(rowHtml).join('')}
    <div class="memo">
      <div class="memo-h"><span>내 연구 메모</span><span class="saved" data-saved="${esc(m.id)}">저장됨</span></div>
      <textarea data-memo="${esc(m.id)}" rows="2" placeholder="합성 난이도, 치환기 아이디어, 재현 포인트, 다음 실험…">${esc(o.memo)}</textarea>
    </div>
  </div>
</article>`;
}

/* ───────────────────────── page wiring ───────────────────────── */
function start() {
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  const view = {
    q: '',
    band: ls.get('view:band') || 'all',
    fwhm: ls.get('view:fwhm') === '1',
    fav: ls.get('view:fav') === '1',
    tandem: ls.get('view:tandem') === '1',
    struct: ls.get('view:struct') === '1',
    icz: ls.get('view:icz') === '1',
    icz1n: ls.get('view:icz1n') === '1',
    icz2n: ls.get('view:icz2n') === '1',
    cz: ls.get('view:cz') === '1',
    dbf: ls.get('view:dbf') === '1',
    dbt: ls.get('view:dbt') === '1',
    unverified: ls.get('view:unverified') === '1',
    layout: ls.get('view:layout') === '1',
    excluded: ls.get('view:excluded') === '1',
    sort: SORT_DEF[ls.get('view:sort')] ? ls.get('view:sort') : 'fwhm',
    dir: ls.get('view:dir') === 'desc' ? 'desc' : (ls.get('view:dir') === 'asc' ? 'asc' : null)
  };
  if (!BAND_KEYS.includes(view.band)) view.band = 'all';
  if (!view.dir) view.dir = SORT_DEF[view.sort].dir === 1 ? 'asc' : 'desc';

  const fav = {}, memo = {}, open = new Set();
  D.molecules.forEach(m => {
    fav[m.id] = ls.get('fav:' + m.id) === '1';
    memo[m.id] = ls.get('memo:' + m.id) || '';
  });

  const list = document.getElementById('list');
  const count = document.getElementById('count');
  const bandsEl = document.getElementById('bands');

  /* header line from the data, so it cannot go stale */
  const subEl = document.querySelector('.hero .sub');
  if (subEl) {
    const nRow = D.molecules.reduce((a, m) => a + m.rows.length, 0);
    const nImg = D.molecules.filter(m => m.img).length;
    const c = bandCounts();
    const nTan = D.molecules.filter(hasTandem).length;
    const nMw = D.molecules.filter(m => m.mw != null).length;
    const nPub = D.papers.filter(p => p.pub_ym).length;
    subEl.textContent = `공개논문 ${D.papers.length}편 · 화합물 ${D.molecules.length}종 · 측정 ${nRow}행 — ` +
      `Blue ${c.Blue} / Green ${c.Green} / Red ${c.Red} · 탠덤 ${nTan}종 · 2D 구조 ${nImg}종 · ` +
      `분자량 ${nMw}종 · 출판년월 ${nPub}편`;
  }

  /* structure zoom overlay */
  const zoomEl = document.getElementById('zoom');
  const zoomImg = document.getElementById('zoomImg');
  const zoomCap = document.getElementById('zoomCap');
  function openZoom(id) {
    const m = D.molecules.find(x => x.id === id);
    if (!m || !m.img || !zoomEl) return;
    zoomImg.src = m.img;
    zoomImg.alt = m.name + ' 2D 분자 구조';
    zoomCap.textContent = m.name + (m.img_src ? ' · ' + m.img_src : '');
    zoomEl.hidden = false;
    document.body.classList.add('zooming');
  }
  function closeZoom() {
    if (!zoomEl) return;
    zoomEl.hidden = true;
    zoomImg.removeAttribute('src');
    document.body.classList.remove('zooming');
  }
  if (zoomEl) {
    zoomEl.addEventListener('click', closeZoom);
    const xBtn = document.getElementById('zoomClose');
    if (xBtn) xBtn.addEventListener('click', e => { e.stopPropagation(); closeZoom(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !zoomEl.hidden) closeZoom();
    });
  }
  const qEl = document.getElementById('q');
  const sortEl = document.getElementById('sort');
  const dirBtn = document.getElementById('dirBtn');
  sortEl.value = view.sort;

  function paintDir() {
    const asc = view.dir === 'asc';
    dirBtn.textContent = asc ? '▲' : '▼';
    dirBtn.setAttribute('aria-label', `정렬 방향: ${asc ? '오름차순' : '내림차순'}`);
    dirBtn.title = `${asc ? '오름차순' : '내림차순'} (누르면 ${asc ? '내림차순' : '오름차순'})`;
  }
  paintDir();

  /* searchable haystack per molecule, built once */
  const hay = {};
  D.molecules.forEach(m => {
    const p = D.papers.find(x => x.doi === m.doi) || {};
    const ss = m.substruct || {};
    const subTxt = [
      (ss.jk_1N || ss.ic_2N) ? 'indolocarbazole 인돌로카바졸 icz' : '',
      ss.jk_1N ? 'icz-1n jk' : '',
      ss.ic_2N ? 'icz-2n' : '',
      ss.cz ? 'carbazole 카바졸 cz' : '',
      ss.dbf ? 'dibenzofuran dbf 디벤조퓨란' : '',
      ss.dbt ? 'dibenzothiophene dbt 디벤조티오펜' : '',
      m.figure_checked === 'N' ? '확인필요 미대조' : '',
      m.struct_status ? '구조 ' + m.struct_status : '',
      m.struct_layout ? '도면겹침 겹침 check' : '',
      m.excluded_by_criteria === 'Y' ? '대상밖 제외 bodipy 보디피 참고 별도 분류' : '',
      m.exclusion_reason || ''
    ].join(' ');
    hay[m.id] = [m.name, m.skel, m.sub, m.role, m.emission_band, m.smiles, m.formula, subTxt, p.title, p.journal, p.year, p.pub_ym, m.doi, m.mw]
      .concat(m.rows.map(r => [r.cond, r.src, r.note, r.device_type, r.device_note,
        isTandem(r) ? '탠덤 tandem stack' : '',
        (r.cie_x != null || r.cie_y != null) ? ('cie ' + (r.cie_x != null ? r.cie_x : '') + ' ' +
          (r.cie_y != null ? r.cie_y : '') + ' ' + (r.cie_system || '')) : ''].join(' ')))
      .join(' ').toLowerCase();
  });

  /* header stats */
  const s = stats();
  const c0 = bandCounts();
  const st = (k, v, u, sub) =>
    `<div class="stat"><span class="k">${k}</span><span class="v">${v}<small>${u}</small></span><span class="s">${sub}</span></div>`;
  document.getElementById('stats').innerHTML =
    st('화합물 / 논문', D.molecules.length, '종', `논문 ${D.papers.length}편 · 측정 ${D.molecules.reduce((a, m) => a + m.rows.length, 0)}행`) +
    `<div class="stat"><span class="k">색역</span><span class="v bandcount">` +
      `<span data-band="Blue"><i></i>${c0.Blue}<b>Blue</b></span>` +
      `<span data-band="Green"><i></i>${c0.Green}<b>Green</b></span>` +
      `<span data-band="Red"><i></i>${c0.Red}<b>Red</b></span>` +
    `</span><span class="s">대표 EL λmax 기준</span></div>` +
    st('최소 FWHM', fmt(s.minF.r.fwhm), 'nm', `${s.minF.m.name} · ${s.minF.r.cond.split(',')[0]}`) +
    st('최고 EQE', fmt(s.maxE.r.eqe), '%', `${s.maxE.m.name} · ${isTandem(s.maxE.r) ? '탠덤 소자' : (s.maxE.r.cond.includes('ternary') ? 'ternary TSF' : '소자')}`) +
    `<div class="stat lt"><span class="k">최장 LT95</span><span class="v">${fmt(s.maxL.r.lt95)}<small>h</small></span>` +
      `<span class="s">${s.maxL.m.name} · 1000 cd/m²</span></div>`;

  function paintBands() {
    const c = bandCounts();
    const items = [
      ['all', '전체', D.molecules.length],
      ['Blue', 'Blue', c.Blue],
      ['Green', 'Green', c.Green],
      ['Red', 'Red', c.Red]
    ];
    bandsEl.innerHTML = items.map(([k, label, n]) =>
      `<button class="band" type="button" data-band="${k}" aria-pressed="${view.band === k}" aria-label="${label} ${n}종">` +
      `<i></i>${label}<b>${n}</b></button>`).join('');
  }
  paintBands();

  let shownLimit = 60;

  function shown() {
    const arr = D.molecules.map(m => ({ m, h: headline(m) })).filter(({ m, h }) => {
      if (view.band !== 'all' && bandOf(m) !== view.band) return false;
      if (view.q && !hay[m.id].includes(view.q)) return false;
      if (view.fwhm && !(h.fwhm && h.fwhm.v <= 30)) return false;
      if (view.fav && !fav[m.id]) return false;
      if (view.tandem && !hasTandem(m)) return false;
      if (view.struct && !m.img) return false;
      const ss = m.substruct || {};
      if (view.icz && !(ss.jk_1N || ss.ic_2N)) return false;
      if (view.icz1n && !ss.jk_1N) return false;
      if (view.icz2n && !ss.ic_2N) return false;
      if (view.cz && !ss.cz) return false;
      if (view.dbf && !ss.dbf) return false;
      if (view.dbt && !ss.dbt) return false;
      if (view.unverified && m.figure_checked !== 'N') return false;
      if (view.layout && !m.struct_layout) return false;
      if (view.excluded && m.excluded_by_criteria !== 'Y') return false;
      return true;
    });
    return sortList(arr, view.sort, view.dir);
  }

  function render() {
    const arr = shown();
    count.textContent = `${arr.length}/${D.molecules.length}종 · ${SORT_DEF[view.sort].label} ${view.dir === 'asc' ? '▲' : '▼'}` +
      (view.band !== 'all' ? ` · ${view.band}` : '');
    if (!arr.length) {
      let msg;
      if (view.band !== 'all') {
        msg = `${view.band} 대역에 걸리는 분자가 아직 없어.<br>다른 색역을 누르거나 <b>전체</b>로 돌아가 봐.`;
      } else if (view.tandem && !D.molecules.some(hasTandem)) {
        msg = '아직 탠덤 소자로 보고된 화합물이 없어.<br>필터를 풀면 전체 목록이 보여.';
      } else if (view.struct && !D.molecules.some(m => m.img)) {
        msg = '2D 구조가 등록된 화합물이 아직 없어.';
      } else if (view.fav && !view.q && !view.fwhm && !view.tandem && !view.struct) {
        msg = '★ 표시한 분자가 아직 없어.<br>카드 오른쪽 위 별을 누르면 여기에 모여.';
      } else {
        msg = '조건에 맞는 화합물이 없어.<br>필터를 풀거나 검색어를 짧게 해봐.';
      }
      list.innerHTML = `<div class="empty">${msg}</div>`;
      return;
    }
    const page = arr.slice(0, shownLimit);
    list.innerHTML = page.map(({ m, h }) => cardHtml(m, h, {
      fav: fav[m.id], memo: memo[m.id], open: open.has(m.id), sort: view.sort
    })).join('') +
      (arr.length > page.length
        ? `<button class="morebtn" data-act="page" type="button">+ ${Math.min(60, arr.length - page.length)}장 더 보기 (${page.length} / ${arr.length})</button>`
        : '');
  }

  render();

  /* favorite toggle */
  function toggleFav(id) {
    fav[id] = !fav[id];
    ls.set('fav:' + id, fav[id] ? '1' : '0');
    render();
  }
  /* expand toggle — done in place so scroll position and textarea focus survive */
  function toggleOpen(id) {
    const art = Array.prototype.find.call(list.querySelectorAll('.mol'), a => a.dataset.id === id);
    if (!art) return;
    const det = art.querySelector('.c-detail');
    const btn = art.querySelector('.more');
    const isOpen = !det.hidden;
    det.hidden = isOpen;
    art.classList.toggle('open', !isOpen);
    if (btn) btn.setAttribute('aria-expanded', String(!isOpen));
    if (isOpen) open.delete(id); else open.add(id);
  }

  /* card list is drawn in pages so a 300+ molecule book still types smoothly */
  function resetLimit() { shownLimit = 60; }

  list.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.act === 'fav') toggleFav(id);
    else if (b.dataset.act === 'open') toggleOpen(id);
    else if (b.dataset.act === 'zoom') openZoom(id);
    else if (b.dataset.act === 'page') { shownLimit += 60; render(); }
  });

  /* memo: cache every keystroke, write after a pause */
  const saveTimers = {};
  list.addEventListener('input', e => {
    const t = e.target;
    if (!t.matches('textarea[data-memo]')) return;
    const id = t.dataset.memo;
    memo[id] = t.value;
    const hint = t.parentElement.querySelector('.saved');
    if (hint) hint.classList.remove('show');
    clearTimeout(saveTimers[id]);
    saveTimers[id] = setTimeout(() => {
      ls.set('memo:' + id, memo[id]);
      if (hint) { hint.textContent = '저장됨'; hint.classList.add('show'); }
    }, 400);
  });

  qEl.addEventListener('input', () => { view.q = qEl.value.trim().toLowerCase(); resetLimit(); render(); });

  /* sort: choosing a metric applies its natural direction; the arrow flips it */
  sortEl.addEventListener('change', () => {
    if (!SORT_DEF[sortEl.value]) return;
    view.sort = sortEl.value;
    view.dir = SORT_DEF[view.sort].dir === 1 ? 'asc' : 'desc';
    ls.set('view:sort', view.sort);
    ls.set('view:dir', view.dir);
    paintDir();
    resetLimit();
    render();
  });

  dirBtn.addEventListener('click', () => {
    view.dir = view.dir === 'asc' ? 'desc' : 'asc';
    ls.set('view:dir', view.dir);
    paintDir();
    resetLimit();
    render();
  });

  /* RGB band filter */
  bandsEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-band]');
    if (!b) return;
    const k = b.dataset.band;
    view.band = (k === 'all' || BAND_KEYS.includes(k)) ? k : 'all';
    ls.set('view:band', view.band);
    Array.prototype.forEach.call(bandsEl.querySelectorAll('button[data-band]'), el => {
      el.setAttribute('aria-pressed', String(el.dataset.band === view.band));
    });
    resetLimit();
    render();
  });

  document.querySelectorAll('.chip[data-f]').forEach(chip => {
    chip.setAttribute('aria-pressed', String(!!view[chip.dataset.f]));
    chip.addEventListener('click', () => {
      const k = chip.dataset.f;
      view[k] = !view[k];
      chip.setAttribute('aria-pressed', String(view[k]));
      ls.set('view:' + k, view[k] ? '1' : '0');
      resetLimit();
      render();
    });
  });

  /* theme: auto -> light -> dark */
  const themeBtn = document.getElementById('themeBtn');
  const ORDER = ['auto', 'light', 'dark'];
  const KO_THEME = { auto: '자동', light: '라이트', dark: '다크' };
  let theme = ls.get('theme') || 'auto';
  if (!ORDER.includes(theme)) theme = 'auto';
  function applyTheme() {
    if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.dataset.theme = theme;
    themeBtn.title = '테마: ' + KO_THEME[theme];
    themeBtn.setAttribute('aria-label', '테마: ' + KO_THEME[theme] + ' (누르면 변경)');
  }
  applyTheme();
  themeBtn.addEventListener('click', () => {
    theme = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
    ls.set('theme', theme);
    applyTheme();
  });

  /* DOI/제목 draft for the request link */
  const doiEl = document.getElementById('doi');
  doiEl.value = ls.get('request:draft') || '';
  let t = null;
  doiEl.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => ls.set('request:draft', doiEl.value.trim()), 400);
  });
}

if (typeof document !== 'undefined' && document.getElementById('list')) start();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { D, headline, pick, bestDevice, stats, fmt, cardHtml, bandOf, bandFromLambda, repLambda, bandCounts, sortList, sortVal, SORT_DEF, isTandem, hasTandem, tandemRows };
}
