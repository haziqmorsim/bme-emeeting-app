import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_KEY;

if (!url || !key || key.startsWith('paste-')) {
	console.error('Supabase is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_KEY in .env');
}

/** Single shared Supabase client (browser session persisted in localStorage). */
export const supabase = createClient(url ?? '', key ?? '', {
	auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

export const ATTACHMENT_BUCKET = 'attachments';
