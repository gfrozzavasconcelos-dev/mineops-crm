import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  encontrarConflitoUmPorEmpresa,
  STATUS_COM_LIMITE_UM_POR_EMPRESA,
  type ContatoConflitoEmpresa,
} from "@/lib/crm/conflitoEmpresa";

/**
 * Gate compartilhado de "um contato por empresa em Em agendamento" (auditoria
 * de 2026-09-03, Seção 5) — os 6 pontos de entrada que hoje podem mudar o
 * status de um contato para "Em agendamento" (contatos/index.tsx,
 * contatos/$id.tsx x2, empresas/$id.tsx, leads.tsx,
 * AtividadesJanelaFixaView.tsx) chamam `solicitarTransicao` no lugar de
 * aplicar a transição direto; a transição real só roda dentro de `prosseguir`
 * — imediatamente quando não há conflito, ou depois de "Continuar mesmo
 * assim" quando há.
 *
 * A checagem é um AVISO, nunca uma trava de integridade (nunca constraint de
 * banco, nunca bloqueia sozinha): uma falha na consulta (rede, RLS) segue sem
 * o aviso — nunca impede a transição normal por causa de uma checagem
 * acessória que não pôde ser feita.
 */
export function useConflitoEmpresaEmAgendamento() {
  const [pendente, setPendente] = useState<{
    conflito: ContatoConflitoEmpresa;
    novoStatus: string;
    prosseguir: () => void;
  } | null>(null);
  const [verificando, setVerificando] = useState(false);

  async function solicitarTransicao(
    params: { contatoId: string; empresaId: string | null | undefined; novoStatus: string },
    prosseguir: () => void,
  ): Promise<void> {
    if (!STATUS_COM_LIMITE_UM_POR_EMPRESA.includes(params.novoStatus) || !params.empresaId) {
      prosseguir();
      return;
    }
    setVerificando(true);
    try {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome,status")
        .eq("empresa_id", params.empresaId)
        .eq("status", params.novoStatus)
        .neq("id", params.contatoId)
        .order("nome")
        .limit(5);
      if (error) throw error;
      const conflito = encontrarConflitoUmPorEmpresa(
        params.novoStatus,
        params.contatoId,
        (data ?? []) as { id: string; nome: string; status: string }[],
      );
      if (conflito) {
        setPendente({ conflito, novoStatus: params.novoStatus, prosseguir });
      } else {
        prosseguir();
      }
    } catch (e) {
      console.error(
        "[conflito-empresa-em-agendamento] falha ao checar conflito (não bloqueante — segue sem o aviso)",
        e,
      );
      prosseguir();
    } finally {
      setVerificando(false);
    }
  }

  function cancelar() {
    // Nunca persiste nada — nenhuma transição, histórico, cadência ou
    // follow-up. Só descarta a ação pendente.
    setPendente(null);
  }

  function confirmar() {
    const acao = pendente;
    setPendente(null);
    acao?.prosseguir();
  }

  return {
    solicitarTransicao,
    verificando,
    conflitoPendente: pendente?.conflito ?? null,
    novoStatusPendente: pendente?.novoStatus ?? "",
    dialogAberto: !!pendente,
    cancelar,
    confirmar,
  };
}
