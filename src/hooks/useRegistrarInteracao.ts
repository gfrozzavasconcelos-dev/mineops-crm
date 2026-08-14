import { useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { mensagemErroAmigavel } from "@/lib/crm/format";
import {
  prepararRegistroInteracao,
  jaRegistradaHoje,
  proximaAcaoSugerida,
  type EntradaRegistroInteracao,
} from "@/lib/crm/registrarInteracao";

/**
 * Responsável correspondente ao usuário autenticado.
 *
 * Prioridade da regra de negócio: (1) quem executou a ação. O casamento é por
 * e-mail — `responsaveis.email` contra `auth.user.email`. Quando não há
 * correspondência, devolve `null` e a ação é BLOQUEADA na UI: gravar com um
 * responsável genérico é o que produziu 3.063 contatos órfãos na base.
 */
export function useResponsavelAtual() {
  const auth = useAuth();
  const email = auth.user?.email?.toLowerCase().trim() ?? null;

  // Chave PRÓPRIA ("responsaveis", "email-ativo"), nunca ["responsaveis"] sozinha —
  // ~14 telas já usam essa chave com select("id,nome") (mais estreito). Achado da
  // auditoria de 2026-08-13: como o cache do TanStack Query dedupe só pela chave
  // (nunca pelo select), duas queries diferentes sob a MESMA chave literal fazem
  // uma delas "vencer" e a outra ler um shape que não pediu — aqui isso zerava
  // silenciosamente `email`/`ativo` (undefined) sempre que o usuário navegasse
  // para outra tela antes de abrir o raio, fazendo `responsavelAtual` nunca casar
  // mesmo com o responsável corretamente cadastrado.
  const { data: responsaveis = [], isLoading } = useQuery({
    queryKey: ["responsaveis", "email-ativo"],
    queryFn: async () =>
      ((await supabase.from("responsaveis").select("id,nome,email,ativo").order("nome")).data ??
        []) as { id: string; nome: string; email: string | null; ativo: boolean }[],
  });

  const responsavelAtual = useMemo(() => {
    if (!email) return null;
    return (
      responsaveis.find((r) => r.ativo && (r.email ?? "").toLowerCase().trim() === email) ?? null
    );
  }, [responsaveis, email]);

  return { responsavelAtual, responsaveis, carregando: isLoading, emailUsuario: email };
}

export type EntradaAcaoRapida = Omit<EntradaRegistroInteracao, "data" | "responsavelId"> & {
  /** Só quando o usuário informar data retroativa; ausente = agora. */
  data?: string;
  /** Sobrepõe o responsável do usuário logado (seleção manual explícita). */
  responsavelId?: string | null;
};

/**
 * Registra uma interação canônica a partir de uma ação rápida.
 *
 * Protege contra duplicidade em três camadas:
 *   1. `isPending` bloqueia o segundo clique enquanto o primeiro está em voo;
 *   2. um Set de chaves em voo bloqueia cliques em botões diferentes que
 *      produziriam a MESMA interação;
 *   3. consulta as interações do dia antes de gravar — cobre o caso de o
 *      registro já existir de uma sessão anterior ou de outra aba.
 */
export function useRegistrarInteracao() {
  const qc = useQueryClient();
  const { responsavelAtual } = useResponsavelAtual();
  // Fora do state de propósito: precisa ser lido/escrito de forma síncrona
  // dentro do mesmo tick do clique, antes de qualquer re-render.
  const emVoo = useRef<Set<string>>(new Set());

  const mutation = useMutation({
    mutationFn: async (entrada: EntradaAcaoRapida) => {
      const preparado = prepararRegistroInteracao({
        ...entrada,
        data: entrada.data ?? new Date().toISOString(),
        responsavelId: entrada.responsavelId ?? responsavelAtual?.id ?? null,
        dataInformadaPeloUsuario: Boolean(entrada.data),
      });
      if (!preparado.ok) throw new Error(preparado.erro);

      const { payload, chaveIdempotencia } = preparado;
      if (emVoo.current.has(chaveIdempotencia)) {
        throw new Error("Esta ação já está sendo registrada.");
      }
      emVoo.current.add(chaveIdempotencia);
      try {
        // Camada 3: o mesmo fato pode já ter sido gravado em outra aba/sessão.
        const dia = payload.data.slice(0, 10);
        const { data: existentes, error: erroBusca } = await supabase
          .from("interacoes")
          .select("contato_id,tipo,data")
          .eq("contato_id", payload.contato_id)
          .gte("data", `${dia}T00:00:00`)
          .lte("data", `${dia}T23:59:59.999`);
        if (erroBusca) throw erroBusca;
        if (jaRegistradaHoje(existentes ?? [], chaveIdempotencia)) {
          return { duplicada: true as const, payload };
        }

        const { error } = await supabase.from("interacoes").insert(payload as never);
        if (error) throw error;
        return { duplicada: false as const, payload };
      } finally {
        emVoo.current.delete(chaveIdempotencia);
      }
    },
    onSuccess: (r) => {
      if (r.duplicada) {
        toast.info("Esta interação já estava registrada hoje — nada foi duplicado.");
      } else {
        toast.success("Interação registrada.");
      }
      // Invalidação ESCOPADA: só o que depende de interações/contatos. Nunca
      // `invalidateQueries()` sem chave — derrubaria o cache inteiro da SPA.
      qc.invalidateQueries({ queryKey: ["modelo-comercial"] });
      qc.invalidateQueries({ queryKey: ["interacoes"] });
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["atividades"] });
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível registrar a interação.")),
  });

  return {
    registrar: mutation.mutate,
    registrarAsync: mutation.mutateAsync,
    registrando: mutation.isPending,
    responsavelAtual,
    /** Sugestão de próxima ação para o tipo — a UI decide se oferece. */
    proximaAcaoSugerida,
  };
}
