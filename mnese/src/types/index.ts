export type ConsultationStatus = 'aguardando' | 'gravando' | 'enviando' | 'transcrevendo' | 'organizando' | 'pronto' | 'erro';
export interface Differential { hipótese: string; apoiam: string; enfraquecem: string; ausentes: string; fontes: string[] }
export interface StructuredNote {
  queixaPrincipal: string; historiaDoencaAtual: string; antecedentesPessoais: string; antecedentesFamiliares: string;
  medicamentos: string; alergias: string; habitosContexto: string; revisaoSistemas: string; exameFisico: string;
  examesComplementares: string; dadosObjetivos: string; resumoClinico: string; hipoteses: Differential[]; conduta: string; sinaisAlerta: string;
  perguntasSemResposta: string; trechosIncertos: string; atribuicaoFalantes: string; fontesConsultadas: string; textoFinal: string;
}
export interface Consultation { id: string; createdAt: string; durationSeconds: number; status: ConsultationStatus; note: StructuredNote; }
