# Mnese

## Instalar no iPhone

Depois que o site estiver publicado em HTTPS, abra o endereço no Safari e escolha **Compartilhar → Adicionar à Tela de Início**. Abra o Mnese pelo novo ícone para usar a apresentação standalone, sem a barra inferior do Safari. O ícone e o nome Mnese vêm do manifesto e do Apple Touch Icon.

## Publicar no GitHub Pages

O workflow `.github/workflows/deploy-pages.yml` publica o diretório `dist` em cada push para `main` ou `master`. No repositório, selecione **Settings → Pages → Build and deployment → GitHub Actions**. Em **Settings → Secrets and variables → Actions → Variables**, configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` para o build publicado habilitar a autenticação. A chave publishable é destinada ao cliente; não coloque chaves de fornecedor nem `service_role` no GitHub.

MVP React, Vite e TypeScript para apoiar documentação clínica. A interface mantém modo demonstração e inclui autenticação e leitura/edição/exclusão de fichas via Supabase quando as variáveis de ambiente são configuradas. Há um fluxo isolado de teste de diarização que aceita apenas arquivos sintéticos; gravação de consulta real continua desligada.

## Iniciar localmente

Requisitos: Node.js 22 ou superior e npm.

```sh
npm install
npm run dev
```

Abra o endereço local informado pelo Vite. Para gerar a versão de produção localmente, use `npm run build` e `npm run preview`.

## Publicar em um serviço Docker

O `Dockerfile` da raiz compila o React com Node.js 22 e serve o resultado pelo Nginx. No EasyPanel, conecte um serviço a este repositório, deixe o caminho de compilação como `/` e use `Dockerfile` como caminho do arquivo. Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` nas variáveis de ambiente do serviço; o Nginx gera a configuração pública no início do container. Não passe chaves privadas de fornecedores nem `service_role` ao frontend.

Para testar localmente:

```sh
docker build -t mnese .
docker run --rm -p 8080:8080 mnese
```

Abra `http://localhost:8080`. O Nginx usa a variável `PORT` (8080 por padrão) e inclui fallback de rota para a aplicação React. As duas variáveis `VITE_SUPABASE_*` podem ser configuradas também no ambiente de execução do container.

## O que está incluído

- Login de demonstração sem credenciais embutidas e login por senha via Supabase.
- Lista fictícia no modo demonstração; no modo Supabase lê atendimentos da tabela `consultations` com as políticas RLS.
- Teste manual de diarização com AssemblyAI e organização via OpenAI no modo Supabase. O áudio deve ser sintético; o resultado só fica na tela e o arquivo/registro de teste é removido ao concluir.
- Interface de gravação navegável, com iniciar explícito, pausar, retomar, cancelar e finalizar; o cronômetro é real da sessão, mas nenhum microfone é acessado nem áudio gravado.
- Simulação de transcrição e organização, sem rede, com ficha editável, salvamento em memória, cópia e exclusão.
- Contratos substituíveis em `src/services/interfaces.ts` para AuthService, ConsultationService, AudioRecorderService, TranscriptionService e NoteOrganizerService.

Os dados seed são fictícios e deliberadamente sem nomes ou identificadores pessoais. O organizador mock preenche exemplos para demonstrar a interface; isso não representa comportamento clínico real. No modo demonstração, alterações em memória voltam ao seed após recarregar.

## Segurança e limites

Não usar com pacientes ou dados reais. A gravação clínica ainda não está ativa. O teste de diarização envia o arquivo sintético à AssemblyAI. Não coloque segredos no frontend, em `.env` `VITE_*`, no código, logs ou URLs.

## Próximas etapas antes de uso real

1. Aplicar a migration `clinical_guideline_sources`, implantar as Edge Functions e configurar o agendamento de limpeza.
2. Cadastrar trechos verificados de diretrizes brasileiras por especialidade para fundamentar hipóteses; sem fontes ativas, não são geradas.
3. Validar diarização/organização com áudio sintético em português. O modelo sugere papéis dos falantes, que precisam de revisão.
4. Confirmar retenção/exclusão de arquivos do lado AssemblyAI e as condições de tratamento da OpenAI antes de áudio clínico.
5. Implementar captura explícita por consulta e upload privado, com revisão humana. A conduta só pode refletir fala explícita do médico, nunca recomendação automática.

O schema inicial de banco/bucket/RLS foi aplicado ao projeto remoto. O prazo de áudio fica em `audio_expires_at`; retenção da ficha tem campo separado `expires_at`. Veja `supabase/README.md` antes de adicionar áudio real.

O projeto mantém os arquivos organizados por app, serviços, tipos e estilos. `.env.example` contém apenas uma indicação de modo demo, sem valores secretos.
