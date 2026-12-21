import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { organizeNote } from '../_shared/organize-note.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const authHeader = request.headers.get('Authorization');
  const bearer = authHeader?.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const assemblyKey = Deno.env.get('ASSEMBLYAI_API_KEY');
  const openaiKey = Deno.env.get('OPENAI_API_KEY');
  if (!bearer || !supabaseUrl || !anonKey || !serviceKey || !assemblyKey || !openaiKey) return json({ error: 'server_not_configured' }, 500);

  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(bearer);
  if (authError || !authData.user) return json({ error: 'unauthorized' }, 401);
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  let consultationId = '';
  const fail = async (code: string, status = 502, detail?: string) => {
    if (consultationId) await admin.from('consultations').update({ status: 'erro', error_code: code })
      .eq('id', consultationId).eq('owner_id', authData.user.id);
    return json({ error: detail ? `${code}: ${detail}` : code }, status);
  };

  try {
    const body = await request.json();
    consultationId = typeof body?.consultation_id === 'string' ? body.consultation_id : '';
    const specialtyCode = typeof body?.specialty_code === 'string' && /^[a-z0-9_-]{2,40}$/.test(body.specialty_code) ? body.specialty_code : 'mfc';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(consultationId)) {
      return json({ error: 'invalid_consultation_id' }, 400);
    }

    const { data: consultation, error: readError } = await admin.from('consultations')
      .select('id,owner_id,status').eq('id', consultationId).eq('owner_id', authData.user.id).maybeSingle();
    if (readError || !consultation) return json({ error: 'consultation_not_found' }, 404);

    const prefix = `${authData.user.id}/${consultationId}`;
    const { data: files, error: listError } = await admin.storage.from('consultation-audio').list(prefix, { limit: 2 });
    if (listError || !files?.length || files.length > 1) return fail('source_missing', 404);
    const audioPath = `${prefix}/${files[0].name}`;
    const { data: audio, error: downloadError } = await admin.storage.from('consultation-audio').download(audioPath);
    if (downloadError || !audio || audio.size === 0 || audio.size > 50 * 1024 * 1024) return fail('source_unavailable', 400);

    // The client invokes this immediately after upload/finalization. The deadline
    // gives recoverable processing failures a bounded 30-minute window.
    const deadline = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    await admin.from('consultations').update({ status: 'transcrevendo', audio_expires_at: deadline, error_code: null })
      .eq('id', consultationId).eq('owner_id', authData.user.id);

    const uploadResponse = await fetch('https://api.assemblyai.com/v2/upload', {
      method: 'POST', headers: { authorization: assemblyKey, 'content-type': audio.type || 'application/octet-stream' }, body: audio
    });
    if (!uploadResponse.ok) return fail(`assembly_upload_http_${uploadResponse.status}`);
    const uploadResult = await uploadResponse.json();
    if (typeof uploadResult.upload_url !== 'string') return fail('assembly_upload_invalid_response');

    const startResponse = await fetch('https://api.assemblyai.com/v2/transcript', {
      method: 'POST',
      headers: { authorization: assemblyKey, 'content-type': 'application/json' },
      body: JSON.stringify({ audio_url: uploadResult.upload_url, language_code: 'pt', speech_models: ['universal-2'], speaker_labels: true })
    });
    if (!startResponse.ok) {
      const errorBody = await startResponse.json().catch(() => null);
      const detail = typeof errorBody?.error === 'string'
        ? errorBody.error.replace(/[\r\n]+/g, ' ').slice(0, 240)
        : undefined;
      return fail(`assembly_transcript_start_http_${startResponse.status}`, 502, detail);
    }
    const started = await startResponse.json();
    if (typeof started.id !== 'string') return fail('assembly_transcript_start_invalid_response');

    let transcript: Record<string, unknown> | null = null;
    for (let attempt = 0; attempt < 50; attempt++) {
      await pause(2000);
      const pollResponse = await fetch(`https://api.assemblyai.com/v2/transcript/${encodeURIComponent(started.id)}`, {
        headers: { authorization: assemblyKey }
      });
      if (!pollResponse.ok) return fail(`assembly_transcript_poll_http_${pollResponse.status}`);
      const result = await pollResponse.json();
      if (result.status === 'completed') { transcript = result; break; }
      if (result.status === 'error') return fail('assembly_transcription_failed');
    }
    if (!transcript) return fail('provider_timeout', 504);

    const utterances = Array.isArray(transcript.utterances) ? transcript.utterances.map((u: Record<string, unknown>) => ({
      speaker: typeof u.speaker === 'string' ? u.speaker : null,
      text: typeof u.text === 'string' ? u.text : '',
      start: typeof u.start === 'number' ? u.start : null,
      end: typeof u.end === 'number' ? u.end : null,
      confidence: typeof u.confidence === 'number' ? u.confidence : null
    })) : [];
    await admin.from('consultations').update({ status: 'organizando' })
      .eq('id', consultationId).eq('owner_id', authData.user.id);

    const { data: sources, error: sourceError } = await admin.from('clinical_guideline_sources')
      .select('id,society_name,title,publication_year,source_url,citation,excerpt')
      .eq('specialty_code', specialtyCode).eq('active', true).not('verified_at', 'is', null).limit(20);
    if (sourceError) return fail('source_lookup_failed', 500);
    const note = await organizeNote({
      apiKey: openaiKey,
      transcript: typeof transcript.text === 'string' ? transcript.text : '',
      segments: utterances,
      sources: sources ?? []
    });
    const { error: saveError } = await admin.from('consultations').update({ status: 'pronto', note_json: note, error_code: null })
      .eq('id', consultationId).eq('owner_id', authData.user.id);
    if (saveError) return fail('note_save_failed', 500);

    // The note is saved before audio removal. The scheduled cleaner is the
    // fallback if this delete fails; transcript text is never logged.
    const { error: removeError } = await admin.storage.from('consultation-audio').remove([audioPath]);
    if (!removeError) await admin.from('consultations').update({ audio_expires_at: null })
      .eq('id', consultationId).eq('owner_id', authData.user.id);
    return json({ text: typeof transcript.text === 'string' ? transcript.text : '', utterances, note });
  } catch (error) {
    const errorCode = error instanceof Error && /^organizer_provider_failed_\d{3}$/.test(error.message)
      ? error.message : 'processing_failed';
    if (consultationId) {
      const { data: userData } = await authClient.auth.getUser(bearer);
      if (userData.user) await admin.from('consultations').update({ status: 'erro', error_code: errorCode })
        .eq('id', consultationId).eq('owner_id', userData.user.id);
    }
    return json({ error: errorCode }, 500);
  }
});
