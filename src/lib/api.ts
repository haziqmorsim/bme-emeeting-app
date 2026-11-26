// Mutations for people, meeting functions, meetings, actions and comments.
// Every write goes to Supabase first; RLS in the database is the real access control.
import { supabase } from './supabase';
import { app, db } from './store.svelte';
import { toast } from './ui.svelte';
import { PC_PALETTE, PIC_IGNORE, uuid } from './utils';
import type { Action, ActionComment, FunctionRole, Meeting, Person, Status } from './types';

/** Fire-and-forget audit trail entry. */
export function logEvent(kind: string, record: string, detail = ''): void {
	if (!app.me) return;
	void supabase.from('audit_log').insert({ actor_id: app.me.id, kind, record, detail }).then(() => {});
}

export function denied(msg = 'Only the meeting Secretary can type or change the minutes.'): false {
	toast(msg, true);
	return false;
}

// ---------------------------------------------------------------- people
export function nextColor(): string {
	const used = new Set(app.people.map((p) => p.color));
	return PC_PALETTE.find((c) => !used.has(c)) ?? PC_PALETTE[app.people.length % PC_PALETTE.length];
}

export function makeInitials(name: string): string {
	const base =
		String(name).split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 4) || 'NEW';
	let v = base;
	let n = 2;
	while (app.people.some((p) => (p.initial || '').toUpperCase() === v)) v = base + n++;
	return v;
}

export async function createPerson(input: { name: string; initial?: string; email?: string }): Promise<Person | null> {
	if (!app.isSysAdmin) {
		denied('System Admin only.');
		return null;
	}
	const name = input.name.trim();
	if (!name) return null;
	const row = {
		name,
		initial: (input.initial?.trim() || makeInitials(name)).toUpperCase(),
		email: input.email?.trim() || null,
		access: 'User',
		color: nextColor()
	};
	const p = (await db(supabase.from('people').insert(row).select().single())) as Person;
	app.people = [...app.people, p].sort((a, b) => a.name.localeCompare(b.name));
	logEvent('Person created', p.id, p.name);
	return p;
}

export async function updatePerson(id: string, patch: Partial<Pick<Person, 'name' | 'initial' | 'email' | 'access' | 'color'>>): Promise<void> {
	if (!app.isSysAdmin) return void denied('System Admin only.');
	const p = app.person(id);
	if (!p) return;
	if (patch.name !== undefined && !patch.name.trim()) return void toast('Name cannot be blank.', true);
	if (patch.email !== undefined && p.email && !(patch.email ?? '').trim()) return void toast('Email cannot be cleared once set.', true);
	if (patch.access && patch.access !== 'Admin' && p.access === 'Admin' && app.people.filter((x) => x.access === 'Admin').length <= 1)
		return void toast('At least one System Admin is required.', true);
	if (patch.access && patch.access !== 'Admin' && id === app.me?.id && !confirm('Remove your own System Admin access?')) return;
	const clean: Record<string, unknown> = { ...patch };
	if (typeof clean.email === 'string') clean.email = (clean.email as string).trim() || null;
	if (patch.email) clean.auto_added = false;
	const updated = (await db(supabase.from('people').update(clean).eq('id', id).select().single())) as Person;
	Object.assign(p, updated);
	if (id === app.me?.id) app.me = { ...updated };
	logEvent('Person updated', id, Object.keys(patch).join(', '));
}

/** Auto-add a person typed into a PIC box (Secretary). Joins the current function. */
export async function autoAddPerson(name: string, initial?: string): Promise<Person> {
	const clean = name.replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase());
	const p = (await db(
		supabase
			.from('people')
			.insert({
				name: clean,
				initial: (initial || makeInitials(clean)).toUpperCase(),
				email: null,
				access: 'User',
				color: nextColor(),
				auto_added: true
			})
			.select()
			.single()
	)) as Person;
	app.people = [...app.people, p].sort((a, b) => a.name.localeCompare(b.name));
	await ensureMember(p.id);
	logEvent('Person auto-added', p.id, clean);
	return p;
}

async function ensureMember(pid: string): Promise<void> {
	const fid = app.currentFnId;
	if (!fid || app.members.some((m) => m.function_id === fid && m.person_id === pid)) return;
	await db(supabase.from('function_members').insert({ function_id: fid, person_id: pid, role: 'Member' }));
	app.members = [...app.members, { function_id: fid, person_id: pid, role: 'Member' }];
}

function matchPerson(tok: string): Person | null {
	const t = tok.toLowerCase();
	const exact =
		app.people.find((x) => (x.initial || '').toLowerCase() === t) ??
		app.people.find((x) => (x.name || '').toLowerCase() === t);
	if (exact) return exact;
	const word = app.people.filter((x) => (x.name || '').toLowerCase().split(/\s+/).includes(t));
	if (word.length === 1) return word[0];
	const starts = app.people.filter((x) => (x.name || '').toLowerCase().startsWith(t) && t.length >= 4);
	return starts.length === 1 ? starts[0] : null;
}

/**
 * Resolve typed PIC text ("AB, John Tan") to people; unknown names are added to
 * the People Master (prompting for a full name when only initials were typed).
 */
export async function resolvePeople(text: string): Promise<{ ids: string[]; keep: string[]; added: Person[] }> {
	const ids: string[] = [];
	const keep: string[] = [];
	const added: Person[] = [];
	const tokens = String(text || '').split(/[,;/&]+|\band\b/i).map((x) => x.trim()).filter(Boolean);
	for (const tok of tokens) {
		if (PIC_IGNORE.includes(tok.toLowerCase())) {
			keep.push(tok);
			continue;
		}
		let p = matchPerson(tok);
		if (!p) {
			if (!/\s/.test(tok) && tok.length <= 4) {
				const full = prompt(`"${tok}" is not in the People Master.\nEnter the person's full name to add them (or Cancel to skip):`, '');
				if (!full || !full.trim()) {
					keep.push(tok);
					continue;
				}
				p = matchPerson(full.trim());
				if (!p) {
					const free = !app.people.some((x) => (x.initial || '').toUpperCase() === tok.toUpperCase());
					p = await autoAddPerson(full.trim(), free ? tok.toUpperCase() : undefined);
					added.push(p);
				}
			} else {
				p = await autoAddPerson(tok);
				added.push(p);
			}
		}
		await ensureMember(p.id);
		if (!ids.includes(p.id)) ids.push(p.id);
	}
	return { ids, keep, added };
}

export async function deletePersonCheck(pid: string): Promise<boolean> {
	const { data } = await supabase.rpc('person_is_assigned', { pid });
	if (data) {
		toast('This person is assigned to minutes, actions or a meeting chair. Remove those assignments before deleting.', true);
		return false;
	}
	return true;
}

// ---------------------------------------------------------------- meeting functions
export async function createFunction(name: string): Promise<void> {
	if (!app.isSysAdmin || !app.me) return void denied('System Admin only.');
	name = name.trim();
	if (!name) return;
	if (app.functions.some((f) => f.name.toLowerCase() === name.toLowerCase())) return void toast('A function with this name already exists.', true);
	const f = await db(supabase.from('meeting_functions').insert({ name }).select().single());
	await db(supabase.from('function_members').insert({ function_id: f.id, person_id: app.me.id, role: 'Secretary' }));
	logEvent('Function created', f.id, name);
	await app.loadDirectory();
	if (!app.currentFnId) await app.switchFunction(f.id);
}

export async function renameFunction(fid: string, name: string): Promise<void> {
	name = name.trim();
	if (!app.isSysAdmin || !name) return;
	await db(supabase.from('meeting_functions').update({ name }).eq('id', fid));
	const f = app.functions.find((x) => x.id === fid);
	if (f) f.name = name;
	logEvent('Function renamed', fid, name);
}

export async function deleteFunction(fid: string, contentCount: number): Promise<void> {
	const f = app.functions.find((x) => x.id === fid);
	if (!app.isSysAdmin || !f) return;
	if (app.functions.length <= 1) return void toast('At least one function is required.', true);
	if (contentCount) return void toast('This function still has meetings or recycle-bin items. Move or permanently delete them first.', true);
	if (!confirm(`Delete function "${f.name}"?`)) return;
	await db(supabase.from('meeting_functions').delete().eq('id', fid));
	logEvent('Function deleted', fid, f.name);
	await app.loadDirectory();
	if (app.currentFnId === fid) {
		app.currentFnId = app.myFunctions[0]?.id ?? '';
		await app.loadFunctionData();
	}
}

export async function setMember(fid: string, pid: string, on: boolean): Promise<void> {
	if (!app.isSysAdmin) return;
	const f = app.functions.find((x) => x.id === fid);
	if (on) {
		if (app.members.some((m) => m.function_id === fid && m.person_id === pid)) return;
		await db(supabase.from('function_members').insert({ function_id: fid, person_id: pid, role: 'Member' }));
		app.members = [...app.members, { function_id: fid, person_id: pid, role: 'Member' }];
	} else {
		if (pid === app.me?.id && !confirm(`Remove yourself from "${f?.name}"? You will no longer see its meetings.`)) return;
		await db(supabase.from('function_members').delete().eq('function_id', fid).eq('person_id', pid));
		app.members = app.members.filter((m) => !(m.function_id === fid && m.person_id === pid));
		if (pid === app.me?.id && app.currentFnId === fid) {
			app.currentFnId = app.myFunctions[0]?.id ?? '';
			await app.loadFunctionData();
		}
	}
	logEvent(on ? 'Function member added' : 'Function member removed', fid, app.personName(pid));
}

export async function setMemberRole(fid: string, pid: string, role: FunctionRole): Promise<void> {
	if (!app.isSysAdmin) return;
	await db(supabase.from('function_members').update({ role }).eq('function_id', fid).eq('person_id', pid));
	const m = app.members.find((x) => x.function_id === fid && x.person_id === pid);
	if (m) m.role = role;
	logEvent('Function role changed', fid, app.personName(pid) + ' → ' + role);
}

export async function setAllMembers(fid: string, on: boolean): Promise<void> {
	const f = app.functions.find((x) => x.id === fid);
	if (!app.isSysAdmin || !f) return;
	if (on) {
		const missing = app.people
			.filter((p) => !app.members.some((m) => m.function_id === fid && m.person_id === p.id))
			.map((p) => ({ function_id: fid, person_id: p.id, role: 'Member' as const }));
		if (missing.length) await db(supabase.from('function_members').insert(missing));
	} else {
		if (!confirm(`Remove all members except yourself from "${f.name}"?`)) return;
		await db(supabase.from('function_members').delete().eq('function_id', fid).neq('person_id', app.me!.id));
	}
	await app.loadDirectory();
}

// ---------------------------------------------------------------- meetings
export async function createMeeting(input: { title: string; date: string; chair: string; agenda: string }): Promise<void> {
	if (!app.isSecretary) return void denied();
	const title = input.title.trim();
	if (!title) return void toast('Enter a meeting title', true);
	const m = (await db(
		supabase
			.from('meetings')
			.insert({
				function_id: app.currentFnId,
				title,
				meeting_date: input.date || new Date().toISOString().slice(0, 10),
				chair_id: input.chair || null,
				agenda: input.agenda,
				created_by: app.me?.id
			})
			.select()
			.single()
	)) as Meeting;
	app.meetings = [...app.meetings, m];
	logEvent('Meeting created', m.id, m.title);
	await app.setActiveMeeting(m.id);
}

export async function updateMeeting(id: string, patch: Partial<Pick<Meeting, 'title' | 'meeting_date' | 'status' | 'agenda' | 'minutes_html' | 'chair_id'>>, quiet = false): Promise<void> {
	if (!app.isSecretary) return void denied();
	const m = app.meeting(id);
	if (!m) return;
	if (patch.meeting_date !== undefined && !patch.meeting_date) return void toast('Please select a meeting date.', true);
	if (patch.title !== undefined && !patch.title.trim()) return void toast('Meeting title cannot be blank.', true);
	await db(supabase.from('meetings').update(patch).eq('id', id));
	Object.assign(m, patch);
	if (!quiet) logEvent('Meeting updated', id, Object.keys(patch).join(', '));
}

const meetingTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Debounced autosave for agenda / freeform notes while typing. */
export function persistMeetingText(id: string, field: 'agenda' | 'minutes_html', value: string): void {
	const m = app.meeting(id);
	if (!m || !app.isSecretary) return;
	m[field] = value;
	const key = id + field;
	clearTimeout(meetingTimers.get(key));
	meetingTimers.set(
		key,
		setTimeout(() => {
			meetingTimers.delete(key);
			void supabase.from('meetings').update({ [field]: value }).eq('id', id).then(({ error }) => {
				if (error) toast('Autosave failed: ' + error.message, true);
			});
		}, 700)
	);
}

export async function moveMeetingToFunction(mid: string, fid: string): Promise<void> {
	const m = app.meeting(mid);
	const target = app.functions.find((f) => f.id === fid);
	if (!m || !target || m.function_id === fid) return;
	if (app.roleIn(m.function_id) !== 'Secretary' || app.roleIn(fid) !== 'Secretary')
		return void toast('You must be Secretary of both functions to move a meeting.', true);
	const fromName = app.functions.find((f) => f.id === m.function_id)?.name ?? 'the current function';
	if (!confirm(`Move "${m.title}" to ${target.name}?\n\nMembers of ${fromName} who are not in ${target.name} will lose access to this meeting, its actions and attachments.`))
		return;
	const rowIds = (await db(supabase.from('minute_rows').select('id').eq('meeting_id', mid))) as { id: string }[];
	await db(supabase.from('actions').update({ function_id: fid }).eq('meeting_id', mid));
	if (rowIds.length)
		await db(supabase.from('attachments').update({ function_id: fid }).in('row_id', rowIds.map((r) => r.id)));
	await db(supabase.from('recycle_bin').update({ function_id: fid }).eq('meeting_id', mid).eq('item_type', 'point'));
	await db(supabase.from('meetings').update({ function_id: fid }).eq('id', mid));
	logEvent('Meeting moved to function', mid, fromName + ' → ' + target.name);
	await app.loadFunctionData();
	toast(`Moved to ${target.name}. Switch function (top right) to see it.`);
}

/** Append an imported Teams transcript (escaped) to the freeform notes. */
export async function importTranscript(mid: string, file: File): Promise<void> {
	if (!app.isSecretary) return void denied();
	const m = app.meeting(mid);
	if (!m) return;
	const raw = (await file.text()).slice(0, 250000);
	if (!raw.trim()) return void toast('Transcript is empty', true);
	if (!confirm('Append this transcript to the meeting notes? It will be labelled as unverified transcript text.')) return;
	const escd = raw.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
	const block =
		'<h3>Imported Teams transcript (unverified)</h3><p><em>Imported ' + new Date().toLocaleString() +
		'; verify speaker attribution and decisions before approval.</em></p><pre style="white-space:pre-wrap;font:inherit;background:#f3f6fb;padding:12px;border-radius:8px">' +
		escd + '</pre>';
	await updateMeeting(mid, { minutes_html: (m.minutes_html || '') + block }, true);
	logEvent('Transcript imported', mid, file.name);
	toast('Transcript appended to the additional notes.');
}

// ---------------------------------------------------------------- actions
export async function createAction(input: { title: string; owner_ids: string[]; due_date: string; unit: string; details: string; meeting_id?: string | null }): Promise<void> {
	if (!app.isSecretary) return void denied();
	const title = input.title.trim();
	if (!title) return;
	const a = (await db(
		supabase
			.from('actions')
			.insert({
				function_id: app.currentFnId,
				meeting_id: input.meeting_id || null,
				title,
				owner_ids: input.owner_ids,
				due_date: input.due_date || null,
				unit: input.unit,
				details: input.details,
				status: 'Not Started'
			})
			.select()
			.single()
	)) as Action;
	app.actions = [...app.actions, a];
	logEvent('Created', a.id, 'actions');
}

export async function updateAction(id: string, patch: Partial<Pick<Action, 'status' | 'due_date' | 'owner_ids' | 'details' | 'title' | 'unit'>>): Promise<void> {
	const a = app.actions.find((x) => x.id === id);
	if (!a) return;
	const statusOnly = Object.keys(patch).every((k) => k === 'status');
	if (!app.isSecretary && !(statusOnly && app.isActionOwner(a)))
		return void denied('Only the Secretary can change this. Named owners may update the status of their own actions.');
	const before = a.status;
	await db(supabase.from('actions').update(patch).eq('id', id));
	Object.assign(a, patch);
	if (patch.status) logEvent('Updated', id, 'status: ' + before + ' → ' + patch.status);
	else logEvent('Updated', id, Object.keys(patch).join(', '));
}

export async function postActionComment(actionId: string, text: string, authorId?: string): Promise<void> {
	const a = app.actions.find((x) => x.id === actionId);
	if (!a || !app.me) return;
	if (!app.isSecretary && !app.isActionOwner(a)) return void denied('Only the action owner or the Secretary can comment.');
	const author = app.isSecretary && authorId ? authorId : app.me.id;
	const c = (await db(
		supabase.from('action_comments').insert({ action_id: actionId, author_id: author, content: text.trim() }).select().single()
	)) as ActionComment;
	app.comments = [...app.comments, c];
	logEvent('Comment added', actionId, app.personName(author));
}

export function isOpen(status: Status): boolean {
	return status !== 'Completed' && status !== 'N/A';
}

export { uuid };
