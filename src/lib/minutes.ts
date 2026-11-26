// Pure helpers for the structured-minutes hierarchy (1, 1.1, 1.1.1 …).
// Rows are held as one ordered array; a point's descendants always follow it.
import type { MinuteRow, MinuteRowDb } from './types';

export interface RowMeta {
	number: string;
	depth: number;
}

/** Outline numbers and depths, restarting at each heading. */
export function minuteMeta(rows: MinuteRow[]): Map<string, RowMeta> {
	const out = new Map<string, RowMeta>();
	const counts = new Map<string, number>();
	let section = '';
	for (const r of rows) {
		if (r.kind === 'section') {
			section = r.id;
			out.set(r.id, { number: '', depth: 0 });
			continue;
		}
		const parent = r.parent_id ? out.get(r.parent_id) : undefined;
		const key = r.parent_id || 'root:' + section;
		const n = (counts.get(key) ?? 0) + 1;
		counts.set(key, n);
		out.set(r.id, { number: parent ? parent.number + '.' + n : String(n), depth: parent ? parent.depth + 1 : 0 });
	}
	return out;
}

/** Index just past the point at `index` and all its descendants. */
export function branchEnd(rows: MinuteRow[], index: number): number {
	const ids = new Set([rows[index].id]);
	let end = index + 1;
	while (end < rows.length && rows[end].parent_id && ids.has(rows[end].parent_id!)) {
		ids.add(rows[end].id);
		end++;
	}
	return end;
}

/** Like branchEnd, but a heading owns everything up to the next heading. */
export function pointEnd(rows: MinuteRow[], index: number): number {
	if (rows[index].kind !== 'section') return branchEnd(rows, index);
	let j = index + 1;
	while (j < rows.length && rows[j].kind !== 'section') j++;
	return j;
}

/** Indices of rows at the same level (same parent, same heading block). */
export function siblingIndices(rows: MinuteRow[], r: MinuteRow): number[] {
	const i = rows.indexOf(r);
	if (r.kind === 'section') return rows.map((x, j) => (x.kind === 'section' ? j : -1)).filter((j) => j >= 0);
	let start = 0;
	let end = rows.length;
	for (let j = i - 1; j >= 0; j--)
		if (rows[j].kind === 'section') {
			start = j + 1;
			break;
		}
	for (let j = i + 1; j < rows.length; j++)
		if (rows[j].kind === 'section') {
			end = j;
			break;
		}
	return rows
		.map((x, j) => (j >= start && j < end && x.kind !== 'section' && (x.parent_id || '') === (r.parent_id || '') ? j : -1))
		.filter((j) => j >= 0);
}

/** Hidden because an ancestor (or its heading) is collapsed. */
export function pointHidden(rows: MinuteRow[], index: number, collapsed: Record<string, boolean>): boolean {
	const r = rows[index];
	let parent = r.parent_id;
	const seen = new Set<string>();
	while (parent && !seen.has(parent)) {
		seen.add(parent);
		if (collapsed[parent]) return true;
		parent = rows.find((x) => x.id === parent)?.parent_id ?? null;
	}
	if (r.kind === 'section') return false;
	for (let j = index - 1; j >= 0; j--) if (rows[j].kind === 'section') return !!collapsed[rows[j].id];
	return false;
}

export function childCount(rows: MinuteRow[], index: number): number {
	return pointEnd(rows, index) - index - 1;
}

/** Strip nested data so a row can be written to public.minute_rows. */
export function rowDb(r: MinuteRow): MinuteRowDb {
	return {
		id: r.id,
		meeting_id: r.meeting_id,
		parent_id: r.parent_id,
		position: r.position,
		kind: r.kind,
		title: r.title,
		content: r.content,
		type: r.type,
		status: r.status,
		owner_ids: [...r.owner_ids],
		delegate_ids: [...r.delegate_ids],
		pic: r.pic,
		emails: r.emails,
		due_date: r.due_date || null
	};
}

/** Short label for a point (bin entries, move dialog). */
export function pointLabel(rows: MinuteRow[], r: MinuteRow): string {
	const meta = minuteMeta(rows).get(r.id);
	const num = meta?.number ? meta.number + ' ' : '';
	const txt = (r.title || r.content || '(blank point)').replace(/\s+/g, ' ').trim();
	return (r.kind === 'section' ? 'Heading: ' : num) + (txt.length > 90 ? txt.slice(0, 90) + '…' : txt);
}
