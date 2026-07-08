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
