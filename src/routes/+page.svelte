<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { fmt } from '#lib/utils.ts';

	const open = $derived(app.openActions);
	const overdue = $derived(open.filter((a) => app.actionStatus(a) === 'Overdue'));
	const completed = $derived(app.actions.filter((a) => a.status === 'Completed').length);
	const attention = $derived([...open].sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')).slice(0, 8));
</script>

<h2>Management overview</h2>

{#if !app.currentFnId}
	<div class="notice">
		You are not a member of any meeting function yet.
		{#if app.isSysAdmin}Open <a href="/functions">Meeting Functions</a> to create one and add members.{:else}Please ask the System Admin to add you.{/if}
	</div>
{:else}
	<div class="grid">
		<div class="panel"><small>Open actions</small><div class="metric">{open.length}</div></div>
		<div class="panel"><small>Overdue actions</small><div class="metric">{overdue.length}</div></div>
		<div class="panel"><small>Completed actions</small><div class="metric">{completed}</div></div>
	</div>
	<div class="two">
		<div class="panel">
			<div class="section-title"><h3>Next steps</h3></div>
			<p>Create a meeting, add participants, then record notes and actions as your meeting runs.</p>
			<div class="toolbar">
				<a class="btn" href="/live" style="text-decoration:none">Open live meeting</a>
				<a class="btn secondary" href="/people" style="text-decoration:none">Manage participants</a>
			</div>
		</div>
		<div class="panel">
			<h3>Actions needing attention</h3>
			{#if attention.length}
				<div class="tablewrap">
					<table>
						<thead><tr><th>Action</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead>
						<tbody>
							{#each attention as a (a.id)}
								{@const st = app.actionStatus(a)}
								<tr>
									<td>{a.title}</td>
									<td>{app.personName(a.owner_ids)}</td>
									<td>{fmt(a.due_date)}</td>
									<td><span class="badge" class:overdue={st === 'Overdue'}>{st}</span></td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else}
				<p class="muted">No outstanding actions yet.</p>
			{/if}
		</div>
	</div>
{/if}
