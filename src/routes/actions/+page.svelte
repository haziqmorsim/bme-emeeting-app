<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { postActionComment, updateAction } from '#lib/api.ts';
	import { deleteAction } from '#lib/recycle.ts';
	import { downloadActionsCSV } from '#lib/export.ts';
	import { STATUSES, tone } from '#lib/utils.ts';
	import type { Status } from '#lib/types.ts';
	import ActionForm from '#lib/components/ActionForm.svelte';
	import OwnerPicker from '#lib/components/OwnerPicker.svelte';

	let q = $state('');
	let statusFilter = $state('');
	let openId = $state<string | null>(null);

	const sec = $derived(app.isSecretary);
	const filtered = $derived(
		app.actions.filter((a) => {
			const hay = (a.title + ' ' + a.unit + ' ' + app.personName(a.owner_ids)).toLowerCase();
			return hay.includes(q.toLowerCase()) && (!statusFilter || app.actionStatus(a) === statusFilter);
		})
	);
	const detail = $derived(app.actions.find((a) => a.id === openId));
	const detailComments = $derived(app.comments.filter((c) => c.action_id === openId));

	let detailText = $state('');
	let commentText = $state('');
	let commentAuthor = $state('');

	function open(id: string) {
		openId = id;
		detailText = app.actions.find((a) => a.id === id)?.details ?? '';
		commentText = '';
		commentAuthor = app.me?.id ?? '';
		setTimeout(() => document.getElementById('actionDetail')?.scrollIntoView({ behavior: 'smooth' }), 30);
	}

	async function addComment(e: SubmitEvent) {
		e.preventDefault();
		if (!openId || !commentText.trim()) return;
		await postActionComment(openId, commentText, commentAuthor);
		commentText = '';
	}
</script>

<div class="section-title">
	<h2>Master action tracker</h2>
	<button onclick={downloadActionsCSV}>Export CSV</button>
</div>

{#if sec}
	<div class="panel">
		<details>
			<summary style="cursor:pointer;font-weight:700">+ Add action item</summary>
			<ActionForm />
		</details>
	</div>
{/if}

<div class="panel">
	<div class="row">
		<input placeholder="Search actions, units, owners..." aria-label="Search actions" bind:value={q} />
		<select aria-label="Filter by status" bind:value={statusFilter}>
			<option value="">All statuses</option>
			{#each [...STATUSES, 'Overdue'] as s (s)}<option value={s}>{s}</option>{/each}
		</select>
	</div>
	<div class="tablewrap">
		<table>
			<thead>
				<tr><th>Action ID / item</th><th>Unit</th><th>Owner</th><th>Due</th><th>Status</th><th>Details / comments</th><th>Manage</th></tr>
			</thead>
			<tbody>
				{#each filtered as a (a.id)}
					{@const st = app.actionStatus(a)}
					{@const canStatus = sec || app.isActionOwner(a)}
					<tr>
						<td><small>{a.id.slice(0, 8)}</small><br /><strong>{a.title}</strong></td>
						<td>{a.unit}</td>
						<td style="min-width:200px">
							<OwnerPicker selected={a.owner_ids} disabled={!sec} onchange={(ids) => updateAction(a.id, { owner_ids: ids })} />
						</td>
						<td>
							<input type="date" aria-label="Due date" value={a.due_date ?? ''} disabled={!sec} onchange={(e) => updateAction(a.id, { due_date: e.currentTarget.value || null })} />
						</td>
						<td>
							<select aria-label="Status" value={a.status} data-tone={tone(a.status)} disabled={!canStatus} onchange={(e) => updateAction(a.id, { status: e.currentTarget.value as Status })}>
								{#each STATUSES as s (s)}<option value={s}>{s}</option>{/each}
							</select>
							{#if st === 'Overdue'}<br /><small>⚠ Overdue</small>{/if}
						</td>
						<td><button class="secondary" onclick={() => open(a.id)}>Open ({app.comments.filter((c) => c.action_id === a.id).length})</button></td>
						<td>{#if sec}<button class="danger" onclick={() => deleteAction(a.id)}>Delete</button>{/if}</td>
					</tr>
				{:else}
					<tr><td colspan="7" class="muted">No actions found.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

{#if detail}
	<div class="panel" id="actionDetail">
		<div class="section-title">
			<h3>{detail.title}</h3>
			<button class="secondary" onclick={() => (openId = null)}>Close</button>
		</div>
		<p><small>{detail.id.slice(0, 8)} · {detail.unit || 'No unit'} · {app.personName(detail.owner_ids)} · {app.meeting(detail.meeting_id)?.title ?? 'General / no meeting'}</small></p>
		<label for="detailText">Action details</label>
		<textarea id="detailText" bind:value={detailText} readonly={!sec}></textarea>
		{#if sec}<p><button class="secondary" onclick={() => updateAction(detail.id, { details: detailText })}>Save details</button></p>{/if}

		<h3>Conversation &amp; progress history</h3>
		{#each detailComments as c (c.id)}
			<div class="comment">
				<small>{app.personName(c.author_id)} · {new Date(c.created_at).toLocaleString()}</small>
				<div style="white-space:pre-wrap">{c.content}</div>
			</div>
		{:else}
			<p class="muted">No comments yet.</p>
		{/each}

		{#if sec || app.isActionOwner(detail)}
			<form onsubmit={addComment}>
				{#if sec}
					<label for="cauthor">Comment by</label>
					<select id="cauthor" bind:value={commentAuthor}>
						{#each app.fnMembers as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
					</select>
				{/if}
				<label for="ctext">Progress update / comment</label>
				<textarea id="ctext" bind:value={commentText} required></textarea>
				<button>Add comment</button>
			</form>
		{:else}
			<p class="lock-note">Only the action owner or the Secretary can comment.</p>
		{/if}
	</div>
{/if}
