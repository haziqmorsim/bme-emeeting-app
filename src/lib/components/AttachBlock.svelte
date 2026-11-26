<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { attachFiles, canAttach, canRemoveAttachment, openAttachment, removeAttachment } from '#lib/attachments.ts';
	import { ficon, fsize, stamp } from '#lib/utils.ts';
	import type { MinuteRow } from '#lib/types.ts';

	let { row }: { row: MinuteRow } = $props();
	let dragOn = $state(false);
	let busy = $state(false);
	const can = $derived(canAttach(row.id));

	async function add(files: FileList | File[] | null | undefined) {
		if (!files || !files.length) return;
		busy = true;
		try {
			await attachFiles(row.id, files);
		} finally {
			busy = false;
		}
	}
</script>

<div
	class="att-block"
	class:drag-on={dragOn}
	role="group"
	aria-label="Attachments"
	ondragover={(e) => {
		if (!can) return;
		e.preventDefault();
		dragOn = true;
	}}
	ondragleave={() => (dragOn = false)}
	ondrop={(e) => {
		if (!can) return;
		e.preventDefault();
		dragOn = false;
		add(e.dataTransfer?.files);
	}}
>
	<div class="att-head">
		<span class="field-caption">Attachments{row.attachments.length ? ` (${row.attachments.length})` : ''}{busy ? ' · uploading…' : ''}</span>
		{#if can}
			<label class="att-add" title="Attach files to this point">
				+ Attach
				<input
					type="file"
					multiple
					onchange={(e) => {
						const files = [...(e.currentTarget.files ?? [])];
						e.currentTarget.value = '';
						add(files);
					}}
				/>
			</label>
		{/if}
	</div>
	{#if row.attachments.length}
		<div class="att-list">
			{#each row.attachments as a (a.id)}
				<span class="att-chip">
					<button
						type="button"
						class="att-open"
						title="{a.name} · {fsize(a.size_bytes)} · {app.personName(a.uploaded_by)} · {stamp(a.created_at)}"
						onclick={() => openAttachment(a)}
					>
						<span class="att-ic">{ficon(a.name)}</span>{a.name}
					</button>
					<small>{fsize(a.size_bytes)}</small>
					{#if canRemoveAttachment(a, row.id)}
						<button type="button" class="chip-x" title="Remove" onclick={() => removeAttachment(row.id, a)}>×</button>
					{/if}
				</span>
			{/each}
		</div>
	{/if}
	{#if can}<small class="att-hint">or drag &amp; drop files onto this box</small>{/if}
</div>
