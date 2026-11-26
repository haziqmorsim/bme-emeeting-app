// Database row types (snake_case matches the Supabase columns in supabase/schema.sql)

export type Access = 'Admin' | 'User';
export type FunctionRole = 'Secretary' | 'Member';
export type RowKind = 'section' | 'main' | 'sub';
export type RowType = 'Info' | 'Update' | 'Action' | 'Decision' | 'Action - Closed';
export type Status = 'Not Started' | 'In Progress' | 'Pending Verification' | 'Completed' | 'On Hold' | 'N/A';
export type MeetingStatus = 'Draft' | 'Under Review' | 'Approved';
export type BinType = 'point' | 'meeting' | 'action' | 'person';

export interface Person {
	id: string;
	user_id: string | null;
	name: string;
	initial: string;
	email: string | null;
	access: Access;
	color: string;
	auto_added: boolean;
	created_at?: string;
}

export interface MeetingFunction {
	id: string;
	name: string;
	created_at?: string;
}

export interface FunctionMember {
	function_id: string;
	person_id: string;
	role: FunctionRole;
}

export interface Meeting {
	id: string;
	function_id: string;
	title: string;
	meeting_date: string;
	chair_id: string | null;
	agenda: string;
	minutes_html: string;
	status: MeetingStatus;
	created_by?: string | null;
	created_at?: string;
	updated_at?: string;
}

export interface RowUpdate {
	id: string;
	row_id: string;
	by_person: string | null;
	kind: 'Comment' | 'Status' | 'Delegation';
	to_person: string | null;
	content: string;
	created_at: string;
}

export interface Attachment {
	id: string;
	row_id: string;
	function_id: string;
	name: string;
	mime_type: string;
	size_bytes: number;
	storage_path: string;
	uploaded_by: string | null;
	created_at: string;
}

/** Columns stored in public.minute_rows */
export interface MinuteRowDb {
	id: string;
	meeting_id: string;
	parent_id: string | null;
	position: number;
	kind: RowKind;
	title: string;
	content: string;
	type: RowType;
	status: Status;
	owner_ids: string[];
	delegate_ids: string[];
	pic: string;
	emails: string;
	due_date: string | null;
}

/** A minutes row as held in the app, with its nested updates and attachments. */
export interface MinuteRow extends MinuteRowDb {
	row_updates: RowUpdate[];
	attachments: Attachment[];
}

export interface Action {
	id: string;
	function_id: string;
	meeting_id: string | null;
	minute_row_id: string | null;
	title: string;
	details: string;
	unit: string;
	owner_ids: string[];
	due_date: string | null;
	status: Status;
	created_at?: string;
	updated_at?: string;
}

export interface ActionComment {
	id: string;
	action_id: string;
	author_id: string | null;
	content: string;
	created_at: string;
}

export interface BinEntry {
	id: string;
	function_id: string | null;
	item_type: BinType;
	label: string;
	meeting_id: string | null;
	meeting_title: string;
	nested_count: number;
	payload: any; // eslint-disable-line @typescript-eslint/no-explicit-any
	deleted_by: string | null;
	deleted_at: string;
}

export interface AuditEntry {
	id: number;
	at: string;
	actor_id: string | null;
	kind: string;
	record: string;
	detail: string;
}
