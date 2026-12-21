import type { Consultation, StructuredNote } from '../types';
import type { AuthService, ConsultationService, NoteOrganizerService, TranscriptionService } from './interfaces';
const blank = (text = 'Não mencionado na transcrição de demonstração.') => text;
export const demoNote: StructuredNote = {
  queixaPrincipal: 'Desconforto abdominal há alguns dias (exemplo fictício).', historiaDoencaAtual: 'Relata desconforto intermitente. Duração e fatores associados precisam ser confirmados.',
  antecedentesPessoais: blank(), antecedentesFamiliares: blank(), medicamentos: 'Não confirmado.', alergias: 'Não confirmado.',
  habitosContexto: blank(), revisaoSistemas: 'Não documentada neste exemplo.', exameFisico: 'Não ditado.', examesComplementares: 'Nenhum exame mencionado.', dadosObjetivos: 'Nenhum dado objetivo mencionado.',
  resumoClinico: 'Exemplo inteiramente fictício para demonstrar os campos. Confirmar informações antes de qualquer uso.',
  hipoteses: [{ hipótese: 'Exemplo de possibilidade a revisar', apoiam: 'Desconforto referido.', enfraquecem: 'Dados insuficientes.', ausentes: 'Caracterização, exame e contexto clínico.', fontes: [] }], conduta: 'Não ditada neste exemplo.',
  sinaisAlerta: 'Não avaliados neste exemplo.', perguntasSemResposta: 'Início preciso, intensidade, evolução e sintomas associados.',
  trechosIncertos: '“Há alguns dias” — conferir no áudio/transcrição.', atribuicaoFalantes: 'speaker_0: provável paciente (inferido pelo conteúdo; revisar). speaker_1: provável profissional (inferido pelo conteúdo; revisar).', fontesConsultadas: 'Nenhuma diretriz conectada neste exemplo.', textoFinal: ''
};
const make = (id: string, offset: number, status: Consultation['status'], seconds: number): Consultation => ({ id, createdAt: new Date(Date.now() - offset).toISOString(), durationSeconds: seconds, status, note: structuredClone(demoNote) });
let records: Consultation[] = [make('AN-7K2M9Q', 18 * 60000, 'pronto', 426), make('AN-4P8R1T', 94 * 60000, 'pronto', 312), make('AN-9F3D6W', 4 * 3600000, 'erro', 198)];
export const mockAuth: AuthService = { async signIn(email, password) { await new Promise(r => setTimeout(r, 500)); return email.includes('@') && password.length >= 4; }, async demoSignIn() { await new Promise(r => setTimeout(r, 250)); return true; } };
export const mockConsultations: ConsultationService = { async list() { return structuredClone(records); }, async save(note, id) { records = records.map(x => x.id === id ? { ...x, note: structuredClone(note) } : x); }, async remove(id) { records = records.filter(x => x.id !== id); }, async add(item) { records = [structuredClone(item), ...records]; } };
export const mockTranscription: TranscriptionService = { async transcribe() { await new Promise(r => setTimeout(r, 1300)); return 'Exemplo fictício: pessoa relata desconforto intermitente há alguns dias. Sem outros dados confirmados.'; } };
export const mockOrganizer: NoteOrganizerService = { async organize() { await new Promise(r => setTimeout(r, 1100)); return structuredClone(demoNote); } };
