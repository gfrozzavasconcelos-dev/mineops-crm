-- =====================================================================
-- SCHEMA COMPLETO CONSOLIDADO — CRM SIMUL8 (EC Projetos)
-- Gerado a partir de supabase/migrations/*.sql, em ordem, para colar de
-- uma vez no SQL Editor do projeto de destino (biwzcyeziuggvnsvyyks).
-- Idempotente (todas as migrations já usam IF NOT EXISTS onde aplicável
-- exceto a primeira, que assume banco vazio no schema public — CREATE
-- TABLE sem IF NOT EXISTS). Rodar de uma vez só, nesta ordem exata.
-- Não inclui nenhuma alteração de RLS além da já existente (aberta,
-- igual à origem) — nenhuma policy nova além do que já está aqui.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Origem: supabase/migrations/20260706225833_696df3b1-ed39-41dd-a5b2-7daaef1094f0.sql
-- ---------------------------------------------------------------------

-- Updated_at helper
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Responsáveis comerciais
CREATE TABLE public.responsaveis (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  email TEXT,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.responsaveis TO anon, authenticated;
GRANT ALL ON public.responsaveis TO service_role;
ALTER TABLE public.responsaveis ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open responsaveis" ON public.responsaveis FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_responsaveis_updated BEFORE UPDATE ON public.responsaveis FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Empresas
CREATE TABLE public.empresas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  nome_normalizado TEXT GENERATED ALWAYS AS (lower(trim(nome))) STORED,
  pais TEXT,
  estado TEXT,
  segmento TEXT,
  commodity TEXT,
  tipo_operacao TEXT,
  porte TEXT,
  website TEXT,
  linkedin TEXT,
  status TEXT NOT NULL DEFAULT 'Não iniciada',
  prioridade TEXT NOT NULL DEFAULT 'Média',
  observacoes TEXT,
  responsavel_id UUID REFERENCES public.responsaveis(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX empresas_nome_normalizado_uniq ON public.empresas(nome_normalizado);
CREATE INDEX empresas_status_idx ON public.empresas(status);
CREATE INDEX empresas_prioridade_idx ON public.empresas(prioridade);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.empresas TO anon, authenticated;
GRANT ALL ON public.empresas TO service_role;
ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open empresas" ON public.empresas FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_empresas_updated BEFORE UPDATE ON public.empresas FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Contatos
CREATE TABLE public.contatos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  empresa_id UUID REFERENCES public.empresas(id) ON DELETE SET NULL,
  cargo TEXT NOT NULL,
  area TEXT,
  senioridade TEXT,
  linkedin TEXT,
  email TEXT,
  telefone TEXT,
  pais TEXT,
  idioma TEXT DEFAULT 'Português',
  prioridade TEXT NOT NULL DEFAULT 'Média',
  status TEXT NOT NULL DEFAULT 'Não abordado',
  canal_principal TEXT,
  data_primeira_abordagem DATE,
  data_ultima_interacao DATE,
  proximo_followup DATE,
  responsavel_id UUID REFERENCES public.responsaveis(id) ON DELETE SET NULL,
  observacoes TEXT,
  tags TEXT[] DEFAULT '{}',
  fonte TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX contatos_linkedin_uniq ON public.contatos(lower(linkedin)) WHERE linkedin IS NOT NULL AND linkedin <> '';
CREATE UNIQUE INDEX contatos_nome_empresa_uniq ON public.contatos(lower(nome), empresa_id) WHERE empresa_id IS NOT NULL;
CREATE INDEX contatos_status_idx ON public.contatos(status);
CREATE INDEX contatos_prioridade_idx ON public.contatos(prioridade);
CREATE INDEX contatos_followup_idx ON public.contatos(proximo_followup);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contatos TO anon, authenticated;
GRANT ALL ON public.contatos TO service_role;
ALTER TABLE public.contatos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open contatos" ON public.contatos FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_contatos_updated BEFORE UPDATE ON public.contatos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Interações
CREATE TABLE public.interacoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contato_id UUID REFERENCES public.contatos(id) ON DELETE CASCADE,
  empresa_id UUID REFERENCES public.empresas(id) ON DELETE SET NULL,
  data TIMESTAMPTZ NOT NULL DEFAULT now(),
  canal TEXT,
  tipo TEXT,
  resumo TEXT,
  resultado TEXT,
  proxima_acao TEXT,
  proximo_followup DATE,
  responsavel_id UUID REFERENCES public.responsaveis(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX interacoes_contato_idx ON public.interacoes(contato_id);
CREATE INDEX interacoes_empresa_idx ON public.interacoes(empresa_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.interacoes TO anon, authenticated;
GRANT ALL ON public.interacoes TO service_role;
ALTER TABLE public.interacoes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open interacoes" ON public.interacoes FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_interacoes_updated BEFORE UPDATE ON public.interacoes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Tarefas
CREATE TABLE public.tarefas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo TEXT NOT NULL,
  tipo TEXT,
  contato_id UUID REFERENCES public.contatos(id) ON DELETE SET NULL,
  empresa_id UUID REFERENCES public.empresas(id) ON DELETE SET NULL,
  data_vencimento DATE,
  prioridade TEXT NOT NULL DEFAULT 'Média',
  status TEXT NOT NULL DEFAULT 'Aberta',
  responsavel_id UUID REFERENCES public.responsaveis(id) ON DELETE SET NULL,
  observacoes TEXT,
  concluida_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tarefas_status_idx ON public.tarefas(status);
CREATE INDEX tarefas_vencimento_idx ON public.tarefas(data_vencimento);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tarefas TO anon, authenticated;
GRANT ALL ON public.tarefas TO service_role;
ALTER TABLE public.tarefas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open tarefas" ON public.tarefas FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_tarefas_updated BEFORE UPDATE ON public.tarefas FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Oportunidades
CREATE TABLE public.oportunidades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  empresa_id UUID REFERENCES public.empresas(id) ON DELETE SET NULL,
  contato_id UUID REFERENCES public.contatos(id) ON DELETE SET NULL,
  etapa TEXT NOT NULL DEFAULT 'Lead identificado',
  valor_estimado NUMERIC(14,2),
  probabilidade INT DEFAULT 0,
  data_abertura DATE NOT NULL DEFAULT CURRENT_DATE,
  data_prevista_fechamento DATE,
  responsavel_id UUID REFERENCES public.responsaveis(id) ON DELETE SET NULL,
  proxima_acao TEXT,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX oportunidades_etapa_idx ON public.oportunidades(etapa);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.oportunidades TO anon, authenticated;
GRANT ALL ON public.oportunidades TO service_role;
ALTER TABLE public.oportunidades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open oportunidades" ON public.oportunidades FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_oportunidades_updated BEFORE UPDATE ON public.oportunidades FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Modelos de mensagem
CREATE TABLE public.modelos_mensagem (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  tipo TEXT,
  canal TEXT,
  idioma TEXT DEFAULT 'Português',
  texto TEXT NOT NULL,
  variaveis TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.modelos_mensagem TO anon, authenticated;
GRANT ALL ON public.modelos_mensagem TO service_role;
ALTER TABLE public.modelos_mensagem ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open modelos" ON public.modelos_mensagem FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_modelos_updated BEFORE UPDATE ON public.modelos_mensagem FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Configuração: listas auxiliares editáveis (segmentos, áreas, fontes, tags, status)
CREATE TABLE public.config_listas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo TEXT NOT NULL, -- segmento, area, fonte, tag, status_empresa, status_contato
  valor TEXT NOT NULL,
  ordem INT DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX config_listas_tipo_valor_uniq ON public.config_listas(tipo, lower(valor));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.config_listas TO anon, authenticated;
GRANT ALL ON public.config_listas TO service_role;
ALTER TABLE public.config_listas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open config" ON public.config_listas FOR ALL USING (true) WITH CHECK (true);

-- ---------------------------------------------------------------------
-- Origem: supabase/migrations/20260707120000_negocios.sql
-- ---------------------------------------------------------------------
-- Negócios / Propostas: controle detalhado de propostas SIMUL8 enviadas,
-- em negociação e fechadas. Entidade separada de "oportunidades" (que continua
-- controlando o avanço comercial inicial, até diagnóstico/apresentação).

CREATE TABLE public.negocios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  empresa_id UUID REFERENCES public.empresas(id) ON DELETE SET NULL,
  responsavel_id UUID REFERENCES public.responsaveis(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Proposta em preparação',
  produto TEXT NOT NULL DEFAULT 'SIMUL8',
  tipo_venda TEXT,
  quantidade_licencas INT,
  tipo_licenca TEXT,
  periodo_contratado TEXT,
  duracao_meses INT,
  valor_licenca NUMERIC(14,2),
  valor_total NUMERIC(14,2),
  moeda TEXT NOT NULL DEFAULT 'BRL',
  inclui_suporte BOOLEAN NOT NULL DEFAULT false,
  inclui_treinamento BOOLEAN NOT NULL DEFAULT false,
  inclui_consultoria BOOLEAN NOT NULL DEFAULT false,
  data_envio_proposta DATE,
  data_prevista_fechamento DATE,
  proximo_followup DATE,
  probabilidade INT DEFAULT 0,
  observacoes TEXT,
  link_proposta TEXT,
  motivo_perda TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX negocios_status_idx ON public.negocios(status);
CREATE INDEX negocios_empresa_idx ON public.negocios(empresa_id);
CREATE INDEX negocios_followup_idx ON public.negocios(proximo_followup);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.negocios TO anon, authenticated;
GRANT ALL ON public.negocios TO service_role;
ALTER TABLE public.negocios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open negocios" ON public.negocios FOR ALL USING (true) WITH CHECK (true);
CREATE TRIGGER trg_negocios_updated BEFORE UPDATE ON public.negocios FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Contatos envolvidos em cada negócio (muitos-para-muitos)
CREATE TABLE public.negocios_contatos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id UUID NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
  contato_id UUID NOT NULL REFERENCES public.contatos(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX negocios_contatos_uniq ON public.negocios_contatos(negocio_id, contato_id);
CREATE INDEX negocios_contatos_negocio_idx ON public.negocios_contatos(negocio_id);
CREATE INDEX negocios_contatos_contato_idx ON public.negocios_contatos(contato_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.negocios_contatos TO anon, authenticated;
GRANT ALL ON public.negocios_contatos TO service_role;
ALTER TABLE public.negocios_contatos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "open negocios_contatos" ON public.negocios_contatos FOR ALL USING (true) WITH CHECK (true);

-- Dado fictício de exemplo (não é dado real de cliente) — seguindo o padrão
-- de contatos "(fictício)" já usado no restante do seed do projeto.
INSERT INTO public.negocios (
  nome, empresa_id, status, produto, tipo_venda, quantidade_licencas,
  periodo_contratado, duracao_meses, valor_total, moeda, probabilidade,
  data_envio_proposta, observacoes
)
SELECT
  'SIMUL8 - Piloto CBMM (fictício)', e.id, 'Em negociação', 'SIMUL8', 'Piloto', 2,
  'Anual', 12, 120000, 'BRL', 40,
  CURRENT_DATE - INTERVAL '10 days',
  'Proposta de piloto para avaliação operacional (dado fictício de exemplo).'
FROM public.empresas e
WHERE e.nome = 'CBMM'
  AND NOT EXISTS (SELECT 1 FROM public.negocios n WHERE n.nome = 'SIMUL8 - Piloto CBMM (fictício)');

INSERT INTO public.negocios_contatos (negocio_id, contato_id)
SELECT n.id, c.id
FROM public.negocios n
JOIN public.contatos c ON c.nome = 'Pedro Costa (fictício)'
WHERE n.nome = 'SIMUL8 - Piloto CBMM (fictício)'
  AND NOT EXISTS (
    SELECT 1 FROM public.negocios_contatos nc WHERE nc.negocio_id = n.id AND nc.contato_id = c.id
  );

-- ---------------------------------------------------------------------
-- Origem: supabase/migrations/20260708140000_canais_conversa.sql
-- ---------------------------------------------------------------------
-- Adiciona o controle de canais de conversa em andamento por contato.
-- Não destrutiva, reversível, não altera RLS nem dados existentes.
-- Contatos já cadastrados passam a ter canais_conversa = '{}' (nenhum canal marcado)
-- até serem editados manualmente ou atualizados via importação CSV.

alter table public.contatos
  add column if not exists canais_conversa text[] not null default '{}';

comment on column public.contatos.canais_conversa is
  'Canais oficiais de conversa em andamento com o contato: LinkedIn, WhatsApp, E-mail. Múltipla seleção, complementar ao status de abordagem.';

-- ---------------------------------------------------------------------
-- Origem: supabase/migrations/20260708190000_indices_adicionais.sql
-- ---------------------------------------------------------------------
-- Índices adicionais para os campos mais usados em filtros/ordenação server-side
-- que ainda não tinham índice dedicado (ver docs/supabase-schema-inferido.md,
-- seções 7 e 8). Todos idempotentes (IF NOT EXISTS) — seguros de reaplicar.

CREATE INDEX IF NOT EXISTS contatos_empresa_id_idx ON public.contatos(empresa_id);
CREATE INDEX IF NOT EXISTS contatos_area_idx ON public.contatos(area);
CREATE INDEX IF NOT EXISTS contatos_senioridade_idx ON public.contatos(senioridade);
CREATE INDEX IF NOT EXISTS contatos_responsavel_id_idx ON public.contatos(responsavel_id);
CREATE INDEX IF NOT EXISTS contatos_nome_idx ON public.contatos(nome);

CREATE INDEX IF NOT EXISTS empresas_nome_idx ON public.empresas(nome);

CREATE INDEX IF NOT EXISTS oportunidades_empresa_id_idx ON public.oportunidades(empresa_id);

-- ---------------------------------------------------------------------
-- Origem: supabase/migrations/20260709120000_indices_performance.sql
-- ---------------------------------------------------------------------
-- Índices adicionais para reduzir lentidão em filtros/joins usados no dia a dia do
-- CRM (Dashboard, Contatos, Tarefas, Oportunidades, Negócios, Empresas). Somente
-- leitura de schema, nenhum dado é alterado. Todos idempotentes (IF NOT EXISTS).
-- Não altera RLS, não altera colunas, não faz drop.

-- contatos: usados no filtro "Todos os canais" (.contains(), operador @>) e na busca
-- por e-mail (campo incluído no OR de busca textual em /contatos).
CREATE INDEX IF NOT EXISTS contatos_canais_conversa_gin_idx ON public.contatos USING gin (canais_conversa);
CREATE INDEX IF NOT EXISTS contatos_email_idx ON public.contatos(email);

-- tarefas: usados nos filtros de /tarefas e nos joins de contato/empresa vinculados.
CREATE INDEX IF NOT EXISTS tarefas_responsavel_id_idx ON public.tarefas(responsavel_id);
CREATE INDEX IF NOT EXISTS tarefas_empresa_id_idx ON public.tarefas(empresa_id);
CREATE INDEX IF NOT EXISTS tarefas_contato_id_idx ON public.tarefas(contato_id);

-- oportunidades: usados no Kanban por responsável e no join de contato principal.
CREATE INDEX IF NOT EXISTS oportunidades_contato_id_idx ON public.oportunidades(contato_id);
CREATE INDEX IF NOT EXISTS oportunidades_responsavel_id_idx ON public.oportunidades(responsavel_id);

-- negocios: usados no filtro por responsável e na ordenação por previsão de fechamento.
CREATE INDEX IF NOT EXISTS negocios_responsavel_id_idx ON public.negocios(responsavel_id);
CREATE INDEX IF NOT EXISTS negocios_data_prevista_fechamento_idx ON public.negocios(data_prevista_fechamento);

-- empresas: usado no filtro por responsável em /empresas.
CREATE INDEX IF NOT EXISTS empresas_responsavel_id_idx ON public.empresas(responsavel_id);

-- ---------------------------------------------------------------------
-- Origem: supabase/migrations/20260709130000_indice_primeira_abordagem.sql
-- ---------------------------------------------------------------------
-- Índice aditivo para contatos.data_primeira_abordagem — único item da lista de
-- índices pedida nesta tarefa que ainda não tinha migration (ver
-- docs/diagnostico-performance-arquitetura-crm.md, achado #10, e
-- docs/correcoes-performance-arquitetura-crm.md). Todo o resto da lista já
-- estava coberto pelas migrations anteriores (schema base,
-- indices_adicionais, indices_performance, negocios).
-- Idempotente (IF NOT EXISTS), não altera dados, não altera RLS, não faz drop.

CREATE INDEX IF NOT EXISTS contatos_data_primeira_abordagem_idx ON public.contatos(data_primeira_abordagem);

