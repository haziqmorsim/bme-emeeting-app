// Structured minutes: row edits, hierarchy changes, PIC updates, delegation and
// synchronisation to the master action tracker.
import { supabase } from './supabase';
import { app, db, normaliseRows } from './store.svelte';
import { toast } from './ui.svelte';
import { denied, logEvent, resolvePeople } from './api';
import { branchEnd, pointEnd, rowDb, siblingIndices } from './minutes';
import { PIC_IGNORE, uniq, uuid } from './utils';
import type { Action, MinuteRow, RowKind, RowType, RowUpdate, Status } from './types';

function findRow(rid: string): MinuteRow | undefined {
	return app.rows.find((r) => r.id === rid);
}

/** Persist order, parent and kind of every row in the active meeting. */
export async function persistStructure(): Promise<void> {
	const mid = app.rowsMeetingId;
	if (!mid) return;
	normaliseRows(app.rows);
	app.rows.forEach((r, i) => (r.position = i));
	const payload = app.rows.map((r) => ({ id: r.id, meeting_id: mid, position: r.position, parent_id: r.parent_id, kind: r.kind }));
	if (payload.length) await db(supabase.from('minute_rows').upsert(payload, { onConflict: 'id' }));
}

// ---------------------------------------------------------------- debounced text edits
const pending = new Map<string, Record<string, unknown>>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;

export function queueRowPatch(rid: string, patch: Record<string, unknown>): void {
	pending.set(rid, { ...(pending.get(rid) ?? {}), ...patch });
	clearTimeout(flushTimer);
	flushTimer = setTimeout(() => void flushRowPatches(), 600);
}

export async function flushRowPatches(): Promise<void> {
	clearTimeout(flushTimer);
	const work = [...pending.entries()];
	pending.clear();
	for (const [rid, patch] of work) {
		const { error } = await supabase.from('minute_rows').update(patch).eq('id', rid);
		if (error) toast('Autosave failed: ' + error.message, true, 8000);
	}
}

/** Text-like fields typed by the Secretary (title, discussion, PIC text, deadline, emails). */
export function setRowText(rid: string, key: 'title' | 'content' | 'emails' | 'pic', value: string): void {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r) return;
	r[key] = value;
	queueRowPatch(rid, { [key]: value });
}

export async function setRowDue(rid: string, value: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r) return;
	r.due_date = value || null;
	await db(supabase.from('minute_rows').update({ due_date: r.due_date }).eq('id', rid));
}

// ---------------------------------------------------------------- type & status
async function addRowUpdate(r: MinuteRow, kind: RowUpdate['kind'], content: string, to: string | null = null): Promise<void> {
	if (!app.me) return;
	const u = (await db(
		supabase.from('row_updates').insert({ row_id: r.id, by_person: app.me.id, kind, to_person: to, content }).select().single()
	)) as RowUpdate;
	r.row_updates.push(u);
}

async function syncLinkedStatus(r: MinuteRow): Promise<void> {
	const a = app.linkedAction(r.id);
	if (a && a.status !== r.status) {
		const { error } = await supabase.from('actions').update({ status: r.status }).eq('id', a.id);
		if (!error) a.status = r.status;
	}
}

export async function setRowType(rid: string, type: RowType): Promise<void> {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r) return;
	const before = r.status;
	const status: Status = type === 'Action - Closed' ? 'Completed' : type === 'Action' ? (r.status === 'N/A' ? 'Not Started' : r.status) : 'N/A';
	await db(supabase.from('minute_rows').update({ type, status }).eq('id', rid));
	r.type = type;
	r.status = status;
	if (before !== status) await addRowUpdate(r, 'Status', `Status: ${before} → ${status}`);
	await syncLinkedStatus(r);
}

export async function setRowStatus(rid: string, status: Status): Promise<void> {
	const r = findRow(rid);
	if (!r) return;
	if (!app.canUpdateRow(r)) return void denied('Only the named PIC, a delegate or the Secretary can update this point.');
	const before = r.status;
	if (before === status) return;
	await db(supabase.from('minute_rows').update({ status }).eq('id', rid));
	r.status = status;
	await addRowUpdate(r, 'Status', `Status: ${before} → ${status}`);
	await syncLinkedStatus(r);
	logEvent('Point status', rid, before + ' → ' + status);
}

// ---------------------------------------------------------------- owners / PIC
async function applyOwners(r: MinuteRow, ids: string[], keep: string[] = []): Promise<void> {
	const emails = app.ownerEmails(ids);
	const pic = [app.initials(ids), ...keep].filter(Boolean).join(', ');
	await db(supabase.from('minute_rows').update({ owner_ids: ids, emails, pic }).eq('id', r.id));
	r.owner_ids = ids;
	r.emails = emails;
	r.pic = pic;
	const a = app.linkedAction(r.id);
	if (a) {
		const owners = uniq([...ids, ...r.delegate_ids]);
		const { error } = await supabase.from('actions').update({ owner_ids: owners }).eq('id', a.id);
		if (!error) a.owner_ids = owners;
	}
}

export async function setRowOwners(rid: string, ids: string[]): Promise<void> {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r) return;
	const keep = r.pic.split(',').map((x) => x.trim()).filter((x) => PIC_IGNORE.includes(x.toLowerCase()));
	await applyOwners(r, ids, keep);
	logEvent('Owners updated', rid, ids.join('|'));
}

/** PIC text box: resolve initials/names, auto-adding unknown people. */
export async function picTyped(rid: string, text: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r) return;
	const { ids, keep, added } = await resolvePeople(text);
	await applyOwners(r, ids, keep);
	logEvent('PIC typed', rid, r.pic);
	if (added.length)
		toast(`Added to People Master: ${added.map((p) => `${p.name} (${p.initial})`).join(', ')}. Please complete their email in People Master.`);
}

export async function quickAddOwner(rid: string, text: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r || !text.trim()) return;
	const { ids, added } = await resolvePeople(text);
	const keep = r.pic.split(',').map((x) => x.trim()).filter((x) => PIC_IGNORE.includes(x.toLowerCase()));
	await applyOwners(r, uniq([...r.owner_ids, ...ids]), keep);
	if (added.length) toast(`Added to People Master: ${added.map((p) => `${p.name} (${p.initial})`).join(', ')}. Please complete their email.`);
}

// ---------------------------------------------------------------- PIC updates & delegation
export async function postPointUpdate(rid: string, text: string): Promise<boolean> {
	const r = findRow(rid);
	if (!r || !app.me) return false;
	if (!app.canUpdateRow(r)) return denied('Only the named PIC, a delegate or the Secretary can update this point.');
	text = text.trim();
	if (!text) {
		toast('Type your comment first.', true);
		return false;
	}
	await addRowUpdate(r, 'Comment', text);
	const a = app.linkedAction(rid);
	if (a) {
		const { data } = await supabase
			.from('action_comments')
			.insert({ action_id: a.id, author_id: app.me.id, content: text })
			.select()
			.single();
		if (data) app.comments = [...app.comments, data];
	}
	logEvent('PIC update', rid, app.me.name);
	return true;
}

export async function delegatePoint(rid: string, to: string, note: string): Promise<boolean> {
	const r = findRow(rid);
	if (!r || !app.me) return false;
	if (!app.canUpdateRow(r)) return denied('Only the named PIC, a delegate or the Secretary can delegate this point.');
	if (!to || !app.person(to)) {
		toast('Select a person.', true);
		return false;
	}
	if (app.rowAssignees(r).includes(to)) {
		toast(app.personName(to) + ' is already responsible for this point.', true);
		return false;
	}
	const delegates = [...r.delegate_ids, to];
	const em = app.person(to)?.email ?? '';
	const emails = em && !r.emails.includes(em) ? [r.emails, em].filter(Boolean).join('; ') : r.emails;
	await db(supabase.from('minute_rows').update({ delegate_ids: delegates, emails }).eq('id', rid));
	r.delegate_ids = delegates;
	r.emails = emails;
	await addRowUpdate(r, 'Delegation', note.trim(), to);
	const a = app.linkedAction(rid);
	if (a) {
		const owners = uniq([...a.owner_ids, to]);
		const { error } = await supabase.from('actions').update({ owner_ids: owners }).eq('id', a.id);
		if (!error) a.owner_ids = owners;
		const { data } = await supabase
			.from('action_comments')
			.insert({ action_id: a.id, author_id: app.me.id, content: 'Delegated to ' + app.personName(to) + (note.trim() ? ': ' + note.trim() : '') })
			.select()
			.single();
		if (data) app.comments = [...app.comments, data];
	}
	logEvent('Delegated', rid, app.me.name + ' → ' + app.personName(to));
	return true;
}

export async function removeDelegate(rid: string, pid: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r || !confirm('Remove delegation to ' + app.personName(pid) + '?')) return;
	const delegates = r.delegate_ids.filter((x) => x !== pid);
	await db(supabase.from('minute_rows').update({ delegate_ids: delegates }).eq('id', rid));
	r.delegate_ids = delegates;
	logEvent('Delegation removed', rid, app.personName(pid));
}

// ---------------------------------------------------------------- structure
function blankRow(kind: RowKind, parent: string | null): MinuteRow {
	return {
		id: uuid(),
		meeting_id: app.rowsMeetingId!,
		parent_id: parent,
		position: 0,
		kind,
		title: '',
		content: '',
		type: 'Info',
		status: 'N/A',
		owner_ids: [],
		delegate_ids: [],
		pic: '',
		emails: '',
		due_date: null,
		row_updates: [],
		attachments: []
	};
}

async function insertRowAt(row: MinuteRow, index: number): Promise<void> {
	app.rows.splice(index, 0, row);
	normaliseRows(app.rows);
	app.rows.forEach((r, i) => (r.position = i));
	await db(supabase.from('minute_rows').insert(rowDb(row)));
	await persistStructure();
	logEvent('Minute row added', row.id, row.kind);
	setTimeout(() => (document.querySelector(`[data-line="${row.id}"] textarea`) as HTMLTextAreaElement | null)?.focus(), 30);
}

/** + Main point / + Heading at the end, + Child under a point, + Main point under a heading. */
export async function addMinuteRow(kind: 'main' | 'section' | 'sub', afterId = ''): Promise<void> {
	if (!app.isSecretary) return void denied();
	if (!app.rowsMeetingId) return;
	const rows = app.rows;
	const anchor = afterId ? rows.find((r) => r.id === afterId) : undefined;
	if (kind === 'sub' && !anchor) return void toast('Use + Child beside the point you want to expand.', true);
	// expand the anchor and its ancestors so the new row is visible
	const open: string[] = [];
	let a: MinuteRow | undefined = anchor;
	while (a) {
		open.push(a.id);
		a = a.parent_id ? rows.find((x) => x.id === a!.parent_id) : undefined;
	}
	app.setCollapsed(open, false);
	const parent = kind === 'sub' && anchor && anchor.kind !== 'section' ? anchor.id : null;
	const row = blankRow(kind === 'section' ? 'section' : parent ? 'sub' : 'main', parent);
	const index = anchor ? (anchor.kind === 'section' ? pointEnd(rows, rows.indexOf(anchor)) : branchEnd(rows, rows.indexOf(anchor))) : rows.length;
	await insertRowAt(row, index);
}

export async function addMinuteSibling(rid: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const r = findRow(rid);
	if (!r) return;
	const row = blankRow(r.kind, r.parent_id);
	await insertRowAt(row, branchEnd(app.rows, app.rows.indexOf(r)));
}

export async function moveMinuteLevel(rid: string, direction: 1 | -1): Promise<void> {
	if (!app.isSecretary) return void denied();
	const rows = app.rows;
	const i = rows.findIndex((r) => r.id === rid);
	const r = rows[i];
	if (!r || r.kind === 'section') return;
	if (direction > 0) {
		let previous: MinuteRow | null = null;
		for (let j = i - 1; j >= 0; j--) {
			const x = rows[j];
			if (x.kind === 'section') break;
			if ((x.parent_id || '') === (r.parent_id || '')) {
				previous = x;
				break;
			}
		}
		if (!previous) return void toast('No previous point at the same level. Add a main point first.', true);
		r.parent_id = previous.id;
	} else {
		if (!r.parent_id) return;
		const p = rows.find((x) => x.id === r.parent_id)!;
		const end = branchEnd(rows, i);
		const branch = rows.splice(i, end - i);
		const target = branchEnd(rows, rows.indexOf(p));
		r.parent_id = p.parent_id || null;
		rows.splice(target, 0, ...branch);
	}
	r.kind = r.parent_id ? 'sub' : 'main';
	await persistStructure();
	logEvent('Minute level changed', rid, direction > 0 ? 'Indented' : 'Outdented');
}

export async function reorderMinute(rid: string, direction: 1 | -1): Promise<void> {
	if (!app.isSecretary) return void denied();
	const rows = app.rows;
	const i = rows.findIndex((r) => r.id === rid);
	if (i < 0) return;
	const siblings = siblingIndices(rows, rows[i]);
	const at = siblings.indexOf(i);
	const other = siblings[at + (direction < 0 ? -1 : 1)];
	if (other === undefined) return void toast(direction < 0 ? 'Already first at this level.' : 'Already last at this level.', true);
	const target = rows[other];
	const branch = rows.splice(i, pointEnd(rows, i) - i);
	const ti = rows.indexOf(target);
	const dest = direction < 0 ? ti : pointEnd(rows, ti);
	rows.splice(dest, 0, ...branch);
	await persistStructure();
	logEvent('Point reordered', rid, direction < 0 ? 'Up with descendants' : 'Down with descendants');
}

/** Move a point (with its children) under another point / heading, or to the end. */
export async function movePointTo(rid: string, targetId: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const rows = app.rows;
	const i = rows.findIndex((r) => r.id === rid);
	if (i < 0 || rows[i].kind === 'section') return;
	const end = branchEnd(rows, i);
	const branch = rows.slice(i, end);
	if (branch.some((r) => r.id === targetId)) return void toast('Cannot move a point under itself or its descendants.', true);
	const target = targetId ? rows.find((r) => r.id === targetId) : undefined;
	if (targetId && !target) return;
	rows.splice(i, end - i);
	const root = branch[0];
	root.parent_id = target && target.kind !== 'section' ? target.id : null;
	root.kind = root.parent_id ? 'sub' : 'main';
	const dest = target ? pointEnd(rows, rows.indexOf(target)) : rows.length;
	rows.splice(dest, 0, ...branch);
	if (target) app.setCollapsed([target.id], false);
	await persistStructure();
	logEvent('Point moved', rid, targetId || 'Main level');
}

// ---------------------------------------------------------------- sync to action tracker
export async function syncMinuteActions(): Promise<void> {
	if (!app.isSecretary) return void denied();
	const m = app.meeting(app.rowsMeetingId);
	if (!m) return;
	await flushRowPatches();
	let count = 0;
	for (const r of app.rows) {
		const linked = app.linkedAction(r.id);
		const isAction = r.type === 'Action' || r.type === 'Action - Closed';
		const title = (r.title.trim() || r.content.trim()).slice(0, 500);
		if (!isAction || !title) {
			if (linked && linked.status !== 'N/A') await db(supabase.from('actions').update({ status: 'N/A' }).eq('id', linked.id));
			continue;
		}
		const details = [
			r.title.trim() && r.content.trim() ? r.content.trim() : '',
			'From minutes: ' + m.title + (r.pic ? ' — PIC: ' + r.pic : '')
		].filter(Boolean).join('\n\n');
		const data: Partial<Action> = {
			title,
			details,
			owner_ids: uniq([...r.owner_ids, ...r.delegate_ids]),
			due_date: r.due_date || null,
			meeting_id: m.id,
			function_id: m.function_id,
			minute_row_id: r.id,
			status: r.type === 'Action - Closed' ? 'Completed' : r.status === 'N/A' ? 'N/A' : r.status
		};
		if (linked) await db(supabase.from('actions').update(data).eq('id', linked.id));
		else await db(supabase.from('actions').insert({ ...data, unit: '' }));
		count++;
	}
	logEvent('Minutes synced', m.id, count + ' action rows');
	await app.reloadActions();
	toast(count + ' action row(s) synchronised to the master tracker.');
}
