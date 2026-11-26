/// <reference types="vite/client" />
// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {}
	interface ImportMetaEnv {
		readonly VITE_SUPABASE_URL: string;
		readonly VITE_SUPABASE_KEY: string;
	}
	interface ImportMeta {
		readonly env: ImportMetaEnv;
	}
}
export {};
