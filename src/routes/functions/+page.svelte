<script lang="ts">
	import { onMount } from 'svelte';
	import { supabase } from '#lib/supabase.ts';
	import { app } from '#lib/store.svelte.ts';
	import { createFunction, deleteFunction, renameFunction, setAllMembers, setMember, setMemberRole } from '#lib/api.ts';
	import type { FunctionRole } from '#lib/types.ts';

	interface Stats {
		function_id: string;
		members: number;
		meetings: number;
		actions: number;
		bin_items: number;
	}
	let stats = $state<Record<string, Stats>>({});
	let newName = $state('');

	async function loadStats() {
		const { data } = await supabase.rpc('function_stats');
		stats = Object.fromEntries(((data ?? []) as Stats[]).map((s) => [s.function_id, s]));
	}
	onMount(loadStats);

	async function add(e: SubmitEvent) {
		e.preventDefault();
		await createFunction(newName);
		newName = '';
		await loadStats();
	}
	const member = (fid: string, pid: string) => app.members.find((m) => m.function_id === fid && m.person_id === pid);
</script>

{#if !app.isSysAdmin}
	<p>System Admin only.</p>
{:else}
	<div class="section-title"><h2>Meeting Functions (P&amp;C groups)</h2></div>
	<p class="muted">
		Each function's meetings, minutes, actions, attachments and recycle bin are visible <strong>only to its members</strong>.
		<strong>Secretary</strong> types and structures the minutes for that function. <strong>Member</strong> can view, and update /
		comment / attach / delegate on points where they are the named PIC. Content of other functions is never shown on this page.
	</p>
	<div class="panel">
		<form class="fn-add" onsubmit={add}>
			<label>New meeting function<input bind:value={newName} required placeholder="e.g. EXCO Meeting, Board Meeting, Operations Meeting" /></label>
			<button>+ Add function</button>
		</form>
	</div>

	{#each app.functions as f (f.id)}
		{@const s = stats[f.id]}
		{@const mem = app.members.filter((m) => m.function_id === f.id)}
		<div class="panel fn-card" style="border-top:4px solid {app.fnColor(f.id)}">
			<div class="fn-head">
				<input class="fn-name" aria-label="Function name" value={f.name} onchange={(e) => renameFunction(f.id, e.currentTarget.value)} />
				<small class="muted">{mem.length} member(s){s ? ` · ${s.meetings} meeting(s) · ${s.actions} action(s)` : ''}</small>
				<span class="fn-tools">
					<button type="button" class="secondary small-btn" onclick={() => setAllMembers(f.id, true)}>Select all</button>
					<button type="button" class="secondary small-btn" onclick={() => setAllMembers(f.id, false)}>Clear</button>
					<button type="button" class="danger small-btn" onclick={async () => { await deleteFunction(f.id, (s?.meetings ?? 0) + (s?.bin_items ?? 0)); await loadStats(); }}>Delete function</button>
				</span>
			</div>
			<div class="fn-grid">
				{#each app.people as p (p.id)}
					{@const mm = member(f.id, p.id)}
					<div class="fn-person" class:is-member={!!mm}>
						<label>
							<input type="checkbox" checked={!!mm} onchange={(e) => setMember(f.id, p.id, e.currentTarget.checked)} />
							{p.name} <small>{p.initial}</small>
						</label>
						<select aria-label="Role of {p.name}" disabled={!mm} value={mm?.role ?? 'Member'} onchange={(e) => setMemberRole(f.id, p.id, e.currentTarget.value as FunctionRole)}>
							<option value="Member">Member</option>
							<option value="Secretary">Secretary</option>
						</select>
					</div>
				{/each}
			</div>
			{#if !mem.some((x) => x.role === 'Secretary')}
				<p class="fn-warn">No Secretary assigned — nobody can type minutes for this function.</p>
			{/if}
		</div>
	{/each}
{/if}

<style>
	label {
		margin: 0;
	}
</style>