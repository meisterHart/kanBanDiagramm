'use strict';

/* =========================================================
   Abgleich zwischen Geräten und Verlauf.
   - mergeStates(): 3-Wege-Zusammenführung (gemeinsamer Stand, meiner, anderer)
     pro Element (Bereich, Board, Spalte, Zeile, Karte, Checklistenpunkt, Feld).
     Ändern beide dasselbe Feld, gewinnt die neuere Fassung (updatedAt).
   - detectChanges(): vergleicht zwei Stände, stempelt geänderte Karten/Boards
     mit updatedAt und erzeugt Einträge für den Verlauf.
   Wird vor app.js geladen; nutzt dessen Funktionen erst zur Laufzeit.
   ========================================================= */

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isIdList = (x) => Array.isArray(x) && x.every((i) => isPlainObject(i) && typeof i.id === 'string');

// Je Gerät: welches Board/welcher Bereich gerade offen ist, wird nicht abgeglichen
const DEVICE_KEYS = new Set(['activeBoardId', 'activeWorkspaceId', 'lastBoardId']);

/* ---------- 3-Wege-Zusammenführung ---------- */

/**
 * Führt meinen Stand und den eines anderen Geräts zusammen.
 * base: letzter gemeinsamer Stand (was beide zuletzt vom Server kannten)
 * Liefert { state, conflicts: [{ name, kept: 'mine'|'theirs', lost }] }
 */
function mergeStates(base, mine, theirs) {
  const ctx = { conflicts: [], preferMine: true, name: '' };
  return { state: mergeObject(base || {}, mine, theirs, ctx), conflicts: ctx.conflicts };
}

function mergeValue(b, m, t, ctx) {
  if (sameJson(m, t)) return m;
  if (sameJson(m, b)) return t;      // nur der andere hat geändert
  if (sameJson(t, b)) return m;      // nur ich habe geändert
  if (isIdList(m) && isIdList(t)) return mergeList(isIdList(b) ? b : [], m, t, ctx);
  if (isPlainObject(m) && isPlainObject(t)) return mergeObject(isPlainObject(b) ? b : {}, m, t, ctx);
  // Beide haben denselben Wert unterschiedlich geändert: neuere Fassung gewinnt
  ctx.conflicts.push({ name: ctx.name, kept: ctx.preferMine ? 'mine' : 'theirs', lost: ctx.preferMine ? t : m });
  return ctx.preferMine ? m : t;
}

function mergeObject(b, m, t, parent) {
  const preferMine = m.updatedAt && t.updatedAt ? m.updatedAt >= t.updatedAt : parent.preferMine;
  const [kept, other] = preferMine ? [m, t] : [t, m];
  const ctx = {
    conflicts: parent.conflicts,
    name: kept.title || kept.name || other.title || other.name || parent.name,
    preferMine,
  };
  const out = {};
  for (const key of new Set([...Object.keys(m), ...Object.keys(t)])) {
    let value;
    if (DEVICE_KEYS.has(key)) value = key in m ? m[key] : t[key];
    else if (key === 'updatedAt') value = Math.max(m.updatedAt || 0, t.updatedAt || 0) || undefined;
    else value = mergeValue(b[key], m[key], t[key], ctx);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Listen mit id (Boards, Karten, …): Hinzufügen, Löschen und Reihenfolge beider Seiten übernehmen */
function mergeList(b, m, t, ctx) {
  const B = new Map(b.map((i) => [i.id, i]));
  const M = new Map(m.map((i) => [i.id, i]));
  const T = new Map(t.map((i) => [i.id, i]));
  const merged = new Map();

  for (const id of new Set([...M.keys(), ...T.keys()])) {
    const inB = B.has(id);
    if (M.has(id) && T.has(id)) {
      merged.set(id, mergeValue(B.get(id), M.get(id), T.get(id), ctx));
    } else if (M.has(id)) {
      // Beim anderen gelöscht: weg, außer ich habe es inzwischen geändert
      if (!inB) merged.set(id, M.get(id));
      else if (!sameJson(M.get(id), B.get(id))) {
        merged.set(id, M.get(id));
        ctx.conflicts.push({ name: M.get(id).title || M.get(id).name || ctx.name, kept: 'mine', deletedElsewhere: true });
      }
    } else {
      if (!inB) merged.set(id, T.get(id));
      else if (!sameJson(T.get(id), B.get(id))) {
        merged.set(id, T.get(id));
        ctx.conflicts.push({ name: T.get(id).title || T.get(id).name || ctx.name, kept: 'theirs', deletedHere: true });
      }
    }
  }

  // Reihenfolge: hat sich meine gegenüber dem gemeinsamen Stand geändert, gilt meine, sonst die andere
  const relative = (list, other) => list.map((i) => i.id).filter((id) => other.has(id));
  const mineReordered = !sameJson(relative(m, B), relative(b, M));
  const [primary, secondary] = mineReordered ? [m, t] : [t, m];
  const order = primary.map((i) => i.id).filter((id) => merged.has(id));
  const placed = new Set(order);
  let prev = null;
  for (const { id } of secondary) {
    if (merged.has(id) && !placed.has(id)) {
      order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, id);
      placed.add(id);
    }
    if (placed.has(id)) prev = id;
  }
  return order.map((id) => merged.get(id));
}

/* ---------- Änderungen erkennen (Zeitstempel und Verlauf) ---------- */

/** Kompakte Sicht auf einen Stand, um Änderungen zu finden */
function indexState(s) {
  const boards = new Map();
  for (const b of s.boards || []) {
    const cards = new Map();
    for (const c of b.cards || []) cards.set(c.id, { card: c, archived: false });
    for (const c of b.archive || []) cards.set(c.id, { card: c, archived: true });
    boards.set(b.id, {
      board: b,
      head: JSON.stringify([b.name, b.theme, b.workspaceId, !!b.archived]),
      columns: new Map((b.columns || []).map((c) => [c.id, c])),
      rows: new Map((b.rows || []).map((r) => [r.id, r])),
      cards,
    });
  }
  return { workspaces: new Map((s.workspaces || []).map((w) => [w.id, w])), boards };
}

const withoutStamp = (c) => JSON.stringify({ ...c, updatedAt: undefined });

/**
 * Vergleicht den vorigen mit dem neuen Stand. Stempelt geänderte Karten und Boards
 * (updatedAt) im neuen Stand und liefert die Verlaufseinträge.
 */
function detectChanges(prevState, nextState) {
  const prev = indexState(prevState);
  const next = indexState(nextState);
  const now = Date.now();
  const out = [];
  const wsName = (id) => (next.workspaces.get(id) || prev.workspaces.get(id))?.name || '';

  for (const [id, w] of next.workspaces) {
    const old = prev.workspaces.get(id);
    if (!old) out.push({ type: 'ws.add', ws: id, name: w.name, key: `add:${id}` });
    else if (old.name !== w.name) out.push({ type: 'ws.rename', ws: id, from: old.name, to: w.name, key: `rename:${id}` });
  }
  for (const [id, w] of prev.workspaces) {
    if (!next.workspaces.has(id)) out.push({ type: 'ws.delete', ws: id, name: w.name });
  }

  for (const [id, nb] of next.boards) {
    const b = nb.board;
    const ob = prev.boards.get(id);
    const at = { ws: b.workspaceId, board: id, boardName: b.name };
    if (!ob) {
      b.updatedAt = now;
      out.push({ ...at, type: 'board.add', name: b.name, key: `add:${id}` });
      continue;
    }
    if (ob.head !== nb.head) {
      b.updatedAt = now;
      const o = ob.board;
      if (o.name !== b.name) out.push({ ...at, type: 'board.rename', from: o.name, to: b.name, key: `rename:${id}` });
      if (o.workspaceId !== b.workspaceId) out.push({ ...at, type: 'board.move', from: wsName(o.workspaceId), to: wsName(b.workspaceId) });
      if (o.theme !== b.theme) out.push({ ...at, type: 'board.theme', key: `theme:${id}` });
      if (!!o.archived !== !!b.archived) out.push({ ...at, type: b.archived ? 'board.archive' : 'board.restore', name: b.name });
    }
    diffParts(ob.columns, nb.columns, 'col', at, out);
    diffParts(ob.rows, nb.rows, 'row', at, out);
    diffCards(ob, nb, at, now, out);
  }
  for (const [id, ob] of prev.boards) {
    if (!next.boards.has(id)) {
      out.push({ type: 'board.delete', ws: ob.board.workspaceId, board: id, boardName: ob.board.name, name: ob.board.name });
    }
  }
  return out;
}

function diffParts(prev, next, kind, at, out) {
  for (const [id, p] of next) {
    const o = prev.get(id);
    if (!o) out.push({ ...at, type: `${kind}.add`, name: p.name, key: `add:${id}` });
    else {
      if (o.name !== p.name) out.push({ ...at, type: `${kind}.rename`, from: o.name, to: p.name, key: `rename:${id}` });
      if (kind === 'col' && (o.limit || 0) !== (p.limit || 0)) {
        out.push({ ...at, type: 'col.limit', name: p.name, to: p.limit || 0, key: `limit:${id}` });
      }
    }
  }
  for (const [id, p] of prev) if (!next.has(id)) out.push({ ...at, type: `${kind}.delete`, name: p.name });
}

function diffCards(ob, nb, at, now, out) {
  const place = (c) => `${nb.columns.get(c.colId)?.name || ob.columns.get(c.colId)?.name || '?'} · ` +
    `${nb.rows.get(c.rowId)?.name || ob.rows.get(c.rowId)?.name || '?'}`;
  for (const [id, { card: c, archived }] of nb.cards) {
    const old = ob.cards.get(id);
    const ca = { ...at, card: id, name: c.title };
    if (!old) {
      c.updatedAt = now;
      out.push({ ...ca, type: 'card.add', to: place(c), key: `add:${id}` });
      continue;
    }
    const o = old.card;
    if (old.archived !== archived) out.push({ ...ca, type: archived ? 'card.archive' : 'card.restore' });
    if (withoutStamp(o) === withoutStamp(c)) continue;
    c.updatedAt = now;
    if (o.title !== c.title) out.push({ ...ca, type: 'card.rename', from: o.title, to: c.title, key: `rename:${id}` });
    if (o.colId !== c.colId || o.rowId !== c.rowId) {
      out.push({ ...ca, type: 'card.move', from: place(o), to: place(c), key: `move:${id}` });
    }
    if ((o.notesHtml || o.notes || '') !== (c.notesHtml || c.notes || '')) out.push({ ...ca, type: 'card.notes', key: `notes:${id}` });
    if ((o.color || '') !== (c.color || '')) out.push({ ...ca, type: 'card.color', key: `color:${id}` });
    diffChecklist(o.checklist || [], c.checklist || [], ca, out);
  }
  for (const [id, { card: c }] of ob.cards) {
    if (!nb.cards.has(id)) out.push({ ...at, card: id, type: 'card.delete', name: c.title });
  }
}

function diffChecklist(prev, next, ca, out) {
  const P = new Map(prev.map((i) => [i.id, i]));
  const N = new Map(next.map((i) => [i.id, i]));
  for (const [id, i] of N) {
    const o = P.get(id);
    if (!o) out.push({ ...ca, type: 'check.add', to: i.text, key: `add:${id}` });
    else {
      if (o.text !== i.text) out.push({ ...ca, type: 'check.edit', from: o.text, to: i.text, key: `rename:${id}` });
      if (!!o.done !== !!i.done) out.push({ ...ca, type: i.done ? 'check.done' : 'check.undone', to: i.text, key: `done:${id}` });
    }
  }
  for (const [id, i] of P) if (!N.has(id)) out.push({ ...ca, type: 'check.delete', to: i.text });
}

/* ---------- Verlauf: Texte ---------- */

const q = (s) => `„${s ?? ''}“`;

function describeLogEntry(e) {
  switch (e.type) {
    case 'ws.add': return `Bereich ${q(e.name)} angelegt`;
    case 'ws.rename': return `Bereich umbenannt: ${q(e.from)} → ${q(e.to)}`;
    case 'ws.delete': return `Bereich ${q(e.name)} gelöscht`;
    case 'board.add': return `Board ${q(e.name)} angelegt`;
    case 'board.rename': return `Board umbenannt: ${q(e.from)} → ${q(e.to)}`;
    case 'board.move': return `Board in Bereich ${q(e.to)} verschoben (vorher ${q(e.from)})`;
    case 'board.theme': return 'Kopfzeilenfarbe geändert';
    case 'board.delete': return `Board ${q(e.name)} gelöscht`;
    case 'board.archive': return `Board ${q(e.name)} archiviert`;
    case 'board.restore': return `Board ${q(e.name)} aus dem Archiv geholt`;
    case 'col.add': return `Spalte ${q(e.name)} angelegt`;
    case 'col.rename': return `Spalte umbenannt: ${q(e.from)} → ${q(e.to)}`;
    case 'col.delete': return `Spalte ${q(e.name)} gelöscht`;
    case 'col.limit': return e.to ? `Limit von ${q(e.name)} auf ${e.to} gesetzt` : `Limit von ${q(e.name)} entfernt`;
    case 'row.add': return `Zeile ${q(e.name)} angelegt`;
    case 'row.rename': return `Zeile umbenannt: ${q(e.from)} → ${q(e.to)}`;
    case 'row.delete': return `Zeile ${q(e.name)} gelöscht`;
    case 'card.add': return `Aufgabe ${q(e.name)} angelegt (${e.to})`;
    case 'card.rename': return `Aufgabe umbenannt: ${q(e.from)} → ${q(e.to)}`;
    case 'card.move': return `${q(e.name)} verschoben: ${e.from} → ${e.to}`;
    case 'card.notes': return `Notiz zu ${q(e.name)} geändert`;
    case 'card.color': return `Farbe von ${q(e.name)} geändert`;
    case 'card.archive': return `${q(e.name)} archiviert`;
    case 'card.restore': return `${q(e.name)} aus dem Archiv geholt`;
    case 'card.delete': return `Aufgabe ${q(e.name)} gelöscht`;
    case 'check.add': return `${q(e.name)}: Punkt ${q(e.to)} hinzugefügt`;
    case 'check.edit': return `${q(e.name)}: Punkt geändert in ${q(e.to)}`;
    case 'check.done': return `${q(e.name)}: ${q(e.to)} erledigt`;
    case 'check.undone': return `${q(e.name)}: ${q(e.to)} wieder offen`;
    case 'check.delete': return `${q(e.name)}: Punkt ${q(e.to)} entfernt`;
    case 'sync.offline': return 'Offline-Änderungen abgeglichen';
    case 'state.restore': return `Sicherung ${q(e.name)} wiederhergestellt`;
    case 'sync.conflict':
      if (e.deletedElsewhere) return `${q(e.name)} wurde auf einem anderen Gerät gelöscht, hier aber geändert – behalten`;
      if (e.deletedHere) return `${q(e.name)} wurde hier gelöscht, auf einem anderen Gerät aber geändert – behalten`;
      return `${q(e.name)} auf zwei Geräten geändert – neuere Fassung übernommen`;
    default: return e.type;
  }
}

/** Gerätename für den Verlauf – je Browser einstellbar */
const DEVICE_KEY = 'projecthub-device';

function guessDeviceName() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows-PC';
  if (/Macintosh/.test(ua)) return 'Mac';
  return 'Browser';
}

function deviceName() {
  try { return localStorage.getItem(DEVICE_KEY) || guessDeviceName(); } catch { return guessDeviceName(); }
}

function setDeviceName(name) {
  try { localStorage.setItem(DEVICE_KEY, name.trim() || guessDeviceName()); } catch { /* nicht kritisch */ }
}
