<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '#lib/supabase.ts';
	import { app } from '#lib/store.svelte.ts';
	import { hideUndo, ui } from '#lib/ui.svelte.ts';
	import { flushRowPatches } from '#lib/minutes-api.ts';
	import { restoreFromBin } from '#lib/recycle.ts';
	import { exportBackup } from '#lib/export.ts';

	let { children } = $props();

	const NAV = [
		{ href: '/', label: 'Dashboard' },
		{ href: '/live', label: 'Live Meeting' },
		{ href: '/actions', label: 'Action Tracker' },
		{ href: '/meetings', label: 'Meetings & Minutes' },
		{ href: '/people', label: 'People Master' },
		{ href: '/followup', label: 'Follow-up Centre' },
		{ href: '/m365', label: 'Microsoft 365 Setup' }
	];

	const path = $derived(page.url.pathname);
	const onLogin = $derived(path.startsWith('/login'));
	const isActive = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));

	onMount(() => {
		void app.bootstrap();
		const { data } = supabase.auth.onAuthStateChange((event) => {
			if (event === 'SIGNED_OUT') {
				app.reset();
				app.status = 'signed-out';
			} else if (event === 'PASSWORD_RECOVERY') {
				goto('/login?reset=1');
			}
		});
		const beforeUnload = () => void flushRowPatches();
		window.addEventListener('beforeunload', beforeUnload);
		return () => {
			data.subscription.unsubscribe();
			window.removeEventListener('beforeunload', beforeUnload);
		};
	});

	// Anyone not fully signed in is sent to the login / setup page.
	$effect(() => {
		if (app.status !== 'loading' && app.status !== 'ready' && !onLogin) goto('/login');
	});

	async function signOut() {
		await flushRowPatches();
		await supabase.auth.signOut();
		goto('/login');
	}

	function onKey(ev: KeyboardEvent) {
		if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z' && ui.undo) {
			const t = ev.target as HTMLElement | null;
			if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
			ev.preventDefault();
			void restoreFromBin(ui.undo.binId);
		}
	}
</script>

<svelte:window onkeydown={onKey} />

<header class="app-header">
	<div class="brand">
		<img class="brand-logo" src="/bme-logo.png" alt="BoilerMech Energy" />
		<div>
			<h1>BME Management Meeting System</h1>
			<small>Minutes · Decisions · Actions · Follow-ups</small>
		</div>
	</div>
	{#if app.status === 'ready' && app.me}
		<div class="header-tools">
			<div class="access-bar">
				{#if app.myFunctions.length}
					<label class="fn-switch" style="--fn:{app.fnColor(app.currentFnId)}">
						<span>Function</span>
						<select aria-label="Meeting function" value={app.currentFnId} onchange={(e) => app.switchFunction(e.currentTarget.value)}>
							{#each app.myFunctions as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
						</select>
					</label>
				{/if}
				<span class="who">
					{app.me.name}<span class="role-badge {app.isSysAdmin ? 'role-admin' : 'role-pic'}">{app.isSysAdmin ? 'System Admin' : app.role || 'User'}</span>
				</span>
				<button class="secondary small-btn" onclick={signOut}>Sign out</button>
			</div>
			<button class="secondary" disabled={!app.isSecretary && !app.isSysAdmin} title="Export this function's records as JSON" onclick={exportBackup}>
				Backup data
			</button>
		</div>
	{/if}
</header>

{#if app.status === 'ready' && !onLogin}
	<nav class="app-nav">
		{#each NAV as n (n.href)}
			<a href={n.href} class:active={isActive(n.href)}>{n.label}</a>
		{/each}
		<a href="/bin" class:active={isActive('/bin')}>Recycle Bin{#if app.binCount}<span class="bin-count">{app.binCount}</span>{/if}</a>
		{#if app.isSysAdmin}<a href="/functions" class:active={isActive('/functions')}>Meeting Functions</a>{/if}
	</nav>
{/if}

<main>
	{#if onLogin}
		{@render children()}
	{:else if app.status === 'ready'}
		{#if app.currentFn}
			<div class="pc-banner" style="--fn:{app.fnColor(app.currentFnId)}">
				<span class="pc-tag">P&amp;C</span>
				<span>
					<b>{app.currentFn.name}</b> · Private &amp; Confidential — visible only to its {app.fnMembers.length} member(s). Your role:
					<b>{app.role || '—'}</b>
				</span>
			</div>
		{/if}
		{@render children()}
	{:else}
		<div class="panel signin-card"><p class="muted">Loading…</p></div>
	{/if}
</main>

<footer>
	BME Management Meeting System · Records are stored in Supabase with row-level security. Outlook automation and SharePoint sync
	require Microsoft 365 deployment (see Microsoft 365 Setup).
</footer>

{#each ui.toasts as t, i (t.id)}
	<div class="bme-toast" class:error={t.error} role="status" style="bottom:{18 + i * 62}px">{t.text}</div>
{/each}

{#if ui.undo}
	{@const u = ui.undo}
	<div id="undoBar" role="status">
		<span>Deleted: <b>{u.label}</b>{u.nested > 1 ? ` (+${u.nested - 1} nested)` : ''}</span>
		<button type="button" class="undo-btn" onclick={() => restoreFromBin(u.binId)}>Undo</button>
		<button type="button" class="undo-close" aria-label="Dismiss" onclick={hideUndo}>×</button>
	</div>
{/if}
