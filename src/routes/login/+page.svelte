<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '#lib/supabase.ts';
	import { app } from '#lib/store.svelte.ts';
	import { toast } from '#lib/ui.svelte.ts';

	let mode = $state<'signin' | 'signup' | 'forgot'>('signin');
	let email = $state('');
	let password = $state('');
	let password2 = $state('');
	let busy = $state(false);
	let message = $state('');

	let setupName = $state('');
	let setupInitial = $state('');
	let setupFn = $state('Management Meeting');

	const resetting = $derived(page.url.searchParams.has('reset'));
	let newPassword = $state('');

	$effect(() => {
		if (app.status === 'ready' && !resetting) goto('/');
	});

	async function signIn(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		message = '';
		const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
		busy = false;
		if (error) return void (message = error.message);
		await app.bootstrap();
	}

	async function signUp(e: SubmitEvent) {
		e.preventDefault();
		if (password.length < 8) return void (message = 'Password must be at least 8 characters.');
		if (password !== password2) return void (message = 'Passwords do not match.');
		busy = true;
		message = '';
		const { data, error } = await supabase.auth.signUp({
			email: email.trim(),
			password,
			options: { emailRedirectTo: location.origin + '/login' }
		});
		busy = false;
		if (error) return void (message = error.message);
		if (data.session) await app.bootstrap();
		else message = 'Account created. Check your inbox to confirm your email, then sign in.';
	}

	async function forgot(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + '/login?reset=1' });
		busy = false;
		message = error ? error.message : 'If that email has an account, a reset link has been sent.';
	}

	async function setNewPassword(e: SubmitEvent) {
		e.preventDefault();
		if (newPassword.length < 8) return void toast('Password must be at least 8 characters.', true);
		const { error } = await supabase.auth.updateUser({ password: newPassword });
		if (error) return void toast(error.message, true);
		toast('Password updated.');
		await app.bootstrap();
		goto('/');
	}

	async function runSetup(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		const { error } = await supabase.rpc('bootstrap_system_admin', {
			p_name: setupName,
			p_initial: setupInitial,
			p_function_name: setupFn
		});
		busy = false;
		if (error) return void toast(error.message, true, 9000);
		await app.bootstrap();
		toast('Setup complete. Add people in People Master, then set up Meeting Functions.');
		goto('/people');
	}

	async function signOut() {
		await supabase.auth.signOut();
		app.reset();
		app.status = 'signed-out';
	}
</script>

{#if resetting}
	<div class="panel signin-card">
		<h2>Set a new password</h2>
		<form onsubmit={setNewPassword}>
			<label for="np">New password (min. 8 characters)</label>
			<input id="np" type="password" autocomplete="new-password" bind:value={newPassword} required />
			<p><button>Update password</button></p>
		</form>
	</div>
{:else if app.status === 'loading'}
	<div class="panel signin-card"><p class="muted">Loading…</p></div>
{:else if app.status === 'setup'}
	<div class="panel signin-card">
		<h2>First-time setup</h2>
		<p class="muted">
			No users exist yet. Create the first <strong>System Admin</strong> for <strong>{app.authEmail}</strong>. You can add other people and meeting functions after this.
		</p>
		<form onsubmit={runSetup}>
			<label for="sn">Full name</label>
			<input id="sn" bind:value={setupName} required />
			<label for="si">Initials</label>
			<input id="si" bind:value={setupInitial} maxlength="6" />
			<label for="sf">First meeting function name</label>
			<input id="sf" bind:value={setupFn} placeholder="Management Meeting" />
			<p><button disabled={busy}>Create System Admin</button></p>
		</form>
		<button class="secondary small-btn" onclick={signOut}>Sign out</button>
	</div>
{:else if app.status === 'no-access'}
	<div class="panel signin-card">
		<h2>No meeting access</h2>
		<p>
			You are signed in as <strong>{app.authEmail}</strong>, but this email is not in the People Master. Please ask the System Admin to add you with this exact email address, then sign in again.
		</p>
		<div class="toolbar">
			<button onclick={() => app.bootstrap()}>Try again</button>
			<button class="secondary" onclick={signOut}>Sign out</button>
		</div>
	</div>
{:else}
	<div class="panel signin-card">
		{#if mode === 'signin'}
			<h2>Sign in</h2>
			<p class="muted">
				Meetings are <strong>Private &amp; Confidential</strong>. You will only see the meeting functions you are a member of.
			</p>
			<form onsubmit={signIn}>
				<label for="em">E-mail</label>
				<input id="em" type="email" autocomplete="email" bind:value={email} required />
				<label for="pw">Password</label>
				<input id="pw" type="password" autocomplete="current-password" bind:value={password} required />
				<div class="forgot-pw">
					<button class="secondary small-btn" onclick={() => ((mode = 'forgot'), (message = ''))}>Forgot password?</button>
				</div>
				<p><button class="sign-in" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></p>
			</form>
			<button class="secondary small-btn" onclick={() => ((mode = 'signup'), (message = ''))}>First time? Create your account</button>
		{:else if mode === 'signup'}
			<h2>Create your account</h2>
			<p class="muted">Use the email address the System Admin recorded for you in the People Master.</p>
			<form onsubmit={signUp}>
				<label for="em2">Email</label>
				<input id="em2" type="email" autocomplete="email" bind:value={email} required />
				<label for="pw2">Password (min. 8 characters)</label>
				<input id="pw2" type="password" autocomplete="new-password" bind:value={password} required />
				<label for="pw3">Confirm password</label>
				<input id="pw3" type="password" autocomplete="new-password" bind:value={password2} required />
				<p><button class="sign-up" disabled={busy}>Create account</button></p>
			</form>
			<button class="secondary small-btn" onclick={() => ((mode = 'signin'), (message = ''))}>Back to sign in</button>
		{:else}
			<h2>Reset password</h2>
			<form onsubmit={forgot}>
				<label for="em3">Email</label>
				<input id="em3" type="email" bind:value={email} required />
				<p><button class="send-link" disabled={busy}>Send reset link</button></p>
			</form>
			<button class="secondary small-btn" onclick={() => ((mode = 'signin'), (message = ''))}>Back to sign in</button>
		{/if}
		{#if message}<p class="notice" style="margin-top:12px">{message}</p>{/if}
	</div>
{/if}

<style>
	.forgot-pw {
		display: flex;
		justify-content: flex-end;
		margin: 10px 0;
	}

	.sign-in, .sign-up, .send-link {
		margin-top: 10px;
	}
</style>