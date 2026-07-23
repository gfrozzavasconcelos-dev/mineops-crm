-- Adiciona o controle de canais de conversa em andamento por contato.
-- Não destrutiva, reversível, não altera RLS nem dados existentes.
-- Contatos já cadastrados passam a ter canais_conversa = '{}' (nenhum canal marcado)
-- até serem editados manualmente ou atualizados via importação CSV.

alter table public.contatos
  add column if not exists canais_conversa text[] not null default '{}';

comment on column public.contatos.canais_conversa is
  'Canais oficiais de conversa em andamento com o contato: LinkedIn, WhatsApp, E-mail. Múltipla seleção, complementar ao status de abordagem.';
