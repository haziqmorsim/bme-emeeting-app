<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import PersonChip from './PersonChip.svelte';
	import type { Person } from '#lib/types.ts';

	let {
		selected,
		disabled = false,
		quickAdd = false,
		onchange,
		onquickadd
	}: {
		selected: string[];
		disabled?: boolean;
		quickAdd?: boolean;
		onchange: (ids: string[]) => void;
		onquickadd?: (text: string) => void;
	} = $props();

	let newName = $state('');

	// Members of the current function, plus anyone already selected.
	const candidates = $derived.by((): Person[] => {
		const ids = new Set([...app.fnMembers.map((p) => p.id), ...selected]);
		return app.people.filter((p) => ids.has(p.id));
	});

	function toggle(id: string, on: boolean) {
		const next = on ? [...selected.filter((x) => x !== id), id] : selected.filter((x) => x !== id);
		onchange(next);
	}

	function add() {
		const t = newName.trim();
		if (!t) return;
		onquickadd?.(t);
		newName = '';
	}
</script>

<details class="owner-picker">
	<summary>
		{#if selected.length}
			{#each selected as id (id)}<PersonChip {id} />{/each}
		{:else}
			<span class="muted pc-none">Unassigned · click to pick</span>
		{/if}
	</summary>
	<div class="owner-list pc-grid">
		{#each candidates as p (p.id)}
			<label class="pc-opt" style="--pc:{p.color || '#6b7c93'}" title={p.name + (p.email ? ' · ' + p.email : '')}>
				<input
					type="checkbox"
					checked={selected.includes(p.id)}
					{disabled}
					onchange={(e) => toggle(p.id, e.currentTarget.checked)}
				/>
				<span><i class="pc-dot"></i><b>{p.initial}</b> {p.name}</span>
			</label>
		{/each}
	</div>
	{#if quickAdd && !disabled}
		<div class="owner-new">
			<input
				bind:value={newName}
				placeholder="Not listed? Type full name"
				aria-label="Add new person"
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						add();
					}
				}}
			/>
			<button type="button" class="small-btn" onclick={add}>Add</button>
		</div>
	{/if}
	<small>{disabled ? 'Read only' : 'Click a colour tag to select / unselect'}</small>
</details>
