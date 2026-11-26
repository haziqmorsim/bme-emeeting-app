// Point attachments, stored in the private Supabase Storage bucket "attachments".
// Path: <function_id>/<attachment_id>/<file name>
import { supabase, ATTACHMENT_BUCKET } from './supabase';
import { app, db } from './store.svelte';
import { toast } from './ui.svelte';
import { logEvent } from './api';
import { MAX_FILE, uuid } from './utils';
import type { Attachment } from './types';

function safeName(name: string): string {
	return name.replace(/[^\w.\- ()]+/g, '_').slice(0, 150) || 'file';
}

export function canAttach(rowId: string): boolean {
	const r = app.rows.find((x) => x.id === rowId);
	return !!r && r.kind !== 'section' && app.canUpdateRow(r);
}

export async function attachFiles(rowId: string, files: FileList | File[]): Promise<void> {
	const list = [...files];
	if (!list.length) return;
	const r = app.rows.find((x) => x.id === rowId);
	const m = app.meeting(r?.meeting_id);
	if (!r || !m || !canAttach(rowId))
		return void toast('Only the Secretary, or the named PIC / delegate of this point, can attach files.', true);
	const big = list.filter((f) => f.size > MAX_FILE);
	if (big.length) toast('Skipped (over 50 MB): ' + big.map((f) => f.name).join(', '), true);
	let added = 0;
	for (const f of list.filter((x) => x.size <= MAX_FILE)) {
		const id = uuid();
		const meta: Attachment = {
			id,
			row_id: rowId,
			function_id: m.function_id,
			name: f.name,
			mime_type: f.type || 'application/octet-stream',
			size_bytes: f.size,
			storage_path: `${m.function_id}/${id}/${safeName(f.name)}`,
			uploaded_by: app.me?.id ?? null,
			created_at: new Date().toISOString()
		};
		// Record first (the storage read policy checks this table), then upload the bytes.
		const { error: metaErr } = await supabase.from('attachments').insert(meta);
		if (metaErr) {
			toast(`Could not save ${f.name}: ${metaErr.message}`, true);
			break;
		}
		const { error: upErr } = await supabase.storage.from(ATTACHMENT_BUCKET).upload(meta.storage_path, f, { contentType: meta.mime_type, upsert: false });
		if (upErr) {
			await supabase.from('attachments').delete().eq('id', id);
			toast(`Could not upload ${f.name}: ${upErr.message}`, true);
			break;
		}
		r.attachments.push(meta);
		added++;
	}
	if (added) logEvent('Attachment added', rowId, added + ' file(s)');
}

export async function openAttachment(a: Attachment): Promise<void> {
	const viewable = /^(image\/|application\/pdf|text\/)/.test(a.mime_type);
	const { data, error } = await supabase.storage
		.from(ATTACHMENT_BUCKET)
		.createSignedUrl(a.storage_path, 300, viewable ? undefined : { download: a.name });
	if (error || !data) return void toast('Could not open file: ' + (error?.message ?? 'unknown error'), true);
	const w = viewable ? window.open(data.signedUrl, '_blank', 'noopener') : null;
	if (!w) {
		const link = document.createElement('a');
		link.href = data.signedUrl;
		link.download = a.name;
		document.body.appendChild(link);
		link.click();
		link.remove();
	}
}

export function canRemoveAttachment(a: Attachment, rowId: string): boolean {
	return app.isSecretary || (!!a.uploaded_by && a.uploaded_by === app.me?.id && canAttach(rowId));
}

export async function removeAttachment(rowId: string, a: Attachment): Promise<void> {
	const r = app.rows.find((x) => x.id === rowId);
	if (!r) return;
	if (!canRemoveAttachment(a, rowId)) return void toast('Only the Secretary or the person who uploaded this file can remove it.', true);
	if (!confirm(`Remove attachment "${a.name}"? This cannot be undone.`)) return;
	await supabase.storage.from(ATTACHMENT_BUCKET).remove([a.storage_path]);
	await db(supabase.from('attachments').delete().eq('id', a.id));
	r.attachments = r.attachments.filter((x) => x.id !== a.id);
	logEvent('Attachment removed', rowId, a.name);
}
