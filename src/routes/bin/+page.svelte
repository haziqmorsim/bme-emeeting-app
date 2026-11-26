<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { emptyBin, purgeFromBin, restoreFromBin } from '#lib/recycle.ts';
	import { stamp } from '#lib/utils.ts';
	import type { BinEntry } from '#lib/types.ts';

	const TYPE_LABEL: Record<string, string> = { point: 'Minute point', meeting: 'Meeting', action: 'Action', person: 'Person' };
	const can = (e: BinEntry) => (e.item_type === 'person' ? app.isSysAdmin : app.isSecretary);
	const anyManageable = $derived(app.bin.some(can));
</script>

<div class="section-title">
	<h2>Recycle Bin</h2>
	{#if anyManageable}<button class="danger" onclick={emptyBin}>Empty recycle bin</button>{/if}
</div>
<p class="muted">
	Deleted minute points (with their nested points, updates and attachments), meetings, actions and people are kept here. Restore puts
	a point back in its original position.
	{#if !app.isSecretary}<strong>Only the Secretary can restore items{app.isSysAdmin ? ' (System Admin: people)' : ''}.</strong>{/if}
</p>
<div class="panel tablewrap">
	{#if app.bin.length}
		<table class="bin-table">
			<thead><tr><th>Deleted</th><th>Type</th><th>Item</th><th>Meeting</th><th>By</th><th></th></tr></thead>
			<tbody>
				{#each app.bin as e (e.id)}
					<tr>
						<td>{stamp(e.deleted_at)}</td>
						<td><span class="badge">{TYPE_LABEL[e.item_type] ?? e.item_type}</span></td>
						<td><strong>{e.label}</strong>{#if e.nested_count > 1}<br /><small>+ {e.nested_count - 1} nested point(s)</small>{/if}</td>
						<td>{e.meeting_title}</td>
						<td>{e.deleted_by ? app.personName(e.deleted_by) : ''}</td>
						<td class="bin-actions">
							{#if can(e)}
								<button class="small-btn" onclick={() => restoreFromBin(e.id)}>Restore</button>
								<button class="danger small-btn" onclick={() => purgeFromBin(e.id)}>Delete forever</button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="muted">The Recycle Bin is empty.</p>
	{/if}
</div>
