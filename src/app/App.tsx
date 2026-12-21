import { useEffect, useMemo, useRef, useState } from 'react';
import type { Consultation, ConsultationStatus, StructuredNote } from '../types';
import { demoNote, mockAuth, mockConsultations, mockOrganizer, mockTranscription } from '../services/mock';
import { signOutSupabase, supabaseAuth, supabaseConfigured, supabaseConsultations, processRecordedConsultation, testAssemblyDiarization, type DiarizedUtterance } from '../services/supabase';
import { BrowserAudioRecorder } from '../services/recorder';

const statusLabels: Record<ConsultationStatus,string> = { aguardando:'Aguardando', gravando:'Gravando', enviando:'Enviando', transcrevendo:'Transcrevendo', organizando:'Organizando', pronto:'Pronto para revisar', erro:'Erro recuperável' };
const stamp = (date: string) => new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(date));
const duration = (n:number) => `${Math.floor(n/60).toString().padStart(2,'0')}:${(n%60).toString().padStart(2,'0')}`;
const newId = () => `AN-${Math.random().toString(36).slice(2,8).toUpperCase()}`;
const formatNote = (note: StructuredNote) => {
  const hypothesisText = note.hipoteses?.length ? note.hipoteses.map(h => [
    h.hipótese, `Achados que apoiam: ${h.apoiam}`, `Achados que enfraquecem: ${h.enfraquecem}`,
    `Dados ausentes: ${h.ausentes}`, h.fontes?.length ? `Fontes: ${h.fontes.join('; ')}` : ''
  ].filter(Boolean).join('\n')) .join('\n\n') : 'Não mencionada.';
  return [
    ['QUEIXA PRINCIPAL',note.queixaPrincipal], ['HMA · HISTÓRIA DA MOLÉSTIA ATUAL',note.historiaDoencaAtual],
    ['HPP · ANTECEDENTES PESSOAIS',note.antecedentesPessoais], ['ANTECEDENTES FAMILIARES',note.antecedentesFamiliares],
    ['MEDICAMENTOS EM USO',note.medicamentos], ['ALERGIAS',note.alergias], ['HÁBITOS E CONTEXTO',note.habitosContexto],
    ['REVISÃO DE SISTEMAS',note.revisaoSistemas], ['EXAME FÍSICO',note.exameFisico],
    ['EXAMES COMPLEMENTARES',note.examesComplementares], ['DADOS OBJETIVOS',note.dadosObjetivos],
    ['RESUMO CLÍNICO',note.resumoClinico], ['HIPÓTESE DIAGNÓSTICA · SUGESTÕES PARA REVISÃO',hypothesisText],
    ['CONDUTA DITADA PELO MÉDICO',note.conduta], ['SINAIS DE ALERTA MENCIONADOS',note.sinaisAlerta],
    ['PERGUNTAS SEM RESPOSTA',note.perguntasSemResposta], ['TRECHOS INCERTOS · CONFERIR',note.trechosIncertos],
    ['ATRIBUIÇÃO DE FALANTES · REVISAR',note.atribuicaoFalantes], ['FONTES CONSULTADAS',note.fontesConsultadas]
  ].map(([heading,value]) => `${heading}\n${value?.trim() || 'Não mencionado.'}`).join('\n\n') + '\n\nConteúdo gerado como apoio à documentação. Revise antes de usar.';
};

export default function App() {
  const [logged, setLogged] = useState(false), [loginBusy, setLoginBusy] = useState(false), [loginError, setLoginError] = useState('');
  const [demoMode, setDemoMode] = useState(true);
  const [items, setItems] = useState<Consultation[]>([]), [selected, setSelected] = useState(''), [view, setView] = useState<'desk'|'record'>('desk');
  const [note, setNote] = useState<StructuredNote>(demoNote), [saved, setSaved] = useState(true), [copyMsg, setCopyMsg] = useState('');
  const [recordState, setRecordState] = useState<'idle'|'recording'|'paused'|'processing'>('idle'), [seconds, setSeconds] = useState(0), [error, setError] = useState('');
  const [testBusy, setTestBusy] = useState(false), [testUtterances, setTestUtterances] = useState<DiarizedUtterance[]>([]), [testText, setTestText] = useState(''), [testNote, setTestNote] = useState<StructuredNote | null>(null);
  const recorder = useRef<BrowserAudioRecorder | null>(null);
  useEffect(() => { if (demoMode && logged) void mockConsultations.list().then(setItems); }, [demoMode, logged]);
  useEffect(() => { if(recordState !== 'recording') return; const t=setInterval(()=>setSeconds(s=>s+1),1000); return ()=>clearInterval(t); }, [recordState]);
  const active = useMemo(()=>items.find(x=>x.id===selected),[items,selected]);
  const enter = async (demo:boolean, email='', password='') => {
    setLoginBusy(true); setLoginError('');
    try {
      if (!demo && !supabaseConfigured) throw new Error('Supabase ainda não está configurado neste ambiente. Confira as variáveis locais.');
      const ok=demo ? await mockAuth.demoSignIn() : await supabaseAuth.signIn(email,password);
      if (!demo && ok) setItems(await supabaseConsultations.list());
      setDemoMode(demo); setLogged(ok);
    } catch (e) { setLoginError(e instanceof Error ? e.message : 'Não foi possível entrar. Confira os dados e tente novamente.'); }
    finally { setLoginBusy(false); }
  };
  const open = (item:Consultation) => { setSelected(item.id); setNote(structuredClone(item.note)); setSaved(true); setView('desk'); };
  const update = (key:keyof StructuredNote, value:string) => { setNote(n=>({...n,[key]:value})); setSaved(false); };
  const listConsultations = () => demoMode ? mockConsultations.list() : supabaseConsultations.list();
  const save = async () => { try { if(active) await (demoMode ? mockConsultations : supabaseConsultations).save(note,active.id); setItems(await listConsultations()); setSaved(true); } catch { setError('Não foi possível salvar. Verifique sua conexão e tente novamente.'); } };
  const copy = async () => { try { await navigator.clipboard.writeText(note.textoFinal || formatNote(note)); setCopyMsg('Ficha completa copiada.'); } catch { setCopyMsg('Cópia indisponível neste navegador. Selecione o texto da ficha e copie.'); } setTimeout(()=>setCopyMsg(''),2800); };
  const remove = async (id:string) => { try { await (demoMode ? mockConsultations : supabaseConsultations).remove(id); setItems(await listConsultations()); if(selected===id) setSelected(''); } catch { setError('Não foi possível apagar o atendimento. Verifique sua conexão e tente novamente.'); } };
  const finish = async () => {
    if (!demoMode) {
      setRecordState('processing'); setError('');
      try {
        const audio = await recorder.current?.stop();
        if (!audio) throw new Error('O navegador encerrou a gravação sem disponibilizar áudio. Mantenha o Mnese aberto durante toda a consulta, autorize o microfone e tente novamente.');
        const result = await processRecordedConsultation(audio, seconds);
        const rows = await supabaseConsultations.list(); setItems(rows);
        const savedItem = rows.find(item => item.id === result.id);
        setSelected(result.id); setNote(savedItem?.note ?? result.note); setSaved(true); setView('desk');
      } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível processar a gravação.'); }
      finally { recorder.current = null; setRecordState('idle'); setSeconds(0); }
      return;
    }
    const item:Consultation={id:newId(),createdAt:new Date().toISOString(),durationSeconds:seconds,status:'transcrevendo',note:structuredClone(demoNote)};
    await mockConsultations.add(item); setItems(await mockConsultations.list()); setRecordState('processing'); setError('');
    try { await mockTranscription.transcribe(new Blob()); setItems(x=>x.map(c=>c.id===item.id?{...c,status:'organizando'}:c)); const organized=await mockOrganizer.organize(''); await mockConsultations.save(organized,item.id); setItems(await mockConsultations.list()); setSelected(item.id); setNote(organized); setSaved(true); }
    catch { await mockConsultations.save(demoNote,item.id); setItems(x=>x.map(c=>c.id===item.id?{...c,status:'erro'}:c)); setError('Não foi possível processar a demonstração. O registro foi preservado; tente novamente.'); }
    setRecordState('idle'); setSeconds(0); setView('desk');
  };
  const runDiarizationTest = async (file?: File) => {
    if (!file) return;
    setTestBusy(true); setError(''); setTestUtterances([]); setTestText(''); setTestNote(null);
    try { const result = await testAssemblyDiarization(file); setTestText(result.text); setTestUtterances(result.utterances); setTestNote(result.note); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível testar a diarização.'); }
    finally { setTestBusy(false); }
  };
  const startRecording = async () => {
    try { setError(''); setSeconds(0); recorder.current = new BrowserAudioRecorder(); await recorder.current.start(); setRecordState('recording'); }
    catch (e) { recorder.current = null; setError(e instanceof Error ? e.message : 'Não foi possível acessar o microfone.'); }
  };
  const pauseRecording = () => { recorder.current?.pause(); setRecordState('paused'); };
  const resumeRecording = () => { recorder.current?.resume(); setRecordState('recording'); };
  const cancelRecording = () => { recorder.current?.cancel(); recorder.current = null; setRecordState('idle'); setSeconds(0); setError(''); };
  if(!logged) return <main className="login-page"><div className="login-card"><div className="brand-mark" role="img" aria-label="Mnese"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 46V27c0-11 15-11 15 0v19"/><path d="M23 46V27c0-11 15-11 15 0v19"/><path d="M38 46V30c0-11 15-11 15 0v16"/></svg></div><div className="eyebrow">DOCUMENTAÇÃO CLÍNICA</div><h1>Mnese</h1><p className="muted">Um espaço organizado para apoiar a documentação do atendimento.</p><form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void enter(false,String(f.get('email')),String(f.get('password')));}}><label>E-mail<input name="email" type="email" placeholder="voce@instituicao.com" required/></label><label>Senha<input name="password" type="password" placeholder="Sua senha" required/></label>{loginError&&<p className="error-text">{loginError}</p>}<button className="primary wide" disabled={loginBusy}>{loginBusy?'Entrando…':'Entrar'} <span>→</span></button></form><div className="login-divider"><span>ou</span></div><button className="secondary wide" onClick={()=>void enter(true)} disabled={loginBusy}>Entrar em modo demonstração</button><p className="tiny center">{supabaseConfigured?'Conta privada · dados protegidos por RLS':'Dados demonstrativos fictícios · nenhuma API conectada'}</p></div><footer>Conteúdo gerado como apoio à documentação. Revise antes de usar.</footer></main>;
  return <div className="shell"><aside className="sidebar"><div className="logo"><div className="brand-mark small" role="img" aria-label="Mnese"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 46V27c0-11 15-11 15 0v19"/><path d="M23 46V27c0-11 15-11 15 0v19"/><path d="M38 46V30c0-11 15-11 15 0v16"/></svg></div></div><nav><button className={view==='desk'?'nav-item chosen':'nav-item'} onClick={()=>setView('desk')}><span>▤</span> Atendimentos</button><button className={view==='record'?'nav-item chosen':'nav-item'} onClick={()=>setView('record')}><span>◉</span> Nova gravação</button></nav><div className="side-bottom"><div className="privacy"><span>♧</span><div><b>{demoMode?'Espaço de demonstração':'Espaço privado'}</b><small>{demoMode?'Dados fictícios':'Conta autenticada'}</small></div></div><button className="nav-item signout" onClick={()=>{if(!demoMode) void signOutSupabase(); setLogged(false);}}>↪ Sair</button></div></aside>
    <main className="main"><header className="topbar"><div><span className="eyebrow">ESPAÇO DE TRABALHO</span><h2>{view==='record'?'Nova gravação':'Atendimentos'}</h2></div><div className="user-chip"><div className="avatar">{demoMode?'D':'U'}</div><span>{demoMode?'Demonstração':'Conta autenticada'}</span><span className="chevron">⌄</span></div></header>
      {view==='record'?<section className="record-layout"><div className="record-card"><div className="eyebrow">NOVO ATENDIMENTO</div><h2>{recordState==='processing'?'Processando gravação':recordState==='recording'?'Gravação em andamento':recordState==='paused'?'Gravação pausada':'Preparar gravação'}</h2><p className="muted">Cada atendimento deve ter sua própria gravação.</p><div className={`record-circle ${recordState}`}><span>{recordState==='recording'?'●':recordState==='paused'?'Ⅱ':'◉'}</span></div><div className={`timer ${recordState==='recording'?'live':''}`}>{duration(seconds)}</div>{recordState==='recording'&&<div className="live-label"><i/> GRAVANDO AGORA</div>}{recordState==='paused'&&<div className="paused-label">Ⅱ　PAUSADA</div>}
        {recordState==='idle'&&demoMode&&<button className="record-start" onClick={()=>{setError('');setRecordState('recording');}}>●　Iniciar gravação</button>}
        {recordState==='idle'&&!demoMode&&<button className="record-start" onClick={()=>void startRecording()}>●　Iniciar gravação</button>}
        {recordState==='recording'&&<div className="record-actions"><button className="secondary" onClick={pauseRecording}>Ⅱ　Pausar</button><button className="danger-outline" onClick={cancelRecording}>Cancelar</button><button className="primary" onClick={()=>void finish()}>Finalizar</button></div>}
        {recordState==='paused'&&<div className="record-actions"><button className="primary" onClick={resumeRecording}>▶　Continuar</button><button className="secondary" onClick={cancelRecording}>Cancelar</button><button className="primary" onClick={()=>void finish()}>Finalizar</button></div>}
        {recordState==='processing'&&<div className="processing"><div className="spinner"/> Enviando, transcrevendo com separação de falantes e organizando a ficha…</div>}{error&&<p className="error-text">{error}</p>}
        <div className="consent"><span>ⓘ</span><p><b>Antes de gravar</b><br/>Informe o paciente e siga o procedimento de autorização definido pela sua instituição. O áudio pode conter identificadores falados; esta demonstração não anonimiza gravações.</p></div>
      </div><div className="record-info"><div className="info-icon">✳</div><h3>Documente com atenção</h3><p>{demoMode?'O processamento desta versão usa dados fictícios. Nenhuma gravação ou conteúdo clínico é enviado a serviços externos.':'O áudio gravado é enviado à AssemblyAI para transcrição e diarização e à OpenAI para organizar a ficha. Após o processamento, o arquivo é removido do armazenamento do Supabase.'}</p><div className="info-rule"/><p className="tiny">{demoMode?'A gravação real, o armazenamento privado e a integração de IA serão implementados em etapas futuras.':'A diarização separa vozes em falantes, mas não determina sozinha qual é o médico e qual é o paciente. Revise essa atribuição na ficha.'}</p></div></section>
      :<section className="workspace"><div className="list-panel"><div className="panel-heading"><div><h3>Recentes</h3><p>{items.length} atendimentos</p></div><button className="primary compact" onClick={()=>{setView('record');setError('');}}>＋ Nova gravação</button></div><div className="searchbox">⌕ <input aria-label="Buscar código" placeholder="Buscar por código"/></div>{items.length===0?<div className="empty"><div>▤</div><b>Nenhum atendimento ainda</b><p>Inicie uma gravação para criar seu primeiro registro.</p><button className="secondary" onClick={()=>setView('record')}>Iniciar gravação</button></div>:<div className="consult-list">{items.map(c=><button key={c.id} className={`consult-row ${selected===c.id?'selected':''}`} onClick={()=>open(c)}><span className="row-icon">▤</span><span className="row-content"><b>{c.id}</b><small>{stamp(c.createdAt)} <i>·</i> {duration(c.durationSeconds)}</small><em className={`status ${c.status}`}>{statusLabels[c.status]}</em></span><span className="row-arrow">›</span></button>)}</div>}<div className="list-foot">Códigos aleatórios · sem dados pessoais</div></div>
        <div className="detail-panel">{active?<><div className="detail-heading"><div><div className="eyebrow">FICHA DO ATENDIMENTO</div><h2>{active.id}</h2><p>{stamp(active.createdAt)}　·　{duration(active.durationSeconds)}</p></div><span className={`status ${active.status}`}>{statusLabels[active.status]}</span></div>{active.status==='erro'&&<div className="error-banner">O processamento encontrou um problema. O registro foi preservado; revise ou tente novamente.</div>}<div className="notice">ⓘ　Conteúdo gerado como apoio à documentação. Revise antes de usar.</div><label className="field full-note"><span>Ficha completa · edite o texto e copie tudo de uma vez</span><textarea rows={24} value={note.textoFinal || formatNote(note)} onChange={e=>update('textoFinal',e.target.value)}/></label><div className="detail-actions"><button className="danger-outline" onClick={()=>void remove(active.id)}>Apagar atendimento</button><div><button className="secondary" onClick={()=>void copy()}>▢　Copiar ficha</button><button className="primary" disabled={saved} onClick={()=>void save()}>{saved?'Salvo':'Salvar alterações'}</button></div></div>{copyMsg&&<div className="toast">{copyMsg}</div>}</>:<div className="detail-empty"><div className="empty-symbol">✳</div><h3>Escolha um atendimento</h3><p>Selecione um registro na lista para revisar e editar a ficha.</p><button className="secondary" onClick={()=>setView('record')}>＋ Iniciar novo atendimento</button></div>}</div></section>}
    </main></div>;
}
