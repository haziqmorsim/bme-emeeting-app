<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { delegatePoint, postPointUpdate, removeDelegate } from '#lib/minutes-api.ts';
	import { when } from '#lib/utils.ts';
	import type { MinuteRow, RowUpdate } from '#lib/types.ts';

	let { row }: { row: MinuteRow } = $props();

	let text = $state('');
	let delegateTo = $state('');
	let busy = $state(false);

	const ups = $derived([...row.row_updates].reverse());
	const allowed = $derived(app.canUpdateRow(row));
	const candidates = $derived(app.fnMembers.filter((p) => !app.rowAssignees(row).includes(p.id)));

	async function post() {
		busy = true;
		try {
			if (await postPointUpdate(row.id, text)) text = '';
		} finally {
			busy = false;
		}
	}
	async function delegate() {
		busy = true;
		try {
			if (await delegatePoint(row.id, delegateTo, text)) {
				text = '';
				delegateTo = '';
			}
		} finally {
			busy = false;
		}
	}
</script>

{#snippet item(u: RowUpdate)}
	<div class="upd upd-{u.kind.toLowerCase()}" style="border-left-color:{app.person(u.by_person)?.color ?? '#6f93c9'}">
		<small>{app.person(u.by_person)?.initial || app.personName(u.by_person)} · {when(u.created_at)}</small>
		{#if u.kind === 'Delegation'}<b>↪ Delegated to {app.personName(u.to_person)}</b>{/if}
		{#if u.content}<div style="white-space:pre-wrap">{u.content}</div>{/if}
	</div>
{/snippet}

{#if row.delegate_ids.length}
	<div class="deleg-list">
		{#each row.delegate_ids as d (d)}
			<span class="deleg-chip" style="--pc:{app.person(d)?.color ?? '#1f3f7a'}">
				↪ {app.personName(d)}
				{#if app.isSecretary}
					<button type="button" class="chip-x" title="Remove delegation" onclick={() => removeDelegate(row.id, d)}>×</button>
				{/if}
			</span>
		{/each}
	</div>
{/if}

<div class="upd-history">
	{#if ups.length}
		{#each ups.slice(0, 2) as u (u.id)}{@render item(u)}{/each}
		{#if ups.length > 2}
			<details class="upd-more">
				<summary>Show {ups.length - 2} earlier</summary>
				{#each ups.slice(2) as u (u.id)}{@render item(u)}{/each}
			</details>
		{/if}
	{:else}
		<small class="muted">No updates yet.</small>
	{/if}
</div>

{#if allowed}
	<textarea class="upd-input" rows="2" placeholder="Comment / progress update…" bind:value={text}></textarea>
	<div class="upd-actions">
		<button type="button" class="small-btn" disabled={busy} onclick={post}>Post</button>
	</div>
	<span class="field-caption">Delegate to</span>
	<div class="upd-actions">
		<select aria-label="Delegate to" bind:value={delegateTo}>
			<option value="">Select person…</option>
			{#each candidates as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
		</select>
		<button type="button" class="secondary small-btn" disabled={busy} onclick={delegate}>Delegate</button>
	</div>
{:else if app.me}
	<small class="lock-note">Only the named PIC / delegate can update.</small>
{/if}
