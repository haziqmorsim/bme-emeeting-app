// Transient UI state: toasts and the "Deleted … Undo" bar.

export interface ToastMsg {
	id: number;
	text: string;
	error: boolean;
}
export interface UndoInfo {
	binId: string;
	label: string;
	nested: number;
}

class UIState {
	toasts = $state<ToastMsg[]>([]);
	undo = $state<UndoInfo | null>(null);
	/** Row id to scroll to and flash after a restore. */
	flashRowId = $state<string | null>(null);
}

export const ui = new UIState();

let seq = 0;
export function toast(text: string, error = false, ms = 6000): void {
	const t = { id: ++seq, text, error };
	ui.toasts.push(t);
	setTimeout(() => {
		ui.toasts = ui.toasts.filter((x) => x.id !== t.id);
	}, ms);
}

let undoTimer: ReturnType<typeof setTimeout> | undefined;
export function showUndo(info: UndoInfo): void {
	clearTimeout(undoTimer);
	ui.undo = info;
	undoTimer = setTimeout(hideUndo, 20000);
}
export function hideUndo(): void {
	clearTimeout(undoTimer);
	ui.undo = null;
}
