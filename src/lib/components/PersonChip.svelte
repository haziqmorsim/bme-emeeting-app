<script lang="ts">
	import { app } from '#lib/store.svelte.ts';

	let { id }: { id: string } = $props();
	const p = $derived(app.person(id));
</script>

{#if p}
	<span class="pc-chip" style="--pc:{p.color || '#6b7c93'}" title={p.name}>{p.initial || p.name}</span>
{/if}
