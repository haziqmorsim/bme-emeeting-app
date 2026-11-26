import type { RowType, Status, MeetingStatus } from './types';

export const ROW_TYPES: RowType[] = ['Info', 'Update', 'Action', 'Decision', 'Action - Closed'];
export const STATUSES: Status[] = ['Not Started', 'In Progress', 'Pending Verification', 'Completed', 'On Hold', 'N/A'];
export const MEETING_STATUSES: MeetingStatus[] = ['Draft', 'Under Review', 'Approved'];
export const OPEN_EXCLUDED: Status[] = ['Completed', 'N/A'];

export const PC_PALETTE = [
	'#2f6fd6', '#2c7a6b', '#8a4fa8', '#c26a1b', '#b8324f', '#3d8b37', '#6b5bd2', '#0f8aa8', '#a0522d',
	'#d14d8b', '#5b6b2e', '#c79a00', '#4f6d7a', '#1f4a9a', '#e05a2a', '#00897b', '#7a4b2a', '#9c27b0'
];
export const FN_COLORS = ['#1f4a9a', '#2c7a6b', '#8a4fa8', '#b5651d', '#3a7bd5', '#a33d5a', '#5b6b2e', '#7a4b2a'];
export const PIC_IGNORE = ['all', 'na', 'n/a', '-', 'tbc', 'tba', 'nil', 'none'];
export const MAX_FILE = 50 * 1024 * 1024;

/** Today's date (local) as yyyy-mm-dd. */
export function today(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 25 Nov 2026 style date, or an em dash. */
export function fmt(s?: string | null): string {
	if (!s) return '—';
	const d = new Date(s.slice(0, 10) + 'T12:00:00');
	return isNaN(+d) ? '—' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Date + time stamp used in the bin and attachment tooltips. */
export function stamp(iso?: string | null): string {
	if (!iso) return '';
	const d = new Date(iso);
	if (isNaN(+d)) return '';
	return (
		d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
		' ' +
		d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
	);
}

/** Short "25 Nov 14:05" for update history. */
export function when(iso: string): string {
	const d = new Date(iso);
	return (
		d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) +
		' ' +
		d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
	);
}

/** HTML-escape (used only when building exported HTML documents). */
export function esc(s: unknown): string {
	return String(s ?? '').replace(/[&<>"']/g, (c) =>
		({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string
	);
}

export function csvCell(v: unknown): string {
	return '"' + String(v ?? '').replace(/"/g, '""') + '"';
}

export function toCSV(rows: unknown[][]): string {
	return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function download(content: BlobPart, name: string, type: string): void {
	const blob = new Blob([content], { type });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Colour tone for type/status selects (matches the legend). */
export function tone(value: string): string {
	return (
		(
			{
				Info: 'blue', Update: 'purple', Decision: 'purple', Action: 'rose', 'Action - Closed': 'green',
				'Not Started': 'rose', 'In Progress': 'blue', 'Pending Verification': 'purple', Completed: 'green',
				'On Hold': 'amber', Overdue: 'rose', 'N/A': 'gray'
			} as Record<string, string>
		)[value] ?? 'gray'
	);
}

export function fsize(n: number): string {
	return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
}

export function ficon(name: string): string {
	const x = String(name).split('.').pop()?.toLowerCase() ?? '';
	return (
		(
			{
				pdf: 'PDF', xls: 'XLS', xlsx: 'XLS', csv: 'CSV', doc: 'DOC', docx: 'DOC', ppt: 'PPT', pptx: 'PPT',
				png: 'IMG', jpg: 'IMG', jpeg: 'IMG', gif: 'IMG', msg: 'MSG', eml: 'MSG', zip: 'ZIP', txt: 'TXT'
			} as Record<string, string>
		)[x] ?? 'FILE'
	);
}

export function uuid(): string {
	return crypto.randomUUID();
}

export function uniq<T>(xs: T[]): T[] {
	return [...new Set(xs)];
}

export function truncate(s: string, n: number): string {
	const t = s.replace(/\s+/g, ' ').trim();
	return t.length > n ? t.slice(0, n) + '…' : t;
}
