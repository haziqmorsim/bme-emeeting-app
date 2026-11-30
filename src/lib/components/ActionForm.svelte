<script lang="ts">
	import { createAction } from '#lib/api.ts';
	import OwnerPicker from './OwnerPicker.svelte';

	let { meetingId = null }: { meetingId?: string | null } = $props();

	let title = $state('');
	let owners = $state<string[]>([]);
	let due = $state('');
	let unit = $state('');
	let details = $state('');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		await createAction({ title, owner_ids: owners, due_date: due, unit, details, meeting_id: meetingId });
		title = '';
		owners = [];
		due = '';
		unit = '';
		details = '';
	}
</script>

<form onsubmit={submit}>
	<label for="af-title">Action / deliverable</label>
	<input id="af-title" bind:value={title} required placeholder="What needs to be done?" />
	<span class="field-caption" style="margin-top:12px">Owner</span>
	<OwnerPicker selected={owners} onchange={(ids) => (owners = ids)} />
	<label for="af-due">Due date</label>
	<input id="af-due" type="date" bind:value={due} />
	<label for="af-unit">Business unit</label>
	<input id="af-unit" bind:value={unit} placeholder="e.g. Sales" />
	<label for="af-details">Details / decision reference</label>
	<textarea id="af-details" bind:value={details} placeholder="Context and expected outcome"></textarea>
	<p><button class="a-add" type="submit">+ Add action</button></p>
</form>
