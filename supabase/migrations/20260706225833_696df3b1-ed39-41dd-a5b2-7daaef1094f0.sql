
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
