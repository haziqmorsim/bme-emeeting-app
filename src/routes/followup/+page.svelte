<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { downloadActionsCSV, emailOwner } from '#lib/export.ts';
	import { fmt } from '#lib/utils.ts';

	const groups = $derived(
		app.fnMembers
			.map((p) => ({ p, items: app.openActions.filter((a) => a.owner_ids.includes(p.id)) }))
			.filter((g) => g.items.length)
	);
</script>

<h2>Follow-up centre</h2>
<div class="notice">
	<strong>Prototype limitation:</strong> Reminders are prepared as email drafts using your email application. They are not sent
	automatically. Scheduled autonomous follow-ups require Power Automate / Outlook (see Microsoft 365 Setup) or a Supabase Edge
	Function with an email provider.
</div>
<div class="panel">
	<div class="section-title">
		<h3>Outstanding actions by owner</h3>
		<button onclick={downloadActionsCSV}>Export action register</button>
	</div>
	{#each groups as { p, items } (p.id)}
		<div class="comment">
			<strong>{p.name}</strong>
			<small>{p.email || '(no email yet)'} · {items.length} outstanding action(s)</small>
			<div class="toolbar"><button onclick={() => emailOwner(p.id)} disabled={!p.email}>Compose reminder email</button></div>
			{#each items as a (a.id)}
				{@const st = app.actionStatus(a)}
				<div>• {a.title} — {fmt(a.due_date)} <span class="badge" class:overdue={st === 'Overdue'}>{st}</span></div>
			{/each}
		</div>
	{:else}
		<p class="muted">Assign open actions to participants to generate follow-ups.</p>
	{/each}
</div>
