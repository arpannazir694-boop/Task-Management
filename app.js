const API_URL = 'https://script.google.com/macros/s/AKfycbyOjHQVzjbqY0V8GVxbnZhn2eupH6X4XuTFwHTwGa10wgX3P5Pnv3gQj9c8gHcNMPlL/exec';
const employees = ['Arup Kr. Kirtania', 'Jyoti Chhetri', 'Susanta Kar'];

// Personalised topbar greetings — time-of-day aware, refreshed automatically as the clock moves on.
const GREETINGS = {
  morning:   ['Good morning, {n}', 'Early bird, {n}', 'Rise & shine, {n}', 'Fresh start, {n}', "{n}, day begins"],
  afternoon: ['Good afternoon, {n}', 'Back at it, {n}', 'Steady as ever, {n}', 'Focus mode, {n}', "{n}, let's build"],
  evening:   ['Good evening, {n}', 'Welcome back, {n}', 'Here we go, {n}', 'On the clock, {n}', "{n}, all set?"],
  night:     ['Working late, {n}', 'Quiet hustle, {n}', 'Burning the midnight oil, {n}', 'Night owl, {n}', "{n}, still going?"]
};
function getTimeBucket(){
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}
function pickGreeting(name){
  const first = (name || '').split(' ')[0] || name;
  const bucket = getTimeBucket();
  const list = GREETINGS[bucket];
  const tpl = list[Math.floor(Math.random() * list.length)];
  const i = tpl.indexOf('{n}');
  return { pre: tpl.slice(0, i), name: first, post: tpl.slice(i + 3), bucket };
}
function refreshGreetingIfNeeded(){
  if (!state.role) return;
  const bucket = getTimeBucket();
  if (!state.greeting || state.greeting.bucket !== bucket) {
    state.greeting = pickGreeting(state.role);
    render();
  }
}
let state = { role: null, tasks: [], loading: false, pendingRole: null, loginError: '', loggingIn: false, perfEmployee: 'All', perfMonth: 'All', myTaskFilter: 'All', kpiSets: {}, tableSets: {}, monthlyExport: null, greeting: null };
let refreshTimer = null;
const $ = (s) => document.querySelector(s);
const esc = (v='') => String(v).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));

async function api(action, data = {}) {
  const response = await fetch(API_URL, { method: 'POST', redirect: 'follow', headers: {'Content-Type':'text/plain;charset=utf-8'}, body: JSON.stringify({action, ...data}) });
  const result = await response.json();
  if (!result.ok) throw new Error(result.error || 'Could not save your change.');
  return result;
}

function saveScrollPositions() {
  const scrollMap = new Map();
  document.querySelectorAll('.task-scroll, .table-wrap').forEach((el, idx) => {
    scrollMap.set(idx, { scrollTop: el.scrollTop, scrollLeft: el.scrollLeft });
  });
  return { windowY: window.scrollY, scrollMap };
}

function restoreScrollPositions(saved) {
  if (!saved) return;
  window.scrollTo(0, saved.windowY);
  document.querySelectorAll('.task-scroll, .table-wrap').forEach((el, idx) => {
    const pos = saved.scrollMap.get(idx);
    if (pos) {
      el.scrollTop = pos.scrollTop;
      el.scrollLeft = pos.scrollLeft;
    }
  });
}

// Loads/refreshes tasks.
async function loadTasks(){
  const saved = saveScrollPositions();
  state.loading = true; render();
  try { state.tasks = (await api('getTasks')).tasks || []; }
  catch(e) { toast('Could not load the Sheet. Check the deployment access.'); console.error(e); }
  finally { state.loading = false; render(); restoreScrollPositions(saved); }
}
let lastRenderedHash = '';

function parseAppDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  let str = String(v).trim();
  if (!str) return null;
  
  // If YYYY-MM-DDTHH:mm format without Z or timezone offset, parse as local time!
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str) && !str.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(str)) {
    const parts = str.split(/[-T:]/);
    return new Date(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5] || 0);
  }
  
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function date(v){ 
  const d = parseAppDate(v);
  return d ? d.toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:true}) : '—'; 
}

function isLate(t){ 
  if (!t || t.status === 'Completed' || !t.dueAt) return false;
  const due = parseAppDate(t.dueAt);
  if (!due) return false;
  return due.getTime() < Date.now(); 
}

function isLateCompletion(t){ 
  if (t.status !== 'Completed' || !t.dueAt || !t.completedAt) return false;
  const due = parseAppDate(t.dueAt);
  const done = parseAppDate(t.completedAt);
  if (!due || !done) return false;
  return done.getTime() > due.getTime();
}

function tasksStateHash(tasks) {
  return JSON.stringify((tasks || []).map(t => ({
    id: t.id,
    status: t.status,
    title: t.title,
    description: t.description,
    assignee: t.assignee,
    priority: t.priority,
    dueAt: t.dueAt,
    createdAt: t.createdAt,
    completedAt: t.completedAt,
    late: isLate(t)
  })));
}

async function silentRefresh(){
  if (!state.role || $('#modal')) return; // don't disturb an open modal
  const activeTag = document.activeElement ? document.activeElement.tagName : '';
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(activeTag)) return;
  refreshGreetingIfNeeded();

  try { 
    const newTasks = (await api('getTasks')).tasks || []; 
    const newHash = tasksStateHash(newTasks);
    
    // Compare against what was LAST RENDERED to the DOM!
    if (newHash === lastRenderedHash) {
      return; // Truly silent if DOM is already matching current time & data!
    }
    
    const saved = saveScrollPositions();
    state.tasks = newTasks; 
    render(); 
    restoreScrollPositions(saved);
  }
  catch(e){ console.error(e); }
}
function startAutoRefresh(){ stopAutoRefresh(); refreshTimer = setInterval(silentRefresh, 10000); }
function stopAutoRefresh(){ if (refreshTimer) clearInterval(refreshTimer); refreshTimer = null; }
// Deep performance score (0-100), NOT a plain done/total % — it weighs *when* work finished:
//   • completed on time / no due date  -> full credit (100)
//   • completed late                   -> half credit (50), penalised for missing the deadline
//   • still open, not yet overdue      -> half credit (50), neutral — outcome not decided yet
//   • still open, overdue              -> zero credit (0)
function perfScore(ts){
  if(!ts.length) return 0;
  const sum = ts.reduce((s,t)=>{
    if(t.status==='Completed') return s + (isLateCompletion(t) ? 50 : 100);
    return s + (isLate(t) ? 0 : 50);
  }, 0);
  return Math.round(sum/ts.length);
}
function duration(t){
  if (!t.completedAt || !t.createdAt) return '—';
  const start = new Date(t.createdAt);
  const end = new Date(t.completedAt);
  const diffMs = end - start;
  if (isNaN(diffMs) || diffMs <= 0) return '< 1m';
  
  const totalMins = Math.floor(diffMs / 60000);
  if (totalMins < 1) return '< 1m';
  if (totalMins < 60) return `${totalMins}m`;
  
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function tasksMasterTable(tasks, admin=false, isArchive=false){
  if (!tasks.length) {
    return `<div class="empty">${isArchive ? 'Completed tasks will appear here with their turnaround time.' : 'No tasks in this queue. The board is clear.'}</div>`;
  }
  
  const sortedTasks = tasks.slice().sort((a, b) => {
    const timeA = isArchive 
      ? (a.completedAt ? new Date(a.completedAt).getTime() : new Date(a.createdAt || 0).getTime())
      : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
    const timeB = isArchive 
      ? (b.completedAt ? new Date(b.completedAt).getTime() : new Date(b.createdAt || 0).getTime())
      : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
    return timeB - timeA;
  });

  return `<div class="table-wrap">
    <table class="tasks-table">
      <thead>
        <tr>
          <th>Task</th>
          ${admin ? '<th>Assignee</th>' : ''}
          <th>Given On</th>
          <th>Due Date</th>
          <th>Completed On</th>
          <th>Priority</th>
          <th>Status</th>
          ${!admin && !isArchive ? '<th>Action</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${sortedTasks.map(t => {
          const live = t.status === 'In progress' ? '<i class="pulse-dot pulse-amber"></i>' : '';
          const givenDate = date(t.createdAt);
          const dueDate = date(t.dueAt);
          const completedDate = t.completedAt ? date(t.completedAt) : '<span class="muted-text">—</span>';
          const late = isLate(t);
          
          let statusBadge = `<span class="badge status-${t.status.replaceAll(' ', '-')}">${live}${esc(t.status)}</span>`;
          let statusSub = '';
          if (t.status === 'Completed') {
            statusSub = `<span class="meta-tag done-tag">Done in ${duration(t)}</span>`;
          } else if (late) {
            statusSub = `<span class="meta-tag overdue-tag"><i class="pulse-dot pulse-red"></i>Overdue</span>`;
          }
          
          return `<tr>
            <td class="task-title-cell">
              <strong>${esc(t.title)}</strong>
              ${t.description ? `<p>${esc(t.description)}</p>` : ''}
            </td>
            ${admin ? `<td class="assignee-cell"><b>${esc(t.assignee)}</b></td>` : ''}
            <td class="time-cell">${givenDate}</td>
            <td class="time-cell${late ? ' overdue-text' : ''}">${dueDate}</td>
            <td class="time-cell">${completedDate}</td>
            <td><span class="priority-badge priority-${t.priority}">${esc(t.priority)}</span></td>
            <td>
              <div class="status-cell">
                ${statusBadge}
                ${statusSub}
              </div>
            </td>
            ${!admin && !isArchive ? `
              <td class="action-cell">
                ${t.status !== 'Completed' ? `
                  <select class="status-select" onchange="setStatus('${t.id}',this.value)">
                    <option value="">Move to…</option>
                    <option value="In progress" ${t.status === 'In progress' ? 'disabled' : ''}>In progress</option>
                    <option value="Completed">Completed</option>
                  </select>
                ` : '<span class="muted">—</span>'}
              </td>
            ` : ''}
          </tr>`;
        }).join('')}
      </tbody>
    </table>
  </div>`;
}

// ---------------- CHART HELPERS (plain SVG, no libraries) ----------------
// 3D donut: an extruded "tube" ring (dark rim drawn behind + offset, glossy gradient front,
// soft drop shadow underneath) so it reads as a solid object rather than a flat outline.
function donutSVG(parts, size=190){
  const total = parts.reduce((s,p)=>s+p.value,0);
  const r=48, cx=64, cy=58, c=2*Math.PI*r, depth=13, sw=22;
  const uid = Math.random().toString(36).slice(2,8);
  const shellGrad = `donutShell${uid}`;
  const shadow = `<ellipse cx="${cx}" cy="${cy+depth+sw/2+4}" rx="${r+sw/2+6}" ry="${(r+sw/2+6)*0.28}" fill="#000" opacity=".16"/>`;
  if (!total) {
    return `<svg viewBox="0 0 128 148" width="${size}" height="${size*148/128}">
      <defs><linearGradient id="${shellGrad}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" style="stop-color:color-mix(in srgb, var(--line) 60%, white)"/>
        <stop offset="100%" style="stop-color:color-mix(in srgb, var(--line) 55%, black)"/>
      </linearGradient></defs>
      ${shadow}
      <circle cx="${cx}" cy="${cy+depth}" r="${r}" fill="none" stroke="color-mix(in srgb, var(--line) 45%, black)" stroke-width="${sw}"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="url(#${shellGrad})" stroke-width="${sw}"/>
    </svg>`;
  }
  let offset = 0;
  const segments = parts.filter(p=>p.value>0);
  const defs = segments.map((p,i)=>`
    <linearGradient id="dg${uid}${i}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" style="stop-color:color-mix(in srgb, ${p.color} 55%, white)"/>
      <stop offset="45%" style="stop-color:${p.color}"/>
      <stop offset="100%" style="stop-color:color-mix(in srgb, ${p.color} 65%, black)"/>
    </linearGradient>`).join('');
  const darkArcs = segments.map((p,i)=>{
    const dash = (p.value/total)*c;
    const seg = `<circle cx="${cx}" cy="${cy+depth}" r="${r}" fill="none" stroke="color-mix(in srgb, ${p.color} 55%, black)" stroke-width="${sw}" stroke-dasharray="${dash} ${c-dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy+depth})"/>`;
    offset += dash;
    return seg;
  }).join('');
  offset = 0;
  const frontArcs = segments.map((p,i)=>{
    const dash = (p.value/total)*c;
    const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="url(#dg${uid}${i})" stroke-width="${sw}" stroke-dasharray="${dash} ${c-dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})"/>`;
    offset += dash;
    return seg;
  }).join('');
  const gloss = `<ellipse cx="${cx-r*0.32}" cy="${cy-r*0.55}" rx="${r*0.4}" ry="${r*0.16}" fill="#fff" opacity=".35" transform="rotate(-30 ${cx-r*0.32} ${cy-r*0.55})"/>`;
  return `<svg viewBox="0 0 128 148" width="${size}" height="${size*148/128}">
    <defs>${defs}</defs>
    ${shadow}
    ${darkArcs}
    ${frontArcs}
    ${gloss}
  </svg>`;
}
function legendRow(label,value,color){ return `<div class="legend-row"><span class="legend-dot" style="background:${color}"></span><span>${esc(label)}</span><b>${value}</b></div>`; }
// Richer legend row with a percentage progress bar — used where a chart panel has room to breathe.
function splitRow(label,value,total,color){
  const pct = total ? Math.round((value/total)*100) : 0;
  return `<div class="split-row">
    <div class="split-row-top"><span class="legend-dot" style="background:${color}"></span><span class="split-row-label">${esc(label)}</span><b class="split-row-pct">${pct}%</b><b class="split-row-value">${value}</b></div>
    <div class="split-row-bar"><div class="split-row-fill" style="width:${pct}%;background:${color}"></div></div>
  </div>`;
}
// Wraps a donutSVG() string with a centered number+label overlay (e.g. total tasks).
function donutCenter(svg, size, value, label){
  const top = size*58/128, left = size*64/128;
  return `<div class="donut-wrap" style="width:${size}px;height:${Math.round(size*148/128)}px">${svg}<div class="donut-center" style="top:${top}px;left:${left}px"><b class="kpi-count" data-count="${value}">0</b><span>${esc(label)}</span></div></div>`;
}
// A legend row with its own mini proportion bar — reads like a small stat, not just a color key.
function perfLegendRow(label, value, total, color){
  const pct = total ? Math.round(value/total*100) : 0;
  return `<div class="pl-row"><div class="pl-top"><span class="legend-dot" style="background:${color}"></span><span>${esc(label)}</span><b>${value}</b></div><div class="pl-track"><div class="pl-fill" style="width:${pct}%;background:${color}"></div></div></div>`;
}
function accentFor(name){ const i = employees.indexOf(name); return i===0?'var(--accent)':i===1?'var(--accent2)':'var(--accent3)'; }
function teamBarChart(){
  const rows = employees.map(name=>{
    const ts = state.tasks.filter(t=>t.assignee===name);
    const total = ts.length, done = ts.filter(t=>t.status==='Completed').length, late = ts.filter(isLate).length, delayed = ts.filter(isLateCompletion).length;
    const pct = perfScore(ts);
    const color = accentFor(name);
    const initial = name.trim()[0].toUpperCase();
    const key = `team_${slug(name)}`;
    state.kpiSets[key] = { label: name, tasks: ts, showAssignee: false };
    return `<div class="team-card" style="border-left-color:${color}" onclick="openKpiCard('${key}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0">
      <div class="team-card-top">
        <div class="team-avatar" style="background:${color}">${initial}</div>
        <div class="team-name">${esc(name)}</div>
        <b class="team-score" style="color:${color}">${pct}%</b>
      </div>
      <div class="hbar-track team-track"><div class="hbar-fill" style="width:${pct}%;background:${color}" title="${esc(name)}: performance score ${pct}% (${done}/${total} completed, ${delayed} of those late)"></div></div>
      <div class="team-stats">
        <span class="team-stat-pill good"><i class="team-stat-dot" style="background:var(--accent2)"></i>${done}/${total} completed</span>
        <span class="team-stat-pill${late>0?' warn':''}"><i class="team-stat-dot" style="background:${late>0?'var(--red)':'var(--line)'}"></i>${late} overdue</span>
        <span class="team-stat-pill${delayed>0?' amber':''}"><i class="team-stat-dot" style="background:${delayed>0?'var(--amber)':'var(--line)'}"></i>${delayed} delayed</span>
      </div>
    </div>`;
  }).join('');
  return `<div class="team-grid">${rows}</div>`;
}
// 3D grouped bars: each column is drawn as a little extruded block — a front face, a
// skewed top face (lighter) and a skewed right-side face (darker) — like an isometric bar chart.
// Hovering a bar lifts it, brightens it, and reveals its value via a floating label + native tooltip.
function monthlyChart(months, cols){
  if (!months.length) return '';
  const map = monthlyPerformance();
  let max = 1;
  months.forEach(mk => cols.forEach(n => { const d = map[mk] && map[mk][n]; if (d) max = Math.max(max, d.completed); }));
  const barW=22, gap=10, groupGap=30, chartH=150, top=14, depth=8;
  let x=18, bars='', labels='';
  months.forEach(mk=>{
    const groupStart = x;
    cols.forEach(n=>{
      const d = map[mk] && map[mk][n];
      const val = d ? d.completed : 0;
      const h = Math.max(Math.round((val/max)*chartH), 2);
      const color = accentFor(n);
      const yTop = top+chartH-h, yBase = top+chartH;
      const cxMid = x+(barW+depth)/2;
      let bar = `<g class="bar3d" tabindex="0">`;
      bar += `<title>${esc(n)} — ${monthLabel(mk)}: ${val} completed</title>`;
      // front face
      bar += `<rect x="${x}" y="${yTop}" width="${barW}" height="${h}" fill="color-mix(in srgb, ${color} 88%, black)" rx="2"/>`;
      // right side face (parallelogram)
      bar += `<polygon points="${x+barW},${yTop} ${x+barW+depth},${yTop-depth} ${x+barW+depth},${yBase-depth} ${x+barW},${yBase}" fill="color-mix(in srgb, ${color} 55%, black)"/>`;
      // top face (parallelogram, glossiest)
      bar += `<polygon points="${x},${yTop} ${x+depth},${yTop-depth} ${x+barW+depth},${yTop-depth} ${x+barW},${yTop}" fill="color-mix(in srgb, ${color} 55%, white)"/>`;
      // floating value label, hidden until hover
      bar += `<text class="bar-value-label" x="${cxMid}" y="${yTop-depth-8}" text-anchor="middle" font-size="12" font-weight="700" font-family="'DM Mono',monospace" fill="var(--ink)">${val}</text>`;
      bar += `</g>`;
      bars += bar;
      x += barW+depth+gap;
    });
    const groupEnd = x-gap-depth;
    labels += `<text x="${(groupStart+groupEnd)/2}" y="${top+chartH+22}" font-size="12" fill="var(--muted)" text-anchor="middle" font-family="'DM Mono',monospace">${monthLabel(mk).split(' ')[0]}</text>`;
    x += groupGap;
  });
  return `<div class="chart-wrap"><svg viewBox="0 0 ${x} ${top+chartH+40}" width="100%" height="240" preserveAspectRatio="xMinYMid meet">${bars}${labels}</svg></div>`;
}

// ---------------- LOGIN ----------------
function login(){
  $('#app').innerHTML = `<main class="login"><section class="login-card"><div class="login-copy"><div class="stamp">100%<span>Performance</span></div><div class="eyebrow">Calm execution · clear visibility</div><h1>Work, made <span class="hl">visible.</span></h1><p>A focused task desk for your small team. Assign with intent, execute with clarity, and see where time is slipping.</p><div class="login-tag"><i></i><span>Task Management</span><b>Tracker</b></div></div><div class="login-form">${state.pendingRole ? passwordForm() : roleGrid()}</div></section></main>`;
  setTimeout(() => $('#pw')?.focus(), 30);
}
function roleGrid(){
  return `<div class="eyebrow">Choose your workspace</div><h2>Welcome back</h2><p>Sign in to open the dashboard designed for you.</p><div class="role-grid"><button class="role-btn role-admin" onclick="selectRole('Admin')"><b>Administrator</b><span>FULL OVERVIEW →</span></button>${employees.map((n,i)=>`<button class="role-btn role-${i}" onclick="selectRole('${n}')"><b>${esc(n)}</b><span>MY TASKS →</span></button>`).join('')}</div>`;
}
function selectRole(role){ state.pendingRole = role; state.loginError = ''; login(); }
function backToRoles(){ state.pendingRole = null; state.loginError = ''; login(); }
function passwordForm(){
  const role = state.pendingRole;
  return `<div class="eyebrow">Enter password</div><h2>Hi, ${esc(role==='Admin'?'Administrator':role)}</h2><p>Enter your password to open this workspace.</p><form onsubmit="submitLogin(event)"><div class="field full"><label>Password</label><input id="pw" type="password" name="password" required autocomplete="current-password" class="${state.loginError?'err':''}"></div>${state.loginError?`<p class="login-error">${esc(state.loginError)}</p>`:''}<div class="form-actions"><button type="button" class="secondary" onclick="backToRoles()">Back</button><button class="primary" ${state.loggingIn?'disabled':''}>${state.loggingIn?'Checking…':'Sign in'}</button></div></form>`;
}
async function submitLogin(e){
  e.preventDefault();
  const pw = new FormData(e.target).get('password');
  const role = state.pendingRole;
  state.loggingIn = true; state.loginError = ''; login();
  try {
    const res = await api('login', { role, password: pw });
    state.loggingIn = false;
    if (res.valid) { enter(role); } else { state.loginError = 'Wrong password. Try again.'; login(); }
  } catch(err) { state.loggingIn = false; state.loginError = err.message; login(); }
}
function enter(role){ state.role = role; state.pendingRole = null; state.greeting = pickGreeting(role); loadTasks(); startAutoRefresh(); }
function logout(){ stopAutoRefresh(); state.role = null; state.tasks = []; state.pendingRole = null; render(); }

// ---------------- SHELL ----------------
function shell(content){
  const n = state.role;
  const g = state.greeting || { pre: 'Welcome, ', name: n, post: '' };
  return `<div class="shell"><div class="sync-bar${state.loading?' active':''}"></div><header class="topbar"><div class="brand"><span class="brand-pre">${esc(g.pre)}</span><span class="brand-accent">${esc(g.name)}</span><span class="brand-pre">${esc(g.post)}</span></div><div class="identity"><div class="avatar" style="background:${n==='Admin'?'var(--ink)':accentFor(n)}"><svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8.5" r="3.6" fill="currentColor"/><path d="M4.5 20c0-4.14 3.36-7 7.5-7s7.5 2.86 7.5 7" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></div><div><b>${esc(n)}</b><small>${n==='Admin'?'Administrator':'Employee workspace'}</small></div><button class="text-btn" onclick="logout()">Switch</button></div></header>${content}</div>`;
}

// ---------------- ADMIN ----------------
function admin(){
  const doneTasks=state.tasks.filter(t=>t.status==='Completed'), activeTasks=state.tasks.filter(t=>t.status==='In progress'), todoTasks=state.tasks.filter(t=>t.status==='To do'), lateTasks=state.tasks.filter(isLate), delayedTasks=state.tasks.filter(isLateCompletion);
  const total=state.tasks.length, done=doneTasks.length, active=activeTasks.length, todo=todoTasks.length, late=lateTasks.length, delayed=delayedTasks.length;
  state.kpiSets = { ...state.kpiSets,
    admin_total: { label:'Total assigned', tasks: state.tasks, showAssignee:true },
    admin_done: { label:'Completed', tasks: doneTasks, showAssignee:true },
    admin_active: { label:'In progress', tasks: activeTasks, showAssignee:true },
    admin_late: { label:'Need attention (overdue)', tasks: lateTasks, showAssignee:true },
    admin_delayed: { label:'Completed late', tasks: delayedTasks, showAssignee:true }
  };
  const open=state.tasks.filter(t=>t.status!=='Completed').sort((a,b)=>Number(isLate(b))-Number(isLate(a)));
  state.tableSets = { ...state.tableSets, admin_open: { label:'Open work', tasks: open, showAssignee:true } };
  const donut = donutSVG([{value:done,color:'var(--accent2)'},{value:active,color:'var(--accent3)'},{value:todo,color:'var(--line)'}], 220);
  return shell(`<section class="admin-actions"><h1 class="page-title">Dashboard</h1><button class="primary" onclick="openModal()">+ Assign a task</button></section>
  <section class="stats"><div class="stat stat-a stat-clickable" onclick="openKpiCard('admin_total')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>Total assigned</span><strong class="kpi-count" data-count="${total}">0</strong></div><div class="stat stat-b stat-clickable" onclick="openKpiCard('admin_done')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>Completed</span><strong class="kpi-count" data-count="${done}">0</strong></div><div class="stat stat-c stat-clickable" onclick="openKpiCard('admin_active')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>In progress</span><strong class="kpi-count" data-count="${active}">0</strong></div><div class="stat stat-d${late>0?' pulse-card':''} stat-clickable" onclick="openKpiCard('admin_late')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>${late>0?'<i class="pulse-dot pulse-red"></i>':''}Need attention</span><strong class="kpi-count" data-count="${late}">0</strong></div><div class="stat stat-e stat-clickable" onclick="openKpiCard('admin_delayed')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>Completed late</span><strong class="kpi-count" data-count="${delayed}">0</strong></div></section>
  <section class="grid charts-grid">
    <div class="panel chart-panel status-split-panel"><div class="panel-head"><h2>Status split</h2></div><div class="chart-row">${donutCenter(donut,220,total,'Total tasks')}<div class="legend legend-expanded">${splitRow('Completed',done,total,'var(--accent2)')}${splitRow('In progress',active,total,'var(--accent3)')}${splitRow('To do',todo,total,'var(--line)')}</div></div>
    <div class="split-footer">
      <div class="split-footer-stat"><span>Completion rate</span><b>${total?Math.round(done/total*100):0}%</b></div>
      <div class="split-footer-stat${late>0?' bad':''}"><span>Overdue</span><b>${late}</b></div>
      <div class="split-footer-stat${delayed>0?' warn':''}"><span>Completed late</span><b>${delayed}</b></div>
    </div>
    <div class="split-insight${late>0?' bad':' good'}"><span class="split-insight-icon">${late>0?'⚠️':'✅'}</span>${late>0?`${late} task${late>1?'s':''} overdue right now — needs attention.`:'No overdue work — the team is on track.'}</div>
    </div>
    <div class="panel chart-panel"><div class="panel-head"><h2>Team performance</h2></div>${teamBarChart()}</div>
  </section>
  <section class="panel" style="margin-bottom:20px"><div class="panel-head"><h2>Open work</h2><div style="display:flex;align-items:center;gap:14px"><span class="eyebrow">${open.length} tasks</span>${exportButtons('admin_open')}</div></div><div class="task-scroll">${tasksMasterTable(open, true, false)}</div></section>
  <section class="panel"><div class="panel-head"><h2>Completed archive</h2>${exportButtons('admin_done')}</div><div class="task-scroll">${tasksMasterTable(state.tasks.filter(t=>t.status==='Completed'), true, true)}</div></section>
  ${monthlyPanel()}`);
}

function monthKey(d){ const dt=new Date(d); return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}`; }
function monthLabel(key){ const [y,m]=key.split('-'); return new Date(Number(y), Number(m)-1).toLocaleString('en-IN',{month:'short',year:'numeric'}); }
function monthlyPerformance(){
  const map = {};
  state.tasks.forEach(t=>{
    if(!t.createdAt) return;
    const mk = monthKey(t.createdAt);
    map[mk] = map[mk] || {};
    map[mk][t.assignee] = map[mk][t.assignee] || {assigned:0, completed:0};
    map[mk][t.assignee].assigned++;
    if(t.status==='Completed') map[mk][t.assignee].completed++;
  });
  return map;
}
function setPerfEmployee(v){ state.perfEmployee = v; render(); }
function setPerfMonth(v){ state.perfMonth = v; render(); }
function setMyTaskFilter(v){ state.myTaskFilter = v; render(); }
function monthlyPanel(){
  const map = monthlyPerformance();
  const allMonths = Object.keys(map).sort();
  if(!allMonths.length) return '';
  const months = state.perfMonth === 'All' ? allMonths.slice(-6) : allMonths.filter(mk => mk === state.perfMonth);
  const cols = state.perfEmployee === 'All' ? employees : [state.perfEmployee];
  state.monthlyExport = { months, cols, map };
  return `<section class="panel" style="margin-top:20px"><div class="panel-head"><h2>Month-wise performance</h2><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><select onchange="setPerfMonth(this.value)"><option value="All"${state.perfMonth==='All'?' selected':''}>All months</option>${allMonths.slice().reverse().map(mk=>`<option value="${mk}"${state.perfMonth===mk?' selected':''}>${monthLabel(mk)}</option>`).join('')}</select><select onchange="setPerfEmployee(this.value)"><option value="All"${state.perfEmployee==='All'?' selected':''}>Everyone</option>${employees.map(n=>`<option value="${esc(n)}"${state.perfEmployee===n?' selected':''}>${esc(n)}</option>`).join('')}</select>${exportButtons('__monthly__')}</div></div>
  ${monthlyChart(months, cols)}
  <div class="task-scroll perf-table-scroll"><div class="table-wrap"><table class="perf-table"><thead><tr><th>Month</th>${cols.map(n=>`<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>
  ${months.slice().reverse().map(mk=>`<tr><td>${monthLabel(mk)}</td>${cols.map(n=>{const d=map[mk][n]; if(!d) return '<td class="muted">—</td>'; const pct=Math.round(d.completed/d.assigned*100); return `<td><b>${d.completed}/${d.assigned}</b><div class="progress mini"><i style="width:${pct}%"></i></div></td>`;}).join('')}</tr>`).join('')}
  </tbody></table></div></div></section>`;
}

// ---------------- EMPLOYEE ----------------
function employee(){
  const my=state.tasks.filter(t=>t.assignee===state.role);
  const doneTasks=my.filter(t=>t.status==='Completed'), activeTasks=my.filter(t=>t.status==='In progress'), todoTasks=my.filter(t=>t.status==='To do'), lateTasks=my.filter(isLate), delayedTasks=my.filter(isLateCompletion);
  const done=doneTasks.length, active=activeTasks.length, todo=todoTasks.length, late=lateTasks.length, delayed=delayedTasks.length;
  state.kpiSets = { ...state.kpiSets,
    emp_total: { label:'Assigned to me', tasks: my, showAssignee:false },
    emp_active: { label:'In progress', tasks: activeTasks, showAssignee:false },
    emp_done: { label:'Completed', tasks: doneTasks, showAssignee:false },
    emp_late: { label:'Overdue', tasks: lateTasks, showAssignee:false },
    emp_delayed: { label:'Completed late', tasks: delayedTasks, showAssignee:false }
  };
  const donut = donutSVG([{value:done,color:'var(--accent2)'},{value:active,color:'var(--accent3)'},{value:todo,color:'var(--line)'}], 150);
  const filter = state.myTaskFilter;
  const filtered = my.filter(t => filter==='All' ? true : filter==='Overdue' ? isLate(t) : t.status===filter);
  const sorted = filtered.slice().sort((a,b)=>Number(isLate(b))-Number(isLate(a)));
  state.tableSets = { ...state.tableSets, emp_queue: { label:'My task queue', tasks: sorted, showAssignee:false } };
  const filterOptions = ['All','To do','In progress','Completed','Overdue'];
  const myScore = perfScore(my);
  const onTime = my.filter(t=>t.status==='Completed' && !isLateCompletion(t)).length;
  const total = my.length;
  // Score color
  const scoreColor = myScore >= 80 ? 'var(--accent2)' : myScore >= 50 ? 'var(--accent3)' : 'var(--red)';
  const scoreLabel = myScore >= 80 ? '🟢 Excellent' : myScore >= 60 ? '🟡 Good' : myScore >= 40 ? '🟠 Average' : '🔴 Needs Work';
  // Insights
  const insights = [];
  if (onTime > 0) insights.push({ type:'good', text: `${onTime} task${onTime>1?'s':''} completed on time — full credit earned.` });
  if (delayed > 0) insights.push({ type:'warn', text: `${delayed} task${delayed>1?'s':''} completed after deadline — half credit only.` });
  if (late > 0) insights.push({ type:'bad', text: `${late} task${late>1?'s':''} overdue right now — pulling your score down.` });
  if (todo > 0 && late === 0) insights.push({ type:'neutral', text: `${todo} pending task${todo>1?'s':''} not yet due — keep an eye on them.` });
  if (active > 0) insights.push({ type:'neutral', text: `${active} task${active>1?'s':''} in progress — stay on track.` });
  if (total === 0) insights.push({ type:'neutral', text: 'No tasks assigned yet.' });
  if (myScore === 100) insights.push({ type:'good', text: 'Perfect score! Every task done on time.' });
  const insightIcons = { good:'✅', warn:'⚠️', bad:'❌', neutral:'📌' };

  function insightCol(title, cls, items, emptyText){
    const body = items.length
      ? items.map(i=>`<div class="insight-item insight-${i.type}"><span class="insight-icon">${insightIcons[i.type]}</span><span>${i.text}</span></div>`).join('')
      : `<div class="insight-item insight-empty"><span class="insight-icon">–</span><span>${emptyText}</span></div>`;
    return `<div class="insight-col insight-col-${cls}"><div class="insight-col-head">${title}<b>${items.length}</b></div>${body}</div>`;
  }
  const strengthItems = insights.filter(i=>i.type==='good');
  const concernItems = insights.filter(i=>i.type==='warn'||i.type==='bad');
  const motionItems = insights.filter(i=>i.type==='neutral');
  const scoreWord = myScore >= 80 ? 'Excellent' : myScore >= 60 ? 'Good' : myScore >= 40 ? 'Average' : 'Needs work';

  const insightStack = `<div class="insight-stack">
    ${insightCol('Working well','strengths',strengthItems,'Finish a task on time to see it here.')}
    ${insightCol('Needs attention','concerns',concernItems,'Nothing needs attention right now.')}
    ${insightCol('In motion','motion',motionItems,'Nothing currently in motion.')}
  </div>`;

  return shell(`<section class="hero"><div><div class="eyebrow">Personal workspace</div><h1><span class="hl">One task</span> at a time.</h1></div><div class="hero-note">Your work queue, deadlines<br>and progress — in one<br>quiet place.</div></section>
  <section class="stats"><div class="stat stat-a stat-clickable" onclick="openKpiCard('emp_total')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>Assigned to me</span><strong class="kpi-count" data-count="${my.length}">0</strong></div><div class="stat stat-c stat-clickable" onclick="openKpiCard('emp_active')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>In progress</span><strong class="kpi-count" data-count="${active}">0</strong></div><div class="stat stat-b stat-clickable" onclick="openKpiCard('emp_done')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>Completed</span><strong class="kpi-count" data-count="${done}">0</strong></div><div class="stat stat-d${late>0?' pulse-card':''} stat-clickable" onclick="openKpiCard('emp_late')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>${late>0?'<i class="pulse-dot pulse-red"></i>':''}Overdue</span><strong class="kpi-count" data-count="${late}">0</strong></div><div class="stat stat-e stat-clickable" onclick="openKpiCard('emp_delayed')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0"><span>Completed late</span><strong class="kpi-count" data-count="${delayed}">0</strong></div></section>

  <section class="panel perf-panel" style="margin-bottom:20px">
    <div class="score-stamp" style="color:${scoreColor}"><div class="score-value"><b class="kpi-count" data-count="${myScore}">0</b><small>%</small></div><span class="score-label">${scoreWord}</span></div>
    <div class="panel-head"><h2>My performance</h2></div>
    <div class="perf-top">
      <div class="donut-block">${donutCenter(donut, 150, my.length, my.length===1?'Task':'Tasks')}<div class="perf-legend">${perfLegendRow('Completed',done,my.length,'var(--accent2)')}${perfLegendRow('In progress',active,my.length,'var(--accent3)')}${perfLegendRow('To do',todo,my.length,'var(--line)')}</div></div>
      ${insightStack}
    </div>
  </section>

  <section class="panel"><div class="panel-head"><h2>My task queue</h2><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><select onchange="setMyTaskFilter(this.value)">${filterOptions.map(f=>`<option value="${f}"${filter===f?' selected':''}>${f==='All'?'All statuses':f}</option>`).join('')}</select><span class="eyebrow">UPDATE STATUS AS YOU GO</span>${exportButtons('emp_queue')}</div></div><div class="task-scroll">${tasksMasterTable(sorted, false, false)}</div></section>`);
}

// ---------------- RENDER ----------------
// Always renders the full dashboard, immediately — never a blocking "loading" screen.
// The thin bar under the header (sync-bar) is the only hint that data is being fetched.
function render(){
  if (!state.role) return login();
  lastRenderedHash = tasksStateHash(state.tasks);
  $('#app').innerHTML = state.role === 'Admin' ? admin() : employee();
  animateCounters();
}

// ---------------- MODAL / ACTIONS ----------------
function openModal(){$('#app').insertAdjacentHTML('beforeend',`<div class="modal" id="modal"><form class="modal-box" onsubmit="createTask(event)"><div class="eyebrow">New assignment</div><h2>Set work in motion.</h2><div class="form-grid"><div class="field full"><label>Task title</label><input name="title" required placeholder="e.g. Reconcile July invoices"></div><div class="field full"><label>Brief / instructions</label><textarea name="description" placeholder="Add any helpful context"></textarea></div><div class="field"><label>Assign to</label><select name="assignee">${employees.map(n=>`<option>${esc(n)}</option>`).join('')}</select></div><div class="field"><label>Priority</label><select name="priority"><option>Medium</option><option>High</option><option>Low</option></select></div><div class="field full"><label>Due date & time</label><input type="datetime-local" name="dueAt"></div></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Assign task</button></div></form></div>`)}
function closeModal(){ $('#modal')?.remove(); }

// KPI drill-down: shows the actual tasks behind whichever KPI number was clicked.
function openKpiCard(key){
  const d = state.kpiSets && state.kpiSets[key];
  if (!d) return;
  closeKpiCard();
  const rows = tasksMasterTable(d.tasks, d.showAssignee, true);
  $('#app').insertAdjacentHTML('beforeend', `<div class="modal" id="kpiModal" onclick="if(event.target===this) closeKpiCard()"><div class="modal-box kpi-modal"><div class="kpi-modal-head"><div><div class="eyebrow">KPI breakdown</div><h2>${esc(d.label)}<span class="kpi-modal-count">${d.tasks.length}</span></h2></div>${exportButtons(key)}</div><div class="task-scroll">${rows}</div><div class="form-actions"><button type="button" class="secondary" onclick="closeKpiCard()">Close</button></div></div></div>`);
}
function closeKpiCard(){ $('#kpiModal')?.remove(); }

// ---------------- EXCEL / PDF EXPORT ----------------
function slug(s){ return String(s||'export').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'') || 'export'; }
function downloadBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportButtons(key){
  const isMonthly = key === '__monthly__';
  const xlsxCall = isMonthly ? 'exportMonthlyXlsx(this)' : `exportTasksXlsx('${key}', this)`;
  const pdfCall = isMonthly ? 'exportMonthlyPdf(this)' : `exportTasksPdf('${key}', this)`;
  return `<div class="export-btns">
    <button type="button" class="icon-btn xlsx" title="Download as Excel" onclick="${xlsxCall}">
      <svg viewBox="0 0 36 36"><path d="M8 3h14l8 8v22a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="#e7f6ee" stroke="#1c7c4c" stroke-width="1.6"/><path d="M22 3v8h8" fill="#bfe8d2" stroke="#1c7c4c" stroke-width="1.6"/><text x="18" y="27" text-anchor="middle" font-family="Arial,sans-serif" font-size="9.5" font-weight="800" fill="#1c7c4c">XLS</text></svg>
    </button>
    <button type="button" class="icon-btn pdf" title="Download as PDF" onclick="${pdfCall}">
      <svg viewBox="0 0 36 36"><path d="M8 3h14l8 8v22a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="#fdeceb" stroke="#d33426" stroke-width="1.6"/><path d="M22 3v8h8" fill="#f8c6c2" stroke="#d33426" stroke-width="1.6"/><text x="18" y="27" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" font-weight="800" fill="#d33426">PDF</text></svg>
    </button>
  </div>`;
}
function getExportSet(key){ return (state.kpiSets && state.kpiSets[key]) || (state.tableSets && state.tableSets[key]); }
function taskExportRows(tasks, showAssignee){
  const headers = ['Title','Description', ...(showAssignee ? ['Assignee'] : []), 'Priority','Given On','Due Date','Completed On','Status','Turnaround'];
  const rows = tasks.map(t => {
    const row = [t.title || '', t.description || ''];
    if (showAssignee) row.push(t.assignee || '');
    row.push(t.priority || '', date(t.createdAt), date(t.dueAt), t.completedAt ? date(t.completedAt) : '—', t.status || '', duration(t));
    return row;
  });
  return { headers, rows };
}
const STATUS_ARGB = { 'Completed':'FF1C7C4C', 'In progress':'FFB45309', 'To do':'FF55635C' };
const STATUS_RGB = { 'Completed':[28,124,76], 'In progress':[180,83,9], 'To do':[85,99,92] };

async function exportTasksXlsx(key, btn){
  const d = getExportSet(key);
  if (!d) return;
  if (typeof ExcelJS === 'undefined') { toast('Excel export library did not load. Check your connection.'); return; }
  if (btn) btn.classList.add('loading');
  try {
    const { headers, rows } = taskExportRows(d.tasks, d.showAssignee);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Employee Flow';
    wb.created = new Date();
    const sheet = wb.addWorksheet(d.label.slice(0, 28) || 'Data', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.addRow(headers);
    sheet.getRow(1).eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14532D' } };
      cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 12 };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });
    const statusIdx = headers.indexOf('Status');
    rows.forEach((r, i) => {
      const row = sheet.addRow(r);
      row.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 === 0 ? 'FFEFF7F1' : 'FFFFFFFF' } };
        cell.border = { bottom: { style: 'thin', color: { argb: 'FFE2F3E7' } } };
        cell.alignment = { vertical: 'middle', wrapText: true };
      });
      const sCell = row.getCell(statusIdx + 1);
      if (STATUS_ARGB[r[statusIdx]]) sCell.font = { color: { argb: STATUS_ARGB[r[statusIdx]] }, bold: true };
    });
    headers.forEach((h, i) => { sheet.getColumn(i + 1).width = h === 'Description' ? 34 : h === 'Title' ? 28 : 17; });
    const buf = await wb.xlsx.writeBuffer();
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${slug(d.label)}.xlsx`);
  } catch (e) { console.error(e); toast('Could not build the Excel file.'); }
  finally { if (btn) btn.classList.remove('loading'); }
}
function exportTasksPdf(key, btn){
  const d = getExportSet(key);
  if (!d) return;
  if (typeof window.jspdf === 'undefined') { toast('PDF export library did not load. Check your connection.'); return; }
  if (btn) btn.classList.add('loading');
  try {
    const { headers, rows } = taskExportRows(d.tasks, d.showAssignee);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt' });
    doc.setFontSize(16); doc.setTextColor(20, 83, 45); doc.text(d.label, 40, 40);
    doc.setFontSize(9); doc.setTextColor(120, 120, 120);
    doc.text(`Employee Flow · Team Desk · Generated ${new Date().toLocaleString('en-IN')}`, 40, 56);
    const statusIdx = headers.indexOf('Status');
    doc.autoTable({
      head: [headers], body: rows, startY: 68, margin: { left: 40, right: 40 },
      styles: { fontSize: 8.5, cellPadding: 6, lineColor: [226, 243, 231], lineWidth: .5 },
      headStyles: { fillColor: [20, 83, 45], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [239, 247, 241] },
      didParseCell(data){
        if (data.section === 'body' && data.column.index === statusIdx) {
          const rgb = STATUS_RGB[data.cell.raw];
          if (rgb) { data.cell.styles.textColor = rgb; data.cell.styles.fontStyle = 'bold'; }
        }
      }
    });
    doc.save(`${slug(d.label)}.pdf`);
  } catch (e) { console.error(e); toast('Could not build the PDF file.'); }
  finally { if (btn) btn.classList.remove('loading'); }
}
async function exportMonthlyXlsx(btn){
  const d = state.monthlyExport;
  if (!d) return;
  if (typeof ExcelJS === 'undefined') { toast('Excel export library did not load. Check your connection.'); return; }
  if (btn) btn.classList.add('loading');
  try {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Month-wise performance', { views: [{ state: 'frozen', ySplit: 1 }] });
    const headers = ['Month', ...d.cols];
    sheet.addRow(headers);
    sheet.getRow(1).eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14532D' } };
      cell.font = { color: { argb: 'FFFFFFFF' }, bold: true };
      cell.alignment = { horizontal: 'center' };
    });
    d.months.slice().reverse().forEach((mk, i) => {
      const row = sheet.addRow([monthLabel(mk), ...d.cols.map(n => { const e = d.map[mk] && d.map[mk][n]; return e ? `${e.completed}/${e.assigned}` : '—'; })]);
      row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 === 0 ? 'FFEFF7F1' : 'FFFFFFFF' } }; cell.alignment = { horizontal: 'center' }; });
      row.getCell(1).alignment = { horizontal: 'left' };
    });
    headers.forEach((h, i) => { sheet.getColumn(i + 1).width = 20; });
    const buf = await wb.xlsx.writeBuffer();
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'month-wise-performance.xlsx');
  } catch (e) { console.error(e); toast('Could not build the Excel file.'); }
  finally { if (btn) btn.classList.remove('loading'); }
}
function exportMonthlyPdf(btn){
  const d = state.monthlyExport;
  if (!d) return;
  if (typeof window.jspdf === 'undefined') { toast('PDF export library did not load. Check your connection.'); return; }
  if (btn) btn.classList.add('loading');
  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt' });
    doc.setFontSize(16); doc.setTextColor(20, 83, 45); doc.text('Month-wise performance', 40, 40);
    doc.setFontSize(9); doc.setTextColor(120, 120, 120);
    doc.text(`Employee Flow · Team Desk · Generated ${new Date().toLocaleString('en-IN')}`, 40, 56);
    const headers = ['Month', ...d.cols];
    const rows = d.months.slice().reverse().map(mk => [monthLabel(mk), ...d.cols.map(n => { const e = d.map[mk] && d.map[mk][n]; return e ? `${e.completed}/${e.assigned}` : '—'; })]);
    doc.autoTable({
      head: [headers], body: rows, startY: 68, margin: { left: 40, right: 40 },
      styles: { fontSize: 9, cellPadding: 6, halign: 'center' },
      headStyles: { fillColor: [20, 83, 45], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [239, 247, 241] },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } }
    });
    doc.save('month-wise-performance.pdf');
  } catch (e) { console.error(e); toast('Could not build the PDF file.'); }
  finally { if (btn) btn.classList.remove('loading'); }
}
async function createTask(e){e.preventDefault();const f=new FormData(e.target), task=Object.fromEntries(f); const btn=e.target.querySelector('.primary');btn.disabled=true;btn.textContent='Assigning…';try{await api('createTask',{task});closeModal();toast('Task assigned successfully.');await loadTasks()}catch(err){toast(err.message);btn.disabled=false;btn.textContent='Assign task'}}
async function setStatus(id,status){if(!status)return;try{await api('updateStatus',{id,status});toast(status==='Completed'?'Marked complete — great work.':'Status updated.');await loadTasks()}catch(e){toast(e.message);}}
function toast(message){const t=$('#toast');t.textContent=message;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),3200)}

// Animates every KPI number (marked with class="kpi-count" data-count="N") from 0 up to
// its target value. Runs fresh on every render() since the DOM nodes are recreated each time.
function animateCounters(){
  document.querySelectorAll('.kpi-count').forEach(el=>{
    const target = Number(el.dataset.count);
    if (isNaN(target)) return;
    const duration = 850;
    const start = performance.now();
    function step(now){
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(eased * target);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.role) silentRefresh(); });

render();