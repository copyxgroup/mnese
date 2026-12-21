import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

serve(async request => {
  if (request.method !== 'POST') return new Response('not found', { status: 404 });
  const expected = Deno.env.get('AUDIO_CLEANUP_SECRET');
  if (!expected || request.headers.get('x-cleanup-secret') !== expected) return new Response('unauthorized', { status: 401 });
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return new Response('not configured', { status: 500 });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: rows, error } = await admin.from('consultations').select('id,owner_id')
    .not('audio_expires_at', 'is', null).lte('audio_expires_at', new Date().toISOString()).limit(100);
  if (error) return new Response('cleanup query failed', { status: 500 });
  let deleted = 0;
  for (const row of rows ?? []) {
    const prefix = `${row.owner_id}/${row.id}`;
    const { data: files, error: listError } = await admin.storage.from('consultation-audio').list(prefix, { limit: 20 });
    if (listError) continue;
    const paths = (files ?? []).map(file => `${prefix}/${file.name}`);
    if (paths.length) {
      const { error: removeError } = await admin.storage.from('consultation-audio').remove(paths);
      if (removeError) continue;
      deleted += paths.length;
    }
    await admin.from('consultations').update({ audio_expires_at: null })
      .eq('id', row.id).eq('owner_id', row.owner_id);
  }
  return new Response(JSON.stringify({ deleted }), { headers: { 'content-type': 'application/json' } });
});
