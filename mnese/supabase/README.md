# Supabase

Scaffold local, ainda sem conexão com projeto ou credenciais.

- A migration cria `consultations` com RLS por `owner_id`, status, duração e ficha JSONB. `audio_expires_at` é separado de `expires_at` para distinguir o áudio da ficha.
- Bucket `consultation-audio` é privado e limitado a 50 MiB por objeto, com políticas de caminho `owner UUID/consultation UUID/arquivo`.
- `process-consultation` é uma Edge Function autenticada que transcreve/diariza via AssemblyAI, organiza a nota via OpenAI e salva apenas a ficha estruturada em `note_json`. A transcrição bruta não é salva no banco nem em logs.
- `cleanup-expired-audio` apaga os objetos cujo prazo venceu. Ela requer `AUDIO_CLEANUP_SECRET` e precisa ser chamada por uma rotina agendada.
- `clinical_guideline_sources` guarda trechos de diretrizes verificados por especialidade. Nenhuma fonte vem ativada/seedada; sem trechos ativos, o modelo não gera hipóteses clínicas.

**A expiração de banco não apaga objetos do Storage.** É necessário implantar `cleanup-expired-audio` e agendá-la, idealmente a cada minuto, com repetição de falhas. `process-consultation` define o prazo para 30 minutos quando é invocada logo após o upload/finalização. `expires_at` controla separadamente a ficha e fica nulo para exclusão manual. Não exponha áudio por URL pública nem registre conteúdo clínico.

Aplicar migration depois de vincular projeto com Supabase CLI (`supabase link`) e revisar as políticas. Configure `SUPABASE_URL`, chaves anon/publishable e segredos de servidor em seus ambientes próprios. Nunca envie `service_role` ou `ASSEMBLYAI_API_KEY` ao frontend, repositório ou chat.

O teste na UI só funciona depois de implantar `process-consultation`. Ele cria um registro temporário, envia o arquivo sintético ao bucket privado e chama AssemblyAI. A resposta é devolvida à tela sem persistência; a UI remove o arquivo e o registro ao concluir. Se o navegador fechar ou a limpeza manual falhar, `cleanup-expired-audio` precisa retirar o objeto quando o prazo vencer. A próxima etapa de organização precisa de decisão de fornecedor/retenção antes de receber a transcrição. Só testar com áudio sintético.

## Deploy das funções

As fontes estão em `supabase/functions/`. No terminal, a partir da raiz local que contém essa pasta:

```sh
npx supabase functions deploy process-consultation --project-ref ypwvwktpvabcojabsrkf
npx supabase functions deploy cleanup-expired-audio --project-ref ypwvwktpvabcojabsrkf
```

`ASSEMBLYAI_API_KEY` e `OPENAI_API_KEY` devem existir em Edge Function Secrets antes do deploy. Crie também `AUDIO_CLEANUP_SECRET` e agende `cleanup-expired-audio` com essa chave no cabeçalho `x-cleanup-secret`, idealmente a cada minuto. Sem a função agendada confirmada, não habilite gravação real: o campo de vencimento sozinho não apaga objetos.

O processador procura um registro do usuário autenticado e um arquivo no caminho privado `<owner UUID>/<consultation UUID>/<arquivo>`. A tela de teste está em `Nova gravação` no modo Supabase e aceita arquivo de áudio sintético; não faça upload de áudio de paciente. O teste usa a especialidade `mfc`; adicione trechos de diretrizes com proveniência e verificação antes de esperar hipóteses.
