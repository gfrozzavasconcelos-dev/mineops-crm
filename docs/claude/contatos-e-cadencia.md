# Contatos e cadência — MineOps CRM

> Referenciado por `CLAUDE.md`. Fonte de verdade para regras de status/
> cadência é sempre o código (`src/lib/crm/situacao.ts`) — este documento
> descreve o que o código faz hoje, não decide regra de negócio nova.

## [ATUAL] Status oficiais de abordagem (reestruturação de ponta a ponta, 2026-08-08)

Fonte única: `STATUS_ABORDAGEM_OFICIAIS` em `src/lib/crm/situacao.ts` — 9
status (ver nota de atualização 2026-08-11 abaixo — eram 10 nesta
reestruturação original), com **dois caminhos comerciais** a partir de
"Conectado" (nunca obrigatoriamente sequenciais entre si):

```
Não conectado → Convite enviado → Conectado
                                     │
                     ┌───────────────┴───────────────┐
                     │                                │
               Em nutrição                    Em agendamento
                     │                                │
                     └─→ Apresentação enviada ─┘   Agendado
                         (cadência 7+7, igual         │
                          a Em agendamento)       Em proposta
                                                       │
                                                Ganho ou Perdido
```

"Em nutrição" (comunicação mais passiva — material, artigo, case, convite
para webinar/evento) e "Em agendamento" (abordagem direta, reunião
proposta) são dois caminhos DIFERENTES: um contato pode ir de "Conectado"
direto para "Em agendamento" sem nunca passar por "Em nutrição".
"Apresentação enviada" era oficial neste diagrama original e compartilhava a
MESMA cadência de "Em agendamento" (7 dias, depois mais 7) — deixou de ser
oficial em 2026-08-11 (ver nota abaixo); dado legado continua lido/
respeitado, só não é mais oferecido como destino de transição nova.

"Sem interesse"/"Sem fit" continuam sendo **motivos estruturados** de
"Perdido" (`MOTIVOS_PERDA`), não status próprios — decisão de uma tarefa
anterior, sem mudança nesta.

> **Atualização (2026-08-11):** "Apresentação enviada" **removida** de
> `STATUS_ABORDAGEM_OFICIAIS` — não é mais selecionável no CRM nem na
> extensão (régua oficial passa de 10 para **9** status). Funde para "Em
> agendamento" em `STATUS_ABORDAGEM_ALIASES` (sempre compartilharam a mesma
> cadência 7+7 e o mesmo teto de verificação de agendamento — fundir não
> perde nenhuma regra ativa). Continua reconhecida em toda função de
> CLASSIFICAÇÃO por status atual (`isConversaAtiva`,
> `isComunicacaoAtivaEnviada`, `getTipoAtividadeContato`,
> `getRotuloVerificacaoAceite`, cadência, `getTransicoesValidasStatus` como
> ORIGEM) — um contato existente com esse literal continua funcionando sem
> quebrar; só deixou de ser oferecida como DESTINO de uma transição nova.
> Nenhum backfill/UPDATE em dado real. Diagrama abaixo preservado como
> histórico da reestruturação de 2026-08-08 (a caixa "Apresentação enviada"
> nele já não é mais um destino de transição oferecido, só leitura de dado
> legado).

**Divergência deliberada em relação ao pedido:** "Convite enviado" foi
MANTIDO como status oficial próprio (entre "Não conectado" e "Conectado"),
apesar de a lista pedida ter só 9 itens sem ele. Motivo arquitetural: a
regra "Verificações sem aceite" (`verificacoesAceite.ts`,
`contatos.verificacoes_convite`/`verificacao_convite_em`) depende de existir
um status distinto para "convite enviado, aguardando aceite" — sem ele, essa
verificação perderia onde operar. Volumetria real na tarefa: 469 contatos
(14,8% da base) estavam em "Convite enviado" — eliminar o status também
apagaria essa distinção para uma fração grande e real da base.

**Removidos como status oficiais em 2026-08-08** (nesta reestruturação):
`"Abordado"` (substituído comercialmente por "Em nutrição"). **Removidos em
2026-08-07** (tarefa anterior, remoção de status obsoletos): `"Não
aceitou"`, `"E-mail enviado"`, `"Follow-up necessário"`, `"Reunião
agendada"`, `"Reunião realizada"`, `"Oportunidade criada"`, `"Cliente"`.
Nenhum é mais oferecido em select/dropdown/filtro/importação/extensão. A
funcionalidade continua existindo nos módulos próprios, nunca no campo
`contatos.status`:

- follow-up: continua controlado por atividades/tarefas/cadência/interações;
- reunião: "Agendado" (marcada) e "Em agendamento" (proposta, aguardando
  confirmação) são os equivalentes oficiais; também representável como
  interação/evento (`interacoes.tipo` = `reuniao_agendada`/`reuniao_realizada`);
- oportunidade/proposta: "Em proposta" é o equivalente oficial; a entidade
  Oportunidades (`oportunidades`) continua independente, sem acoplamento
  novo com o status do contato;
- não aceitou: a verificação de aceite (2ª tentativa) continua funcionando
  via `contatos.verificacoes_convite`, independente do status — ver Seção
  "Regra de verificação de aceite/confirmação" (generalizada nesta tarefa
  para também cobrir "Em agendamento"/"Apresentação enviada");
- e-mail enviado: continua caracterizando comunicação/abordagem via
  `isComunicacaoAtivaEnviada`, que ainda reconhece o literal legado;
- cliente/fechamento positivo: "Ganho" é o novo status oficial dedicado
  (antes fundido em "Abordado" por falta de um status positivo próprio —
  corrigido nesta tarefa). Qualquer estrutura legítima de cliente em OUTRO
  módulo (ex.: `empresas.status = "Cliente"`, régua própria de empresa) não
  foi tocada.

Dado legado com qualquer um desses valores continua funcionando: a tela não
quebra, o Select não fica em branco (`getOpcoesStatusComLegado` inclui o
valor atual mesmo fora da régua oficial), e o usuário pode trocar
normalmente para um status oficial vigente — nunca oferecido como opção
para OUTRO contato.

## [ATUAL] Normalização de status legado

`normalizarStatusAbordagem`/`STATUS_ABORDAGEM_ALIASES` (mesmo arquivo)
normalizam grafias antigas/variações (Notion, CSV, dado legado) para os
status oficiais acima. Nunca lança erro; valor desconhecido cai em "Não
conectado". Mapeamentos INEQUÍVOCOS aplicados nesta tarefa:

- `"Não abordado"` (nome anterior) → `"Não conectado"`;
- `"Abordado"`, `"1º/2º MENSAGEM ENVIADA"`, `"Mensagem enviada"` e variações
  → `"Em nutrição"`;
- `"Não aceitou"` → `"Convite enviado"` (convite ainda pendente, sem
  implicar comunicação — nunca "Em nutrição", que é o oposto);
- `"Reunião agendada"` → `"Agendado"`;
- `"Cliente"`, `"Ganho"` (grafias antigas de fechamento positivo) → `"Ganho"`.

Mapeamentos por INFERÊNCIA razoável (não confirmados explicitamente no
pedido, 0 contatos reais nos dois — risco prático nulo): `"Reunião
realizada"`/`"Oportunidade criada"` → `"Em proposta"` (próximo passo
comercial típico depois de uma reunião realizada ou de uma oportunidade
criada).

**Deliberadamente AMBÍGUOS, sem alias — nunca normalizados automaticamente:**
`"Respondeu"`/`"Em conversa"` (8 e 0 contatos reais respectivamente) — o
status isolado não diz se o lead está sendo nutrido ou já indo para
agendamento. `normalizarStatusAbordagem` cai no fallback ("Não conectado")
para esses dois quando vistos isoladamente (ex.: import de CSV) — mas eles
continuam reconhecidos LITERALMENTE nas listas de classificação em runtime
(`STATUS_CONVERSA_ATIVA`, `STATUS_COMUNICACAO_ATIVA_ENVIADA`,
`STATUS_MENSAGEM_OU_ALEM`), então um contato real já salvo com esses valores
continua contando corretamente em "conversa ativa"/"comunicação enviada" —
só não é migrado automaticamente para um status novo. Recomenda-se revisão
manual dos 8 contatos reais em "Respondeu" (ver tabela de compatibilidade
mais abaixo).

**Backfill executado (2026-08-07, autorização explícita do usuário, tarefa
anterior):** `npx tsx scripts/normalize-status-abordagem.ts -- --apply` —
116 contatos em "1º MENSAGEM ENVIADA" migrados para o então "Abordado" (hoje
"Em nutrição" via alias) — nenhum novo backfill aplicado nesta tarefa.

## [ATUAL] Binário canônico de abordagem (substitui a régua ternária D9)

**UM CONTATO É ABORDADO QUANDO EXISTE EVIDÊNCIA DE COMUNICAÇÃO ATIVA ENVIADA
PELA EC AO CONTATO** — `isComunicacaoAtivaEnviada`/`STATUS_COMUNICACAO_ATIVA_ENVIADA`
(situacao.ts): Em nutrição, Apresentação enviada, Em agendamento, Agendado,
Em proposta, Ganho (6 status oficiais) + Abordado, 1º/2º MENSAGEM ENVIADA,
E-mail enviado, Follow-up necessário, Respondeu, Em conversa, Reunião
agendada, Reunião realizada, Oportunidade criada, Cliente (11 valores de
leitura de dado legado, nenhum oficial). `"Perdido"` fica de fora de
propósito: alcançável a partir de qualquer etapa (inclusive sem nenhuma
comunicação), não prova nada por si só.

Não é abordagem: contato ainda não trabalhado, convite enviado, ou aceite da
conexão sem comunicação posterior (`"Conectado"` sozinho).

Substitui a régua ternária anterior (confirmada/indeterminada/sem, "decisão
D9") — não existe mais categoria "indeterminada" no modelo operacional;
sem evidência é simplesmente "não conectado"/"sem abordagem".

**Universo de conectados** (`isContatoConectadoOuAbordado`): `"Conectado"` +
tudo que representa evidência de comunicação — todos implicam conexão aceita.

**"Sem abordagem comercial"** (`isSemAbordagemComercial`,
`STATUS_SEM_ABORDAGEM_COMERCIAL`, card "Controle de contatos" do Dashboard):
contato JÁ CONECTADO e SEM nenhuma evidência de comunicação. Hoje equivale
exatamente a `status === "Conectado"` (todo outro status do universo de
conectados já é, por definição, evidência de comunicação). Não convidado e
convite pendente de aceite NUNCA entram. Contador do Dashboard = filtro de
`/sem-abordagem-comercial` = lista exibida — mesma constante derivada,
nunca reescrita à mão em dois lugares.

## [PENDENTE DE VALIDAÇÃO] Conflito sobre o status "Conectado"

O `CLAUDE.md` antigo (versão anterior a esta reorganização) afirmava que os
status "Conexão aceita" e "Conectado" haviam sido **descontinuados** e que
qualquer ocorrência deveria normalizar automaticamente para "Convite
enviado".

O código vigente **contradiz isso**: `situacao.ts` trata `"Conectado"` como
status oficial **próprio e distinto** (não um alias de "Convite enviado"),
e a interface o exibe explicitamente como sua própria seção — ver
`src/routes/empresas/$id.tsx:885` (`titulo="Contato conectado"`,
listando contatos que "aceitaram a conexão ainda sem mensagem enviada").
Há também `isContatoConectado` em `situacao.ts` como dimensão independente
de contagem.

**Não decidido nesta reorganização qual regra é a correta.** Até uma decisão
comercial explícita, **o código vigente (`situacao.ts` + a tela da Empresa)
deve ser tratado como fonte principal** — ou seja, hoje, "Conectado" É um
status ativo e válido, não deve ser normalizado para "Convite enviado" por
padrão. Nenhum código ou dado foi alterado para resolver este conflito.

## [ATUAL] Conversa ativa vs. abordado

`STATUS_CONVERSA_ATIVA` (situacao.ts): Apresentação enviada, Em agendamento,
Agendado, Em proposta (status oficiais que já implicam engajamento ativo) +
Respondeu, Em conversa, E-mail enviado, Follow-up necessário, Reunião
agendada, Reunião realizada, Oportunidade criada (leitura de dado legado —
mantidos na lista porque um contato legado nesses status ainda deve contar
como conversa ativa, mesmo não sendo mais oferecidos como opção nova). "Em
nutrição" fica de fora de propósito — comunicação deliberadamente mais
passiva, não "conversa ativa". "Convite enviado"/"Conectado" contam como
abordado, mas **não** como conversa ativa; "Não aceitou" (removido como
status em 2026-08-07, hoje só leitura de dado legado) também não conta.
Fonte única usada por Dashboard, `/em-conversa`, indicadores de empresa e
`agruparContatosEmpresa` — nunca duplicar essa lista em outro lugar.

`STATUS_ENCERRADO`: Perdido (+ "Sem interesse"/"Sem fit" como rede de
segurança transitória para dado legado ainda não migrado pelo backfill —
ver `docs/claude/supabase-e-migrations.md`).

## [ATUAL] Campos de contato

Ver schema real em `docs/lista-tabelas-colunas-supabase.md` (fonte
confiável, sem credenciais). Campos principais: nome, empresa_id, cargo,
area, senioridade, linkedin, email, telefone, pais, idioma, prioridade,
status, canal_principal, data_primeira_abordagem, data_ultima_interacao,
proximo_followup, responsavel_id, observacoes, tags, fonte,
canais_conversa, linkedin_normalizado.

## [PENDENTE DE VALIDAÇÃO] Serviço/Produto (`servicos_produtos`)

Campo multivalorado (`text[]`) — nenhum, SIMUL8, Consultoria, ou os dois
simultaneamente. Fonte única: `SERVICOS_PRODUTOS_CONTATO` em
`src/lib/crm/constants.ts` (ordem oficial: SIMUL8, depois Consultoria), com
helpers de normalização/toggle/formatação no mesmo arquivo e a análise de
importação em `src/lib/crm/dedupe.ts` (`normalizarServicosProduto`).

Migration `supabase/migrations/20260717090000_contatos_servicos_produtos.sql`
criada, **não aplicada** — a coluna ainda não existe no banco real, e a flag
`SERVICOS_PRODUTOS_DISPONIVEL` (`schemaFlags.ts`) está `false`. Até a
migration ser aplicada, qualquer tentativa de editar o campo é bloqueada
com um erro explícito (nunca finge sucesso) — ver diagnóstico da tarefa que
corrigiu este campo (2026-07-17): a versão anterior (campo singular
`servico_produto`) mostrava "Salvo" mesmo sem gravar nada, porque a
migration correspondente nunca chegou a ser aplicada.

Backfill de SIMUL8 para todos os contatos existentes preparado em
`supabase/backfills/20260717_backfill_simul8_contatos.sql` (SQL set-based,
com prévia/auditoria/rollback) — **não executado**, depende de autorização
explícita e da migration de schema já aplicada antes.

## [ATUAL] Normalizações

- LinkedIn: fonte única `src/lib/crm/linkedinIdentity.ts`
  (`normalizarUrlLinkedin`) — decode repetido (cobre encoding duplicado),
  NFKC, hífen Unicode, chave agressiva de comparação. `dedupe.ts`
  (`extrairSlugLinkedin`/`normalizeLinkedinUrl`) delega a esse módulo, nunca
  duplica a regra. `linkedin_normalizado` guarda só o slug; índice hoje NÃO é
  único (colisão real conhecida — ver `docs/claude/supabase-e-migrations.md`).
  Ver `docs/claude/extensao-linkedin.md` para a reconstrução completa da
  detecção de contatos (2026-07-19).
- E-mail: `normalizeEmailChave` (trim + lowercase).
- Nome: `normalizeNomeChave` (NFD, remove acento, lowercase, colapsa espaço)
  — usado só para comparação/dedup, nunca para exibição. Variantes mais
  ricas (tokens, títulos acadêmicos, similaridade) em
  `src/lib/crm/identidadeNome.ts` — nunca remove Júnior/Filho/Neto (sufixos
  genealógicos ambíguos que também são sobrenome real).
- Empresa: chave estrita/solta + aliases confirmados (vazio por padrão) em
  `src/lib/crm/identidadeEmpresa.ts` — nunca trata nomes parecidos como a
  mesma empresa sem confirmação explícita.

## [ATUAL] Próxima ação e follow-up

Prazos automáticos de follow-up: `calcularProximoFollowupPorStatus` +
`STATUS_COM_CADENCIA_AUTOMATICA` + `aplicarRegraFollowupPorStatus`
(`src/lib/crm/atividades.ts`). 4 status têm follow-up automático por dias
fixos — **Convite enviado (+2 dias)**, **Não aceitou (+7 dias, legado)**,
**Em agendamento (+7 dias)** e **Apresentação enviada (+7 dias)**. "Em
agendamento" e "Apresentação enviada" compartilham EXATAMENTE a mesma
configuração — `DIAS_CADENCIA_AGENDAMENTO` (fonte única, nunca duplicada;
renomeada nesta tarefa de `DIAS_CADENCIA_APRESENTACAO`, que valia só para
"Apresentação enviada"). "Não aceitou" deixou de ser status oficial em
2026-08-07 — a régua continua no código só como leitura de dado legado (0
contatos reais); nenhum contato novo chega mais a este status. Os demais
status não tocam o campo, exceto ao **saltar para fora** da cadência
automática (nesse caso o campo é limpo, nunca recalculado silenciosamente).
Mesma régua replicada na extensão Chrome (ver
`docs/claude/extensao-linkedin.md`) — nunca duas réguas divergentes.

"Em nutrição" NUNCA carrega cadência automática: representa comunicação
deliberadamente passiva, sem criar `proximo_followup`, sem agendar
atividade, sem reaparecer em Atividades por prazo. "Agendado"/"Em
proposta"/"Ganho" também não geram cadência automática (decisão comercial
manual, nunca inventada). Follow-up manual explícito continua funcionando
normalmente para qualquer status. `getTipoAtividadeContato` (mesmo arquivo)
distingue "Em agendamento" (`verificar_confirmacao_agendamento`) de
"Apresentação enviada" (`verificar_resposta_apresentacao`) — mesma cadência,
tipos de atividade diferentes porque a ação pendente é diferente (confirmar
agenda vs. verificar resposta à apresentação).

## [ATUAL] Regra de verificação/confirmação — 2 famílias, MESMO teto (2 verificações, desde 2026-08-14)

Nota histórica: uma versão anterior deste documento dizia não haver rotina
automática de "3 verificações sem aceite" e recomendava tratar como
`[FUTURO]`. Isso ficou desatualizado — a regra existe e está ativa em
produção desde 2026-08-04. Passou por duas redefinições depois disso: em
2026-08-11, o teto da família CONVITE subiu para 3; em 2026-08-14 (pedido
explícito do usuário, cobrindo CRM + extensão de ponta a ponta) voltou a 2 —
a rodada de 3 nunca foi propagada aos comentários de `atividades.ts`/
`useAtividadesData.ts`, que sempre continuaram descrevendo "2ª e última — não
existe 3ª": divergência interna real encontrada e corrigida junto com a volta
ao teto único.

Duas famílias elegíveis (`STATUS_ELEGIVEIS_VERIFICACAO_ACEITE`),
**reaproveitando o MESMO contador** `contatos.verificacoes_convite`/
`verificacao_convite_em` — nenhuma coluna nova, seguro porque um contato só
pertence a UM status por vez — com **tetos e intervalos decididos por
`getMaxVerificacoesAceite(status)`/`getIntervaloProximaVerificacaoAceite(status,
contagemAtual)`** (`src/lib/crm/verificacoesAceite.ts`), nunca um número fixo
isolado — hoje as duas famílias têm o MESMO valor, mas continuam com
constantes PRÓPRIAS para poderem divergir de novo sem precisar caçar todo
lugar que hoje assume o mesmo número:

- **aceite de convite** ("Convite enviado", legado "Não aceitou") —
  `MAX_VERIFICACOES_ACEITE_CONVITE = 2`: 1ª verificação (+2 dias, agendada na
  entrada do status) sem aceite reagenda +7 dias (2ª e ÚLTIMA), sem aceite de
  novo **ENCERRA** (nunca uma 3ª).
- **cadência de agendamento** ("Em agendamento", legado "Apresentação
  enviada" desde 2026-08-11) — sempre teve exatamente esta mesma forma:
  `MAX_VERIFICACOES_ACEITE_AGENDAMENTO = 2`, 1ª sem retorno reagenda +7 dias,
  2ª **ENCERRA** (sempre +7, nos dois ciclos).

**Bug real corrigido em 2026-08-14** (`src/lib/crm/modeloComercial.ts` e
espelho `derivarModeloComercialExt`): a verificação de aceite NUNCA muda o
status do contato, então quem esgota as verificações continua "Convite
enviado" para sempre — nunca passa a "Não aceitou" (legado, só existe em
dado antigo pré-contador). `conexao.estado` só checava o teto quando
`status === "Não aceitou"`, deixando "sem_aceite_encerrado" inalcançável pelo
fluxo real; `acoesSugeridas` continuava sugerindo "Verificar aceite" para um
contato já encerrado. Corrigido para checar o teto nas duas grafias da
família convite.

O rótulo da ação (`getRotuloVerificacaoAceite`) é adaptado à família — "Ainda
não aceitou" só para convite; "Ainda sem confirmação" para Em agendamento;
"Ainda sem resposta" para Apresentação enviada (legado).
`getRotuloVerificacaoAceiteComPrazo(status, contagemAtual)` monta o texto
completo exibido na UI, com o prazo real da próxima verificação — nunca "+7"
na última verificação de cada família, que em vez disso mostra o
encerramento. Ao atingir o teto da própria família, o contato sai da lista/
contagem normal de atrasadas e entra na categoria dedicada **"Verificações
sem aceite"** (`VerificacoesSemAceiteSection.tsx`, aba de
`/atividades-atrasadas` — nome da categoria não muda, cobre as duas famílias).
Botão de verificação disponível tanto nas visões dedicadas
(`AtividadesJanelaFixaView.tsx`) quanto na central completa (`atividades.tsx`)
**e, desde 2026-08-14, no painel da extensão Chrome** (`content.js` —
gap real corrigido: o painel só tinha o botão de reagendamento simples,
nunca chamava `REGISTRAR_VERIFICACAO_ACEITE`, que já existia em
`background.js` desde 2026-08-11 mas nunca era invocado pelo content script —
a extensão nunca usava o contador na prática). Aceite/confirmação posterior
(`reiniciarVerificacaoAceite`) zera a contagem e devolve o contato ao fluxo
comercial normal. Migration `20260715130000_verificacoes_aceite_convite.sql`
aplicada; `VERIFICACOES_ACEITE_DISPONIVEL = true` em `schemaFlags.ts` —
nenhuma migration nova em nenhuma das redefinições (mesma coluna
reaproveitada).

**[ATUAL] Confirmação manual, sempre (2026-09-08)** — a detecção automática
de relacionamento que existia na `LinkedIn Profile Extension` entre
2026-08-19 e 2026-09-08 foi REMOVIDA: ela lia a interface do perfil e podia
consumir uma etapa da cadência só porque o perfil foi aberto. Hoje o botão
manual descrito acima é o ÚNICO gatilho de verificação de aceite na extensão
(e o controle de status do painel, o único gatilho de "aceitou"). A régua
continua sendo exatamente a desta seção — `verificacoesAceite.ts` é a fonte
única, sem segunda comparação de data. Ver
`docs/claude/extensao-linkedin.md` ("Confirmação de aceite é MANUAL").

## [ATUAL] Integração com a extensão

A extensão Chrome (`chrome-extension/`) lê/grava a **mesma** tabela
`contatos`, usando a mesma régua de status (`STATUS_ABORDAGEM_OFICIAIS`,
sincronizada via `npm run sync:extension-status` a partir de `situacao.ts`
para `chrome-extension/linkedin-utils.js`) — nunca um vocabulário próprio.
Ver `docs/claude/extensao-linkedin.md`.

## [ATUAL] Interações

Rota: `src/routes/interacoes.tsx` (tabela `interacoes`, entidade própria,
não confundir com "atividade" derivada — ver
`docs/claude/tarefas-e-atividades.md`). Campos: `contato_id`, `empresa_id`,
`data`, `canal`, `tipo`, `resumo`, `resultado`, `proxima_acao`,
`proximo_followup`, `responsavel_id`. Cada interação pode gerar/atualizar o
`proximo_followup` do contato vinculado — registrar interação é o fluxo
manual equivalente ao que o backfill de cadência faz automaticamente para
os 3 status com cadência fixa (ver Seção "Próxima ação e follow-up" acima).

## [ATUAL] Perdido — motivo "Retornar depois" (2026-08-08)

"Retornar depois" é um **motivo estruturado** de "Perdido"
(`MOTIVOS_PERDA`), nunca um status novo — mesma coluna `perda_motivos`
(`text[]`, já existente) usada pelos demais motivos. Quando marcado, exige
uma **data de follow-up** (`motivoExigeFollowup`, situacao.ts) — reaproveita
o campo `proximo_followup` já existente em contatos/oportunidades/negócios
(o gate `MotivoPerdaDialog` é compartilhado pelas 3 entidades), nenhuma
coluna nova. O botão de confirmar fica desabilitado até a data ser
preenchida.

Central comercial dedicada: `/perdidos` (evolução da antiga visão
`/contatos?view=perdidos` — filtro `status = "Perdido"` continua igual, a
página agora tem colunas/filtros próprios: motivo da perda, "Retornar
depois", follow-up com presets, empresa, responsável, prioridade, "data da
perda" derivada de `historico_transicoes_status`). Paginação e filtros
sempre server-side, nunca `fetchAllRows`. "Serviço/Produto" e "última
interação" ficaram fora de propósito: o campo `servicos_produtos` ainda não
existe no banco real (`SERVICOS_PRODUTOS_DISPONIVEL = false`) e `interacoes`
está vazia em produção hoje.

Dashboard: widget "Retornar depois" (`RetornarDepoisWidget.tsx`) mostra os 5
contatos mais urgentes (`proximo_followup` ascendente — vencido primeiro),
contato + empresa + data + responsável, com "Ver todos" levando a
`/perdidos?motivos=retornar_depois`. Card "Contatos perdidos" do Dashboard
passou a apontar para `/perdidos` (era `/contatos?view=perdidos`).

## [ATUAL] Ganho (2026-08-08)

Status oficial dedicado para fechamento comercial confirmado — cliente/
negócio efetivamente fechado, fase de pós-venda. Antes desta tarefa não
existia um status positivo próprio: "Cliente" (legado) e o fechamento em
geral caíam dentro de "Abordado" por falta de destino melhor. `"Ganho"`
conta como comunicação ativa enviada (`isComunicacaoAtivaEnviada`), não gera
atividade comercial automática (`isContatoSemAtividade`, mesmo tratamento do
legado "Cliente"), aparece corretamente em badges/filtros e é sincronizado
com a extensão. **Não existe** automação de renovação anual — nenhuma
definição comercial de qual evento/data iniciaria esse prazo foi dada, então
nada foi inventado.

## [ATUAL] Log/histórico do contato — independente de status (2026-08-08)

O card "Histórico" (`contatos/$id.tsx`) mescla, numa única timeline
cronológica, `interacoes` (registradas manualmente) e
`historico_transicoes_status` (toda mudança de status, só-acréscimo) — nunca
uma estrutura nova, as duas tabelas já existiam. Funciona para QUALQUER
status, nunca exclusivo de "Em nutrição" ou de qualquer etapa específica.
Botão "Registrar" no cabeçalho do card reaproveita `AcoesRapidasContato`
(mesmo componente já usado em Contatos/Empresa) — abre
`RegistrarInteracaoDialog`, nunca um formulário novo.

## Tabela de compatibilidade — status legados (reestruturação de ponta a ponta, 2026-08-08)

| Status legado                          | Tratamento        | Automático? | Observação                                                                                                                         |
| -------------------------------------- | ----------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Não abordado                           | → Não conectado   | Sim (alias) | Inequívoco, mesmo significado                                                                                                      |
| Abordado, 1º/2º MENSAGEM ENVIADA       | → Em nutrição     | Sim (alias) | Inequívoco                                                                                                                         |
| Não aceitou                            | → Convite enviado | Sim (alias) | Inequívoco — não implica evidência                                                                                                 |
| Reunião agendada                       | → Agendado        | Sim (alias) | Inequívoco, pedido explícito                                                                                                       |
| Reunião realizada, Oportunidade criada | → Em proposta     | Sim (alias) | Inferência razoável, não confirmada explicitamente — 0 contatos reais                                                              |
| Cliente                                | → Ganho           | Sim (alias) | Inequívoco — mesma semântica de fechamento positivo                                                                                |
| E-mail enviado, Follow-up necessário   | → Em nutrição     | Sim (alias) | Implicavam evidência de comunicação (herdado de 2026-08-07)                                                                        |
| **Respondeu, Em conversa**             | **Nenhum**        | **Não**     | **AMBÍGUO** — status isolado não decide nutrição vs. agendamento; 8 contatos reais em "Respondeu" recomendados para revisão manual |

## [DECIDIDO] Regras de qualidade de dados (validações)

Herdadas do `CLAUDE.md` antigo — continuam válidas como objetivo de
produto, ainda que não fique confirmado nesta reorganização se cada uma já
tem validação de UI implementada (não presumir sem checar o formulário
correspondente):

- Contato sem empresa, contato sem cargo — permitido no banco (campos
  opcionais/`cargo` pode ficar `"—"`), mas deve ser sinalizado ao usuário
  como pendência, não impedir silenciosamente o cadastro.
- LinkedIn duplicado — impedido no banco por índice único
  (`contatos_linkedin_uniq`, sobre `lower(linkedin)`); nome duplicado dentro
  da mesma empresa também tem índice único (`contatos_nome_empresa_uniq`).
- Empresa sem contatos — indicador de visão `sem-contatos`
  (`docs/claude/empresas.md`), não um bloqueio.
- Follow-up vencido, contato sem próxima ação após resposta — ver
  `isFollowupVencido`/`getAtividadesVencidas`
  (`docs/claude/tarefas-e-atividades.md`).
- Oportunidade sem contato principal, tarefa vencida sem responsável —
  tratar como alerta de qualidade de dado a exibir na UI, não como
  impedimento automático de salvar, salvo decisão explícita em contrário.
