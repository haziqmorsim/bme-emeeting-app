import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import { defineConfig } from 'vite';

// SvelteKit 3 reads its configuration from the sveltekit() plugin options.
// The app runs as a single-page app (no server): all data lives in Supabase.
export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter({ fallback: 'index.html' })
		})
	]
});
