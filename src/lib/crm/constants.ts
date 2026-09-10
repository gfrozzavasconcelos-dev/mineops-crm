/**
 * FONTE CANÔNICA ÚNICA do setor/segmento de empresa. Toda tela que oferece,
 * filtra ou valida setor lê daqui — o diálogo de empresa, os filtros de
 * /empresas, o filtro de Setor dos Indicadores Comerciais e a normalização da
 * importação. Acrescentar um valor aqui o faz aparecer em TODOS esses lugares
 * automaticamente; nunca redigitar a lista em outro arquivo.
 *
 * Grafia exata, com acentos, é o que fica persistido — `normalizarSegmentoEmpresa`
 * (abaixo) existe só para RECONHECER variações sem acento/caixa vindas de CSV
 * de importação, nunca para gravar algo diferente do literal oficial.
 *
 * Não há CHECK constraint em `empresas.segmento` no banco (confirmado em
 * 2026-09-05 via `pg_constraint`), então acrescentar um valor aqui NÃO exige
 * migration.
 *
 * TAXONOMIA PARALELA ELIMINADA (2026-09-05): `config_listas` tem linhas
 * antigas com `tipo = 'segmento'` (e também 'area' e 'fonte') numa lista
 * divergente — é de lá que vinha "Farmácia", que nunca existiu no CRM real.
 * Nenhum fluxo jamais leu essa tabela; ela só era EDITÁVEL em /configuracoes,
 * o que dava a impressão falsa de configurar o vocabulário. Essa tela agora
 * exibe SEGMENTOS/AREAS/FONTES em modo somente leitura, direto destas
 * constantes, sem poder divergir. As linhas antigas foram preservadas (não são
 * lidas por nada); o guard vive em `taxonomiaCanonica.test.ts`.
 *
 * "Indústria de Celulose" acrescentada em 2026-09-05, junto ao grupo
 * "Indústria*" e antes de Energia/Outros (a lista é curada por afinidade de
 * setor, não alfabética; "Outros" é sempre o último).
 */
export const SEGMENTOS = [
  "Mineração",
  "Siderurgia",
  "Fertilizantes",
  "Logística",
  "Infraestrutura",
  "Portos",
  "Ferrovias",
  "Indústria",
  "Indústria de Celulose",
  "Indústria Farmacêutica",
  "Energia",
  "Outros",
] as const;

function dobrarAcentos(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/**
 * Reconhece um segmento oficial mesmo sem acento/caixa correta (CSV de
 * importação) — usado sobretudo para "Indústria Farmacêutica" ("Industria
 * Farmaceutica"/"indústria farmacêutica" etc.), mas vale para qualquer valor
 * de SEGMENTOS. Sempre retorna a grafia oficial ou `null` (nunca inventa um
 * valor fora da lista) — quem chama decide o fallback para texto não
 * reconhecido (ex.: manter o valor legado como veio, sem normalizar).
 */
export function normalizarSegmentoEmpresa(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const alvo = dobrarAcentos(raw);
  if (!alvo) return null;
  const encontrado = SEGMENTOS.find((s) => dobrarAcentos(s) === alvo);
  return encontrado ?? null;
}

export const STATUS_EMPRESA = [
  "Não iniciada",
  "Em mapeamento",
  "Contatos identificados",
  "Abordagem iniciada",
  "Em relacionamento",
  "Reunião realizada",
  "Oportunidade aberta",
  "Sem fit",
  "Pausada",
  "Cliente",
] as const;

export const PRIORIDADE_EMPRESA = ["Alta", "Média", "Baixa"] as const;

/**
 * Lista oficial de áreas comerciais (padronizada — não adicionar valores fora
 * desta lista). "Outro" foi adicionado para o classificador automático de
 * área por cargo (ver areaClassifier.ts) — mesmo padrão já usado em
 * SENIORIDADES, que também termina em "Outro" como resultado explícito de
 * "nenhum termo bateu com segurança", em vez de forçar um valor arbitrário.
 *
 * "Procurement/Suprimentos" acrescentada em 2026-09-05. Antes dela, os termos
 * de compras/suprimentos/sourcing viviam no dicionário de OPERAÇÕES — não por
 * engano, mas por falta de área própria (o comentário no areaClassifier.ts
 * dizia isso explicitamente). O efeito era concentração artificial: "Coordenador
 * Suprimentos CAPEX" e "Sourcing | Contratos | Compras" caíam em Operações.
 * Com a área criada, esses termos MIGRARAM para cá — nenhum termo novo foi
 * inventado para Operações, e nenhum de logística/manutenção saiu de lá.
 */
export const AREAS = [
  "Operações",
  "Planejamento",
  "Engenharia",
  "Projetos",
  "TI/Inovação",
  "Melhoria Contínua/Excelência Operacional",
  "Procurement/Suprimentos",
  "Outro",
] as const;
export type AreaOficial = (typeof AREAS)[number];

/**
 * Lista oficial de senioridade (padronizada — ver classificarSenioridadeContato em
 * classify.ts, que classifica automaticamente contatos sem senioridade preenchida).
 * Substituiu uma lista anterior mais granular; contatos antigos com valores fora
 * desta lista mantêm o texto salvo no banco (não são migrados automaticamente).
 */
export const SENIORIDADES = [
  "C-Level",
  "VP",
  "Diretor",
  "Head",
  "Superintendente",
  "Gerente",
  "Coordenador",
  "Especialista",
  "Analista",
  "Supervisor",
  "Técnico",
  "Outro",
] as const;

export const PRIORIDADE_CONTATO = ["Alta", "Média", "Baixa", "Descartar"] as const;

/**
 * Serviços/produtos de interesse do contato — MULTIVALORADO (um contato pode
 * ter nenhum, um, ou os dois simultaneamente). Ordem oficial: SIMUL8 primeiro,
 * Consultoria depois — sempre exibido/gravado nesta ordem, nunca a ordem em
 * que o usuário clicou. Fonte única usada em cadastro, edição, filtro, CSV,
 * cards e perfil — nunca duplicar este array em outro componente. Ver
 * `contatos.servicos_produtos` (`text[]`, migration
 * 20260717090000_contatos_servicos_produtos.sql, criada e ainda não aplicada
 * — schemaFlags.ts). Substitui o campo singular `servico_produto` (migration
 * 20260716120000), que nunca chegou a ser aplicada no banco real e nunca
 * funcionou de fato (ver diagnóstico desta tarefa).
 */
export const SERVICOS_PRODUTOS_CONTATO = ["SIMUL8", "Consultoria"] as const;
export type ServicoProdutoContato = (typeof SERVICOS_PRODUTOS_CONTATO)[number];

function ehServicoProdutoValido(v: string): v is ServicoProdutoContato {
  return (SERVICOS_PRODUTOS_CONTATO as readonly string[]).includes(v);
}

/**
 * Filtra/ordena qualquer array bruto (vindo do banco, de um payload, etc.)
 * para conter só valores oficiais, na ordem oficial, sem duplicatas — usar
 * SEMPRE antes de exibir ou enviar `servicos_produtos`, nunca confiar no
 * array como veio (defesa contra dado legado/corrompido/fora de ordem).
 */
export function normalizarArrayServicosProduto(
  valores: readonly (string | null | undefined)[] | null | undefined,
): ServicoProdutoContato[] {
  const validos = new Set(
    (valores ?? []).filter((v): v is string => !!v).filter(ehServicoProdutoValido),
  );
  return SERVICOS_PRODUTOS_CONTATO.filter((s) => validos.has(s));
}

/**
 * Adiciona/remove um valor do array atual, mantendo ordem oficial e sem
 * duplicatas — usado pela célula/seletor multi-select (marcar SIMUL8 não
 * apaga Consultoria já marcado, e vice-versa).
 */
export function alternarServicoProduto(
  atuais: readonly (string | null | undefined)[] | null | undefined,
  valor: ServicoProdutoContato,
): ServicoProdutoContato[] {
  const atual = new Set(normalizarArrayServicosProduto(atuais));
  if (atual.has(valor)) atual.delete(valor);
  else atual.add(valor);
  return SERVICOS_PRODUTOS_CONTATO.filter((s) => atual.has(s));
}

/**
 * Formata o array para exibição (perfil, cards, tabela) — "Não definido"
 * quando vazio, ou os valores oficiais unidos por " · " na ordem oficial
 * (ex.: "SIMUL8 · Consultoria"). Única função de formatação — usar em toda
 * tela que exiba o campo, nunca reimplementar o join em outro componente.
 */
export function formatarServicosProduto(
  valores: readonly (string | null | undefined)[] | null | undefined,
): string {
  const validos = normalizarArrayServicosProduto(valores);
  return validos.length === 0 ? "Não definido" : validos.join(" · ");
}

/**
 * Formata o array para CSV (exportação) — célula vazia quando não definido
 * (nunca "Não definido", que é só para exibição em tela), valores oficiais na
 * ordem oficial separados por "; " (ex.: "SIMUL8; Consultoria") — mesmo
 * separador aceito de volta pela importação (ver normalizarServicosProduto em
 * dedupe.ts), garantindo round-trip exportar→importar sem perda.
 */
export function formatarServicosProdutoCSV(
  valores: readonly (string | null | undefined)[] | null | undefined,
): string {
  return normalizarArrayServicosProduto(valores).join("; ");
}

/**
 * Decide QUAL cláusula de filtro `servicos_produtos` (coluna array) o
 * cabeçalho cumulativo da coluna deve montar — pura, sem tocar no Supabase,
 * para o filtro cumulativo (Seção 11) ser testável sem mockar o cliente.
 * `selecionados` é a lista bruta do filtro (pode incluir "none" = "Não
 * definido"). Combinações possíveis:
 * - nenhuma opção marcada -> não filtra;
 * - só "none" -> array vazio (equivalente a igualdade com `{}`);
 * - só valores oficiais -> overlap (OR: contato com QUALQUER um dos valores);
 * - "none" + valores oficiais -> overlap OU array vazio (OR combinado).
 */
export type ClausulaFiltroServicosProdutos =
  | { tipo: "nenhuma" }
  | { tipo: "vazio" }
  | { tipo: "overlap"; valores: ServicoProdutoContato[] }
  | { tipo: "vazio_ou_overlap"; valores: ServicoProdutoContato[] };

export function construirClausulaFiltroServicosProdutos(
  selecionados: readonly string[],
): ClausulaFiltroServicosProdutos {
  if (selecionados.length === 0) return { tipo: "nenhuma" };
  const semDefinicao = selecionados.includes("none");
  const valores = normalizarArrayServicosProduto(selecionados.filter((v) => v !== "none"));
  if (semDefinicao && valores.length > 0) return { tipo: "vazio_ou_overlap", valores };
  if (semDefinicao) return { tipo: "vazio" };
  return { tipo: "overlap", valores };
}

/**
 * Regra de transformação do backfill de SIMUL8 (Seção 14/15 do pedido) — mesma
 * lógica do UPDATE em supabase/backfills/20260717_backfill_simul8_contatos.sql,
 * espelhada aqui em TS só para ser testável sem banco. Nunca remove
 * Consultoria; nunca duplica SIMUL8; idempotente (aplicar 2x dá o mesmo
 * resultado). Não é chamada pelo app em runtime — o backfill real roda via SQL
 * set-based, nunca por contato; esta função existe só como documentação viva
 * da regra e para cobertura de teste.
 */
export function calcularBackfillSimul8(
  atual: readonly (string | null | undefined)[] | null | undefined,
): ServicoProdutoContato[] {
  const validos = normalizarArrayServicosProduto(atual);
  if (validos.includes("SIMUL8")) return validos;
  return normalizarArrayServicosProduto([...validos, "SIMUL8"]);
}

/**
 * Régua oficial e única de status de abordagem de Contatos (padronizada — ver
 * normalizarStatusAbordagem em situacao.ts, que converte status antigos/variações
 * do Notion/CSV para esta lista). Não adicionar valores fora desta lista.
 *
 * REESTRUTURAÇÃO DE PONTA A PONTA (2026-08-08) — 10 status oficiais, dois
 * caminhos comerciais a partir de "Conectado" (nunca obrigatoriamente
 * sequenciais entre si): "Em nutrição" (comunicação passiva — material,
 * artigo, case, convite para webinar) e "Em agendamento" (abordagem direta —
 * reunião proposta). "Apresentação enviada" é a ponte entre os dois: parte de
 * "Em nutrição" e passa a compartilhar a MESMA cadência (7+7 dias) de "Em
 * agendamento" — ver DIAS_CADENCIA_AGENDAMENTO em atividades.ts. Ordem
 * completa: Não conectado → Convite enviado → Conectado → Em nutrição →
 * Apresentação enviada → Em agendamento → Agendado → Em proposta → Perdido/
 * Ganho. Detalhe completo (incluindo a divergência deliberada de manter
 * "Convite enviado" como status próprio) em
 * docs/claude/contatos-e-cadencia.md.
 *
 * "Em nutrição" (substitui comercialmente "Abordado", que por sua vez fundia
 * os extintos "1º/2º MENSAGEM ENVIADA"; grafias antigas mantidas só como
 * alias de leitura em normalizarStatusAbordagem, nunca oferecidas como opção
 * nova) NÃO carrega cadência automática — o gatilho da cadência é exclusivo
 * de "Em agendamento"/"Apresentação enviada". `status` é uma coluna TEXT sem
 * CHECK constraint no banco (ver supabase/migrations), então renomear aqui
 * não exige nenhuma migration de schema — só leitura compatível com o dado já
 * salvo (nenhum backfill nesta tarefa).
 *
 * "Conectado" fica entre "Convite enviado" e "Em nutrição"/"Em agendamento":
 * aceitou a conexão do LinkedIn, ainda sem mensagem enviada — não é "conversa
 * ativa" (ver situacao.ts). Confirmado oficial e sem discussão pendente.
 *
 * "Não aceitou" REMOVIDO como status oficial (remoção de status obsoletos,
 * 2026-08-07) — grafias legadas fundem para "Convite enviado" em
 * normalizarStatusAbordagem, nunca oferecidas como opção nova. A verificação
 * de aceite/confirmação (2ª tentativa) continua funcionando via
 * `verificacoes_convite` (verificacoesAceite.ts, generalizada nesta tarefa
 * para também cobrir "Em agendamento"/"Apresentação enviada"), independente
 * do status.
 */
// Reexporta STATUS_ABORDAGEM_OFICIAIS (situacao.ts) — mesmo array, nunca uma
// segunda lista mantida à mão (achado da auditoria "fonte única de status":
// as duas listas já divergiam em espírito, mesmo batendo em valores até
// agora — este reexport torna a divergência estruturalmente impossível).
export { STATUS_ABORDAGEM_OFICIAIS as STATUS_CONTATO, getOpcoesStatusComLegado } from "./situacao";

/**
 * Canais oficiais de conversa em andamento com o contato (campo canais_conversa,
 * múltipla seleção — ver normalizarCanaisConversa em classify.ts). Distinto de
 * CANAIS/FONTES abaixo, que descrevem canal principal/origem do cadastro.
 */
export const CANAIS_CONVERSA = ["LinkedIn", "WhatsApp", "E-mail"] as const;
export type CanalConversa = (typeof CANAIS_CONVERSA)[number];

export const CANAIS = [
  "LinkedIn",
  "E-mail",
  "WhatsApp",
  "Telefone",
  "Indicação",
  "Evento",
  "Outro",
] as const;
/**
 * ORIGEM do cadastro (`contatos.fonte`, coluna JÁ EXISTENTE — nenhuma migration
 * necessária para distinguir origem de lead).
 *
 * "PRM Minitab" acrescentado em 2026-08-05: lead recebido pelo programa de
 * parceiros da Minitab, em oposição à prospecção ativa da EC Projetos. A
 * distinção é comercialmente relevante (conversão e responsabilidade são
 * diferentes) e agora tem valor próprio em vez de cair em "Outro".
 *
 * Valores antigos continuam válidos: nada é reescrito.
 */
export const FONTES = [
  "LinkedIn",
  "Pesquisa manual",
  "Base interna",
  "Indicação",
  "Evento",
  "Site da empresa",
  "PRM Minitab",
  "Outro",
] as const;
export type FonteContato = (typeof FONTES)[number];

/** Valor canônico da origem "lead recebido pelo PRM da Minitab". */
export const FONTE_PRM_MINITAB = "PRM Minitab";

/**
 * Origens que representam PROSPECÇÃO ATIVA da EC Projetos — o oposto de lead
 * recebido. Derivada, para os indicadores nunca precisarem repetir a lista.
 */
export const FONTES_PROSPECCAO_ATIVA = FONTES.filter(
  (f) => f !== FONTE_PRM_MINITAB && f !== "Indicação" && f !== "Outro",
);

/**
 * EVENTOS DO MODELO COMERCIAL — vocabulário semântico de `interacoes.tipo`.
 *
 * Estes valores são a FONTE DE VERDADE do modelo comercial (conexão →
 * apresentação → abordagem → resposta). Ao contrário dos tipos genéricos
 * abaixo, cada um afirma exatamente O QUE aconteceu, e é isso que permite
 * responder "foi abordado comercialmente?" sem adivinhar pelo status.
 *
 * `interacoes.tipo` é `text` livre no banco — acrescentar valores aqui NÃO
 * exige migration nem altera nada no Supabase (o CRM em produção continua
 * lendo e gravando a mesma coluna).
 *
 * FORMATO CANÔNICO: `snake_case`, sem acento e sem maiúscula. É o valor GRAVADO.
 * Escolhido de propósito depois de a primeira versão usar rótulos com acento
 * ("Mensagem de apresentação enviada"): rótulo é apresentação, não identidade —
 * qualquer variação de acento/caixa/tradução criaria um tipo novo em silêncio.
 * O rótulo humano vive em LABEL_EVENTO_COMERCIAL e as grafias antigas continuam
 * reconhecidas como alias de leitura (ver modeloComercial.ts).
 *
 * Ver src/lib/crm/modeloComercial.ts, que deriva o estado comercial de um
 * contato a partir destes eventos.
 */
export const TIPOS_EVENTO_COMERCIAL = [
  "convite_enviado",
  "conexao_aceita",
  "apresentacao_enviada",
  "follow_up_apresentacao_enviado",
  "resposta_recebida",
  // PORTFÓLIO — quatro fatos INDEPENDENTES, nunca um status único. Pedir
  // portfólio demonstra interesse comercial, mas NÃO é abordagem direta; e
  // "solicitado" e "enviado" são coisas diferentes (solicitado sem envio é
  // pendência, e é justamente o que a operação precisa ver).
  "portfolio_solicitado",
  "portfolio_enviado",
  "follow_up_portfolio_enviado",
  "retorno_portfolio_recebido",
  "abordagem_comercial_enviada",
  "follow_up_abordagem_enviado",
  "material_enviado",
  "email_enviado",
  "ligacao_realizada",
  "reuniao_agendada",
  "reuniao_realizada",
] as const;
export type TipoEventoComercial = (typeof TIPOS_EVENTO_COMERCIAL)[number];

/** Rótulo humano de cada evento — só para exibir; nunca gravado no banco. */
export const LABEL_EVENTO_COMERCIAL: Record<TipoEventoComercial, string> = {
  convite_enviado: "Convite de conexão",
  conexao_aceita: "Conexão aceita",
  apresentacao_enviada: "Mensagem de apresentação enviada",
  follow_up_apresentacao_enviado: "Follow-up da apresentação enviado",
  resposta_recebida: "Resposta recebida",
  portfolio_solicitado: "Portfólio solicitado",
  portfolio_enviado: "Portfólio enviado",
  follow_up_portfolio_enviado: "Follow-up do portfólio enviado",
  retorno_portfolio_recebido: "Retorno do portfólio recebido",
  abordagem_comercial_enviada: "Abordagem inicial",
  follow_up_abordagem_enviado: "Follow-up da abordagem enviado",
  material_enviado: "Envio de material",
  email_enviado: "E-mail enviado",
  ligacao_realizada: "Ligação",
  reuniao_agendada: "Reunião agendada",
  reuniao_realizada: "Reunião realizada",
};

/**
 * Tipos GENÉRICOS, anteriores ao modelo comercial. Continuam válidos para
 * registro livre e para ler o histórico já gravado, mas não distinguem
 * apresentação de abordagem — por isso um registro antigo "Mensagem LinkedIn"
 * é tratado como INDETERMINADO, nunca como abordagem comercial.
 */
export const TIPOS_INTERACAO_GENERICOS = [
  "Mensagem LinkedIn",
  "E-mail",
  "Ligação",
  "Reunião",
  "Follow-up",
  "Envio de apresentação",
  "Demonstração",
  "Proposta",
  "Outro",
  "Negociação",
  "Contato de relacionamento",
] as const;

/** Todos os valores aceitos em `interacoes.tipo` (canônicos + genéricos legados). */
export const TIPO_INTERACAO = [...TIPOS_EVENTO_COMERCIAL, ...TIPOS_INTERACAO_GENERICOS] as const;

/**
 * Lista OFICIAL de Tipo para o seletor de nova interação (reformulação de
 * 2026-08-13): 12 valores, cada um representando exclusivamente "o que
 * aconteceu comercialmente" — nunca o canal (LinkedIn/E-mail vivem em
 * `CANAIS`) nem o desfecho (vive em `RESULTADO_INTERACAO`/`RESULTADOS_POR_TIPO`).
 * Consolida rótulos antigos redundantes (ex.: "Reunião agendada/realizada",
 * "Portfólio enviado"/"apresentação enviada"/"material enviado") num único
 * Tipo, diferenciado por Resultado. Reaproveita, sem alterar, os canônicos já
 * usados por `modeloComercial.ts` (`convite_enviado`, `abordagem_comercial_enviada`,
 * `resposta_recebida`, `material_enviado`, `ligacao_realizada`) e os genéricos
 * já reconhecidos por `TIPOS_COMUNICACAO_AMBIGUA`/`TIPOS_POS_ABORDAGEM` — dado
 * antigo com esses mesmos valores continua sendo lido do mesmo jeito.
 */
export const TIPOS_INTERACAO_OFICIAIS: { value: string; label: string }[] = [
  { value: "convite_enviado", label: LABEL_EVENTO_COMERCIAL.convite_enviado },
  {
    value: "abordagem_comercial_enviada",
    label: LABEL_EVENTO_COMERCIAL.abordagem_comercial_enviada,
  },
  { value: "Follow-up", label: "Follow-up" },
  { value: "resposta_recebida", label: LABEL_EVENTO_COMERCIAL.resposta_recebida },
  { value: "material_enviado", label: LABEL_EVENTO_COMERCIAL.material_enviado },
  { value: "ligacao_realizada", label: LABEL_EVENTO_COMERCIAL.ligacao_realizada },
  { value: "Reunião", label: "Reunião" },
  { value: "Demonstração", label: "Demonstração" },
  { value: "Proposta", label: "Proposta" },
  { value: "Negociação", label: "Negociação" },
  { value: "Contato de relacionamento", label: "Contato de relacionamento" },
  { value: "Outro", label: "Outro" },
];

// OPCOES_TIPO_INTERACAO removida na auditoria de saneamento (2026-09-04):
// lista de opções com o vocabulário LEGADO completo, mantida "para telas que
// ainda precisem oferecê-lo" — nenhuma tela precisa (zero consumidores, nem em
// teste). O vocabulário legado continua sendo LIDO normalmente (ver
// TIPOS_INTERACAO_GENERICOS abaixo, ainda usado na normalização de dado
// histórico); o que saiu foi só a possibilidade de OFERECÊ-LO num seletor
// novo, que é justamente o que a migração de vocabulário quis encerrar.

export const RESULTADO_INTERACAO = [
  "Sem resposta",
  "Respondeu",
  "Pediu material",
  "Pediu reunião",
  "Encaminhou para outra pessoa",
  "Sem interesse",
  "Aguardando retorno",
  "Oportunidade criada",
  "Conexão aceita",
  "Portfólio solicitado",
] as const;

/**
 * Resultado contextual por Tipo (chave = `value` de `TIPOS_INTERACAO_OFICIAIS`).
 * Só os Tipos com desfecho claramente diferente do genérico têm lista própria;
 * os demais caem no fallback `RESULTADO_INTERACAO` — evita overengineering
 * (reforço explícito do próprio pedido) para Tipos sem um desfecho especial.
 */
export const RESULTADOS_POR_TIPO: Record<string, readonly string[]> = {
  ligacao_realizada: [
    "Atendeu",
    "Não atendeu",
    "Retornar depois",
    "Interesse demonstrado",
    "Sem interesse",
  ],
  Reunião: ["Agendada", "Realizada", "Cancelada", "Reagendada", "Não compareceu"],
  abordagem_comercial_enviada: [
    "Enviado",
    "Sem resposta",
    "Respondeu",
    "Interesse demonstrado",
    "Sem interesse",
  ],
  "Follow-up": ["Enviado", "Sem resposta", "Respondeu", "Interesse demonstrado", "Sem interesse"],
};

/** Lista de Resultado a oferecer para um Tipo — contextual quando existir, senão o fallback geral. */
export function resultadosParaTipo(tipo: string | null | undefined): readonly string[] {
  return RESULTADOS_POR_TIPO[tipo ?? ""] ?? RESULTADO_INTERACAO;
}

export const TIPO_TAREFA = [
  "Enviar mensagem",
  "Enviar e-mail",
  "Fazer follow-up",
  "Agendar reunião",
  "Enviar apresentação",
  "Preparar proposta",
  "Atualizar CRM",
  "Pesquisar contatos",
] as const;

export const STATUS_TAREFA = [
  "Aberta",
  "Em andamento",
  "Concluída",
  "Cancelada",
  "Vencida",
] as const;

/**
 * Pipeline de Oportunidades — 4 MACROETAPAS (reestruturação Leads →
 * Oportunidades → Negócios, 2026-08-27), ordem oficial única (Kanban, listas,
 * seletores, filtros, criação, edição, indicadores, Dashboard — nunca
 * duplicar/reordenar em outro lugar). Oportunidade passa a significar
 * OPORTUNIDADE COMERCIAL CONCRETA (reunião marcada em diante), não mais
 * prospecção inicial — a régua de 9 etapas anterior (2026-08-08) confundia
 * prospecção de Contato com oportunidade de venda. As 5 etapas antigas de
 * pré-reunião/pré-proposta ("Apresentação inicial enviada", "Interesse
 * confirmado", "Diagnóstico em andamento", "Proposta solicitada",
 * "Negociação") não têm coluna própria — dado antigo com esses literais é
 * normalizado na LEITURA para a macroetapa mais próxima (nunca alterado no
 * banco), ver `normalizarEtapaOportunidade`/`ETAPA_ALIASES` em
 * oportunidades.ts. Detalhes como "proposta enviada"/"aguardando retorno"
 * continuam existindo como informação auxiliar dentro de "Em proposta", nunca
 * como coluna nova do pipeline principal.
 */
export const ETAPAS_FUNIL = ["Agendado", "Em proposta", "Ganho", "Perdido"] as const;
export type Etapa = (typeof ETAPAS_FUNIL)[number];

export const TIPO_MODELO = [
  "Convite LinkedIn",
  "Segunda mensagem LinkedIn",
  "E-mail de apresentação",
  "Follow-up 1",
  "Follow-up 2",
  "Envio de apresentação",
  "Convite para reunião",
  "Pós-reunião",
] as const;

/**
 * Status de Negócio — CICLO CONTRATUAL (reestruturação Leads → Oportunidades
 * → Negócios, 2026-08-27). Negócio deixa de ser um segundo pipeline de
 * pré-venda (a régua anterior de 10 status — "Proposta em preparação",
 * "Em negociação", "Aguardando retorno" etc. — era vocabulário de
 * Oportunidade, não de contrato fechado) e passa a representar só o que foi
 * efetivamente contratado: vende-se quando a Oportunidade vira "Ganho";
 * dali em diante o Negócio só entra/sai destes 3 estados. Dado antigo com
 * literal de status pré-venda é normalizado na LEITURA (nunca alterado no
 * banco), ver `normalizarStatusNegocio`/`STATUS_NEGOCIO_ALIASES` em
 * negocios.ts. Distinto do status de abordagem de Contatos (situacao.ts).
 */
export const STATUS_NEGOCIO = ["Ativo", "Em renovação", "Encerrado"] as const;
export type StatusNegocio = (typeof STATUS_NEGOCIO)[number];

export const TIPO_VENDA = [
  "Licença nova",
  "Renovação",
  "Expansão de licenças",
  "Piloto",
  "Treinamento",
  "Consultoria associada",
] as const;

export const PERIODO_CONTRATADO = ["Mensal", "Anual", "Outro"] as const;

export const MOEDAS = ["BRL", "USD", "EUR"] as const;
