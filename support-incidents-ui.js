'use strict';

// Renders service notices (incidents / planned maintenance / advisories) that
// the provider broadcasts from DBS360. The agent caches them from devicePoll;
// this module polls the agent IPC, renders one banner per notice, and shows a
// resolution notice once when an incident is resolved.
//
// Dismissal is keyed by id+updatedAt so an incident that gets a new update
// note resurfaces even if the user dismissed the earlier version.

const INCIDENT_POLL_MS = 60000;
const RESOLVED_TOAST_MS = 20000;
const DISMISSED_KEY = 'dbsIncidents.dismissed';
const RESOLVED_SEEN_KEY = 'dbsIncidents.resolvedSeen';
const VALID_SEVERITIES = ['info', 'minor', 'moderate', 'major', 'critical'];
const VALID_STATES = ['active', 'scheduled', 'resolved'];
const VALID_KINDS = ['incident', 'maintenance', 'advisory'];
const KIND_LABELS = { incident: 'Service incident', maintenance: 'Planned maintenance', advisory: 'Advisory' };

function loadMap(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function saveMap(storage, key, map) {
  try { storage.setItem(key, JSON.stringify(map)); } catch {}
}

function validIncident(raw) {
  if (!raw || typeof raw.id !== 'string' || !raw.id || raw.id.length > 64) return null;
  const state = VALID_STATES.includes(raw.state) ? raw.state : null;
  if (!state) return null;
  const text = (v, max) => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v.replace(/[\n\r\t]/g, '')) ? v : '';
  const title = text(raw.title, 200);
  if (!title) return null;
  const body = state === 'resolved' ? text(raw.body, 1200) : text(raw.body, 4000);
  const sev = raw.severity === 'warning' ? 'moderate' : raw.severity;   // legacy name
  const out = {
    id: raw.id, state, title, body,
    kind: VALID_KINDS.includes(raw.kind) ? raw.kind : 'incident',
    severity: state === 'resolved' ? 'resolved' : (VALID_SEVERITIES.includes(sev) ? sev : 'info'),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : ''
  };
  if (typeof raw.publishedAt === 'string' && raw.publishedAt) out.publishedAt = raw.publishedAt;
  if (Array.isArray(raw.updates)) {
    const ups = raw.updates.slice(0, 3)
      .map(u => (u && typeof u.note === 'string') ? { note: text(u.note, 300), at: typeof u.at === 'string' ? u.at : '' } : null)
      .filter(u => u && u.note);
    if (ups.length) out.updates = ups;
  }
  if (raw.latestUpdate && typeof raw.latestUpdate.note === 'string') {
    const note = text(raw.latestUpdate.note, 1000);
    if (note) out.latestUpdate = { note, at: typeof raw.latestUpdate.at === 'string' ? raw.latestUpdate.at : '' };
  }
  const author = text(raw.author, 120);
  if (author) out.author = author;
  const url = typeof raw.infoUrl === 'string' && /^https:\/\/\S{1,500}$/.test(raw.infoUrl) ? raw.infoUrl : '';
  if (url) out.infoUrl = url;
  if (typeof raw.startAt === 'string' && raw.startAt) out.startAt = raw.startAt;
  if (typeof raw.endAt === 'string' && raw.endAt) out.endAt = raw.endAt;
  if (typeof raw.nextUpdateAt === 'string' && raw.nextUpdateAt) out.nextUpdateAt = raw.nextUpdateAt;
  return out;
}

function formatWindow(inc) {
  const fmt = iso => {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  };
  const start = fmt(inc.startAt), end = fmt(inc.endAt);
  if (!start && !end) return '';
  if (start && end) return `${start} → ${end}`;
  return start ? `from ${start}` : `until ${end}`;
}

function createSupportIncidentsUi({ document, invoke, storage }) {
  const store = storage || (typeof localStorage !== 'undefined' ? localStorage : { getItem: () => null, setItem: () => {} });
  const container = document.getElementById('support-incidents');
  const pill = document.getElementById('support-incidents-pill');
  let enrolled = false;
  let timer = null;
  let epoch = 0;
  let lastList = [];

  function dismiss(inc) {
    const map = loadMap(store, DISMISSED_KEY);
    map[inc.id] = inc.updatedAt || '1';
    saveMap(store, DISMISSED_KEY, map);
    lastList = lastList.filter(x => x.id !== inc.id);
    render(lastList);
  }

  function isDismissed(inc) {
    return loadMap(store, DISMISSED_KEY)[inc.id] === (inc.updatedAt || '1');
  }

  function markResolvedSeen(id) {
    const map = loadMap(store, RESOLVED_SEEN_KEY);
    map[id] = Date.now();
    saveMap(store, RESOLVED_SEEN_KEY, map);
  }

  // Header pill stays visible even when every banner is dismissed: the full
  // (undismissed) list decides it. Critical/major = disruption, anything else
  // live or scheduled = notice, nothing = all-clear.
  function renderPill(incidents) {
    if (!pill) return;
    if (!enrolled) { pill.hidden = true; return; }
    const live = incidents.filter(i => i.state !== 'resolved');
    pill.hidden = false;
    if (live.some(i => i.state === 'active' && (i.severity === 'critical' || i.severity === 'major'))) {
      pill.className = 'support-pill pill-bad';
      pill.textContent = 'Service disruption';
    } else if (live.length) {
      pill.className = 'support-pill pill-warn';
      pill.textContent = live.length > 1 ? `${live.length} service notices` : 'Service notice';
    } else {
      pill.className = 'support-pill pill-ok';
      pill.textContent = 'All systems normal';
    }
  }

  function render(incidents) {
    renderPill(incidents);
    if (!container) return;
    container.textContent = '';
    const dismissed = loadMap(store, DISMISSED_KEY);
    const seen = loadMap(store, RESOLVED_SEEN_KEY);
    for (const inc of incidents) {
      if (inc.state === 'resolved' && seen[inc.id]) continue;
      if (inc.state !== 'resolved' && dismissed[inc.id] === (inc.updatedAt || '1')) continue;
      const box = document.createElement('div');
      box.className = `support-incident sev-${inc.severity}`;
      box.setAttribute('role', 'status');
      const head = document.createElement('div');
      head.className = 'support-incident-head';
      const kind = document.createElement('span');
      kind.className = 'support-incident-kind';
      kind.textContent = inc.state === 'resolved' ? 'Resolved'
        : inc.state === 'scheduled' ? `${KIND_LABELS[inc.kind]} — scheduled`
        : KIND_LABELS[inc.kind];
      head.appendChild(kind);
      if (inc.author) {
        const from = document.createElement('span');
        from.className = 'support-incident-from';
        from.textContent = `from ${inc.author}`;
        head.appendChild(from);
      }
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'support-incident-close';
      close.setAttribute('aria-label', 'Dismiss notice');
      close.textContent = '×';
      close.addEventListener('click', () => dismiss(inc));
      head.appendChild(close);
      box.appendChild(head);
      const title = document.createElement('div');
      title.className = 'support-incident-title';
      title.textContent = inc.title;
      box.appendChild(title);
      const fmtTs = iso => {
        const d = new Date(iso);
        return Number.isFinite(d.getTime()) ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
      };
      const posted = fmtTs(inc.publishedAt || inc.updatedAt);
      const updated = inc.publishedAt && inc.updatedAt && inc.updatedAt !== inc.publishedAt ? fmtTs(inc.updatedAt) : '';
      if (posted || updated) {
        const meta = document.createElement('div');
        meta.className = 'support-incident-meta';
        meta.textContent = `Posted ${posted}${updated ? ` · Updated ${updated}` : ''}`;
        box.appendChild(meta);
      }
      if (inc.body) {
        const body = document.createElement('div');
        body.className = 'support-incident-body';
        body.textContent = inc.body;
        box.appendChild(body);
      }
      if (Array.isArray(inc.updates) && inc.updates.length) {
        const wrap = document.createElement('div');
        wrap.className = 'support-incident-updates';
        for (const u of inc.updates) {
          const row = document.createElement('div');
          row.className = 'support-incident-update';
          const when = fmtTs(u.at);
          row.textContent = `${when ? when + ' — ' : ''}${u.note}`;
          wrap.appendChild(row);
        }
        box.appendChild(wrap);
      } else if (inc.latestUpdate && inc.latestUpdate.note) {
        const upd = document.createElement('div');
        upd.className = 'support-incident-update';
        upd.textContent = `Latest update: ${inc.latestUpdate.note}`;
        box.appendChild(upd);
      }
      const window_ = formatWindow(inc);
      if (window_) {
        const when = document.createElement('div');
        when.className = 'support-incident-when';
        when.textContent = window_;
        box.appendChild(when);
      }
      const nextAt = inc.state !== 'resolved' && inc.nextUpdateAt && new Date(inc.nextUpdateAt).getTime() > Date.now()
        ? fmtTs(inc.nextUpdateAt) : '';
      if (nextAt) {
        const next = document.createElement('div');
        next.className = 'support-incident-next';
        next.textContent = `Next update by ${nextAt}`;
        box.appendChild(next);
      }
      if (inc.infoUrl) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'support-incident-link';
        link.textContent = 'More info ↗';
        link.addEventListener('click', () => {
          invoke('agent-incidents-open-url', inc.infoUrl).catch(() => {});
        });
        box.appendChild(link);
      }
      container.appendChild(box);
      if (inc.state === 'resolved') {
        markResolvedSeen(inc.id);
        setTimeout(() => {
          if (box.parentNode === container) box.remove();
        }, RESOLVED_TOAST_MS);
      }
    }
  }

  async function refresh() {
    if (!enrolled || document.hidden) {
      return;   // keep the rendered list — visibilitychange re-fetches on unhide
    }
    const operation = ++epoch;
    try {
      const result = await invoke('agent-incidents-get');
      if (operation !== epoch) return;
      const list = (result && result.success && Array.isArray(result.incidents) ? result.incidents : [])
        .map(validIncident).filter(Boolean);
      lastList = list;
      render(list);
    } catch (e) { console.warn('[incidents] refresh failed:', e && e.message); }
  }

  function setEnrolled(value) {
    const next = !!value;
    if (next === enrolled) return;
    enrolled = next;
    if (timer) { clearInterval(timer); timer = null; }
    if (enrolled) {
      refresh();
      timer = setInterval(refresh, INCIDENT_POLL_MS);
      if (timer.unref) timer.unref();
    } else {
      render([]);
    }
  }

  function clear() { lastList = []; render([]); }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && enrolled) refresh();
  });

  return { setEnrolled, refresh, clear };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { createSupportIncidentsUi, validIncident, formatWindow };
else window.demoSupportIncidentsUi = { createSupportIncidentsUi };
