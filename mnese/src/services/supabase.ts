import { createClient } from '@supabase/supabase-js';
import type { AuthService, ConsultationService } from './interfaces';
import type { Consultation, StructuredNote } from '../types';

const url = window.__MNESE_RUNTIME_CONFIG__?.VITE_SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = window.__MNESE_RUNTIME_CONFIG__?.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const supabase = url && key ? createClient(url, key) : null;
export const supabaseConfigured = Boolean(supabase);

export const supabaseAuth: AuthService = {
  async signIn(email, password) {
    if (!supabase) throw new Error('Supabase não configurado. Confira as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY.');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return true;
  },
  async demoSignIn() { return true; }
};

export const supabaseConsultations: ConsultationService = {
  async list() {
    if (!supabase) throw new Error('Supabase não configurado.');
    const { data, error } = await supabase.from('consultations').select('id,status,duration_seconds,note_json,created_at').order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map(row => ({
      id: row.id, status: row.status as Consultation['status'], durationSeconds: row.duration_seconds,
      createdAt: row.created_at, note: (row.note_json ?? {}) as StructuredNote
    }));
  },
  async save(note, id) {
    if (!supabase) throw new Error('Supabase não configurado.');
    const { error } = await supabase.from('consultations').update({ note_json: note }).eq('id', id);
    if (error) throw error;
  },
  async remove(id) {
    if (!supabase) throw new Error('Supabase não configurado.');
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const prefix = `${user.id}/${id}`;
      const { data: files } = await supabase.storage.from('consultation-audio').list(prefix, { limit: 20 });
      if (files?.length) {
        const { error: storageError } = await supabase.storage.from('consultation-audio').remove(files.map(file => `${prefix}/${file.name}`));
        if (storageError) throw storageError;
      }
    }
    const { error } = await supabase.from('consultations').delete().eq('id', id);
    if (error) throw error;
  },
  async add(item) {
    if (!supabase) throw new Error('Supabase não configurado.');
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw authError ?? new Error('Sessão expirada. Entre novamente.');
    const { error } = await supabase.from('consultations').insert({ id: item.id, owner_id: user.id, status: item.status, duration_seconds: item.durationSeconds, note_json: item.note });
    if (error) throw error;
  }
};

export interface DiarizedUtterance { speaker: string | null; text: string; start: number | null; end: number | null; confidence: number | null }
export async function testAssemblyDiarization(file: File): Promise<{ text: string; utterances: DiarizedUtterance[]; note: StructuredNote }> {
  if (!supabase) throw new Error('Supabase não configurado.');
  if (file.size === 0 || file.size > 50 * 1024 * 1024) throw new Error('Escolha um áudio de até 50 MB.');
  const mime = file.type || 'audio/webm';
  const allowed = ['audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav'];
  if (!allowed.includes(mime)) throw new Error('Formato não suportado. Use WebM, OGG, MP4/M4A, MP3 ou WAV.');
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) throw new Error('Entre novamente para testar a transcrição.');
  const id = crypto.randomUUID();
  const prefix = `${user.id}/${id}`;
  const extension = mime === 'audio/mpeg' ? 'mp3' : mime === 'audio/mp4' ? 'm4a' : mime.split('/')[1].split(';')[0];
  const path = `${prefix}/synthetic-test.${extension}`;
  const { error: insertError } = await supabase.from('consultations').insert({
    id, owner_id: user.id, status: 'enviando', duration_seconds: 0, note_json: {},
    audio_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString()
  });
  if (insertError) throw insertError;
  try {
    const { error: uploadError } = await supabase.storage.from('consultation-audio').upload(path, file, { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;
    const { data, error } = await supabase.functions.invoke('process-consultation', { body: { consultation_id: id, specialty_code: 'mfc' } });
    if (error || !data || !Array.isArray(data.utterances) || !data.note) throw new Error('O processamento falhou. Confira o deploy das migrations/função e os secrets no Supabase.');
    return data as { text: string; utterances: DiarizedUtterance[]; note: StructuredNote };
  } finally {
    const { error: cleanupError } = await supabase.storage.from('consultation-audio').remove([path]);
    if (!cleanupError) await supabase.from('consultations').delete().eq('id', id).eq('owner_id', user.id);
  }
}

export async function processRecordedConsultation(audio: Blob, durationSeconds: number): Promise<{ id: string; text: string; utterances: DiarizedUtterance[]; note: StructuredNote }> {
  if (!supabase) throw new Error('Supabase não configurado.');
  if (!audio.size || audio.size > 50 * 1024 * 1024) throw new Error('A gravação precisa ter áudio e ser menor que 50 MB.');
  const mime = (audio.type || 'audio/webm').split(';')[0];
  const extensions: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
  const extension = extensions[mime];
  if (!extension) throw new Error('Formato de gravação não suportado neste navegador.');
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) throw new Error('Entre novamente antes de processar a gravação.');

  const id = crypto.randomUUID();
  const path = `${user.id}/${id}/consultation.${extension}`;
  const { error: insertError } = await supabase.from('consultations').insert({
    id, owner_id: user.id, status: 'enviando', duration_seconds: durationSeconds, note_json: {},
    audio_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString()
  });
  if (insertError) throw insertError;
  try {
    const { error: uploadError } = await supabase.storage.from('consultation-audio').upload(path, audio, { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;
    const { data, error } = await supabase.functions.invoke('process-consultation', { body: { consultation_id: id, specialty_code: 'mfc' } });
    if (error) {
      let detail = error.message;
      const context = (error as Error & { context?: unknown }).context;
      if (context && typeof context === 'object' && 'clone' in context && typeof (context as Response).clone === 'function') {
        try {
          const body = await (context as Response).clone().json() as { error?: string; message?: string };
          detail = body.error || body.message || detail;
        } catch { /* Keep the safe client error when the response is not JSON. */ }
      }
      throw new Error(`process-consultation: ${detail}`);
    }
    if (!data || !Array.isArray(data.utterances) || !data.note) throw new Error('process-consultation retornou uma resposta incompleta. Confira os logs da função no Supabase.');
    return { id, ...data } as { id: string; text: string; utterances: DiarizedUtterance[]; note: StructuredNote };
  } catch (error) {
    await supabase.from('consultations').update({ status: 'erro', error_code: 'processing_failed' }).eq('id', id).eq('owner_id', user.id);
    throw error;
  }
}

export async function signOutSupabase() { if (supabase) await supabase.auth.signOut(); }
