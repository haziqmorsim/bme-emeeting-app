<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { createPerson, updatePerson } from '#lib/api.ts';
	import { deletePerson } from '#lib/recycle.ts';
	import type { Access } from '#lib/types.ts';
	import PersonChip from '#lib/components/PersonChip.svelte';

	const admin = $derived(app.isSysAdmin);
	let name = $state('');
	let initial = $state('');
	let email = $state('');

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (!email.trim()) return;
		const p = await createPerson({ name, initial, email });
		if (p) {
			name = '';
			initial = '';
			email = '';
		}
	}
</script>

<h2>People master</h2>
<p class="muted">
	Each person has a colour tag, used when picking PICs and shown throughout the minutes.
	{#if admin}Click the colour box to change it.{/if}
	New people typed into the PIC box are added here automatically — complete their email when known. A person signs in by creating an
	account with the <strong>same email</strong> recorded here.
	{#if !admin}<strong>Only a System Admin can edit this list.</strong>{/if}
</p>

{#if admin}
	<div class="panel">
		<details>
			<summary style="cursor:pointer;font-weight:700">Add person manually</summary>
			<form onsubmit={add}>
				<label for="pn">Full name</label><input id="pn" bind:value={name} required />
				<label for="pi">Initial</label><input id="pi" bind:value={initial} />
				<label for="pe">Email</label><input id="pe" type="email" bind:value={email} required />
				<p class="p-add"><button>Add person</button></p>
			</form>
		</details>
	</div>
{/if}

<div class="panel tablewrap">
	<table class="master-table">
		<thead>
			<tr><th>Colour tag</th><th>Name</th><th>Initial</th><th>Email</th><th>System access</th><th>Account</th><th></th></tr>
		</thead>
		<tbody>
			{#each app.people as p (p.id)}
				<tr class:needs-email={!p.email}>
					<td>
						<span class="pc-swatch">
							<PersonChip id={p.id} />
							{#if admin}
								<input type="color" aria-label="Colour for {p.name}" value={p.color} onchange={(e) => updatePerson(p.id, { color: e.currentTarget.value })} />
							{/if}
						</span>
					</td>
					<td>
						<input aria-label="name" value={p.name} readonly={!admin} onchange={(e) => updatePerson(p.id, { name: e.currentTarget.value.trim() })} />
						{#if p.auto_added}<small class="auto-badge">Auto-added</small>{/if}
					</td>
					<td><input aria-label="initial" value={p.initial} readonly={!admin} onchange={(e) => updatePerson(p.id, { initial: e.currentTarget.value.trim().toUpperCase() })} /></td>
					<td>
						<input
							aria-label="email"
							type="email"
							placeholder={p.email ? '' : 'Email needed'}
							value={p.email ?? ''}
							readonly={!admin}
							onchange={(e) => updatePerson(p.id, { email: e.currentTarget.value })}
						/>
					</td>
					<td>
						<select aria-label="Access" value={p.access} disabled={!admin} onchange={(e) => updatePerson(p.id, { access: e.currentTarget.value as Access })}>
							<option value="Admin">System Admin</option>
							<option value="User">User</option>
						</select>
					</td>
					<td><small>{p.user_id ? 'Signed up' : 'Not yet'}</small></td>
					<td>{#if admin && p.id !== app.me?.id}<button class="danger small-btn" onclick={() => deletePerson(p.id)}>Delete</button>{/if}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
