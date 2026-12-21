import type { Consultation, StructuredNote } from '../types';
export interface AuthService { signIn(email: string, password: string): Promise<boolean>; demoSignIn(): Promise<boolean>; }
export interface ConsultationService { list(): Promise<Consultation[]>; save(note: StructuredNote, id: string): Promise<void>; remove(id: string): Promise<void>; add(item: Consultation): Promise<void>; }
export interface AudioRecorderService { start(): Promise<void>; pause(): void; resume(): void; stop(): Promise<Blob | null>; cancel(): void; }
export interface TranscriptionService { transcribe(audio: Blob): Promise<string>; }
export interface NoteOrganizerService { organize(transcript: string): Promise<StructuredNote>; }
