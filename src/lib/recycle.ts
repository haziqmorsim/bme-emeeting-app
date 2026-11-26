// Recycle Bin: deleting moves a snapshot into public.recycle_bin so it can be
// undone or restored later. Purging deletes it (and any stored files) for good.
import { supabase, ATTACHMENT_BUCKET } from './supabase';
import { app, db } from './store.svelte';
import { hideUndo, showUndo, toast, ui } from './ui.svelte';
import { denied, deletePersonCheck, logEvent } from './api';
import { flushRowPatches, persistStructure } from './minutes-api';
import { branchEnd, pointLabel, rowDb } from './minutes';
import { fmt } from './utils';
import type { Action, ActionComment, Attachment, BinEntry, FunctionMember, Meeting, MinuteRow, Person, RowUpdate } from './types';

interface PointPayload {
	rows: MinuteRow[];
	prevId: string;
	nextId: string;
}
interface MeetingPayload {
	meeting: Meeting;
	rows: MinuteRow[];
	actionIds: string[];
}

function plain<T>(x: T): T {
	return JSON.parse(JSON.stringify(x));
}

async function toBin(entry: Omit<BinEntry, 'id' | 'deleted_at' | 'deleted_by'>): Promise<BinEntry> {
	const saved = (await db(
		supabase.from('recycle_bin').insert({ ...entry, deleted_by: app.me?.id ?? null }).select().single()
	)) as BinEntry;
	app.bin = [saved, ...app.bin];
	return saved;
}

// ---------------------------------------------------------------- delete
export async function deleteMinuteBranch(rid: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	await flushRowPatches();
	const m = app.meeting(app.rowsMeetingId);
	const rows = app.rows;
	const i = rows.findIndex((r) => r.id === rid);
	if (!m || i < 0) return;
	const end = branchEnd(rows, i);
	const count = end - i;
	if (!confirm(`Delete this point${count > 1 ? ' and its ' + (count - 1) + ' nested point(s)' : ''}?\n\nYou can undo this or restore it later from the Recycle Bin.`))
		return;
	const branch = plain(rows.slice(i, end));
	const payload: PointPayload = { rows: branch, prevId: rows[i - 1]?.id ?? '', nextId: rows[end]?.id ?? '' };
	const entry = await toBin({
		function_id: m.function_id,
		item_type: 'point',
		label: pointLabel(rows, rows[i]),
		meeting_id: m.id,
		meeting_title: m.title,
		nested_count: count,
		payload
	});
	await db(supabase.from('minute_rows').delete().in('id', branch.map((r) => r.id)));
	rows.splice(i, count);
	await persistStructure();
	logEvent('Minute branch deleted (recycle bin)', rid, count + ' row(s)');
	showUndo({ binId: entry.id, label: entry.label, nested: count });
}

export async function deleteMeeting(mid: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const m = app.meeting(mid);
	if (!m) return;
	if (!confirm('Delete this meeting?\n\nYou can undo this or restore it later from the Recycle Bin.')) return;
	const rows = await app.fetchRows(mid);
	const payload: MeetingPayload = {
		meeting: plain(m),
		rows: plain(rows),
		actionIds: app.actions.filter((a) => a.meeting_id === mid).map((a) => a.id)
	};
	const entry = await toBin({
		function_id: m.function_id,
		item_type: 'meeting',
		label: `${m.title} · ${fmt(m.meeting_date)}`,
		meeting_id: m.id,
		meeting_title: m.title,
		nested_count: 1,
		payload
	});
	await db(supabase.from('meetings').delete().eq('id', mid));
	app.meetings = app.meetings.filter((x) => x.id !== mid);
	for (const a of app.actions) if (a.meeting_id === mid) a.meeting_id = null;
	if (app.activeMeetingId === mid || app.rowsMeetingId === mid) await app.setActiveMeeting(app.meetings.at(-1)?.id ?? null);
	logEvent('Deleted (recycle bin)', mid, 'meetings');
	showUndo({ binId: entry.id, label: entry.label, nested: 1 });
}

export async function deleteAction(aid: string): Promise<void> {
	if (!app.isSecretary) return void denied();
	const a = app.actions.find((x) => x.id === aid);
	if (!a) return;
	if (!confirm('Delete this action?\n\nYou can undo this or restore it later from the Recycle Bin.')) return;
	const entry = await toBin({
		function_id: a.function_id,
		item_type: 'action',
		label: a.title,
		meeting_id: null,
		meeting_title: app.meeting(a.meeting_id)?.title ?? '',
		nested_count: 1,
		payload: { action: plain(a), comments: plain(app.comments.filter((c) => c.action_id === aid)) }
	});
	await db(supabase.from('actions').delete().eq('id', aid));
	app.actions = app.actions.filter((x) => x.id !== aid);
	app.comments = app.comments.filter((c) => c.action_id !== aid);
	logEvent('Deleted (recycle bin)', aid, 'actions');
	showUndo({ binId: entry.id, label: entry.label, nested: 1 });
}

export async function deletePerson(pid: string): Promise<void> {
	if (!app.isSysAdmin) return void denied('System Admin only.');
	const p = app.person(pid);
	if (!p) return;
	if (pid === app.me?.id) return void toast('You cannot delete yourself.', true);
	if (!(await deletePersonCheck(pid))) return;
	if (!confirm(`Delete ${p.name}?\n\nYou can undo this or restore it later from the Recycle Bin.`)) return;
	const entry = await toBin({
		function_id: null,
		item_type: 'person',
		label: p.name,
		meeting_id: null,
		meeting_title: '',
		nested_count: 1,
		payload: { person: plain(p), memberships: plain(app.members.filter((m) => m.person_id === pid)) }
	});
	await db(supabase.from('people').delete().eq('id', pid));
	app.people = app.people.filter((x) => x.id !== pid);
	app.members = app.members.filter((m) => m.person_id !== pid);
	logEvent('Deleted (recycle bin)', pid, 'people');
	showUndo({ binId: entry.id, label: entry.label, nested: 1 });
}

// ---------------------------------------------------------------- restore
async function insertRowsWithChildren(rows: MinuteRow[]): Promise<void> {
	if (!rows.length) return;
	await db(supabase.from('minute_rows').insert(rows.map(rowDb)));
	const updates: RowUpdate[] = rows.flatMap((r) => r.row_updates ?? []);
	const atts: Attachment[] = rows.flatMap((r) => r.attachments ?? []);
	if (updates.length) await db(supabase.from('row_updates').insert(updates));
	if (atts.length) await db(supabase.from('attachments').insert(atts));
}

async function restorePoint(e: BinEntry): Promise<boolean> {
	const p = e.payload as PointPayload;
	if (!app.meeting(e.meeting_id)) {
		toast(`The meeting "${e.meeting_title}" no longer exists. Restore the meeting from the Recycle Bin first, then restore this point.`, true, 9000);
		return false;
	}
	if (app.rowsMeetingId !== e.meeting_id) await app.setActiveMeeting(e.meeting_id);
	const rows = app.rows;
	const existing = new Set(rows.map((r) => r.id));
	const branch = plain(p.rows).filter((r) => !existing.has(r.id));
	if (!branch.length) {
		toast('This point is already in the minutes.');
		return true;
	}
	const root = branch[0];
	if (root.parent_id && !existing.has(root.parent_id)) {
		root.parent_id = null;
		root.kind = 'main';
	}
	const anc = new Set<string>();
	let a = root.parent_id;
	while (a && !anc.has(a)) {
		anc.add(a);
		a = rows.find((r) => r.id === a)?.parent_id ?? null;
	}
	let pos: number;
	const pi = rows.findIndex((r) => r.id === p.prevId);
	const ni = rows.findIndex((r) => r.id === p.nextId);
	if (pi >= 0) {
		const prev = rows[pi];
		pos = prev.kind === 'section' || anc.has(prev.id) ? pi + 1 : branchEnd(rows, pi);
		while (pos < rows.length && rows[pos].kind !== 'section' && rows[pos].parent_id && !anc.has(rows[pos].parent_id!)) pos++;
	} else if (ni >= 0) pos = ni;
	else if (root.parent_id) pos = branchEnd(rows, rows.findIndex((r) => r.id === root.parent_id));
	else pos = rows.length;
	branch.forEach((r, k) => (r.position = pos + k));
	await insertRowsWithChildren(branch);
	rows.splice(pos, 0, ...branch);
	app.setCollapsed([...anc], false);
	await persistStructure();
	ui.flashRowId = root.id;
	return true;
}

async function restoreMeeting(e: BinEntry): Promise<boolean> {
	const p = e.payload as MeetingPayload;
	if (app.meeting(p.meeting.id)) {
		toast('This meeting already exists.');
		return true;
	}
	await db(supabase.from('meetings').insert({ ...p.meeting, function_id: e.function_id }));
	await insertRowsWithChildren(p.rows ?? []);
	if (p.actionIds?.length) await db(supabase.from('actions').update({ meeting_id: p.meeting.id }).in('id', p.actionIds));
	await app.loadFunctionData();
	return true;
}

async function restoreAction(e: BinEntry): Promise<boolean> {
	const { action, comments } = e.payload as { action: Action; comments: ActionComment[] };
	if (app.actions.some((a) => a.id === action.id)) return true;
	await db(supabase.from('actions').insert({ ...action, meeting_id: app.meeting(action.meeting_id) ? action.meeting_id : null }));
	if (comments?.length) await db(supabase.from('action_comments').insert(comments));
	await app.reloadActions();
	return true;
}

async function restorePerson(e: BinEntry): Promise<boolean> {
	const { person, memberships } = e.payload as { person: Person; memberships: FunctionMember[] };
	if (app.person(person.id)) return true;
	await db(supabase.from('people').insert(person));
	const valid = (memberships ?? []).filter((m) => app.functions.some((f) => f.id === m.function_id));
	if (valid.length) await db(supabase.from('function_members').insert(valid));
	await app.loadDirectory();
	return true;
}

export async function restoreFromBin(binId: string): Promise<void> {
	const e = app.bin.find((x) => x.id === binId);
	if (!e) return;
	const allowed = e.item_type === 'person' ? app.isSysAdmin : app.isSecretary;
	if (!allowed) return void denied('Only the Secretary (or System Admin for people) can restore items.');
	let ok = false;
	try {
		if (e.item_type === 'point') ok = await restorePoint(e);
		else if (e.item_type === 'meeting') ok = await restoreMeeting(e);
		else if (e.item_type === 'action') ok = await restoreAction(e);
		else ok = await restorePerson(e);
	} catch {
		return; // db() already reported the error
	}
	if (!ok) return;
	await db(supabase.from('recycle_bin').delete().eq('id', binId));
	app.bin = app.bin.filter((x) => x.id !== binId);
	hideUndo();
	logEvent('Restored from recycle bin', binId, e.item_type + ': ' + e.label);
	toast('Restored: ' + e.label);
}

function storedFiles(e: BinEntry): string[] {
	const rows: MinuteRow[] = e.item_type === 'point' || e.item_type === 'meeting' ? (e.payload?.rows ?? []) : [];
	return rows.flatMap((r) => (r.attachments ?? []).map((a) => a.storage_path));
}

export async function purgeFromBin(binId: string, ask = true): Promise<void> {
	const e = app.bin.find((x) => x.id === binId);
	if (!e) return;
	if (ask && !confirm(`Permanently delete "${e.label}"? This cannot be undone.`)) return;
	const files = storedFiles(e);
	if (files.length) await supabase.storage.from(ATTACHMENT_BUCKET).remove(files);
	await db(supabase.from('recycle_bin').delete().eq('id', binId));
	app.bin = app.bin.filter((x) => x.id !== binId);
	logEvent('Permanently deleted', binId, e.label);
}

export async function emptyBin(): Promise<void> {
	const list = app.bin.filter((e) => (e.item_type === 'person' ? app.isSysAdmin : app.isSecretary));
	if (!list.length) return;
	if (!confirm(`Permanently delete all ${list.length} item(s) shown in the Recycle Bin? This cannot be undone.`)) return;
	for (const e of list) await purgeFromBin(e.id, false);
	logEvent('Recycle bin emptied', 'bin', String(list.length));
}
