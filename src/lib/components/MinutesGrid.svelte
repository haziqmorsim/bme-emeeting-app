<script lang="ts">
	import { tick } from 'svelte';
	import { app } from '#lib/store.svelte.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { branchEnd, childCount, minuteMeta, pointHidden } from '#lib/minutes.ts';
	import {
		addMinuteRow, addMinuteSibling, moveMinuteLevel, movePointTo, picTyped, quickAddOwner, reorderMinute,
		setRowDue, setRowOwners, setRowStatus, setRowText, setRowType, syncMinuteActions
	} from '#lib/minutes-api.ts';
	import { deleteMinuteBranch, restoreFromBin } from '#lib/recycle.ts';
	import { downloadMinutes, printMinutes } from '#lib/export.ts';
	import { ROW_TYPES, STATUSES, tone, truncate } from '#lib/utils.ts';
	import type { Meeting, RowType, Status } from '#lib/types.ts';
	import OwnerPicker from './OwnerPicker.svelte';
	import PersonChip from './PersonChip.svelte';
	import AttachBlock from './AttachBlock.svelte';
	import PointUpdates from './PointUpdates.svelte';

	let { meeting }: { meeting: Meeting } = $props();

	const rows = $derived(app.rows);
	const meta = $derived(minuteMeta(app.rows));
	const sec = $derived(app.isSecretary);
	const binItems = $derived(app.bin.filter((e) => e.item_type === 'point' && e.meeting_id === meeting.id));

	let flashId = $state<string | null>(null);
	let syncing = $state(false);

	// ---- "Move to…" dialog
	let dlg = $state<HTMLDialogElement>();
	let moveRid = $state('');
	let moveTarget = $state('');
	const moveOptions = $derived.by(() => {
		const i = rows.findIndex((r) => r.id === moveRid);
		if (i < 0) return [];
		const branch = new Set(rows.slice(i, branchEnd(rows, i)).map((r) => r.id));
		return rows.filter((r) => !branch.has(r.id));
	});
	function openMove(rid: string) {
		moveRid = rid;
		moveTarget = '';
		dlg?.showModal();
	}
	async function confirmMove() {
		dlg?.close();
		await movePointTo(moveRid, moveTarget);
	}

	/** Grow the discussion box to fit its text. */
	function autogrow(node: HTMLTextAreaElement, _key?: string) {
		const grow = () => {
			if (!node.offsetParent) return;
			node.style.height = 'auto';
			node.style.height = Math.max(96, node.scrollHeight + 2) + 'px';
		};
		requestAnimationFrame(grow);
		node.addEventListener('input', grow);
		window.addEventListener('resize', grow);
		return {
			update() {
				requestAnimationFrame(grow);
			},
			destroy() {
				node.removeEventListener('input', grow);
				window.removeEventListener('resize', grow);
			}
		};
	}

	// Scroll to and highlight a point after it is restored from the bin.
	$effect(() => {
		const id = ui.flashRowId;
		if (!id) return;
		ui.flashRowId = null;
		tick().then(() => {
			document.querySelector(`tr[data-point-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
			flashId = id;
			setTimeout(() => (flashId = null), 2600);
		});
	});

	async function sync() {
		syncing = true;
		try {
			await syncMinuteActions();
		} finally {
			syncing = false;
		}
	}
</script>

<div class="panel">
	<div class="section-title">
		<h3>Structured minutes — line by line</h3>
		{#if sec}
			<div class="toolbar" style="margin:0">
				<button type="button" onclick={() => addMinuteRow('main')}>+ Main point</button>
				<button type="button" class="secondary" onclick={() => addMinuteRow('section')}>+ Heading</button>
			</div>
		{/if}
	</div>
	<p class="muted">
		Use + Child on any point to add another level: 1, 1.1, 1.1.1 and onwards. + Same level adds a sibling. Indent / Outdent
		moves a point with its children. Entry dates automatically follow the meeting date.
	</p>

	<div class="access-note" class:is-admin={sec}>
		{#if sec}
			<strong>Secretary mode:</strong> you can type and structure the minutes.
		{:else}
			<strong>PIC mode:</strong> minutes are read-only. On points where you are named or delegated (highlighted), you can update
			status, post comments, attach files and delegate.
		{/if}
	</div>

	<div class="toolbar fold-toolbar">
		<button type="button" class="secondary" onclick={() => app.setCollapsed(rows.map((r) => r.id), true)}>Collapse all</button>
		<button type="button" class="secondary" onclick={() => app.setCollapsed(rows.map((r) => r.id), false)}>Expand all</button>
		<small>Use the arrow beside any title to fold that point and its children.</small>
	</div>

	<div class="legend">
		<span class="tone-blue">Info / In Progress</span><span class="tone-purple">Update / Decision / Verification</span><span
			class="tone-rose">Action / Not Started</span
		><span class="tone-green">Completed</span><span class="tone-amber">On Hold</span><span class="tone-gray">N/A · No further update</span>
	</div>

	{#if binItems.length}
		<div class="bin-strip">
			<span>Recently deleted from this meeting:</span>
			{#each binItems.slice(0, 4) as e (e.id)}
				<span class="bin-chip">
					{e.label}
					{#if sec}<button type="button" class="small-btn" onclick={() => restoreFromBin(e.id)}>Restore</button>{/if}
				</span>
			{/each}
			{#if binItems.length > 4}<a class="secondary small-btn btn" href="/bin">View all {binItems.length}</a>{/if}
		</div>
	{/if}

	<div class="tablewrap">
		<table class="minute-table">
			<thead>
				<tr>
					<th>No.</th>
					<th>Matters of Discussion</th>
					<th>Details</th>
					<th>PIC Updates, Delegation &amp; Point Settings</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as r, i (r.id)}
					{@const md = meta.get(r.id) ?? { number: '', depth: 0 }}
					{@const folded = !!app.collapsed[r.id]}
					{@const hidden = pointHidden(rows, i, app.collapsed)}
					{@const canUpd = app.canUpdateRow(r)}
					{@const isSection = r.kind === 'section'}
					<tr
						data-point-id={r.id}
						class:minute-section={isSection}
						class:minute-sub={r.kind === 'sub'}
						class:point-folded={folded}
						class:my-point={!sec && canUpd}
						class:restored-flash={flashId === r.id}
						{hidden}
					>
						<td><strong>{md.number}</strong><small>{isSection ? 'Heading' : 'Level ' + (md.depth + 1)}</small></td>

						<td data-line={r.id} style="padding-left:{9 + Math.min(md.depth, 12) * 14}px">
							<div class="point-titlebar">
								<button
									type="button"
									class="secondary fold-point"
									aria-expanded={!folded}
									title={folded ? 'Expand point and children' : 'Collapse point and children'}
									onclick={() => app.setCollapsed([r.id], !folded)}>{folded ? '▸' : '▾'}</button
								>
								<input
									class="point-title"
									aria-label={isSection ? 'Heading title' : 'Point title'}
									placeholder={isSection ? 'Heading title' : r.kind === 'main' ? 'Main point title' : 'Sub-point title (optional)'}
									value={r.title}
									readonly={!sec}
									oninput={(e) => setRowText(r.id, 'title', e.currentTarget.value)}
								/>
								{#if !isSection && r.owner_ids.length}
									<span class="pc-row">{#each r.owner_ids as id (id)}<PersonChip {id} />{/each}</span>
								{/if}
								{#if r.attachments.length}<span class="att-count" title="{r.attachments.length} attachment(s)">📎 {r.attachments.length}</span>{/if}
								{#if folded}<small class="fold-note">Collapsed · {childCount(rows, i)} nested point(s)</small>{/if}
							</div>
							<div class="point-body">
								<textarea
									class="auto-discussion"
									rows="3"
									aria-label="Discussion"
									placeholder="Type discussion, participant comments, decision or action…"
									value={r.content}
									readonly={!sec}
									use:autogrow={r.content + (folded ? '1' : '0') + (hidden ? '1' : '0')}
									oninput={(e) => setRowText(r.id, 'content', e.currentTarget.value)}
								></textarea>
								{#if !isSection}
									<div class="minute-inline">
										<label
											>Entry date (meeting date)
											<input type="date" value={meeting.meeting_date} disabled aria-label="Entry date automatically follows meeting date" /></label
										>
									</div>
									<AttachBlock row={r} />
								{/if}
							</div>
						</td>

						<td class="point-details">
							{#if !isSection}
								<div class="bx bx-details">
									<span class="field-caption">Type</span>
									<select
										aria-label="Information / action type"
										value={r.type}
										data-tone={tone(r.type)}
										disabled={!sec}
										onchange={(e) => setRowType(r.id, e.currentTarget.value as RowType)}
									>
										{#each ROW_TYPES as t (t)}<option value={t}>{t}</option>{/each}
									</select>
									<span class="field-caption">Status</span>
									<select
										aria-label="Status"
										value={r.status}
										data-tone={tone(r.status)}
										disabled={!canUpd}
										onchange={(e) => setRowStatus(r.id, e.currentTarget.value as Status)}
									>
										{#each STATUSES as s (s)}<option value={s}>{s}</option>{/each}
									</select>
									<span class="field-caption">PIC / Responsible people</span>
									<OwnerPicker
										selected={r.owner_ids}
										disabled={!sec}
										quickAdd={sec}
										onchange={(ids) => setRowOwners(r.id, ids)}
										onquickadd={(t) => quickAddOwner(r.id, t)}
									/>
									<input
										placeholder="PIC initials / name"
										aria-label="PIC initials or names"
										value={r.pic}
										readonly={!sec}
										onchange={(e) => picTyped(r.id, e.currentTarget.value)}
									/>
									<span class="field-caption">Deadline (optional)</span>
									<input
										type="date"
										aria-label="Deadline"
										value={r.due_date ?? ''}
										disabled={!sec}
										onchange={(e) => setRowDue(r.id, e.currentTarget.value)}
									/>
									<span class="field-caption">Email addresses (optional)</span>
									<input
										type="text"
										aria-label="Email addresses"
										placeholder="Emails (optional)"
										value={r.emails}
										readonly={!sec}
										oninput={(e) => setRowText(r.id, 'emails', e.currentTarget.value)}
									/>
								</div>
							{/if}
						</td>

						<td class="pic-updates">
							{#if !isSection}
								<div class="bx bx-updates"><PointUpdates row={r} /></div>
							{/if}
							{#if sec}
								<div class="point-tools bx bx-tools">
									<span class="field-caption">Point settings</span>
									<div class="pt-grid">
										{#if isSection}
											<button type="button" class="pt-btn pb-child" title="+ Main point" onclick={() => addMinuteRow('main', r.id)}>+ Main point</button>
										{:else}
											<button type="button" class="pt-btn pb-child" title="+ Child" onclick={() => addMinuteRow('sub', r.id)}>+ Child</button>
											<button type="button" class="pt-btn pb-same" title="+ Same level" onclick={() => addMinuteSibling(r.id)}>+ Same level</button>
											<button type="button" class="pt-btn pb-level" title="Indent" onclick={() => moveMinuteLevel(r.id, 1)}>→ Indent</button>
											<button type="button" class="pt-btn pb-level" title="Outdent" disabled={md.depth === 0} onclick={() => moveMinuteLevel(r.id, -1)}>← Outdent</button>
										{/if}
										<button type="button" class="pt-btn pb-move" title="Move up" onclick={() => reorderMinute(r.id, -1)}>↑ Up</button>
										<button type="button" class="pt-btn pb-move" title="Move down" onclick={() => reorderMinute(r.id, 1)}>↓ Down</button>
										{#if !isSection}
											<button type="button" class="pt-btn pb-moveto" title="Move to…" onclick={() => openMove(r.id)}>Move to…</button>
										{/if}
										<button type="button" class="pt-btn pb-del" title="Delete this point (and nested points)" onclick={() => deleteMinuteBranch(r.id)}>Delete</button>
									</div>
								</div>
							{:else}
								<span class="lock-note">🔒 Secretary only</span>
							{/if}
						</td>
					</tr>
				{:else}
					<tr><td colspan="4" class="muted">No minutes rows yet.{sec ? ' Select + Main point to start.' : ''}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>

	<div class="toolbar">
		{#if sec}<button type="button" disabled={syncing} onclick={sync}>{syncing ? 'Updating…' : 'Update master action tracker'}</button>{/if}
		<button type="button" class="secondary" onclick={() => downloadMinutes(meeting.id)}>Export formatted HTML minutes</button>
		<button type="button" class="secondary" onclick={() => printMinutes(meeting.id)}>Print / PDF</button>
	</div>
	<p class="muted">
		Action rows are transferred to the master tracker when you click Update master action tracker; subsequent edits update the
		same linked action.
	</p>
</div>

<dialog bind:this={dlg} class="move-dialog">
	<h3>Move point and its children</h3>
	<label for="moveTarget">New parent or heading</label>
	<select id="moveTarget" bind:value={moveTarget}>
		<option value="">Main point at end of meeting</option>
		{#each moveOptions as r (r.id)}
			<option value={r.id}>{r.kind === 'section' ? 'Heading: ' : (meta.get(r.id)?.number ?? '') + ' '}{truncate(r.title || r.content || 'Untitled point', 85)}</option>
		{/each}
	</select>
	<p class="muted">
		The whole branch moves together. Choosing a point makes this its last child. Choosing a heading makes this its last main point.
	</p>
	<div class="toolbar">
		<button type="button" onclick={confirmMove}>Move</button>
		<button type="button" class="secondary" onclick={() => dlg?.close()}>Cancel</button>
	</div>
</dialog>
