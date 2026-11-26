<script lang="ts">
	import { goto } from '$app/navigation';
	import { app } from '#lib/store.svelte.ts';
	import { deleteMeeting } from '#lib/recycle.ts';
	import { downloadMinutes } from '#lib/export.ts';
	import { fmt } from '#lib/utils.ts';

	const list = $derived([...app.meetings].reverse());
	const sec = $derived(app.isSecretary);

	async function edit(id: string) {
		await app.setActiveMeeting(id);
		goto('/live');
	}
</script>

<div class="section-title">
	<h2>Meetings &amp; minutes archive</h2>
	{#if sec}<a class="btn" style="text-decoration:none" href="/live?new=1">+ New meeting</a>{/if}
</div>

<div class="panel">
	<div class="tablewrap">
		<table>
			<thead><tr><th>Date</th><th>Meeting</th><th>Chair</th><th>Status</th><th>Actions</th><th>Options</th></tr></thead>
			<tbody>
				{#each list as m (m.id)}
					<tr>
						<td>{fmt(m.meeting_date)}</td>
						<td><strong>{m.title}</strong></td>
						<td>{app.personName(m.chair_id)}</td>
						<td><span class="badge">{m.status}</span></td>
						<td>{app.actions.filter((a) => a.meeting_id === m.id).length}</td>
						<td>
							<button onclick={() => edit(m.id)}>{sec ? 'Edit' : 'Open'}</button>
							<button class="secondary" onclick={() => downloadMinutes(m.id)}>HTML</button>
							{#if sec}<button class="danger" onclick={() => deleteMeeting(m.id)}>Delete</button>{/if}
						</td>
					</tr>
				{:else}
					<tr><td colspan="6" class="muted">No meetings yet.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>
