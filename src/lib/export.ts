// Exports: formatted HTML minutes, print/PDF, CSV registers, audit trail, backup, email drafts.
import { supabase } from './supabase';
import { app, db } from './store.svelte';
import { toast } from './ui.svelte';
import { logEvent } from './api';
import { minuteMeta } from './minutes';
import { download, esc, fmt, toCSV, today } from './utils';
import type { AuditEntry, Meeting, MinuteRow } from './types';

const TYPE_BG: Record<string, string> = {
	Info: '#eaf3fc', Update: '#f0ebfa', Decision: '#f0ebfa', Action: '#fbeaec', 'Action - Closed': '#e7f3ec'
};

function basicMinutesHTML(m: Meeting): string {
	const rows = app.actions
		.filter((x) => x.meeting_id === m.id)
		.map((x) => `<tr><td>${esc(x.id.slice(0, 8))}</td><td>${esc(x.title)}</td><td>${esc(app.personName(x.owner_ids))}</td><td>${fmt(x.due_date)}</td><td>${esc(app.actionStatus(x))}</td></tr>`)
		.join('');
	return `<h2>Agenda</h2><p>${esc(m.agenda).replace(/\n/g, '<br>')}</p><h2>Minutes, discussions and decisions</h2>${m.minutes_html || '<p>No minutes recorded.</p>'}<h2>Meeting action register</h2><table><tr><th>ID</th><th>Action</th><th>Owner</th><th>Due</th><th>Status</th></tr>${rows}</table>`;
}

/** Formatted minutes document (port of the v5.8 export). */
export function minutesHTML(m: Meeting, rows: MinuteRow[]): string {
	const fnName = app.functions.find((f) => f.id === m.function_id)?.name ?? '';
	const banner = `<div style="border:2px solid #a32020;color:#a32020;font-weight:700;text-align:center;padding:6px;margin-bottom:14px;letter-spacing:.5px">PRIVATE &amp; CONFIDENTIAL — ${esc(fnName)}</div>`;
	let body: string;
	if (!rows.length) {
		body = `<h1>${esc(m.title)}</h1><p><strong>Date:</strong> ${fmt(m.meeting_date)}<br><strong>Chair:</strong> ${esc(app.personName(m.chair_id))}<br><strong>Status:</strong> ${esc(m.status)}</p>${basicMinutesHTML(m)}`;
	} else {
		const meta = minuteMeta(rows);
		let lines = '';
		for (const r of rows) {
			if (r.kind === 'section') {
				lines += `<tr class="section"><td colspan="4">${esc(r.title || r.content)}</td></tr>`;
				continue;
			}
			const md = meta.get(r.id)!;
			const parts = [r.title, r.content].filter((x) => x && x.trim());
			if (r.delegate_ids.length) parts.push('Delegated to: ' + app.personName(r.delegate_ids));
			for (const u of r.row_updates.filter((u) => u.kind === 'Comment' && u.content))
				parts.push(`Update (${app.person(u.by_person)?.initial ?? ''}, ${fmt(u.created_at)}): ${u.content}`);
			if (r.attachments.length) parts.push('Attachments: ' + r.attachments.map((a) => a.name).join('; '));
			const text = esc(parts.join('\n')).replace(/\n/g, '<br>');
			const by = r.pic || (r.owner_ids.length ? app.personName(r.owner_ids) : '');
			lines += `<tr><td>${md.number}</td><td style="padding-left:${7 + Math.min(md.depth, 12) * 14}px"><small>${fmt(m.meeting_date)}:</small><br>${text}</td><td style="background:${TYPE_BG[r.type] ?? '#fff'};color:#294258">${esc(r.type)}${r.due_date ? `<br><small>Due ${fmt(r.due_date)}</small>` : ''}${r.status ? `<br><small>${esc(r.status)}</small>` : ''}</td><td>${esc(by)}${r.emails ? `<br><small>${esc(r.emails)}</small>` : ''}</td></tr>`;
		}
		body = `<h1>${esc(m.title)}</h1><table><tr><th colspan="2">DETAILS</th></tr><tr><td>Date</td><td>${fmt(m.meeting_date)}</td></tr><tr><td>Chairperson</td><td>${esc(app.personName(m.chair_id))}</td></tr><tr><td>Meeting materials / agenda</td><td>${esc(m.agenda).replace(/\n/g, '<br>')}</td></tr></table><table><tr><th colspan="4">MINUTES OF MEETING</th></tr><tr><th style="width:6%">No.</th><th>Matter of Discussion</th><th style="width:15%">Action</th><th style="width:15%">By</th></tr>${lines}</table>${m.minutes_html ? `<h2>Additional notes</h2>${m.minutes_html}` : ''}`;
	}
	return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(m.title)}</title><style>body{font:12px Arial,sans-serif;color:#20385c;max-width:950px;margin:28px auto;padding:0 20px}h1{font-size:19px;text-decoration:underline}h2{font-size:15px;margin-top:24px}table{border-collapse:collapse;width:100%;margin:12px 0 24px}th,td{border:1px solid #777;padding:7px;vertical-align:top;text-align:left}th{background:#dedbc8}.section{background:#ddd;font-weight:bold}small{font-size:10px}p{line-height:1.5}@media print{body{margin:12mm}tr{break-inside:avoid}}</style></head><body>${banner}${body}<p>Prepared from meeting records · ${esc(m.status)} · Generated ${esc(new Date().toLocaleString())} · Please review before circulation.</p></body></html>`;
}

async function rowsFor(m: Meeting): Promise<MinuteRow[]> {
	return app.rowsMeetingId === m.id ? app.rows : app.fetchRows(m.id);
}

export async function downloadMinutes(mid: string): Promise<void> {
	const m = app.meeting(mid);
	if (!m) return;
	download(minutesHTML(m, await rowsFor(m)), `minutes-${m.meeting_date}-${m.title.replace(/[^\w-]+/g, '_')}.html`, 'text/html');
}

export async function printMinutes(mid: string): Promise<void> {
	const m = app.meeting(mid);
	if (!m) return;
	const w = window.open('', '_blank');
	if (!w) return void toast('Allow pop-ups to print', true);
	w.document.write(minutesHTML(m, await rowsFor(m)));
	w.document.close();
	w.focus();
	setTimeout(() => w.print(), 400);
}

export function downloadActionsCSV(): void {
	const cols = ['ID', 'Action', 'Business Unit', 'Owner', 'Owner Email', 'Due Date', 'Status', 'Meeting', 'Details'];
	const rows = app.actions.map((a) => [
		a.id, a.title, a.unit, app.personName(a.owner_ids), app.ownerEmails(a.owner_ids), a.due_date ?? '',
		app.actionStatus(a), app.meeting(a.meeting_id)?.title ?? '', a.details
	]);
	download(toCSV([cols, ...rows]), 'master-action-register.csv', 'text/csv;charset=utf-8');
}

export async function downloadAudit(): Promise<void> {
	if (!app.isSysAdmin) return void toast('System Admin only.', true);
	const data = (await db(supabase.from('audit_log').select('*').order('at', { ascending: false }).limit(5000))) as AuditEntry[];
	const rows = [['Timestamp', 'Event', 'Record', 'Details', 'Actor'], ...data.map((a) => [a.at, a.kind, a.record, a.detail, app.personName(a.actor_id)])];
	download(toCSV(rows), 'meeting-manager-audit.csv', 'text/csv;charset=utf-8');
}

export function downloadSharePointTemplates(): void {
	const specs: Record<string, string[]> = {
		MM_Participants: ['PersonID', 'Name', 'Email', 'BusinessUnit', 'Role', 'Active'],
		MM_Meetings: ['MeetingID', 'Title', 'MeetingDate', 'ChairEmail', 'Agenda', 'MinutesHTML', 'ApprovalStatus'],
		MM_Actions: ['ActionID', 'Title', 'Details', 'BusinessUnit', 'OwnerEmail', 'DueDate', 'Status', 'MeetingID', 'UpdatedAt'],
		MM_Comments: ['CommentID', 'ActionID', 'AuthorEmail', 'CommentText', 'CreatedAt'],
		MM_Audit: ['Timestamp', 'Event', 'RecordID', 'Detail', 'ActorEmail'],
		MM_ReminderLog: ['ActionID', 'RecipientEmail', 'SentAt', 'ReminderType', 'Outcome']
	};
	Object.entries(specs).forEach(([name, cols], i) =>
		setTimeout(() => download(toCSV([cols]), name + '_template.csv', 'text/csv'), i * 250)
	);
}

/** JSON export of the current meeting function (P&C: only data you can see). */
export async function exportBackup(): Promise<void> {
	if (!app.isSecretary && !app.isSysAdmin) return void toast('Only the Secretary or a System Admin can back up.', true);
	const fid = app.currentFnId;
	const rows: MinuteRow[] = [];
	for (const m of app.meetings) rows.push(...(await app.fetchRows(m.id)));
	const backup = {
		exportedAt: new Date().toISOString(),
		function: app.currentFn ?? null,
		people: app.fnMembers,
		members: app.members.filter((m) => m.function_id === fid),
		meetings: app.meetings,
		minute_rows: rows,
		actions: app.actions,
		action_comments: app.comments,
		recycle_bin: app.bin.filter((b) => b.function_id === fid)
	};
	download(JSON.stringify(backup, null, 2), `BME-meeting-backup-${(app.currentFn?.name ?? 'function').replace(/[^\w-]+/g, '_')}-${today()}.json`, 'application/json');
	logEvent('Backup exported', fid, rows.length + ' rows');
}

/** Opens the user's mail app with a reminder draft for one owner. */
export function emailOwner(pid: string): void {
	const p = app.person(pid);
	if (!p?.email) return void toast('This person has no email in People Master yet.', true);
	const items = app.openActions.filter((a) => a.owner_ids.includes(pid));
	const subject = 'Management Meeting — Outstanding Action Updates';
	const body =
		`Dear ${p.name},\n\nPlease provide progress updates on the following outstanding management actions:\n\n` +
		items.map((a, i) => `${i + 1}. ${a.title}\n   Due: ${fmt(a.due_date)} | Status: ${app.actionStatus(a)}\n   Reference: ${a.id.slice(0, 8)}`).join('\n\n') +
		'\n\nKindly reply with progress, blockers and revised completion dates (if any).\n\nThank you.';
	window.location.href = 'mailto:' + encodeURIComponent(p.email) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}
