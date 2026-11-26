<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { app } from '#lib/store.svelte.ts';
	import { createMeeting, importTranscript, moveMeetingToFunction, persistMeetingText, updateMeeting } from '#lib/api.ts';
	import { MEETING_STATUSES, fmt, today } from '#lib/utils.ts';
	import type { MeetingStatus } from '#lib/types.ts';
	import MinutesGrid from '#lib/components/MinutesGrid.svelte';

	const newMode = $derived(page.url.searchParams.has('new'));
	const m = $derived(newMode ? undefined : app.activeMeeting);
	const sec = $derived(app.isSecretary);
	const secretaryFns = $derived(app.myFunctions.filter((f) => app.roleIn(f.id) === 'Secretary'));

	// new meeting form
	let title = $state('');
	let date = $state(today());
	let chair = $state('');
	let agenda = $state('');
	let fileInput = $state<HTMLInputElement>();

	// keep the rows in step with the meeting being shown
	$effect(() => {
		if (m && app.rowsMeetingId !== m.id) void app.loadRows(m.id);
	});

	async function create(e: SubmitEvent) {
		e.preventDefault();
		await createMeeting({ title, date, chair, agenda });
		title = '';
		agenda = '';
		goto('/live');
	}

	/** Sets freeform notes HTML without clobbering the text while someone is typing. */
	function html(node: HTMLElement, value: string) {
		node.innerHTML = value || '';
		return {
			update(v: string) {
				if (document.activeElement !== node) node.innerHTML = v || '';
			}
		};
	}
</script>

{#if !app.currentFnId}
	<div class="notice">You are not a member of any meeting function.</div>
{:else if !m}
	<h2>Live meeting workspace</h2>
	{#if sec}
		<div class="panel">
			<h3>Start a meeting</h3>
			<form onsubmit={create}>
				<label for="mtitle">Meeting title</label>
				<input id="mtitle" bind:value={title} placeholder="Weekly Management Meeting" required />
				<div class="two">
					<div>
						<label for="mdate">Date</label>
						<input id="mdate" type="date" bind:value={date} />
					</div>
					<div>
						<label for="mchair">Chairperson</label>
						<select id="mchair" bind:value={chair}>
							<option value="">Unassigned</option>
							{#each app.fnMembers as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
						</select>
					</div>
				</div>
				<label for="magenda">Agenda (one item per line)</label>
				<textarea id="magenda" bind:value={agenda} placeholder={'1. Business unit updates\n2. Outstanding action items\n3. Decisions'}></textarea>
				<div class="toolbar" style="margin-top:12px">
					<button>Create meeting</button>
					{#if app.meetings.length}<a class="btn secondary" style="text-decoration:none" href="/live">Cancel</a>{/if}
				</div>
			</form>
		</div>
	{:else}
		<div class="panel"><p class="muted">No meetings yet in this function. The Secretary creates meetings.</p></div>
	{/if}
{:else}
	<div class="section-title">
		<h2>Live meeting — {m.title}</h2>
		<div class="toolbar" style="margin:0">
			{#if sec}<a class="btn secondary" style="text-decoration:none" href="/live?new=1">+ New meeting</a>{/if}
			<a class="btn secondary" style="text-decoration:none" href="/meetings">All meetings</a>
		</div>
	</div>

	{#if sec && secretaryFns.length > 1}
		<div class="fn-move">
			Meeting function:
			<select aria-label="Move meeting to function" value={m.function_id} onchange={(e) => moveMeetingToFunction(m.id, e.currentTarget.value)}>
				{#each secretaryFns as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
			</select>
			<small>Moving changes who can see this meeting.</small>
		</div>
	{/if}

	<div class="panel">
		<div class="row">
			{#if sec}
				<div class="title-edit">
					<label for="meetingTitleInput">Meeting title <small>(Secretary)</small></label>
					<input
						id="meetingTitleInput"
						value={m.title}
						maxlength="150"
						onchange={(e) => updateMeeting(m.id, { title: e.currentTarget.value.trim() })}
						onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
					/>
				</div>
			{/if}
			<div>
				<label for="activeMeeting">Active meeting</label>
				<select id="activeMeeting" value={m.id} onchange={(e) => app.setActiveMeeting(e.currentTarget.value)}>
					{#each app.meetings as x (x.id)}<option value={x.id}>{x.title} · {fmt(x.meeting_date)}</option>{/each}
				</select>
			</div>
			<div>
				<label for="mdate2">Meeting date</label>
				<input id="mdate2" type="date" value={m.meeting_date} disabled={!sec} onchange={(e) => updateMeeting(m.id, { meeting_date: e.currentTarget.value })} />
			</div>
			<div>
				<label for="mstatus">Approval status</label>
				<select id="mstatus" value={m.status} disabled={!sec} onchange={(e) => updateMeeting(m.id, { status: e.currentTarget.value as MeetingStatus })}>
					{#each MEETING_STATUSES as s (s)}<option value={s}>{s}</option>{/each}
				</select>
			</div>
			<div>
				<label for="mchair2">Chairperson</label>
				<select id="mchair2" value={m.chair_id ?? ''} disabled={!sec} onchange={(e) => updateMeeting(m.id, { chair_id: e.currentTarget.value || null })}>
					<option value="">Unassigned</option>
					{#each app.fnMembers as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				</select>
			</div>
		</div>
		<label for="agenda">Agenda / presentation reference</label>
		<textarea id="agenda" style="min-height:70px" value={m.agenda} readonly={!sec} oninput={(e) => persistMeetingText(m.id, 'agenda', e.currentTarget.value)}></textarea>
		{#if sec}
			<div class="toolbar" style="margin-top:10px">
				<button class="secondary" onclick={() => fileInput?.click()}>Import Teams transcript</button>
				<input
					class="hide"
					type="file"
					accept=".txt,.vtt"
					bind:this={fileInput}
					onchange={(e) => {
						const f = e.currentTarget.files?.[0];
						e.currentTarget.value = '';
						if (f) importTranscript(m.id, f);
					}}
				/>
			</div>
		{/if}
	</div>

	{#if app.rowsMeetingId === m.id}
		<MinutesGrid meeting={m} />
	{:else}
		<div class="panel"><p class="muted">Loading minutes…</p></div>
	{/if}

	<details class="panel">
		<summary>Additional freeform notes and imported transcript</summary>
		<div
			class="editor"
			contenteditable={sec}
			role="textbox"
			tabindex="0"
			aria-multiline="true"
			aria-label="Additional notes"
			use:html={m.minutes_html}
			oninput={(e) => persistMeetingText(m.id, 'minutes_html', e.currentTarget.innerHTML)}
		></div>
	</details>
{/if}
