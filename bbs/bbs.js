/* =========================
   Settings
   ========================= */
const DEFAULTS = {
  unitMethod: 'd2over162',
  density: 7850,
  hooks: { '90': 10, '135': 12, '180': 14 },
  ded:   { '45': 1, '90': 2,  '135': 3  }
};
let settings = structuredClone(DEFAULTS);
const _s = makeSettings('bbs_settings', DEFAULTS);
function applySettingsToForm(){
  $('#unitMethod').value = settings.unitMethod;
  $('#density').value    = settings.density;
  $('#hook90').value     = settings.hooks['90'];
  $('#hook135').value    = settings.hooks['135'];
  $('#hook180').value    = settings.hooks['180'];
  $('#ded45').value      = settings.ded['45'];
  $('#ded90').value      = settings.ded['90'];
  $('#ded135').value     = settings.ded['135'];
  updatePreviews();
}
function saveSettings(){ _s.save(); applySettingsToForm(); }
function resetSettings(){ settings = structuredClone(DEFAULTS); saveSettings(); }
function updatePreviews(){
  $('#unitWtPreview').textContent   = settings.unitMethod==='d2over162' ? 'd²/162' : 'π/4·(d/1000)²·ρ';
  $('#bendRulePreview').textContent = 'IS-style';
}

/* Unit weight per metre (kg/m) */
function unitWeightKgPerM(dia){
  if(settings.unitMethod === 'd2over162') return (dia*dia)/162.0;
  const d_m = dia/1000;
  return Math.PI/4 * d_m * d_m * settings.density;
}

/* =========================
   Bar weight synopsis (per-diameter)
   Every bar's weight (totalWtKg) is pooled by its diameter and rolled up into a
   single figure per Ø, plus an overall total. Wt/m is derived from the pooled
   figures (kg per metre of total length), so it reflects the actual schedule.
   The grand total is quoted in metric tonnes (MT) — how reinforcement steel is
   procured — while per-diameter weights stay in kg to match the schedule table.
   ========================= */
function computeDiaWeight(rowList){
  const byDia = new Map();
  (rowList||[]).forEach(r=>{
    const q = Number(r.qty)||0, tLen = Number(r.totalLenM)||0, tWt = Number(r.totalWtKg)||0;
    if(q<=0 || tWt<=0) return;
    if(!byDia.has(r.dia)) byDia.set(r.dia, { dia:r.dia, barCount:0, totalLenM:0, totalWtKg:0 });
    const g = byDia.get(r.dia);
    g.barCount += q; g.totalLenM += tLen; g.totalWtKg += tWt;
  });
  const groups = [...byDia.values()].sort((a,b)=>a.dia-b.dia);
  groups.forEach(g=>{ g.unitWt = g.totalLenM ? g.totalWtKg/g.totalLenM : 0; });
  const total = groups.reduce((a,g)=>({
    barCount:a.barCount+g.barCount, totalLenM:a.totalLenM+g.totalLenM,
    totalWtKg:a.totalWtKg+g.totalWtKg,
  }), { barCount:0, totalLenM:0, totalWtKg:0 });
  total.unitWt = total.totalLenM ? total.totalWtKg/total.totalLenM : 0;
  groups.forEach(g=>{ g.wtPct = total.totalWtKg ? (g.totalWtKg/total.totalWtKg)*100 : 0; });
  return { groups, total };
}

/* =========================
   Shape Calculations
   ========================= */
function bendDeduction(angle, dia){
  const a = parseInt(angle,10);
  if(a===45)  return settings.ded['45']*dia;
  if(a===90)  return settings.ded['90']*dia;
  if(a===135) return settings.ded['135']*dia;
  if(a===180) return settings.ded['90']*dia*2;
  if(a<45)  return settings.ded['45']*dia*(a/45);
  if(a<90)  return settings.ded['45']*dia + (settings.ded['90']-settings.ded['45'])*dia*((a-45)/45);
  if(a<135) return settings.ded['90']*dia + (settings.ded['135']-settings.ded['90'])*dia*((a-90)/45);
  return settings.ded['135']*dia + settings.ded['135']*dia*((a-135)/45);
}
function hookLength(angle, dia){
  return (settings.hooks[String(parseInt(angle,10))] ?? 0) * dia;
}

const CL = {
  straight: ({len}) => len,
  L: ({A,B,angle,dia}) => A + B - bendDeduction(angle,dia),
  U: ({A,B,C,dia}) => A + B + C - 2*bendDeduction(90,dia),
  stirrup: ({A,B,cover,angle,dia,type,diaCirc}) => {
    const hook = (settings.hooks[angle]||0) * dia;
    const a = A - 2*cover - dia;
    const b = B - 2*cover - dia;
    if(type==='2') return 2*(a+b) + 2*hook;
    if(type==='4') return 2*(a+b) + 2*b + 2*a/3 + 4*hook;
    if(type==='4-master') return 4*(a+b) + 2*b + 2*a/3 + 6*hook;
    if(type==='circle'){ const d=diaCirc-2*cover-dia; return Math.PI*d + 2*hook; }
    if(type==='diamond') return 4*(0.5*Math.sqrt(a*a+b*b)) + 2*hook;
    if(type==='2-diamond') return 2*(a+b) + 4*(0.5*Math.sqrt(a*a+b*b)) + 4*hook;
    return 0;
  },
  circle:  ({dia,diaBar}) => Math.PI*(dia+diaBar) + 24*diaBar,
  spiral:  ({dia,pitch,turns,diaBar}) => {
    const D = dia+diaBar;
    return Math.sqrt((Math.PI*D)**2 + pitch**2) * turns + 8*diaBar;
  },
  crank:   ({span,depth,angle,dia}) => {
    const rad = angle*Math.PI/180;
    const extra = depth * (1/Math.sin(rad) - 1/Math.tan(rad));
    return span + 2*extra - 2*bendDeduction(angle,dia);
  },
  chair:   ({height,top,base}) => 2*height + top + base,
  'hook-semi': ({len, ends, dia}) => len + (ends==='both'?2:1) * hookLength(180, dia),
  'hook-L':    ({len, ends, dia}) => len + (ends==='both'?2:1) * hookLength(90,  dia),
  custom:  ({items,dia}) => {
    let t=0;
    for(const it of items){
      const n = Number(it.num) || 1;
      if(it.type==='leg')  t += n * Number(it.len||0);
      if(it.type==='bend'){ t -= n * bendDeduction(it.angle,dia); }
      if(it.type==='hook') t += n * hookLength(it.angle,dia);
    }
    return t;
  }
};

/* Worked cutting-length formula (real values substituted) for the schedule's
   "CL Calculation" column. Each function mirrors the matching CL.* math exactly
   so the trailing "= …" always equals the rounded CL/Bar value. Uses Unicode
   math glyphs on screen/CSV; the PDF exporter sanitises π/√/− to ASCII. */
const MINUS = '−', TIMES = '×';
const fmtN = n => { const r = Math.round(n*10)/10; return String(r); };
const CLcalc = {
  straight: ({len}) => `${fmtN(len)}`,
  L: ({A,B,angle,dia}) => { const d=bendDeduction(angle,dia);
    return `${fmtN(A)} + ${fmtN(B)} ${MINUS} ${fmtN(d)} = ${fmt0(A+B-d)}`; },
  U: ({A,B,C,dia}) => { const d=bendDeduction(90,dia);
    return `${fmtN(A)} + ${fmtN(B)} + ${fmtN(C)} ${MINUS} 2${TIMES}${fmtN(d)} = ${fmt0(A+B+C-2*d)}`; },
  stirrup: ({A,B,cover,angle,dia,type,diaCirc}) => {
    const hook = (settings.hooks[angle]||0) * dia;
    const a = A - 2*cover - dia;
    const b = B - 2*cover - dia;
    if(type==='2')
      return `2(${fmtN(a)} + ${fmtN(b)}) + 2${TIMES}${fmtN(hook)} = ${fmt0(2*(a+b)+2*hook)}`;
    if(type==='4')
      return `2(${fmtN(a)}+${fmtN(b)}) + 2${TIMES}${fmtN(b)} + 2${TIMES}${fmtN(a)}/3 + 4${TIMES}${fmtN(hook)} = ${fmt0(2*(a+b)+2*b+2*a/3+4*hook)}`;
    if(type==='4-master')
      return `4(${fmtN(a)}+${fmtN(b)}) + 2${TIMES}${fmtN(b)} + 2${TIMES}${fmtN(a)}/3 + 6${TIMES}${fmtN(hook)} = ${fmt0(4*(a+b)+2*b+2*a/3+6*hook)}`;
    if(type==='circle'){ const d=diaCirc-2*cover-dia;
      return `3.1415${TIMES}${fmtN(d)} + 2${TIMES}${fmtN(hook)} = ${fmt0(Math.PI*d+2*hook)}`; }
    if(type==='diamond')
      return `4${TIMES}0.5${TIMES}√(${fmtN(a)}²+${fmtN(b)}²) + 2${TIMES}${fmtN(hook)} = ${fmt0(4*0.5*Math.sqrt(a*a+b*b)+2*hook)}`;
    if(type==='2-diamond')
      return `2(${fmtN(a)}+${fmtN(b)}) + 4${TIMES}0.5${TIMES}√(${fmtN(a)}²+${fmtN(b)}²) + 4${TIMES}${fmtN(hook)} = ${fmt0(2*(a+b)+4*0.5*Math.sqrt(a*a+b*b)+4*hook)}`;
    return '';
  },
  circle:  ({dia,diaBar}) => { const d=dia+diaBar;
    return `3.1415(${fmtN(dia)} + ${fmtN(diaBar)}) + 24${TIMES}${fmtN(diaBar)} = ${fmt0(Math.PI*d+24*diaBar)}`; },
  spiral:  ({dia,pitch,turns,diaBar}) => { const D=dia+diaBar;
    return `√((3.1415${TIMES}${fmtN(D)})² + ${fmtN(pitch)}²) ${TIMES} ${fmtN(turns)} + 8${TIMES}${fmtN(diaBar)} = ${fmt0(Math.sqrt((Math.PI*D)**2+pitch**2)*turns+8*diaBar)}`; },
  crank:   ({span,depth,angle,dia}) => {
    const rad=angle*Math.PI/180, extra=depth*(1/Math.sin(rad)-1/Math.tan(rad)), d=bendDeduction(angle,dia);
    return `${fmtN(span)} + 2${TIMES}${fmtN(extra)} ${MINUS} 2${TIMES}${fmtN(d)} = ${fmt0(span+extra*2-2*d)}`; },
  chair:   ({height,top,base}) =>
    `2${TIMES}${fmtN(height)} + ${fmtN(top)} + ${fmtN(base)} = ${fmt0(2*height+top+base)}`,
  'hook-semi': ({len,ends,dia}) => { const n=ends==='both'?2:1, h=hookLength(180,dia);
    return `${fmtN(len)} + ${n}${TIMES}${fmtN(h)} = ${fmt0(len+n*h)}`; },
  'hook-L':    ({len,ends,dia}) => { const n=ends==='both'?2:1, h=hookLength(90,dia);
    return `${fmtN(len)} + ${n}${TIMES}${fmtN(h)} = ${fmt0(len+n*h)}`; },
  custom:  ({items,dia}) => {
    let s='', v=0, first=true;
    for(const it of items){
      const n = Number(it.num) || 1;
      if(it.type==='leg'){ const L=Number(it.len||0); v+=n*L; s+=(first?'':' + ')+`${n} ${TIMES} ${fmtN(L)}`; first=false; }
      if(it.type==='bend'){ const d=bendDeduction(it.angle,dia); v-=n*d; s+=` ${MINUS} ${n} ${TIMES} ${fmtN(d)}`; }
      if(it.type==='hook'){ const h=hookLength(it.angle,dia); v+=n*h; s+=(first?'':' + ')+`${n} ${TIMES} ${fmtN(h)}`; first=false; }
    }
    return `${s.trim()} = ${fmt0(v)}`;
  }
};

/* Map a shape's saved raw inputs (row.inputs) to the argument object the CL /
   CLcalc calculators expect, injecting the bar diameter. Mirrors the form's
   field layout so submit and recalcRow share one mapping. */
function shapeArgs(shape, dims, dia){
  switch(shape){
    case 'straight':   return {len:Number(dims.len)};
    case 'L':          return {A:Number(dims.A),B:Number(dims.B),angle:Number(dims.angle),dia};
    case 'U':          return {A:Number(dims.A),B:Number(dims.B),C:Number(dims.C),dia};
    case 'stirrup':    return dims.type==='circle'
      ? {A:0,B:0,diaCirc:Number(dims.diaCirc),cover:Number(dims.cover),angle:Number(dims.angle),dia,type:dims.type}
      : {A:Number(dims.A),B:Number(dims.B),cover:Number(dims.cover),angle:Number(dims.angle),dia,type:dims.type};
    case 'circle':     return {dia:Number(dims.diaVal),diaBar:dia};
    case 'spiral':     return {dia:Number(dims.diaVal),pitch:Number(dims.pitch),turns:Number(dims.turns),diaBar:dia};
    case 'crank':      return {span:Number(dims.span),depth:Number(dims.depth),angle:Number(dims.angle),dia};
    case 'chair':      return {height:Number(dims.height),top:Number(dims.top),base:Number(dims.base),dia};
    case 'hook-semi':  return {len:Number(dims.len),ends:dims.ends,dia};
    case 'hook-L':     return {len:Number(dims.len),ends:dims.ends,dia};
    case 'custom':     return {items:(dims.items||[]).filter(x=>x.type!=='deleted'),dia};
    default:           return null;
  }
}

/* Human-readable label for the schedule's Shape column. */
function shapeLabelFor(shape, dims){
  const angle = Number(dims.angle)||0;
  switch(shape){
    case 'straight':  return 'Straight';
    case 'L':         return `L (${angle}°)`;
    case 'U':         return 'U';
    case 'stirrup':{
      const labels={2:'2-Legged',4:'4-Legged','4-master':'4-Legged Master Ring',circle:'Circular',diamond:'Diamond','2-diamond':'2-Legged Rect + Diamond'};
      return `Stirrup ${labels[dims.type]||dims.type}`;
    }
    case 'circle':    return `Circle ⌀${Number(dims.diaVal)}`;
    case 'spiral':    return `Spiral ⌀${Number(dims.diaVal)} (${Number(dims.turns)} turns)`;
    case 'crank':     return `Crank ${angle}°`;
    case 'chair':     return `Chair ${Number(dims.height)}h`;
    case 'hook-semi': return `Straight 180° hook (${dims.ends==='both'?'both ends':'one end'})`;
    case 'hook-L':    return `Straight 90° hook (${dims.ends==='both'?'both ends':'one end'})`;
    case 'custom':    return 'Other shape';
    default:          return '';
  }
}

/* Rebuild a stored row's cutting length, CL working and weights from its saved
   raw inputs using the CURRENT settings (bend deductions, hook lengths, unit-
   weight method/density) — mirrors the form-submit math but reads row.inputs
   instead of the DOM. Quantity and extra length are kept as stored (they aren't
   re-derived here). Returns true if the row's numbers were refreshed. */
function recalcRow(row){
  if(!row || !row.inputs || !CL[row.shape]) return false;
  const dia = row.dia, shape = row.shape, ip = row.inputs;
  const a = shapeArgs(shape, ip, dia);
  if(!a) return false;

  let cl;
  try { cl = CL[shape](a); } catch(_) { return false; }
  if(!isFinite(cl) || cl<=0) return false;

  const extraLenMm = Number(row.extraLen)||0; // stored in mm internally
  const qty = Number(row.qty)||0;
  const wtPerM = unitWeightKgPerM(dia);
  const totalLenM = (cl*qty + extraLenMm)/1000;

  row.clPerBarMm   = cl;
  try { row.clCalc = CLcalc[shape](a); } catch(_) {}
  if(shape==='custom' && (ip.calc||ip.name)) row.clCalc = ip.calc||ip.name;
  row.unitWtKgPerM = wtPerM;
  row.totalLenM    = totalLenM;
  row.totalWtKg    = wtPerM * totalLenM;
  return true;
}

/* =========================
   State & Table
   ========================= */
let rows = [], editIndex = -1, currentPage = 1;
let navPersistTimer = null, submitBtnTimer = null, lastEditedIndex = -1;
let searchTerm = '', pageSize = 25;

const persist = makePersist('bbs_rows');

const SUBMIT_RESET_MS = 5000, NAV_RESET_MS = 5000;
function flashSubmitButton(verb){
  const submitBtn=document.querySelector('.submit-btn');
  if(!submitBtn) return;
  submitBtn.textContent = verb === 'Added' ? '✅ Added!' : '✅ Updated!';
  submitBtn.classList.add('active');
  submitBtn.disabled = true;
  if (submitBtnTimer) { clearTimeout(submitBtnTimer); submitBtnTimer = null }
  submitBtnTimer = setTimeout(() => {
    submitBtnTimer = null
    submitBtn.textContent = '➕ Add to Schedule';
    submitBtn.classList.remove('active');
    submitBtn.disabled = false;
  }, SUBMIT_RESET_MS);
}
function scheduleNavReset(){
  if (navPersistTimer) { clearTimeout(navPersistTimer); navPersistTimer = null }
  navPersistTimer = setTimeout(() => {
    navPersistTimer = null
    lastEditedIndex = -1
    updateRecordNav()
  }, NAV_RESET_MS);
}
function recalcSums(filtered){
  const items = filtered || rows;
  let sumLen=0, sumWt=0;
  items.forEach(r=>{ sumLen+=r.totalLenM; sumWt+=r.totalWtKg; });
  $('#sumLen').textContent = fmt3(sumLen);
  $('#sumWt').textContent  = fmt3(sumWt);
  const total = rows.length;
  const shown = items.length;
  $('#countBadge').textContent = shown < total ? `${shown} / ${total} item${total!==1?'s':''}` : `${total} item${total!==1?'s':''}`;
  renderDiaWeight();
}

/* Bar weight synopsis — always computed over the full schedule (not the
   filtered/paged view), since a procured steel order covers every bar. */
function renderDiaWeight(){
  const body = $('#diaWeightBody'); if(!body) return;
  const { groups, total } = computeDiaWeight(rows);
  body.innerHTML = groups.length
    ? groups.map(g=>`
      <tr>
        <td class="mono right">${g.dia}</td>
        <td class="mono right">${g.barCount}</td>
        <td class="mono right">${fmt3(g.totalLenM)}</td>
        <td class="mono right">${fmt3(g.unitWt)}</td>
        <td class="mono right">${fmt3(g.totalWtKg)}</td>
        <td class="mono right">${g.wtPct.toFixed(1)}%</td>
      </tr>`).join('')
    : `<tr><td colspan="6" class="right" style="text-align:center;color:var(--muted)">No bars yet</td></tr>`;
  $('#dwBars').textContent  = total.barCount;
  $('#dwLen').textContent   = fmt3(total.totalLenM);
  $('#dwKg').textContent    = fmt3(total.totalWtKg);
  $('#dwMT').textContent    = fmt3(total.totalWtKg/1000);
  $('#dwPct').textContent   = '100%';
}
/* Thumbnail/preview source for a row's shape — vector (SVG) preferred, raster fallback. */
function shapeSrc(r){
  if(r && r.shapeVec && window.ShapeVector) {
    const isDark = document.documentElement.dataset.theme === 'dark';
    const cols = isDark ? { bar: '#dde3f0', dim: '#8a9ab8' } : undefined;
    return ShapeVector.toDataURL(r.shapeVec, cols);
  }
  return (r && r.shapeImg) || '';
}

function render(){
  const tbody = $('#tbody'); tbody.innerHTML='';

  let visibleRows, visibleIndices = [];
  if (searchTerm) {
    const t = searchTerm.toLowerCase();
    rows.forEach((r, i) => {
      if ((r.member && r.member.toLowerCase().includes(t)) ||
          (r.mark && r.mark.toLowerCase().includes(t)) ||
          (r.shapeLabel && r.shapeLabel.toLowerCase().includes(t)) ||
          (r.remarks && r.remarks.toLowerCase().includes(t)) ||
          String(r.dia).includes(t) ||
          (r.grade && r.grade.toLowerCase().includes(t))) {
        visibleIndices.push(i);
      }
    });
    visibleRows = visibleIndices.map(i => rows[i]);
  } else {
    visibleRows = rows;
    visibleIndices = rows.map((_, i) => i);
  }

  const visibleCount = visibleRows.length;
  const maxPage = pageSize > 0 ? Math.max(1, Math.ceil(visibleCount / pageSize)) : 1;
  if (currentPage > maxPage) currentPage = maxPage;
  const offset = pageSize > 0 ? (currentPage - 1) * pageSize : 0;
  const pageRows = pageSize > 0 ? visibleRows.slice(offset, offset + pageSize) : visibleRows;

  pageRows.forEach((r,i)=>{
    const idx = visibleIndices[offset + i];
    const src = shapeSrc(r);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="mono">${idx+1}</td>
      <td>${r.member}</td>
      <td class="mono">${r.mark||''}</td>
      <td class="mono right">${r.dia}</td>
      <td>${r.shapeLabel}</td>
      <td style="text-align:center;padding:4px 6px">${src
        ? `<img src="${src}" alt="shape" class="sketch-thumb" data-enlarge="${idx}" title="Click to enlarge" style="max-width:120px;max-height:78px;width:100%;height:auto;object-fit:contain;display:block;margin:0 auto;border-radius:4px;background:#fff;padding:2px;cursor:zoom-in">`
        : '<span class="subtle">—</span>'}</td>
      <td class="mono" style="font-size:11px;line-height:1.4;min-width:140px">${r.clCalc||'<span class="subtle">—</span>'}</td>
      <td class="mono right">${fmt0(r.clPerBarMm)}</td>
      <td class="mono right">${r.qty}</td>
      <td class="mono right">${fmt3(Number(r.extraLen||0)/1000)}</td>
      <td class="mono right">${fmt3(r.totalLenM)}</td>
      <td class="mono right">${fmt3(r.unitWtKgPerM)}</td>
      <td class="mono right">${fmt3(r.totalWtKg)}</td>
      <td>${r.remarks||''}</td>
      <td class="right" style="position:relative">
        <button class="btn small ghost options-btn" data-idx="${idx}" title="Options">⋮</button>
        <div class="options-menu" data-idx="${idx}">
          <button class="options-item" data-edit="${idx}">✏️ Edit</button>
          <button class="options-item" data-dup="${idx}">📋 Duplicate</button>
          <button class="options-item" data-dup-range="${idx}">🔢 Dup M–N Serial</button>
          <button class="options-item" data-move-below="${idx}">📥 Move Below Serial</button>
          <button class="options-item danger" data-del="${idx}">🗑️ Delete</button>
        </div>
      </td>`;
    tr.dataset.index = idx;
    tr.setAttribute('draggable','true');
    tbody.appendChild(tr);
  });
  recalcSums(visibleRows);
  renderPagination(visibleCount)
  updateRecordNav()
  AppDB.set('bbs_page', currentPage);
}

/* =========================
   Sketch enlarge lightbox
   ========================= */
function openSketchLightbox(r){
  const dlg = $('#sketchDlg');
  $('#sketchDlgImg').src = shapeSrc(r);
  const label = [r.member, r.mark, r.shapeLabel].filter(Boolean).join(' · ');
  $('#sketchDlgTitle').textContent = label || 'Shape Sketch';
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open','');
}
$('#sketchDlgClose').addEventListener('click', ()=> $('#sketchDlg').close());
// Click on the backdrop (outside the content) closes the lightbox
$('#sketchDlg').addEventListener('click', e=>{ if(e.target.id==='sketchDlg') $('#sketchDlg').close(); });

function computeQty(mode,{qty,spacing,span,offsetStart,offsetEnd}){
  if(mode==='manual') return qty>0?qty:0;
  const eff = Math.max(0,(span||0)-(offsetStart||0)-(offsetEnd||0));
  if(eff<=0||!spacing||spacing<=0) return 0;
  return Math.floor(eff/spacing)+1;
}

/* =========================
   Form handlers
   ========================= */
function showShape(name){
  $$('.shape').forEach(el=>el.classList.add('hidden'));
  $(`.shape-${name}`).classList.remove('hidden');
}
function showQty(mode){
  $$('.qty-manual').forEach(el=>el.classList.toggle('hidden',mode!=='manual'));
  $$('.qty-spacing').forEach(el=>el.classList.toggle('hidden',mode!=='spacing'));
}
$('#shape').addEventListener('change', e=>showShape(e.target.value));
$('#qtyMode').addEventListener('change', e=>showQty(e.target.value));
$('#S_type').addEventListener('change', () => {
  const isCirc = $('#S_type').value === 'circle';
  document.querySelectorAll('.fg-stirrup-rect').forEach(el => el.classList.toggle('hidden', isCirc));
  document.querySelector('.fg-stirrup-circ').classList.toggle('hidden', !isCirc);
});

/* Custom builder */
let customItems = [];
function resetCustom(){ customItems=[]; $('#customList').innerHTML=''; }
function addLeg(len='', num=1){
  const idx = customItems.push({type:'leg',len,num})-1;
  const row = document.createElement('div');
  row.className='custom-item';
  row.innerHTML = `
    <span class="pill">Legs</span>
    <input type="number" min="1" step="1" value="${num}" placeholder="#" data-kind="leg-num" data-idx="${idx}" class="ci-num" />
    <span class="ci-unit">×</span>
    <input type="number" min="1" step="1" value="${len}" placeholder="Length" data-kind="leg" data-idx="${idx}" />
    <span class="ci-unit">mm</span>
    <button type="button" class="btn small ghost" data-remove="${idx}">✕</button>
  `;
  $('#customList').appendChild(row);
}
function addBend(angle=90, num=1){
  const idx = customItems.push({type:'bend',angle,num})-1;
  const row = document.createElement('div');
  row.className='custom-item';
  row.innerHTML = `
    <span class="pill">Bends</span>
    <input type="number" min="1" step="1" value="${num}" placeholder="#" data-kind="bend-num" data-idx="${idx}" class="ci-num" />
    <span class="ci-unit">×</span>
    <span class="ci-unit">Angle</span>
    <select data-kind="bend-angle" data-idx="${idx}">
      <option value="45" ${angle==45?'selected':''}>45°</option>
      <option value="90" ${angle==90?'selected':''}>90°</option>
      <option value="135" ${angle==135?'selected':''}>135°</option>
      <option value="180" ${angle==180?'selected':''}>180°</option>
    </select>
    <button type="button" class="btn small ghost" data-remove="${idx}">✕</button>
  `;
  $('#customList').appendChild(row);
}
function addHook(angle=180, num=1){
  const idx = customItems.push({type:'hook',angle,num})-1;
  const row = document.createElement('div');
  row.className='custom-item';
  row.innerHTML = `
    <span class="pill">Hooks</span>
    <input type="number" min="1" step="1" value="${num}" placeholder="#" data-kind="hook-num" data-idx="${idx}" class="ci-num" />
    <span class="ci-unit">×</span>
    <span class="ci-unit">Angle</span>
    <select data-kind="hook-angle" data-idx="${idx}">
      <option value="90" ${angle==90?'selected':''}>90°</option>
      <option value="135" ${angle==135?'selected':''}>135°</option>
      <option value="180" ${angle==180?'selected':''}>180°</option>
    </select>
    <button type="button" class="btn small ghost" data-remove="${idx}">✕</button>
  `;
  $('#customList').appendChild(row);
}
$('#addLeg').addEventListener('click',()=>{ addLeg(); updateCustomPreview(); });
$('#addBend').addEventListener('click',()=>{ addBend(); updateCustomPreview(); });
$('#addHook').addEventListener('click',()=>{ addHook(); updateCustomPreview(); });
$('#customList').addEventListener('change', e=>{
  const el = e.target, idx = Number(el.dataset.idx);
  if(el.dataset.kind==='leg')        customItems[idx].len   = el.value;
  if(el.dataset.kind==='leg-num')    customItems[idx].num   = Number(el.value) || 1;
  if(el.dataset.kind==='bend-angle') customItems[idx].angle = Number(el.value);
  if(el.dataset.kind==='bend-num')   customItems[idx].num   = Number(el.value) || 1;
  if(el.dataset.kind==='hook-angle') customItems[idx].angle = Number(el.value);
  if(el.dataset.kind==='hook-num')   customItems[idx].num   = Number(el.value) || 1;
  updateCustomPreview();
});
$('#customList').addEventListener('click', e=>{
  if(e.target.dataset.remove!==undefined){
    customItems[Number(e.target.dataset.remove)].type='deleted';
    e.target.closest('.custom-item').remove();
    updateCustomPreview();
  }
});
function updateCustomPreview(){
  const dia = Number($('#dia').value||0);
  const items = customItems.filter(x=>x.type!=='deleted');
  const cl = CL.custom({items,dia});
  $('#customPreview').textContent = isFinite(cl) ? fmt0(cl) : '0';
}

/* Reset button - resets the form only (does not clear loaded shape library or storage) */
function resetForm(){
  // Form has a button with id="reset", which shadows form.reset(); call the native method directly.
  HTMLFormElement.prototype.reset.call($('#barForm'));
  editIndex = -1;
  showShape($('#shape').value);
  showQty($('#qtyMode').value);
  resetCustom();
  updateCustomPreview();
  clearShapeUpload();
  updateRecordNav();
  feedback('','ok');
  const submitBtn = document.querySelector('.submit-btn');
  if (submitBtn) {
    submitBtn.className = 'btn primary submit-btn';
    submitBtn.textContent = '＋ Add to Schedule';
  }
  $('#member').focus();
}
$('#reset').addEventListener('click', resetForm);

/* =========================
   Form Submit
   ========================= */
$('#barForm').addEventListener('submit', e=>{
  e.preventDefault();
  const member  = $('#member').value.trim();
  const mark    = $('#mark').value.trim();
  const shape   = $('#shape').value;
  const dia     = Number($('#dia').value);
  const remarks = $('#remarks').value.trim();
  const grade   = $('#grade').value;
  const qtyMode = $('#qtyMode').value;

  // Read raw inputs (persisted for re-editing and Recalculate)…
  let inputs;
  if(shape==='straight')       inputs={len:Number($('#straightLen').value)};
  else if(shape==='L')         inputs={A:Number($('#L_A').value),B:Number($('#L_B').value),angle:Number($('#L_angle').value)};
  else if(shape==='U')         inputs={A:Number($('#U_A').value),B:Number($('#U_B').value),C:Number($('#U_C').value)};
  else if(shape==='stirrup'){
    const type=$('#S_type').value, cover=Number($('#S_cover').value), angle=Number($('#S_angle').value);
    inputs={type,cover,angle};
    if(type==='circle'){ inputs.diaCirc=Number($('#S_diaCirc').value); }
    else{ inputs.A=Number($('#S_A').value); inputs.B=Number($('#S_B').value); }
  }
  else if(shape==='circle')    inputs={diaVal:Number($('#C_dia').value)};
  else if(shape==='spiral')    inputs={diaVal:Number($('#SP_dia').value),pitch:Number($('#SP_pitch').value),turns:Number($('#SP_turns').value)};
  else if(shape==='crank')     inputs={span:Number($('#CR_span').value),depth:Number($('#CR_depth').value),angle:Number($('#CR_angle').value)};
  else if(shape==='chair')     inputs={height:Number($('#CH_height').value),top:Number($('#CH_top').value),base:Number($('#CH_base').value)};
  else if(shape==='hook-semi') inputs={len:Number($('#HS_len').value),ends:$('#HS_ends').value};
  else if(shape==='hook-L')    inputs={len:Number($('#HL_len').value),ends:$('#HL_ends').value};
  else if(shape==='custom')    inputs={items:customItems.filter(x=>x.type!=='deleted'),calc:$('#customCalc').value.trim()};

  // …then derive CL, CL working and the label via the shared helpers.
  const a = shapeArgs(shape, inputs, dia);
  const cl = CL[shape](a);
  let clCalc = CLcalc[shape](a);
  if(shape==='custom' && inputs.calc) clCalc = inputs.calc;
  const shapeLabel = shapeLabelFor(shape, inputs);

  if(!isFinite(cl)||cl<=0){ feedback('⚠ Check dimensions — CL must be > 0','err'); return; }

  // Extra / lap length is reported in its own column (metres in UI) and added once
  // per row to the total — it is NOT folded into the per-bar cutting length (CL/Bar stays pure).
  const extraLenM=Number($('#extraLen').value)||0;
  const extraLenMm=extraLenM*1000;

  const qty=computeQty(qtyMode,{qty:Number($('#qty').value),spacing:Number($('#spacing').value),span:Number($('#span').value),offsetStart:Number($('#offsetStart').value),offsetEnd:Number($('#offsetEnd').value)});
  if(qty<=0){ feedback('⚠ Quantity is zero — check spacing/span','err'); return; }

  const wtPerM=unitWeightKgPerM(dia), totalLenM=(cl*qty+extraLenMm)/1000, totalWtKg=wtPerM*totalLenM;

  const row = {
    member,mark,shape,shapeLabel,dia,
    clPerBarMm:cl,clCalc,qty,unitWtKgPerM:wtPerM,totalLenM,totalWtKg,
    remarks,grade,createdAt:Date.now(),
    shapeVec: currentShapeVec||null,
    shapeHist: currentShapeHist||null,
    shapeImg: currentShapeImg||null,
    inputs, extraLen: extraLenMm
  };

  let verb='Added';
  if(editIndex>=0 && editIndex<rows.length){ lastEditedIndex=editIndex; rows[editIndex]=row; verb='Updated'; editIndex=-1; }
  else { rows.push(row); }
  sortRowsByMemberGroup()
  if (verb === 'Updated') scheduleNavReset();
  flashSubmitButton(verb);
  persist(); render();
  feedback(`✔ ${verb} ${shapeLabel} · ${fmt0(cl)} mm · ${fmt3(totalWtKg)} kg`,'ok');
  HTMLFormElement.prototype.reset.call($('#barForm'));
  clearShapeUpload();
  showShape('straight'); showQty('manual'); resetCustom(); updateCustomPreview();
});

/* =========================
   Edit & Delete
   ========================= */
$('#bbsTable').addEventListener('click', e=>{
  const optsBtn = e.target.closest('.options-btn')
  if (optsBtn) {
    const idx = optsBtn.dataset.idx
    const menu = document.querySelector(`.options-menu[data-idx="${idx}"]`)
    if (menu) {
      document.querySelectorAll('.options-menu.open').forEach(m => { if (m !== menu) m.classList.remove('open') })
      menu.classList.toggle('open')
    }
    return
  }
  const del=e.target.dataset.del, edit=e.target.dataset.edit, enlarge=e.target.dataset.enlarge,
        dup=e.target.dataset.dup, dupRange=e.target.dataset.dupRange, moveBelow=e.target.dataset.moveBelow;
  if(enlarge!==undefined){ const r=rows[Number(enlarge)]; if(r&&(r.shapeVec||r.shapeImg)) openSketchLightbox(r); return; }
  if(dup!==undefined){
    closeOptionsMenus()
    const di=Number(dup)
    const copy=structuredClone(rows[di])
    copy.createdAt=Date.now()
    rows.splice(di+1,0,copy)
    persist(); render()
  }else if(dupRange!==undefined){
    closeOptionsMenus()
    const di=Number(dupRange)
    const r=rows[di]
    const label=r?`${r.member||'item'} ${r.mark||''}`:'this row'
    const m=prompt(`From serial #? (${label})`,'1'); if(m===null) return
    const n=prompt('To serial #?','5'); if(n===null) return
    const start=parseInt(m,10), end=parseInt(n,10)
    if(isNaN(start)||isNaN(end)||start<1||end<start){ alert('Invalid range'); return }
    const inserts=[]
    for(let s=start;s<=end;s++){
      const copy=structuredClone(r)
      copy.createdAt=Date.now()+s
      copy.mark=(copy.mark||'')+'-'+String(s).padStart(2,'0')
      inserts.push(copy)
    }
    rows.splice(di+1,0,...inserts)
    persist(); render()
  }else if(moveBelow!==undefined){
    closeOptionsMenus()
    const mi=Number(moveBelow)
    const r=rows[mi]
    const label=r?`${r.member||'item'} ${r.mark||''}`:'this row'
    const target=prompt(`Enter row serial to move "${label}" below (0 = top of schedule, 1-${rows.length} = row position):`,`${mi+1}`)
    if(target===null) return
    const ts=Number(target)
    if(isNaN(ts)||ts<0||ts>rows.length||!Number.isInteger(ts)){
      alert(`Invalid. Enter a number between 0 and ${rows.length}.`)
      return
    }
    if(ts===0){
      const [rm]=rows.splice(mi,1)
      rows.unshift(rm)
      clampPage()
      persist(); render()
      return
    }
    const ti=ts-1
    if(ti===mi){alert('Row is already at that position'); return}
    const [rm]=rows.splice(mi,1)
    const insertAt=mi<ti?ti:ti+1
    rows.splice(insertAt,0,rm)
    clampPage()
    persist(); render()
  }else if(del!==undefined){
    const r=rows[Number(del)];
    const label=r?`${r.member||'item'}${r.mark?' ('+r.mark+')':''}`:'this row';
    if(!confirm(`Delete ${label} from the schedule?`)) return;
    const di=Number(del);
    rows.splice(di,1);
    clampPage()
    if(editIndex===di) editIndex=-1;
    else if(editIndex>di) editIndex--;
    persist(); render();
  }
  else if(edit!==undefined){
    closeOptionsMenus()
    loadRow(Number(edit))
  }
});

/* =========================
   Record navigation (prev/next in add bar) — loadRow + navRecord are
   page-specific; updateRecordNav and the button wiring live in common.js.
   ========================= */
function loadRow(i) {
  const r = rows[i]
  if (!r) return
  editIndex = i
  if (pageSize > 0 && !searchTerm) currentPage = Math.floor(i / pageSize) + 1
  if (submitBtnTimer) { clearTimeout(submitBtnTimer); submitBtnTimer = null }
  const submitBtn = document.querySelector('.submit-btn')
  if (submitBtn) {
    submitBtn.textContent = '✏️ Update Schedule'
    submitBtn.classList.remove('active')
    submitBtn.disabled = false
  }
  const inp = r.inputs || {}
  $('#member').value = r.member
  $('#mark').value   = r.mark||''
  $('#shape').value  = r.shape
  showShape(r.shape)
  $('#dia').value    = r.dia
  $('#remarks').value= r.remarks||''
  $('#extraLen').value = fmt3(Number(r.extraLen||0)/1000)
  $('#grade').value  = r.grade||'Fe 415'
  $('#qtyMode').value = 'manual'
  showQty('manual')
  $('#qty').value    = r.qty

  if (r.shapeVec || r.shapeImg) {
    currentShapeVec = r.shapeVec || null
    currentShapeImg = r.shapeImg || null
    currentShapeHist = r.shapeHist || null
    $('#shapePreview').src = shapeSrc(r)
    $('#shapePreview').style.display = 'block'
    $('#shapeClearBtn').style.display = 'inline-flex'
  } else {
    clearShapeUpload()
  }

  if (r.shape === 'straight') { $('#straightLen').value = inp.len||'' }
  if (r.shape === 'L') { $('#L_A').value = inp.A||''; $('#L_B').value = inp.B||''; $('#L_angle').value = inp.angle||90 }
  if (r.shape === 'U') { $('#U_A').value = inp.A||''; $('#U_B').value = inp.B||''; $('#U_C').value = inp.C||'' }
  if (r.shape === 'stirrup') {
    $('#S_type').value = inp.type||'2'; $('#S_cover').value = inp.cover||25; $('#S_angle').value = inp.angle||135
    $('#S_type').dispatchEvent(new Event('change'))
    if (inp.type === 'circle') { $('#S_diaCirc').value = inp.diaCirc||'' }
    else { $('#S_A').value = inp.A||''; $('#S_B').value = inp.B||'' }
  }
  if (r.shape === 'circle')  { $('#C_dia').value = inp.diaVal||'' }
  if (r.shape === 'spiral')  { $('#SP_dia').value = inp.diaVal||''; $('#SP_pitch').value = inp.pitch||''; $('#SP_turns').value = inp.turns||'' }
  if (r.shape === 'crank')   { $('#CR_span').value = inp.span||''; $('#CR_depth').value = inp.depth||''; $('#CR_angle').value = inp.angle||45 }
  if (r.shape === 'chair')   { $('#CH_height').value = inp.height||''; $('#CH_top').value = inp.top||''; $('#CH_base').value = inp.base||'' }
  if (r.shape === 'hook-semi') { $('#HS_len').value = inp.len||''; $('#HS_ends').value = inp.ends||'both' }
  if (r.shape === 'hook-L')  { $('#HL_len').value = inp.len||''; $('#HL_ends').value = inp.ends||'both' }
  if (r.shape === 'custom') {
    resetCustom()
    $('#customCalc').value = inp.calc||inp.name||''
    for (const it of (inp.items||[])) {
      if (it.type === 'leg') addLeg(it.len, it.num);
      else if (it.type === 'bend') addBend(it.angle, it.num);
      else if (it.type === 'hook') addHook(it.angle, it.num);
    }
    updateCustomPreview()
  }
  updateRecordNav()
  $('#member').focus()
  $('#member').scrollIntoView({behavior:'smooth',block:'center'})
}

function navRecord(dir) {
  if (!rows.length) return
  if (navPersistTimer) { clearTimeout(navPersistTimer); navPersistTimer = null }
  const savedLastEdited = lastEditedIndex
  lastEditedIndex = -1
  const submitBtn = document.querySelector('.submit-btn')
  if (submitBtn) {
    submitBtn.textContent = '➕ Add to Schedule'
    submitBtn.classList.remove('active')
    submitBtn.disabled = false
  }
  let base = editIndex >= 0 ? editIndex : (savedLastEdited >= 0 ? savedLastEdited : rows.length - 1)
  let target = base + dir
  if (target < 0) target = 0
  if (target >= rows.length) target = rows.length - 1
  loadRow(target)
}


/* =========================
   Settings controls
   ========================= */
$('#saveSettings').addEventListener('click',()=>{
  settings.unitMethod=   $('#unitMethod').value;
  settings.density=      Number($('#density').value);
  settings.hooks['90']=  Number($('#hook90').value);
  settings.hooks['135']= Number($('#hook135').value);
  settings.hooks['180']= Number($('#hook180').value);
  settings.ded['45']=    Number($('#ded45').value);
  settings.ded['90']=    Number($('#ded90').value);
  settings.ded['135']=   Number($('#ded135').value);
  saveSettings(); alert('Settings saved.');
});
/* Reset/Clear-storage/Settings-toggle/Help wiring lives in common.js. */

/* =========================
   CSV Export  (includes project info header) — uses Papa Parse
   ========================= */
function toCSV(){
  const lines = [];
  // Project info block (free text)
  if (projectInfo.header) lines.push(projectInfo.header);
  lines.push('BAR BENDING SCHEDULE (BBS)');
  lines.push(`Name of Work,${projectInfo.project || '-'}`);
  lines.push(`Name of Agency,${projectInfo.agency || '-'}`);
  lines.push(`Reference,${projectInfo.ref || '-'}`);
  lines.push('');

  // Build tabular data as array of objects for Papa.unparse
  const totalLen = rows.reduce((a,b)=>a+b.totalLenM,0);
  const totalWt  = rows.reduce((a,b)=>a+b.totalWtKg,0);
  const data = rows.map((r,i) => ({
    '#': i + 1,
    Member: r.member,
    Mark: r.mark || '',
    Ø: r.dia,
    Shape: r.shapeLabel,
    'CL Calculation': r.clCalc || '',
    'CL / Bar (mm)': fmt0(r.clPerBarMm),
    Qty: r.qty,
    'Extra/Lap (m)': fmt3(Number(r.extraLen || 0) / 1000),
    'Total L (m)': fmt3(r.totalLenM),
    'Wt / m (kg)': fmt3(r.unitWtKgPerM),
    'Total Wt (kg)': fmt3(r.totalWtKg),
    Remarks: r.remarks || ''
  }));
  // Append totals row
  data.push({
    '#': 'Totals', Member: '', Mark: '', Ø: '',
    Shape: '', 'CL Calculation': '', 'CL / Bar (mm)': '',
    Qty: '', 'Extra/Lap (m)': '',
    'Total L (m)': fmt3(totalLen),
    'Wt / m (kg)': '',
    'Total Wt (kg)': fmt3(totalWt),
    Remarks: ''
  });

  lines.push(Papa.unparse(data, { newline: '\r\n' }));

  // ── Bar weight synopsis (per diameter, total in metric tonnes) ──
  const { groups: wg, total: wt } = computeDiaWeight(rows);
  if (wg.length) {
    lines.push('');
    lines.push('BAR WEIGHT SYNOPSIS (per diameter; total in metric tonnes)');
    const wData = wg.map(g => ({
      'Ø (mm)': g.dia,
      'No. of Bars': g.barCount,
      'Total L (m)': fmt3(g.totalLenM),
      'Wt/m (kg)': fmt3(g.unitWt),
      'Total Wt (kg)': fmt3(g.totalWtKg),
      '% of total': `${g.wtPct.toFixed(1)}%`,
    }));
    wData.push({
      'Ø (mm)': 'Total', 'No. of Bars': wt.barCount, 'Total L (m)': fmt3(wt.totalLenM),
      'Wt/m (kg)': '', 'Total Wt (kg)': fmt3(wt.totalWtKg), '% of total': '100%',
    });
    lines.push(Papa.unparse(wData, { newline: '\r\n' }));
    lines.push(`Total weight (metric tonnes),${fmt3(wt.totalWtKg/1000)} MT`);
  }

  return lines.join('\r\n');
}
/* --- Blob download + safe (≤50 char) export filenames --- */
function downloadBlob(blob, fileName){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ document.body.removeChild(a); URL.revokeObjectURL(a.href); },0);
}
function cappedDownloadName(base, ext){
  const name = base + ext;
  return name.length > 50 ? name.slice(0, 46) + ext : name;
}

$('#exportCSV').addEventListener('click',()=>{
  // BOM helps Excel recognise UTF-8
  const blob = new Blob(['\uFEFF' + toCSV()],{type:'text/csv;charset=utf-8;'});
  downloadBlob(blob, cappedDownloadName(`bbs_${(projectInfo.project||'schedule').replace(/[^a-z0-9]/gi,'_').toLowerCase()}`, '.csv'));
});

/* =========================
   CSV Import  (using Papa Parse)
   ========================= */
/* Pull "Name of work / agency / reference" values out of the header lines that
   precede the table rows in an exported CSV. */
function inferProjectInfo(raw){
  const info = {};
  const keyMap = { 'name of work':'project', 'name of agency':'agency', 'reference':'ref' };
  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^(name of work|name of agency|reference)\s*,/i);
    if (!m) continue;
    const val = line.split(',').slice(1).join(',').replace(/^"|"$/g, '').trim();
    if (val && val !== '-') info[keyMap[m[1].toLowerCase()]] = val;
  }
  return info;
}
$('#importCSV').addEventListener('click', () => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.csv,text/csv';
  inp.onchange = () => {
    const file = inp.files[0]; if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const result = Papa.parse(fr.result, { header: true, skipEmptyLines: true, dynamicTyping: true });
        if (result.errors.length) console.warn('CSV parse warnings:', result.errors);
        if (!result.data || !result.data.length) { alert('No data found in CSV.'); return; }

        const cols = result.meta.fields || [];
        const colIdx = {};
        cols.forEach((c, i) => colIdx[c.trim().toLowerCase()] = i);

        // Map CSV column headers (from export format) to row properties
        // extraLen is stored internally in mm; accept both metres (new) and mm (legacy) CSVs.
        const mapKey = {
          'member': 'member', 'mark': 'mark', 'ø': 'dia', 'φ': 'dia',
          'shape': 'shapeLabel', 'cl / bar (mm)': 'clPerBarMm',
          'cl calculation': 'clCalc', 'qty': 'qty',
          'extra/lap (m)': 'extraLenM', 'extra/lap (mm)': 'extraLenMm',
          'total l (m)': 'totalLenM',
          'wt / m (kg)': 'unitWtKgPerM', 'total wt (kg)': 'totalWtKg',
          'remarks': 'remarks', 'cl/bar (mm)': 'clPerBarMm',
          'extra (mm)': 'extraLenMm', 'extra (m)': 'extraLenM', 'wt/m (kg)': 'unitWtKgPerM'
        };
        const csvCols = cols.map(c => c.trim().toLowerCase().replace(/[−–—]/g, '-'));
        // Infer project info from text lines before the table header
        const inferred = inferProjectInfo(fr.result);
        if (inferred.project) projectInfo.project = inferred.project;
        if (inferred.agency)  projectInfo.agency  = inferred.agency;
        if (inferred.ref)     projectInfo.ref     = inferred.ref;
        applyInfoToForm();
        saveInfoToStorage();
        updatePrintMeta();

        const imported = [];
        for (const row of result.data) {
          // Skip totals row
          const first = Object.values(row)[0];
          if (first != null && String(first).trim().toLowerCase() === 'totals') continue;

          const r = {
            member: '',
            mark: '',
            dia: 8,
            shape: 'straight',
            shapeLabel: 'Straight',
            clPerBarMm: 0,
            clCalc: '',
            qty: 1,
            extraLen: 0,
            totalLenM: 0,
            unitWtKgPerM: 0,
            totalWtKg: 0,
            remarks: '',
            grade: 'Fe 500',
            createdAt: Date.now() + imported.length,
            shapeVec: null,
            shapeHist: null,
            shapeImg: null,
            inputs: {}
          };

          for (const [k, v] of Object.entries(row)) {
            const key = k.trim().toLowerCase().replace(/[−–—]/g, '-');
            const target = mapKey[key];
            if (!target) continue;
            if (target === 'dia') {
              r.dia = Number(v) || 8;
              r.shape = 'straight';
              r.inputs = { len: r.clPerBarMm || 0 };
            } else if (target === 'member') {
              r.member = String(v || '');
            } else if (target === 'mark') {
              r.mark = String(v || '');
            } else if (target === 'shapeLabel' && v) {
              r.shapeLabel = String(v);
              // Try to guess the shape key from the label
              const sl = String(v).toLowerCase();
              if (sl.includes('stirrup') || sl.includes('link')) r.shape = 'stirrup';
              else if (sl.includes('l (')) r.shape = 'L';
              else if (sl === 'u') r.shape = 'U';
              else if (sl.includes('circle')) r.shape = 'circle';
              else if (sl.includes('spiral')) r.shape = 'spiral';
              else if (sl.includes('crank')) r.shape = 'crank';
              else if (sl.includes('chair')) r.shape = 'chair';
              else if (sl.includes('180')) r.shape = 'hook-semi';
              else if (sl.includes('90')) r.shape = 'hook-L';
              else if (sl.includes('other') || sl.includes('custom')) r.shape = 'custom';
              else r.shape = 'straight';
            } else if (target === 'clPerBarMm') {
              r.clPerBarMm = Number(v) || 0;
            } else if (target === 'clCalc') {
              r.clCalc = String(v || '');
            } else if (target === 'qty') {
              r.qty = Number(v) || 0;
            } else if (target === 'extraLenM') {
              r.extraLen = (Number(v) || 0) * 1000;
            } else if (target === 'extraLenMm') {
              r.extraLen = Number(v) || 0;
            } else if (target === 'totalLenM') {
              r.totalLenM = Number(v) || 0;
            } else if (target === 'unitWtKgPerM') {
              r.unitWtKgPerM = Number(v) || 0;
            } else if (target === 'totalWtKg') {
              r.totalWtKg = Number(v) || 0;
            } else if (target === 'remarks') {
              r.remarks = String(v || '');
            }
          }

          // If totalLenM was not parsed but we have clPerBarMm and qty, compute it
          if (!r.totalLenM && r.clPerBarMm && r.qty) {
            r.totalLenM = (r.clPerBarMm * r.qty + (r.extraLen || 0)) / 1000;
          }
          // If totalWtKg was not parsed but we have totalLenM and unitWtKgPerM, compute it
          if (!r.totalWtKg && r.totalLenM && r.unitWtKgPerM) {
            r.totalWtKg = r.totalLenM * r.unitWtKgPerM;
          }

          if (r.member || r.clPerBarMm > 0) {
            imported.push(r);
          }
        }

        if (!imported.length) { alert('No valid bar rows found in CSV.'); return; }
        rows.push(...imported);
        sortRowsByMemberGroup();
        persist();
        render();
        alert(`✅ Imported ${imported.length} bar${imported.length > 1 ? 's' : ''} from CSV.`);
      } catch (err) {
        alert('Failed to parse CSV. See console for details.');
        console.error('CSV import failed:', err);
      }
    };
    fr.readAsText(file);
  };
  inp.click();
});

/* =========================
   Save / Load JSON  (includes project info)
   ========================= */
$('#saveJSON').addEventListener('click',()=>{
  const now = new Date();
  const ts  = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}-${String(now.getMinutes()).padStart(2,'0')}`;
  const blob = new Blob([buildExportJSON({version:2,rows,settings,projectInfo})],{type:'application/json'});
  downloadBlob(blob, `bbs_${ts}.json`);
});
$('#loadJSON').addEventListener('click',()=>{
  const inp = document.createElement('input'); inp.type='file'; inp.accept='.json,application/json';
  inp.onchange=()=>{
    const file=inp.files[0]; if(!file) return;
    const fr = new FileReader();
    fr.onload=()=>{
      try{
        const data=JSON.parse(fr.result);
        if(Array.isArray(data.rows))   {
          rows = data.rows; editIndex=-1;
          // Migrate old-format JSON (version < 2) where size was in canvas-px, not pt.
          if ((data.version || 1) < 2) {
            const _ptpx = 96 / 72;
            for (const r of rows) {
              if (!r.shapeHist) continue;
              for (const cmd of r.shapeHist) {
                if (cmd.size != null && (cmd.type === 'text' || cmd.type === 'dim-aligned' || cmd.type === 'dim-angular' || cmd.type === 'dim-leader')) {
                  cmd.size = Math.round(cmd.size / _ptpx);
                }
              }
            }
          }
          if (window.ShapeDrawer && ShapeDrawer.buildVectorModelFrom) {
            for (const r of rows) {
              if (r.shapeHist && !r.shapeVec) {
                try { const v = ShapeDrawer.buildVectorModelFrom(r.shapeHist); if (v) r.shapeVec = v; } catch {}
              }
            }
          }
        }
        if(data.settings)              { settings=data.settings; saveSettings(); }
        if(data.projectInfo)           { projectInfo=Object.assign({},INFO_DEFAULTS,data.projectInfo); applyInfoToForm(); saveInfoToStorage(); updatePrintMeta(); }
        persist(); render();
      }catch(err){ alert('Invalid JSON file.'); }
    };
    fr.readAsText(file);
  };
  inp.click();
});

/* =========================
   Print  (fills meta + date)
   ========================= */
$('#printBBS').addEventListener('click', async () => {
  updatePrintMeta();

  // Opt-in: draw the ribbed/3D rebar texture as vectors (larger PDF) instead
  // of the clean centreline. Off → clean vector (smallest files).
  const pdfTextured = !!($('#pdfTextured') && $('#pdfTextured').checked);

  const btn = $('#printBBS');
  btn.disabled = true;
  btn.innerHTML = '<span class="oi-ico">⏳</span><span class="oi-txt">Generating…</span>';

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('jsPDF not loaded');
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

    const pageW   = pdf.internal.pageSize.getWidth();
    const pageH   = pdf.internal.pageSize.getHeight();
    const margin  = 10;
    const usableW = pageW - margin * 2;

    // Standard PDF fonts use WinAnsi encoding — swap glyphs they can't encode
    // (e.g. ⌀ U+2300) for a supported equivalent so they don't drop out.
    const sani = s => String(s == null ? '' : s)
      .replace(/⌀/g, 'Ø').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/−/g, '-');

    const pad   = 1.6;     // cell padding (mm)
    const lineH = 3.6;     // text line height (mm)
    const fontSize     = 8;
    const sketchMaxH   = 35;   // max sketch height per row (mm)

    // ── Column layout — widths fit to actual content, then normalised to fill usableW ──
    // Add `pct:` (percent of the usable page width) to lock a column to a fixed
    // width; columns without `pct` keep auto-sizing and share whatever's left.
    // The pct values you set don't have to add up to 100 — leave headroom for
    // the auto-sized columns. e.g. { key:'rem', title:'Remarks', align:'left', pct:18 }
    const cols = [
      { key:'idx',    title:'#',             align:'right' },
      { key:'member', title:'Member',        align:'left' },
      { key:'mark',   title:'Mark',          align:'left' },
      { key:'dia',    title:'Ø',      		align:'center', pct:3 },
      { key:'sketch', title:'Sketch',        align:'center' },
      { key:'calc',   title:'CL Calculation',align:'left',  pct:16 },
      { key:'cl',     title:'CL/Bar (mm)',   align:'right', pct:12  },
      { key:'qty',    title:'Qty',           align:'right', pct:9  },
      { key:'extra',  title:'Extra/Lap (m)', align:'right', pct:11 },
      { key:'totL',   title:'Total L (m)',   align:'right', pct:12 },
      { key:'wtm',    title:'Wt/m (kg)',     align:'right', pct:12 },
      { key:'totW',   title:'Total Wt (kg)', align:'right', pct:12 },
      { key:'rem',    title:'Remarks',       align:'left', pct:13   },
    ];

    // Every string a column must hold (header + all cells + totals), per key
    const cellStrings = key => {
      if (key === 'sketch') return [];
      const out = [];
      rows.forEach((r,i) => {
        switch (key) {
          case 'idx':    out.push(String(i+1)); break;
          case 'member': out.push(sani(r.member||'')); break;
          case 'mark':   out.push(sani(r.mark||'')); break;
          case 'dia':    out.push(String(r.dia)); break;
          case 'shape':  out.push(sani(r.shapeLabel||'')); break;
          case 'calc':   out.push(sani(r.clCalc||'')); break;
          case 'cl':     out.push(fmt0(r.clPerBarMm)); break;
          case 'qty':    out.push(String(r.qty)); break;
          case 'extra':  out.push(fmt3(Number(r.extraLen||0)/1000)); break;
          case 'totL':   out.push(fmt3(r.totalLenM)); break;
          case 'wtm':    out.push(fmt3(r.unitWtKgPerM)); break;
          case 'totW':   out.push(fmt3(r.totalWtKg)); break;
          case 'rem':    out.push(sani(r.remarks||'')); break;
        }
      });
      return out;
    };
    const SKETCH_W  = 60;   // images: fixed natural width (mm)
    const MIN_W     = 7;    // floor so headers/numbers never collapse (mm)
    const FLEX_MIN  = 20;   // smallest a free-text column may shrink to (mm)
    // Free-text columns share leftover/overflow width proportionally to their
    // content, so Remarks no longer swallows all the slack and balloon. Numeric
    // and fixed-size columns stay pinned to their content.
    const FLEX = new Set(['member','mark','rem']);

    pdf.setFontSize(fontSize);
    // Header measured by its longest word so multi-word titles can wrap across
    // the 2-line header row instead of forcing a wide column.
    const longestWord = t => t.split(/\s+/).reduce((m,w)=>Math.max(m, pdf.getTextWidth(w)), 0);
    cols.forEach(c => {
      if (c.key === 'sketch') { c.nat = SKETCH_W; return; }
      pdf.setFont('helvetica','bold');
      let natural = longestWord(c.title);
      pdf.setFont('helvetica','normal');
      for (const s of cellStrings(c.key)) {
        const w = pdf.getTextWidth(s);
        if (w > natural) natural = w;
      }
      c.nat = Math.max(MIN_W, natural + 2*pad);
    });

    // Columns with an explicit `pct` lock to that share of usableW. The rest:
    // pin fixed columns to content, then share the remaining width among the
    // auto-sized flex columns proportionally to their content.
    cols.forEach(c => { if (c.pct != null) c.w = usableW * c.pct / 100; });
    const pinned     = cols.filter(c => c.pct == null && !FLEX.has(c.key));
    const flexCols   = cols.filter(c => c.pct == null &&  FLEX.has(c.key));
    const lockedSum  = cols.filter(c => c.pct != null).reduce((a,c)=>a+c.w,0);
    const fixedSum   = pinned.reduce((a,c)=>a+c.nat,0);
    const flexNatSum = flexCols.reduce((a,c)=>a+c.nat,0) || 1;
    const avail      = usableW - lockedSum - fixedSum;
    pinned.forEach(c => { c.w = c.nat; });
    flexCols.forEach(c => { c.w = Math.max(FLEX_MIN, avail * (c.nat/flexNatSum)); });

    // Normalise to fill usableW exactly (corrects FLEX_MIN clamping / rounding).
    const wsum = cols.reduce((a,c)=>a+c.w,0);
    let xacc = margin;
    cols.forEach(c => { c.w = c.w * usableW / wsum; c.x = xacc; xacc += c.w; });
    const col = k => cols.find(c => c.key === k);

    pdf.setLineWidth(0.15);
    pdf.setDrawColor(180, 180, 180);

    // Place (possibly multi-line) text honouring a column's alignment
    const putText = (c, val, yTop) => {
      const arr = Array.isArray(val) ? val : [val];
      const tx = c.align === 'right'  ? c.x + c.w - pad
               : c.align === 'center' ? c.x + c.w / 2
               :                         c.x + pad;
      arr.forEach((ln, k) =>
        pdf.text(ln, tx, yTop + pad + k * lineH, { align: c.align, baseline: 'top' }));
    };

    let y = margin;

    // ── Project info header (first page only) ──
    function drawProjectHeader() {
      if (projectInfo.header) {
        pdf.setFont('helvetica','bold'); pdf.setFontSize(11);
        pdf.splitTextToSize(sani(projectInfo.header), usableW).forEach(ln => {
          pdf.text(ln, pageW/2, y+4, { align:'center' }); y += 5.5;
        });
        y += 1;
      }
      pdf.setFont('helvetica','bold'); pdf.setFontSize(13);
      pdf.text('BAR BENDING SCHEDULE (BBS)', pageW/2, y+5, { align:'center' });
      y += 9;

      const meta = [
        ['Name of Work',   projectInfo.project || '-'],
        ['Name of Agency', projectInfo.agency  || '-'],
        ['Reference',      projectInfo.ref     || '-'],
      ];
      pdf.setFontSize(9);
      const labelW = 40;
      meta.forEach(([k,v]) => {
        const vLines = pdf.splitTextToSize(sani(v), usableW - labelW - 2*pad);
        const rh = Math.max(lineH, vLines.length * lineH) + 2*pad;
        pdf.rect(margin, y, labelW, rh);
        pdf.rect(margin + labelW, y, usableW - labelW, rh);
        pdf.setFont('helvetica','bold');
        pdf.text(sani(k), margin + pad, y + pad, { baseline:'top' });
        pdf.setFont('helvetica','normal');
        vLines.forEach((ln,i) =>
          pdf.text(ln, margin + labelW + pad, y + pad + i*lineH, { baseline:'top' }));
        y += rh;
      });
      y += 3;
    }

    // ── Table-header row (repeats on every page) — minimal ink, pure black on white ──
    function drawTableHead() {
      const hh = lineH * 2 + 2 * pad;
      // Thick top rule (table open)
      pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.5);
      pdf.line(margin, y, margin + usableW, y);
      // Header text bold, dark
      // Header text — bold, dark
      pdf.setFont('helvetica','bold'); pdf.setFontSize(fontSize);
      pdf.setTextColor(0, 0, 0);
      cols.forEach(c => {
        const tl = pdf.splitTextToSize(c.title, c.w - 2*pad);
        const tx = c.align === 'right'  ? c.x + c.w - pad
                 : c.align === 'center' ? c.x + c.w / 2
                 :                         c.x + pad;
        const n = tl.length;
        const _ptMM = 0.352777778;
        if (n === 1) {
          pdf.text(tl[0], tx, y + hh/2 - fontSize*_ptMM*0.35, { align:c.align, baseline:'top' });
        } else {
          tl.forEach((ln,i) =>
            pdf.text(ln, tx, y + (hh - n*lineH)/2 + i*lineH, { align:c.align, baseline:'top' }));
        }
      });
      // Thick bottom rule (header / data separator)
      pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.3);
      pdf.line(margin, y + hh, margin + usableW, y + hh);
      y += hh;
    }

    drawProjectHeader();
    drawTableHead();
    pdf.setFont('helvetica','normal'); pdf.setFontSize(fontSize);

    // ── Data rows ──
    let sumLen = 0, sumWt = 0;
    rows.forEach((r,i) => {
      sumLen += r.totalLenM; sumWt += r.totalWtKg;

      const t = {
        idx:    String(i+1),
        member: pdf.splitTextToSize(sani(r.member||''),     col('member').w - 2*pad),
        mark:   pdf.splitTextToSize(sani(r.mark||''),       col('mark').w   - 2*pad),
        dia:    String(r.dia),
        calc:   pdf.splitTextToSize(sani(r.clCalc||''),      col('calc').w   - 2*pad),
        cl:     fmt0(r.clPerBarMm),
        qty:    String(r.qty),
        extra:  fmt3(Number(r.extraLen||0)/1000),
        totL:   fmt3(r.totalLenM),
        wtm:    fmt3(r.unitWtKgPerM),
        totW:   fmt3(r.totalWtKg),
        rem:    pdf.splitTextToSize(sani(r.remarks||''),    col('rem').w    - 2*pad),
      };

      // Sketch: fit inside the cell preserving aspect ratio.
      // Pick the vector model to draw — textured (opt-in, rebuilt from the
      // drawn geometry) or the stored clean vector. Both draw as native PDF
      // vectors (tiny + crisp); uploaded rasters fall back to an image.
      let model = null;
      if (pdfTextured && r.shapeHist && window.ShapeDrawer && ShapeDrawer.buildTexturedModel) {
        try { model = ShapeDrawer.buildTexturedModel(r.shapeHist); } catch {}
      }
      if (!model && r.shapeVec && r.shapeVec.vb) model = r.shapeVec;

      let sk = null;
      const fitBox = ar => {
        const boxW = col('sketch').w - 2*pad;
        let dw = boxW, dh = boxW / ar;
        if (dh > sketchMaxH) { dh = sketchMaxH; dw = sketchMaxH * ar; }
        return { w:dw, h:dh };
      };
      if (model && model.vb && model.vb[3] > 0) {
        sk = fitBox(model.vb[2] / model.vb[3]);
      } else if (r.shapeImg) {
        try {
          const p = pdf.getImageProperties(r.shapeImg);
          sk = fitBox(p.width / p.height);
        } catch { /* unreadable image → fall through to dash */ }
      }

      const maxLines = Math.max(t.member.length, t.calc.length, t.rem.length, 1);
      const rowH = Math.max(maxLines * lineH, sk ? sk.h : 0) + 2 * pad;

      if (y + rowH > pageH - margin) {
        pdf.addPage(); y = margin;
        drawTableHead();
        pdf.setFont('helvetica','normal'); pdf.setFontSize(fontSize);
      }

      // Thin horizontal row bottom rule
      pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.06);
      pdf.line(margin, y + rowH, margin + usableW, y + rowH);
      pdf.setTextColor(0, 0, 0);

      putText(col('idx'),    t.idx,    y);
      putText(col('member'), t.member, y);
      putText(col('mark'),   t.mark,   y);
      putText(col('dia'),    t.dia,    y);
      if (sk) {
        const sx = col('sketch').x + (col('sketch').w - sk.w) / 2;
        const sy = y + (rowH - sk.h) / 2;
        if (model && window.ShapeVector) {
          try { ShapeVector.toPdf(pdf, model, sx, sy, sk.w, sk.h); } catch {}
          // restore table stroke + text state the vector draw clobbered
          pdf.setLineWidth(0.06); pdf.setDrawColor(0, 0, 0); pdf.setTextColor(0,0,0);
          if (pdf.setLineCap) pdf.setLineCap('butt');
          pdf.setFont('helvetica','normal'); pdf.setFontSize(fontSize);
        } else {
          try { pdf.addImage(r.shapeImg, 'PNG', sx, sy, sk.w, sk.h); } catch {}
        }
      } else {
        putText(col('sketch'), '—', y);
      }
      putText(col('calc'), t.calc, y);
      putText(col('cl'),    t.cl,    y);
      putText(col('qty'),   t.qty,   y);
      putText(col('extra'), t.extra, y);
      putText(col('totL'),  t.totL,  y);
      putText(col('wtm'),  t.wtm,  y);
      putText(col('totW'), t.totW, y);
      putText(col('rem'),  t.rem,  y);

      y += rowH;
    });

    // ── Totals row ──
    const totH = lineH + 2 * pad;
    if (y + totH > pageH - margin) { pdf.addPage(); y = margin; drawTableHead(); }
    pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.3);
    pdf.line(margin, y, margin + usableW, y);
    pdf.setFont('helvetica','bold'); pdf.setFontSize(fontSize);
    pdf.setTextColor(0, 0, 0);
    const labelW = cols.slice(0,9).reduce((a,c)=>a+c.w,0);
    pdf.text('Totals:', margin + labelW - pad, y + pad, { align:'right', baseline:'top' });
    pdf.text(fmt3(sumLen), col('totL').x + col('totL').w - pad, y + pad, { align:'right', baseline:'top' });
    pdf.text(fmt3(sumWt),  col('totW').x + col('totW').w - pad, y + pad, { align:'right', baseline:'top' });
    pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.4);
    pdf.line(margin, y + totH, margin + usableW, y + totH);
    y += totH;

    // ── Bar weight synopsis (per diameter, total in metric tonnes) ──
    const { groups: wGroups, total: wTot } = computeDiaWeight(rows);
    if (wGroups.length) {
      const wRowH = lineH + 2 * pad;
      y += 10;
      if (y + wRowH * 3 > pageH - margin) { pdf.addPage(); y = margin; }

      pdf.setFont('helvetica','bold'); pdf.setFontSize(fontSize + 1); pdf.setTextColor(0,0,0);
      pdf.text('Bar Weight Synopsis  (per diameter, total in metric tonnes)',
               margin, y, { baseline:'top' });
      y += lineH + 4;

      const wc = [
        { t:'Ø (mm)', w:26 }, { t:'Bars', w:26 }, { t:'Total L (m)', w:36 },
        { t:'Wt/m (kg)', w:36 }, { t:'Total Wt (kg)', w:40 }, { t:'%', w:22 },
      ];
      let wx = margin; wc.forEach(c => { c.x = wx; wx += c.w; });
      const wTableW = wx - margin;
      const wCell = (c, txt, ry, bold) => {
        pdf.setFont('helvetica', bold ? 'bold' : 'normal');
        pdf.text(sani(String(txt)), c.x + c.w - pad, ry + pad, { align:'right', baseline:'top' });
      };

      pdf.setFontSize(fontSize);
      pdf.setDrawColor(0,0,0); pdf.setLineWidth(0.3);
      pdf.line(margin, y, margin + wTableW, y);
      wc.forEach(c => wCell(c, c.t, y, true));
      y += wRowH;
      pdf.line(margin, y, margin + wTableW, y);

      wGroups.forEach(g => {
        if (y + wRowH > pageH - margin) { pdf.addPage(); y = margin; }
        const vals = [g.dia, g.barCount, fmt3(g.totalLenM), fmt3(g.unitWt), fmt3(g.totalWtKg), `${g.wtPct.toFixed(1)}%`];
        wc.forEach((c,i) => wCell(c, vals[i], y, false));
        pdf.setLineWidth(0.06); pdf.line(margin, y + wRowH, margin + wTableW, y + wRowH);
        y += wRowH;
      });

      const tv = ['Total', wTot.barCount, fmt3(wTot.totalLenM), '', fmt3(wTot.totalWtKg), '100%'];
      pdf.setLineWidth(0.3); pdf.line(margin, y, margin + wTableW, y);
      wc.forEach((c,i) => wCell(c, tv[i], y, true));
      y += wRowH;
      pdf.setLineWidth(0.4); pdf.line(margin, y, margin + wTableW, y);

      // ── Total weight bar (metric tonnes) — the procurement figure ──
      y += lineH;
      if (y + wRowH > pageH - margin) { pdf.addPage(); y = margin; }
      const totTxt = `Total weight: ${fmt3(wTot.totalWtKg/1000)} MT (metric tonnes)`;
      pdf.setFillColor(192, 82, 42);
      pdf.rect(margin, y, wTableW, wRowH, 'F');
      pdf.setFont('helvetica','bold'); pdf.setFontSize(fontSize + 1);
      pdf.setTextColor(255, 255, 255);
      pdf.text(totTxt, margin + pad, y + pad, { baseline:'top' });
      pdf.setTextColor(0, 0, 0);
      y += wRowH;
    }

    // ── Page-number footers ──
    const pageCount = pdf.internal.getNumberOfPages();
    pdf.setFont('helvetica','normal'); pdf.setFontSize(8); pdf.setTextColor(0,0,0);
    for (let p = 1; p <= pageCount; p++) {
      pdf.setPage(p);
      pdf.text(`Page ${p} of ${pageCount}`, pageW - margin, pageH - 4, { align:'right' });
    }

    const proj = (projectInfo.project || 'BBS').replace(/[^a-zA-Z0-9_-]/g,'_');
    // Cap the export name at 50 chars while preserving the .pdf extension
    pdf.save(cappedDownloadName(`${proj}_BBS`, '.pdf'));
  } catch (err) {
    console.error('PDF export failed:', err);
    alert('PDF export failed. See console for details.');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span class="oi-ico">📄</span><span class="oi-txt">PDF Document</span><span class="oi-ext">.pdf</span>';
    closeToolbarMenus();
  }
});

/* =========================
   Clear all
   ========================= */
$('#clearAll').addEventListener('click',()=>{
  if(confirm('Clear the entire schedule?')){ rows=[]; editIndex=-1; persist(); render(); }
});

/* =========================
   Force recalculation
   Recompute every row's cutting length & weights from saved inputs against the
   current settings (useful after changing bend/hook/unit-weight settings).
   ========================= */
$('#recalcAll').addEventListener('click',()=>{
  if(!rows.length){ feedback('Nothing to recalculate','err'); return; }
  let n=0, skipped=0;
  rows.forEach(r=>{ if(recalcRow(r)) n++; else skipped++; });
  persist(); render();
  const tail = skipped ? ` · ${skipped} skipped` : '';
  if(n) feedback(`✔ Recalculated ${n} row${n===1?'':'s'}${tail}`, 'ok');
  else  feedback(`Could not recalculate — ${skipped} row${skipped===1?'':'s'} missing saved inputs`, 'err');
});

/* Drag & Drop row reorder is wired by initDragReorder() in common.js. */

/* =========================
   Shape Image Upload
   ========================= */
let currentShapeImg=null;   // raster (uploaded, downscaled)
let currentShapeVec=null;   // vector model (drawn shapes) — preferred
let currentShapeHist=null;  // raw drawer geometry — for textured-vector export
function clearShapeUpload(){
  currentShapeImg=null;
  currentShapeVec=null;
  currentShapeHist=null;
  $('#shapeFile').value='';
  $('#shapePreview').style.display='none';
  $('#shapePreview').src='';
  $('#shapeClearBtn').style.display='none';
}
$('#shapeUploadBtn').addEventListener('click',()=>$('#shapeFile').click());
$('#shapeFile').addEventListener('change',()=>{
  const file=$('#shapeFile').files[0]; if(!file) return;
  if(!['image/jpeg','image/png','image/svg+xml'].includes(file.type)){
    alert('Only JPG, PNG, and SVG files are supported.');
    $('#shapeFile').value=''; return;
  }
  const reader=new FileReader();
  reader.onload=async ev=>{
    // Uploads can't be vectorized — downscale/compress raster to keep files small.
    const raw = ev.target.result;
    currentShapeImg = window.ShapeVector ? await ShapeVector.downscale(raw) : raw;
    currentShapeVec = null;
    $('#shapePreview').src=currentShapeImg;
    $('#shapePreview').style.display='block';
    $('#shapeClearBtn').style.display='inline-flex';
  };
  reader.readAsDataURL(file);
});
$('#shapeClearBtn').addEventListener('click',clearShapeUpload);

/* =========================
   Init
   ========================= */
async function initPage() {
  [rows, settings, currentPage] = await Promise.all([
    AppDB.get('bbs_rows').then(v => v ?? []),
    _s.load(),
    AppDB.get('bbs_page').then(v => Number(v) || 1),
  ]);
  projectInfo = await loadInfo();

  // One-time migration: shapeHist text/dim `size` was stored in canvas-px;
  // now stored in typographic-pt so JSON editing is intuitive (matches slider).
  await migrateShapeHistSizePt();

  applyInfoToForm();
  updatePrintMeta();
  applySettingsToForm();
  showShape($('#shape').value);
  showQty($('#qtyMode').value);
  resetCustom();
  updateCustomPreview();
  initCommonChrome({
    formSelector: '#barForm',
    pageSizes: [10, 25, 50, 0],
    theme: { light: { icon: '🔩', label: 'Rust' }, dark: { icon: '⚙️', label: 'Steel' } },
  });
  render();
}

async function migrateShapeHistSizePt() {
  const done = await AppDB.get('bbs_shapehist_pt_migrated');
  if (done) return;
  const PT_TO_PX = 96 / 72;
  let changed = false;
  for (const r of rows) {
    if (!r.shapeHist) continue;
    for (const cmd of r.shapeHist) {
      if (cmd.size != null && (cmd.type === 'text' || cmd.type === 'dim-aligned' || cmd.type === 'dim-angular' || cmd.type === 'dim-leader')) {
        cmd.size = Math.round(cmd.size / PT_TO_PX);
        changed = true;
      }
    }
  }
  if (changed) await AppDB.set('bbs_rows', rows);
  await AppDB.set('bbs_shapehist_pt_migrated', true);
}
initPage();

/* =========================
   Shape Drawer Integration
   ========================= */
document.getElementById('shapeDrawBtn').addEventListener('click', () => {
  window.ShapeDrawer.open(result => {
    if (!result) return;
    // Vector model preferred; baked diagrams fall back to a raster image.
    currentShapeVec = result.vec || null;
    currentShapeImg = result.img || null;
    currentShapeHist = result.hist || null;   // enables textured-vector export
    const src = currentShapeVec ? ShapeVector.toDataURL(currentShapeVec) : currentShapeImg;
    if (!src) return;
    const preview = document.getElementById('shapePreview');
    preview.src = src;
    preview.style.display = 'block';
    document.getElementById('shapeClearBtn').style.display = 'inline-flex';
  }, { history: currentShapeHist });   // reload the saved drawing for editing
});

/* =========================
   Google Drive Sync
   ========================= */
if ($('#driveBackup')) $('#driveBackup').addEventListener('click', async () => {
  try {
    closeToolbarMenus();
    const projName = projectInfo.project.trim();
    if (!projName) {
      feedback('✖ Set the Name of Work in Project Info before backing up to Drive', 'err');
      return;
    }
    const projectId = ensureDriveProjectId();
    const data = { tool: 'bbs', version: 2, rows, settings, projectInfo };
    const result = await GoogleDrive.save('bbs', data, projName, projectId);
    if (result.projectId !== projectId) { projectInfo.driveProjectId = result.projectId; saveInfoToStorage(); }
    feedback(`✔ Backed up to Drive: ${result.fileName}`, 'ok');
  } catch (e) {
    if (e.message !== 'canceled') feedback(`✖ Drive backup failed: ${e.message}`, 'err');
  }
});
if ($('#driveRestore')) $('#driveRestore').addEventListener('click', async () => {
  try {
    closeToolbarMenus();
    const projects = await GoogleDrive.listProjects();
    const folderId = await GoogleDrive.pickProject(projects);
    const files = await GoogleDrive.listBackups(folderId);
    const fileId = await GoogleDrive.pickFile(files);
    const data = await GoogleDrive.load(fileId);
    if (data.tool && data.tool !== 'bbs') {
      feedback(`✖ This backup is from ${data.tool}, not BBS`, 'err');
      return;
    }
    if (data.rows) { rows = data.rows; editIndex = -1; }
    if (data.settings) { settings = data.settings; saveSettings(); }
    if (data.projectInfo) { projectInfo = Object.assign({}, INFO_DEFAULTS, data.projectInfo); applyInfoToForm(); saveInfoToStorage(); updatePrintMeta(); }
    clampPage();
    persist(); render();
    const n = data.rows ? data.rows.length : 0;
    feedback(`✔ Restored ${n} bar${n === 1 ? '' : 's'} from Drive`, 'ok');
  } catch (e) {
    if (e.message !== 'canceled') feedback(`✖ Drive restore failed: ${e.message}`, 'err');
  }
});

/* Keyboard shortcuts (Alt+I/S/H, Esc, Enter) and the feedback toast are wired
   in common.js via initShortcuts()/feedback() (called from initCommonChrome). */
