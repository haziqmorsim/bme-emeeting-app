// Central reactive application state, data loading and permission helpers.
import { supabase } from './supabase';
import { toast } from './ui.svelte';
import { FN_COLORS, OPEN_EXCLUDED, today } from './utils';
import type {
	Action, ActionComment, Attachment, BinEntry, FunctionMember, FunctionRole, Meeting,
	MeetingFunction, MinuteRow, Person, RowUpdate, Status
} from './types';

export type AppStatus = 'loading' | 'signed-out' | 'setup' | 'no-access' | 'ready';

const FN_KEY = 'bme_current_function_';
const MEETING_KEY = 'bme_active_meeting_';
const COLLAPSE_KEY = 'bme_collapsed_points';

/** Await a Supabase query; on error show a toast and throw. */
export async function db<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
	const { data, error } = await q;
	if (error) {
		toast('Error: ' + error.message, true, 8000);
		throw new Error(error.message);
	}
	return data;
}

function loadCollapsed(): Record<string, boolean> {
	try {
		return JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}');
	} catch {
		return {};
	}
}

class AppState {
	status = $state<AppStatus>('loading');
	authEmail = $state<string | null>(null);
	me = $state<Person | null>(null);

	people = $state<Person[]>([]);
	functions = $state<MeetingFunction[]>([]);
	members = $state<FunctionMember[]>([]);
	currentFnId = $state('');

	// Data of the current function only (P&C scoping)
	meetings = $state<Meeting[]>([]);
	actions = $state<Action[]>([]);
	comments = $state<ActionComment[]>([]);
	bin = $state<BinEntry[]>([]);

	activeMeetingId = $state<string | null>(null);
	rows = $state<MinuteRow[]>([]);
	rowsMeetingId = $state<string | null>(null);
	collapsed = $state<Record<string, boolean>>({});

	// ---------- derived helpers ----------
	get isSysAdmin(): boolean {
		return this.me?.access === 'Admin';
	}
	get myFunctions(): MeetingFunction[] {
		const pid = this.me?.id;
		return this.functions.filter((f) => this.members.some((m) => m.function_id === f.id && m.person_id === pid));
	}
	roleIn(fid: string): FunctionRole | '' {
		const pid = this.me?.id;
		return this.members.find((m) => m.function_id === fid && m.person_id === pid)?.role ?? '';
	}
	get role(): FunctionRole | '' {
		return this.roleIn(this.currentFnId);
	}
	/** Secretary of the current function: may type and structure the minutes. */
	get isSecretary(): boolean {
		return !!this.currentFnId && this.role === 'Secretary';
	}
	get currentFn(): MeetingFunction | undefined {
		return this.functions.find((f) => f.id === this.currentFnId);
	}
	membersOf(fid: string): Person[] {
		const ids = new Set(this.members.filter((m) => m.function_id === fid).map((m) => m.person_id));
		return this.people.filter((p) => ids.has(p.id));
	}
	get fnMembers(): Person[] {
		return this.membersOf(this.currentFnId);
	}
	fnColor(fid: string): string {
		const i = Math.max(0, this.functions.findIndex((f) => f.id === fid));
		return FN_COLORS[i % FN_COLORS.length];
	}
	person(id: string | null | undefined): Person | undefined {
		return id ? this.people.find((p) => p.id === id) : undefined;
	}
	personName(ids: string[] | string | null | undefined): string {
		const list = Array.isArray(ids) ? ids : ids ? [ids] : [];
		return list.map((id) => this.person(id)?.name ?? 'Unknown').join(', ') || 'Unassigned';
	}
	ownerEmails(ids: string[]): string {
		return ids.map((id) => this.person(id)?.email ?? '').filter(Boolean).join('; ');
	}
	initials(ids: string[]): string {
		return ids.map((id) => this.person(id)?.initial || this.person(id)?.name || '').filter(Boolean).join(', ');
	}
	meeting(id: string | null | undefined): Meeting | undefined {
		return id ? this.meetings.find((m) => m.id === id) : undefined;
	}
	get activeMeeting(): Meeting | undefined {
		return this.meeting(this.activeMeetingId) ?? this.meetings.at(-1);
	}
	actionStatus(a: Action): Status | 'Overdue' {
		return !OPEN_EXCLUDED.includes(a.status) && a.due_date && a.due_date < today() ? 'Overdue' : a.status;
	}
	get openActions(): Action[] {
		return this.actions.filter((a) => !OPEN_EXCLUDED.includes(a.status));
	}
	rowAssignees(r: MinuteRow): string[] {
		return [...new Set([...r.owner_ids, ...r.delegate_ids])];
	}
	/** Secretary, or the named PIC / a delegate of this point. */
	canUpdateRow(r: MinuteRow): boolean {
		if (r.kind === 'section') return false;
		if (this.isSecretary) return true;
		return !!this.me && this.rowAssignees(r).includes(this.me.id);
	}
	isActionOwner(a: Action): boolean {
		return !!this.me && a.owner_ids.includes(this.me.id);
	}
	linkedAction(rowId: string): Action | undefined {
		return this.actions.find((a) => a.minute_row_id === rowId);
	}
	get binCount(): number {
		return this.bin.length;
	}

	// ---------- collapse state (per browser, not shared) ----------
	setCollapsed(ids: string[], value: boolean): void {
		const next = { ...this.collapsed };
		for (const id of ids) {
			if (value) next[id] = true;
			else delete next[id];
		}
		this.collapsed = next;
		try {
			localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next));
		} catch {
			/* storage unavailable */
		}
	}

	// ---------- loading ----------
	reset(): void {
		this.me = null;
		this.people = [];
		this.functions = [];
		this.members = [];
		this.currentFnId = '';
		this.meetings = [];
		this.actions = [];
		this.comments = [];
		this.bin = [];
		this.rows = [];
		this.rowsMeetingId = null;
		this.activeMeetingId = null;
	}

	/** Called after sign-in: links the auth user to People Master, then loads data. */
	async bootstrap(): Promise<void> {
		this.status = 'loading';
		this.collapsed = loadCollapsed();
		const { data: sessionData } = await supabase.auth.getSession();
		const session = sessionData.session;
		if (!session) {
			this.reset();
			this.status = 'signed-out';
			return;
		}
		this.authEmail = session.user.email ?? null;
		const { data: claimed, error } = await supabase.rpc('claim_person');
		if (error) {
			toast('Could not load your profile: ' + error.message, true, 10000);
			this.status = 'no-access';
			return;
		}
		const person = (Array.isArray(claimed) ? claimed[0] : claimed) as Person | null;
		if (!person?.id) {
			const { data: needs } = await supabase.rpc('system_needs_setup');
			this.status = needs ? 'setup' : 'no-access';
			return;
		}
		this.me = person;
		await this.loadDirectory();
		const mine = this.myFunctions;
		let fid = '';
		try {
			fid = localStorage.getItem(FN_KEY + person.id) || '';
		} catch {
			/* ignore */
		}
		this.currentFnId = mine.some((f) => f.id === fid) ? fid : (mine[0]?.id ?? '');
		await this.loadFunctionData();
		this.status = 'ready';
	}

	/** People, functions and memberships (RLS limits functions to those visible to me). */
	async loadDirectory(): Promise<void> {
		const [people, functions, members] = await Promise.all([
			db(supabase.from('people').select('*').order('name')),
			db(supabase.from('meeting_functions').select('*').order('created_at')),
			db(supabase.from('function_members').select('function_id, person_id, role'))
		]);
		this.people = people as Person[];
		this.functions = functions as MeetingFunction[];
		this.members = members as FunctionMember[];
		if (this.me) this.me = this.people.find((p) => p.id === this.me!.id) ?? this.me;
	}

	/** Meetings, actions, comments and recycle bin of the current function. */
	async loadFunctionData(): Promise<void> {
		const fid = this.currentFnId;
		if (!fid) {
			this.meetings = [];
			this.actions = [];
			this.comments = [];
			this.bin = this.isSysAdmin
				? ((await db(supabase.from('recycle_bin').select('*').is('function_id', null).order('deleted_at', { ascending: false }))) as BinEntry[])
				: [];
			this.rows = [];
			this.rowsMeetingId = null;
			return;
		}
		const [meetings, actions, bin] = await Promise.all([
			db(supabase.from('meetings').select('*').eq('function_id', fid).order('created_at')),
			db(supabase.from('actions').select('*').eq('function_id', fid).order('created_at')),
			db(
				this.isSysAdmin
					? supabase.from('recycle_bin').select('*').or(`function_id.eq.${fid},function_id.is.null`).order('deleted_at', { ascending: false })
					: supabase.from('recycle_bin').select('*').eq('function_id', fid).order('deleted_at', { ascending: false })
			)
		]);
		this.meetings = meetings as Meeting[];
		this.actions = actions as Action[];
		this.bin = bin as BinEntry[];
		await this.loadComments();
		let mid: string | null = null;
		try {
			mid = localStorage.getItem(MEETING_KEY + fid);
		} catch {
			/* ignore */
		}
		this.activeMeetingId = this.meetings.some((m) => m.id === mid) ? mid : (this.meetings.at(-1)?.id ?? null);
		await this.loadRows(this.activeMeetingId);
	}

	async loadComments(): Promise<void> {
		const ids = this.actions.map((a) => a.id);
		if (!ids.length) {
			this.comments = [];
			return;
		}
		const all: ActionComment[] = [];
		for (let i = 0; i < ids.length; i += 200) {
			const part = await db(
				supabase.from('action_comments').select('*').in('action_id', ids.slice(i, i + 200)).order('created_at')
			);
			all.push(...(part as ActionComment[]));
		}
		this.comments = all;
	}

	async reloadActions(): Promise<void> {
		if (!this.currentFnId) return;
		this.actions = (await db(
			supabase.from('actions').select('*').eq('function_id', this.currentFnId).order('created_at')
		)) as Action[];
		await this.loadComments();
	}

	async reloadBin(): Promise<void> {
		const fid = this.currentFnId;
		const q = supabase.from('recycle_bin').select('*').order('deleted_at', { ascending: false });
		this.bin = (await db(
			fid ? (this.isSysAdmin ? q.or(`function_id.eq.${fid},function_id.is.null`) : q.eq('function_id', fid)) : q.is('function_id', null)
		)) as BinEntry[];
	}

	/** Fetch the minutes rows (with updates and attachments) of one meeting. */
	async fetchRows(meetingId: string): Promise<MinuteRow[]> {
		const data = (await db(
			supabase
				.from('minute_rows')
				.select('*, row_updates(*), attachments(*)')
				.eq('meeting_id', meetingId)
				.order('position')
		)) as MinuteRow[];
		for (const r of data) {
			r.row_updates = (r.row_updates ?? []).sort((a: RowUpdate, b: RowUpdate) => a.created_at.localeCompare(b.created_at));
			r.attachments = (r.attachments ?? []).sort((a: Attachment, b: Attachment) => a.created_at.localeCompare(b.created_at));
			r.owner_ids ??= [];
			r.delegate_ids ??= [];
		}
		return normaliseRows(data);
	}

	async loadRows(meetingId: string | null): Promise<void> {
		if (!meetingId) {
			this.rows = [];
			this.rowsMeetingId = null;
			return;
		}
		const rows = await this.fetchRows(meetingId);
		this.rows = rows;
		this.rowsMeetingId = meetingId;
	}

	async setActiveMeeting(id: string | null): Promise<void> {
		this.activeMeetingId = id;
		try {
			if (id) localStorage.setItem(MEETING_KEY + this.currentFnId, id);
		} catch {
			/* ignore */
		}
		await this.loadRows(id);
	}

	async switchFunction(fid: string): Promise<void> {
		if (!this.myFunctions.some((f) => f.id === fid) || !this.me) return;
		this.currentFnId = fid;
		try {
			localStorage.setItem(FN_KEY + this.me.id, fid);
		} catch {
			/* ignore */
		}
		await this.loadFunctionData();
	}
}

/** Repairs parent/kind consistency (port of the v3 ensureRows normaliser). */
export function normaliseRows(rows: MinuteRow[]): MinuteRow[] {
	const seen = new Map<string, MinuteRow>();
	let main: MinuteRow | null = null;
	for (const r of rows) {
		if (r.kind === 'section') {
			r.parent_id = null;
			main = null;
		} else {
			if (r.kind === 'main') r.parent_id = null;
			if (r.parent_id && (!seen.has(r.parent_id) || seen.get(r.parent_id)!.kind === 'section')) r.parent_id = null;
			if (r.kind === 'sub' && !r.parent_id && main) r.parent_id = main.id;
			r.kind = r.parent_id ? 'sub' : 'main';
			if (!r.parent_id) main = r;
		}
		seen.set(r.id, r);
	}
	return rows;
}

export const app = new AppState();
