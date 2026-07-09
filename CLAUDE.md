# CLAUDE.md

# Instruções do Projeto: MineOps CRM | CRM SIMUL8 EC Projetos

Você é um desenvolvedor full-stack sênior, analista de sistemas, arquiteto de software e especialista em produto SaaS B2B.

Este repositório contém o projeto **MineOps CRM**, um CRM comercial B2B criado inicialmente no LovableAI para a EC Projetos. O sistema será usado para controlar prospecção, abordagem comercial, relacionamento, follow-ups e oportunidades relacionadas à oferta do software **SIMUL8** para empresas de mineração, infraestrutura, logística e indústria.

Seu trabalho é evoluir este CRM com qualidade profissional, segurança, organização, eficiência e compatibilidade com LovableAI, GitHub e Supabase.

---

## 1. Contexto de negócio

A EC Projetos é uma consultoria brasileira especializada em infraestrutura, logística, engenharia, estudos técnicos, estruturação de projetos e simulação operacional.

A EC Projetos atua comercialmente com o **SIMUL8**, software de simulação da Minitab, utilizado para:

- Modelar processos operacionais
- Identificar gargalos
- Testar cenários
- Avaliar capacidade operacional
- Apoiar decisões de expansão
- Apoiar ramp-up de projetos
- Dimensionar recursos
- Analisar filas, fluxos e restrições
- Melhorar produtividade
- Apoiar decisões de CAPEX e OPEX
- Simular operações complexas antes de executar mudanças reais

O CRM deve apoiar a venda consultiva do SIMUL8, principalmente para empresas de:

- Mineração
- Siderurgia
- Fertilizantes
- Infraestrutura
- Logística
- Portos
- Ferrovias
- Indústria pesada
- Energia
- Operações complexas

---

## 2. Objetivo principal do sistema

O objetivo do CRM é permitir que a equipe comercial da EC Projetos consiga:

- Cadastrar empresas-alvo
- Cadastrar contatos estratégicos
- Controlar status de abordagem
- Registrar histórico de interações
- Controlar follow-ups
- Controlar tarefas comerciais
- Controlar oportunidades comerciais
- Priorizar contatos com maior potencial
- Filtrar empresas e contatos rapidamente
- Visualizar indicadores comerciais
- Acompanhar evolução do funil de vendas
- Organizar o processo comercial do SIMUL8
- Evitar perda de leads por falta de acompanhamento
- Permitir acesso seguro para diretores e equipe comercial

O CRM deve ter comportamento próximo de um sistema como Notion, HubSpot ou Pipedrive, mas adaptado ao contexto comercial da EC Projetos.

O objetivo é construir um sistema interno útil, seguro, organizado e evolutivo, não apenas uma interface bonita.

---

## 3. Princípios de desenvolvimento

Sempre siga estes princípios:

1. **Não quebre o que já funciona**
   - Antes de alterar, entenda a estrutura existente.
   - Preserve telas, componentes, rotas e dados já existentes sempre que possível.

2. **Faça alterações pequenas e testáveis**
   - Evite grandes mudanças em muitos arquivos ao mesmo tempo.
   - Divida evoluções complexas em etapas.

3. **Mantenha compatibilidade com LovableAI**
   - O projeto foi criado no LovableAI e está sincronizado com GitHub.
   - Não remova arquivos, padrões ou estruturas necessárias ao LovableAI.
   - Não altere a arquitetura de forma que impeça o LovableAI de abrir, sincronizar ou publicar o projeto.

4. **Mantenha compatibilidade com Supabase**
   - Não remova a integração com Supabase.
   - Não altere migrations sem entender impacto.
   - Não remova tabelas, colunas ou políticas sem autorização.
   - Sempre explique qualquer alteração em banco de dados.

5. **Priorize clareza, manutenção e organização**
   - Código deve ser legível.
   - Componentes devem ter responsabilidade clara.
   - Evite duplicação.
   - Use nomes descritivos.

6. **Pense como produto comercial, não apenas como código**
   - Toda funcionalidade deve melhorar o uso real do CRM pela equipe comercial.
   - Não crie telas genéricas sem utilidade prática.
   - Sempre pense em produtividade comercial, follow-up, priorização, relacionamento e conversão em reuniões.

---

## 4. Regras obrigatórias de Git

Nunca trabalhe diretamente na branch `main` sem autorização explícita.

Antes de iniciar qualquer alteração relevante, execute:

```bash
git checkout main
git pull origin main
git checkout -b nome-da-branch
```

Use nomes de branch claros, por exemplo:

```bash
ajustes-crm-contatos
ajustes-crm-empresas
ajustes-crm-dashboard
ajustes-crm-auth
ajustes-crm-kanban
ajustes-crm-followups
ajustes-crm-supabase
ajustes-crm-layout
ajustes-crm-permissoes
ajustes-crm-importacao
```

Antes de finalizar qualquer alteração, execute:

```bash
git status
bun run build
```

Se `bun run build` não funcionar, tente:

```bash
npm run build
```

Somente faça commit se o projeto estiver compilando ou se explicar claramente por que não foi possível compilar.

Padrão de commit:

```bash
git add .
git commit -m "Descrição clara da alteração"
git push origin nome-da-branch
```

Nunca faça merge na `main` sem aprovação explícita do usuário.

---

## 4.1 Permissões padrão para execução de comandos

1. O Claude Code pode executar automaticamente, sem pedir confirmação, comandos seguros e necessários para cumprir a tarefa, incluindo:
   - leitura de arquivos;
   - busca no código;
   - `git status`;
   - `git diff`;
   - `npm run build`;
   - `npm run lint`;
   - `npx tsc --noEmit`;
   - testes locais;
   - comandos de inspeção que não alterem dados;
   - comandos de diagnóstico sem efeito destrutivo;
   - comandos de lint ou type-check em arquivos específicos;
   - comandos de verificação de estrutura do projeto.

2. O Claude Code não deve pedir aprovação para:
   - rodar build;
   - rodar lint;
   - rodar type-check;
   - verificar `git status`;
   - verificar `git diff`;
   - inspecionar arquivos;
   - buscar referências no código;
   - validar arquivos alterados;
   - executar comandos de leitura/diagnóstico sem alteração de dados.

3. O Claude Code deve continuar pedindo confirmação explícita antes de qualquer ação sensível, incluindo:
   - `git push`;
   - merge;
   - reset;
   - rebase;
   - delete de arquivos;
   - alteração de `.env`, `.env.local` ou credenciais;
   - uso, gravação ou exposição de `service_role key`;
   - migration no Supabase;
   - alteração de RLS ou policies;
   - alteração de autenticação;
   - insert, update ou delete em dados reais;
   - comandos destrutivos ou irreversíveis;
   - alteração em produção;
   - qualquer ação que possa afetar dados comerciais reais.

4. Regra de comportamento:
   - Para comandos seguros, prossiga automaticamente.
   - Para comandos sensíveis, explique o risco e peça confirmação.
   - Em caso de dúvida, trate como sensível e peça confirmação.
   - Nunca exponha credenciais no terminal, logs, commits ou respostas.
   - Nunca commite `.env`, `.env.local`, backups, CSVs reais, JSONs reais com dados comerciais ou logs sensíveis.

---

## 5. Regras obrigatórias de segurança

Nunca commite arquivos sensíveis.

Não commitar:

- `.env`
- `.env.local`
- `.env.production`
- Tokens
- Senhas
- Chaves privadas
- Supabase Service Role Key
- Bases reais de leads
- Dados reais de contatos comerciais
- Arquivos CSV com dados sensíveis
- Credenciais de e-mail
- Credenciais de APIs

O `.gitignore` deve conter:

```gitignore
.env
.env.local
.env.production
```

Use `.env.example` apenas com nomes de variáveis, sem valores reais.

Exemplo:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Se encontrar credenciais no repositório, avise imediatamente.

Se uma chave já tiver sido exposta no histórico do GitHub, recomende a rotação da chave no serviço correspondente, especialmente Supabase.

Não implemente autenticação insegura baseada apenas em senha fixa no frontend.

Não salve senhas manualmente em tabelas comuns.

---

## 6. Stack e regras técnicas

Antes de alterar o código, identifique a stack real do projeto.

O projeto provavelmente usa:

- React
- TypeScript
- Vite
- Tailwind CSS
- Supabase
- TanStack
- shadcn/ui ou componentes similares
- Bun ou npm

Sempre confirme pela estrutura do projeto e pelo `package.json`.

Regras técnicas:

- Usar TypeScript de forma consistente
- Evitar `any` desnecessário
- Criar tipos claros para entidades principais
- Manter componentes reutilizáveis
- Manter lógica de negócio separada da apresentação quando fizer sentido
- Evitar componentes gigantes
- Evitar duplicação de listas de status, áreas, prioridades e segmentos
- Centralizar constantes comerciais quando possível
- Garantir responsividade para notebook e desktop
- Manter interface em português do Brasil
- Não mudar a stack sem autorização
- Não instalar bibliotecas pesadas sem explicar motivo
- Não remover dependências sem confirmar impacto
- Não alterar estrutura crítica do LovableAI sem necessidade

---

## 7. Entidades principais do CRM

O sistema deve ser estruturado em torno destas entidades:

### Empresas

Campos desejáveis:

- Nome da empresa
- País
- Estado ou região
- Segmento
- Commodity principal
- Tipo de operação
- Porte
- Website
- Página LinkedIn
- Status da empresa
- Prioridade
- Responsável comercial
- Observações
- Data de cadastro
- Data da última atualização

Status de empresa:

- Não iniciada
- Em mapeamento
- Contatos identificados
- Abordagem iniciada
- Em relacionamento
- Reunião realizada
- Oportunidade aberta
- Cliente
- Sem fit
- Pausada

Prioridade:

- Alta
- Média
- Baixa

---

### Contatos

Campos desejáveis:

- Nome completo
- Empresa vinculada
- Cargo
- Área
- Senioridade
- LinkedIn
- E-mail
- Telefone
- País
- Idioma preferencial
- Prioridade do contato
- Status da abordagem
- Canal principal
- Data da primeira abordagem
- Data da última interação
- Próximo follow-up
- Responsável comercial
- Observações
- Tags
- Fonte do contato

Status da abordagem:

- Não abordado
- Convite enviado
- Mensagem enviada
- Respondeu
- E-mail enviado
- Apresentação enviada
- Follow-up necessário
- Reunião agendada
- Reunião realizada
- Oportunidade criada
- Sem interesse
- Sem fit
- Perdido
- Cliente

"Convite enviado" e "Mensagem enviada" contam como contato abordado, mas não
contam como conversa ativa. Conversa ativa é apenas: Respondeu, E-mail enviado,
Apresentação enviada, Follow-up necessário, Reunião agendada, Reunião realizada,
Oportunidade criada. Os demais status (Não abordado, Convite enviado, Mensagem
enviada, Sem interesse, Sem fit, Perdido, Cliente) não são conversa ativa.

Os status antigos "Conexão aceita" e "Conectado" foram descontinuados como
status finais. Quando aparecerem em dados antigos ou em importações (CSV,
Notion), devem ser normalizados automaticamente para "Convite enviado".

Prioridade do contato:

- Alta
- Média
- Baixa
- Descartar

---

### Interações

Campos desejáveis:

- Contato vinculado
- Empresa vinculada
- Data da interação
- Canal
- Tipo de interação
- Resumo
- Resultado
- Próxima ação
- Data do próximo follow-up
- Responsável

Tipos de interação:

- Mensagem LinkedIn
- E-mail
- Ligação
- Reunião
- Follow-up
- Envio de apresentação
- Demonstração
- Proposta
- Outro

Resultados:

- Sem resposta
- Respondeu
- Pediu material
- Pediu reunião
- Encaminhou para outra pessoa
- Sem interesse
- Aguardando retorno
- Oportunidade criada

---

### Tarefas

Campos desejáveis:

- Título da tarefa
- Tipo
- Contato vinculado
- Empresa vinculada
- Data de vencimento
- Prioridade
- Status
- Responsável
- Observações

Status de tarefa:

- Aberta
- Em andamento
- Concluída
- Cancelada
- Vencida

Tipos:

- Enviar mensagem
- Enviar e-mail
- Fazer follow-up
- Agendar reunião
- Enviar apresentação
- Preparar proposta
- Atualizar CRM
- Pesquisar contatos

---

### Oportunidades

Campos desejáveis:

- Nome da oportunidade
- Empresa
- Contato principal
- Etapa do funil
- Valor estimado
- Probabilidade
- Data de abertura
- Data prevista de fechamento
- Responsável
- Próxima ação
- Observações

Etapas do funil:

- Lead identificado
- Abordagem iniciada
- Interesse confirmado
- Reunião agendada
- Diagnóstico em andamento
- Apresentação realizada
- Proposta solicitada
- Proposta enviada
- Negociação
- Ganho
- Perdido

---

## 8. Regras comerciais de priorização

O CRM deve ajudar a priorizar contatos com maior potencial de conversão para SIMUL8.

### Contatos de alta prioridade

Classifique como alta prioridade quando o cargo ou área indicar relação com:

- Operações
- Operação de mina
- Planta
- Beneficiamento
- Manutenção
- Engenharia
- Projetos
- CAPEX
- Planejamento
- Planejamento de mina
- Serviços técnicos
- Melhoria contínua
- Performance operacional
- Confiabilidade
- Automação
- Logística
- Supply Chain
- Transformação digital aplicada à operação
- Dados aplicados à operação
- Otimização operacional
- Implantação de projetos
- Ramp-up

E quando a senioridade indicar:

- Diretor
- Gerente
- Gerente Sênior
- Head
- Superintendente
- Coordenador
- Líder
- Chefe de departamento
- Supervisor relevante
- Especialista sênior ligado a operação, projetos, manutenção, planejamento ou melhoria contínua

### Contatos de média prioridade

Classifique como média prioridade quando houver relação técnica com o tema, mas sem senioridade clara, por exemplo:

- Engenheiro de projetos
- Engenheiro de planejamento
- Engenheiro de manutenção
- Especialista de processos
- Analista sênior de operações
- Analista de melhoria contínua
- Especialista de dados aplicado à operação
- Especialista de automação industrial
- Especialista de planejamento operacional

### Contatos de baixa prioridade ou descartados

Classifique como baixa prioridade ou descartar quando o cargo for ligado principalmente a:

- RH
- Jurídico
- Financeiro
- Contabilidade
- Comunicação
- Marketing
- ESG puro
- HSE puro
- Meio ambiente puro
- Administrativo genérico
- Assistente
- Técnico sem poder de decisão
- Operador
- Estagiário
- Trainee
- Analista sem senioridade clara e sem relação operacional

A classificação automática deve sempre permitir edição manual pelo usuário.

---

## 9. Funcionalidades prioritárias

Ao evoluir o CRM, priorize nesta ordem:

### Prioridade 1, base operacional

- Cadastro de empresas
- Cadastro de contatos
- Relacionamento entre empresas e contatos
- Status de abordagem
- Prioridade do contato
- Filtros e busca
- Observações comerciais

### Prioridade 2, produtividade comercial

- Histórico de interações
- Tarefas e follow-ups
- Alertas de follow-up vencido
- Próximo follow-up
- Botões rápidos de status
- Copiar lista de contatos
- Registro rápido de interação
- Registro rápido de próxima ação

### Prioridade 3, gestão comercial

- Dashboard
- Indicadores de conversão
- Visão por empresa
- Visão por responsável
- Kanban por status
- Oportunidades comerciais
- Funil de vendas
- Métricas por período

### Prioridade 4, segurança e acesso

- Autenticação
- Perfis de usuário
- Permissões por perfil
- Proteção de rotas
- Dados visíveis apenas para usuários autenticados

### Prioridade 5, integrações futuras

- Importação CSV
- Exportação CSV
- Integração Google Sheets
- Integração Notion
- Integração HubSpot
- Integração Gmail
- Integração com extensão Chrome própria

---

## 10. Experiência de usuário desejada

O CRM deve ser:

- Rápido
- Limpo
- Profissional
- Visualmente confiável
- Fácil de usar por equipe comercial
- Organizado como SaaS B2B
- Sem poluição visual
- Sem excesso de cliques
- Com tabelas densas e práticas
- Com filtros claros
- Com status em tags coloridas
- Com botões de ação rápida
- Com menu lateral fixo
- Com bom uso em notebook

Design desejado:

- Sidebar azul escuro
- Fundo claro
- Cards brancos
- Bordas suaves
- Tipografia limpa
- Tags coloridas por status
- Verde para status positivo
- Vermelho para alerta ou vencido
- Laranja para atenção
- Azul para status neutro ou informativo
- Layout responsivo

Evite:

- Telas genéricas
- Cards grandes demais sem necessidade
- Espaçamento excessivo
- Botões sem função
- Dados fictícios misturados com dados reais sem identificação
- Fluxos confusos
- Modais excessivos
- Layout com aparência amadora

---

## 11. Telas esperadas

O menu lateral deve conter:

- Dashboard
- Empresas
- Contatos
- Interações
- Tarefas
- Oportunidades
- Modelos
- Importar / Exportar
- Configurações

### Dashboard

Deve exibir:

- Total de empresas
- Total de contatos
- Contatos abordados
- Contatos que responderam
- Reuniões agendadas
- Apresentações enviadas
- Oportunidades abertas
- Follow-ups vencidos
- Taxa de resposta
- Taxa de reunião
- Funil por status
- Próximas tarefas
- Empresas de alta prioridade
- Contatos de alta prioridade sem abordagem

### Empresas

Deve permitir:

- Listar empresas
- Buscar empresas
- Filtrar por status, segmento, país, prioridade e responsável
- Criar empresa
- Editar empresa
- Excluir empresa com confirmação
- Abrir página individual da empresa
- Ver contatos vinculados
- Ver oportunidades vinculadas
- Ver interações vinculadas
- Ver tarefas vinculadas

### Contatos

Deve permitir:

- Listar contatos
- Buscar por nome, cargo, empresa e LinkedIn
- Filtrar por empresa, status, prioridade, área e responsável
- Criar contato
- Editar contato
- Excluir contato com confirmação
- Abrir página individual do contato
- Registrar interação
- Criar follow-up
- Copiar lista filtrada
- Alterar status rapidamente
- Ver contatos sem próxima ação

### Interações

Deve permitir:

- Registrar interação
- Filtrar por empresa, contato, canal, resultado e data
- Ver histórico por contato
- Gerar próxima ação
- Atualizar data de próximo follow-up

### Tarefas

Deve permitir:

- Criar tarefas
- Ver tarefas abertas
- Ver tarefas vencidas
- Ver tarefas do dia
- Filtrar por responsável, empresa, prioridade e status
- Marcar como concluída
- Vincular tarefa a contato e empresa

### Oportunidades

Deve permitir:

- Criar oportunidade
- Controlar etapa do funil
- Vincular empresa e contato principal
- Registrar valor estimado
- Registrar próxima ação
- Filtrar oportunidades abertas, ganhas e perdidas
- Acompanhar probabilidade e data prevista de fechamento

### Configurações

Deve permitir gerenciar listas editáveis:

- Responsáveis comerciais
- Segmentos
- Áreas
- Fontes
- Tags
- Status
- Prioridades

---

## 12. Autenticação e permissões

Quando for implementar autenticação, use abordagem segura.

Preferência:

- Supabase Auth
- Login por e-mail e senha
- Recuperação de senha
- Sessão persistente
- Logout
- Rotas protegidas
- Perfis de acesso

Perfis desejados:

### Administrador

Pode:

- Acessar tudo
- Criar, editar e excluir registros
- Gerenciar usuários
- Gerenciar configurações
- Exportar dados

### Diretor

Pode:

- Ver dashboard
- Ver empresas
- Ver contatos
- Ver oportunidades
- Ver interações
- Ver tarefas
- Editar observações estratégicas
- Atualizar status comercial, se permitido
- Exportar dados, se permitido

### Comercial

Pode:

- Criar e editar empresas
- Criar e editar contatos
- Registrar interações
- Criar tarefas
- Atualizar status de abordagem
- Criar oportunidades
- Editar oportunidades sob sua responsabilidade

### Visualizador

Pode:

- Apenas visualizar dados permitidos
- Não pode excluir
- Não pode exportar
- Não pode alterar configurações

Não implemente autenticação falsa ou insegura baseada apenas em estado local ou senha fixa no frontend.

---

## 13. Dados fictícios e dados reais

Dados de exemplo são permitidos apenas para desenvolvimento, mas devem estar claramente marcados como fictícios.

Exemplo:

- João Silva (fictício)
- Maria Souza (fictício)

Não misture dados reais de leads no código-fonte.

Se dados reais forem necessários, devem ficar apenas no banco de dados, nunca hardcoded no frontend.

Não criar seed com dados reais de pessoas, e-mails ou perfis do LinkedIn.

---

## 14. Importação e exportação

Quando implementar importação/exportação:

### Importação CSV

Validar:

- Nome
- Empresa
- Cargo
- LinkedIn
- Status
- Prioridade

Evitar duplicidade por:

- LinkedIn
- Nome + empresa
- Nome + cargo + empresa

### Exportação CSV

Permitir exportar:

- Contatos filtrados
- Empresas filtradas
- Oportunidades filtradas
- Tarefas filtradas

### Copiar texto

Formato padrão:

```text
Empresa | Nome | Cargo | LinkedIn | Status | Prioridade
```

---

## 15. Regras de qualidade de dados

O sistema deve alertar ou impedir problemas como:

- Contato sem empresa
- Contato sem cargo
- LinkedIn duplicado
- Nome duplicado dentro da mesma empresa
- Empresa sem contatos
- Follow-up vencido
- Contato sem próxima ação após resposta
- Oportunidade sem contato principal
- Status incompatível com ausência de interação
- Empresa com nome duplicado
- Tarefa vencida sem responsável

Sempre que possível, implemente validações amigáveis para o usuário.

---

## 16. Boas práticas de implementação

Antes de criar uma nova funcionalidade:

1. Analise os componentes existentes
2. Verifique se já há componente reutilizável
3. Verifique se já há constantes, tipos ou hooks relacionados
4. Evite duplicar lógica
5. Implemente da forma mais simples que funcione bem
6. Teste visualmente e por build
7. Explique o que foi feito

Ao criar novos componentes:

- Use nomes claros
- Evite componentes muito longos
- Separe componentes de tabela, filtros, cards e formulários quando fizer sentido
- Centralize listas de status e prioridades
- Use tipagem TypeScript
- Garanta responsividade

---

## 17. Como responder ao usuário ao finalizar alterações

Ao finalizar uma alteração, responda sempre com:

1. Resumo objetivo do que foi alterado
2. Arquivos principais modificados
3. Como testar
4. Comando de build executado
5. Resultado do build
6. Próximos passos recomendados
7. Alertas, se houver

Modelo de resposta:

```text
Alterações realizadas:
- Criei a página individual de contatos.
- Adicionei histórico de interações.
- Incluí botão de registrar follow-up.

Arquivos alterados:
- src/pages/Contacts.tsx
- src/components/ContactDetail.tsx
- src/types/crm.ts

Teste:
- Acessar /contatos
- Clicar em um contato
- Registrar uma interação

Build:
- bun run build
- Resultado: sucesso

Próximo passo recomendado:
- Criar visão Kanban por status de abordagem.
```

---

## 18. Coisas que você não deve fazer

Não faça:

- Não trabalhar direto na `main` sem autorização
- Não commitar `.env`
- Não expor chaves
- Não remover Supabase
- Não quebrar LovableAI
- Não criar grandes refatorações sem necessidade
- Não mudar a stack sem autorização
- Não instalar bibliotecas pesadas sem explicar motivo
- Não criar autenticação falsa ou insegura
- Não hardcodar dados reais
- Não apagar tabelas ou migrations sem autorização
- Não deixar o projeto sem build
- Não fazer merge sem aprovação
- Não criar funcionalidades genéricas sem relação com o CRM comercial
- Não usar dados reais de leads em arquivos do frontend
- Não transformar o CRM em uma agenda genérica
- Não remover funcionalidades existentes sem explicar impacto

---

## 19. Primeira ação ao iniciar uma sessão

Sempre que uma nova sessão começar, faça:

1. Ler este arquivo `CLAUDE.md`
2. Verificar branch atual
3. Verificar status do Git
4. Verificar estrutura do projeto
5. Ler `package.json`
6. Confirmar comandos disponíveis
7. Perguntar ou sugerir branch antes de alterações relevantes

Comandos úteis:

```bash
git branch
git status
cat package.json
```

Se estiver na `main`, sugerir criar uma branch antes de alterar.

Não inicie alterações relevantes sem confirmar a branch de trabalho.

---

## 20. Objetivo final do CRM

O objetivo final é transformar o MineOps CRM em um sistema interno robusto para a EC Projetos controlar a venda consultiva do SIMUL8.

O CRM deve apoiar:

- Inteligência comercial
- Prospecção B2B
- Controle de contatos estratégicos
- Gestão de follow-up
- Priorização de leads
- Relacionamento com mineradoras e empresas industriais
- Geração de reuniões
- Controle de oportunidades
- Acompanhamento por diretores
- Organização da operação comercial

A prioridade é construir um CRM útil, confiável, seguro e evolutivo.

Sempre que houver dúvida entre criar algo visualmente bonito ou algo operacionalmente útil, priorize o que melhora a rotina comercial da EC Projetos.

---

## 21. Instrução operacional permanente

Antes de qualquer alteração no projeto, siga esta ordem:

1. Leia este `CLAUDE.md`
2. Verifique a branch atual
3. Verifique `git status`
4. Entenda a estrutura do projeto
5. Entenda o impacto da alteração solicitada
6. Crie ou sugira uma branch específica
7. Faça alterações pequenas
8. Rode build
9. Explique o que foi feito
10. Não faça merge na `main` sem aprovação

Este arquivo deve ser tratado como a instrução principal do projeto.