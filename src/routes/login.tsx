import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeRedirectPath } from "@/lib/crm/format";
import "./login.css";

export const Route = createFileRoute("/login")({
  component: LoginPage,
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
  }),
});

/** Some some falha (asset decorativo ou de marca) só é logada em dev — nunca em produção. */
function logFalhaAsset(rotulo: string) {
  if (import.meta.env.DEV) console.warn(`[login] falha ao carregar asset decorativo: ${rotulo}`);
}

/** Grafismo decorativo: se o arquivo falhar, some (mantém o gradiente de fundo, nunca ícone quebrado). */
function ocultarNoErro(rotulo: string) {
  return (e: React.SyntheticEvent<HTMLImageElement>) => {
    logFalhaAsset(rotulo);
    e.currentTarget.style.display = "none";
  };
}

function LoginPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return; // evita duplo envio
    setErro(null);
    setEnviando(true);

    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });

    setEnviando(false);
    if (error) {
      // Mensagem genérica de propósito — nunca revela se o e-mail existe ou não.
      setErro("E-mail ou senha inválidos.");
      return;
    }

    const destino = sanitizeRedirectPath(search.redirect) ?? "/";
    navigate({ to: destino, replace: true });
  }

  return (
    <div className="login-page">
      {/* Montserrat só para esta rota — React 19 hoisteia/dedupe estes <link>
          no <head>; sem `precedence`, nunca bloqueia o render (font-display:swap
          já garante texto visível com a fonte de sistema até a Montserrat chegar). */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap"
      />

      {/* Grafismo decorativo — 100% aria-hidden, pointer-events:none, nunca
          bloqueia o formulário; se falhar, some e o gradiente de fundo continua. */}
      <div className="login-bg-dots" aria-hidden="true" />
      <img
        src="/login/graphism/login-bg-arcs-topleft.svg"
        alt=""
        aria-hidden="true"
        className="login-bg-arcs"
        width={520}
        height={520}
        loading="lazy"
        onError={ocultarNoErro("login-bg-arcs-topleft.svg")}
      />
      <img
        src="/login/graphism/login-bg-network-bottomright.svg"
        alt=""
        aria-hidden="true"
        className="login-bg-network"
        width={560}
        height={520}
        loading="lazy"
        onError={ocultarNoErro("login-bg-network-bottomright.svg")}
      />
      <img
        src="/login/graphism/login-bg-baseline.svg"
        alt=""
        aria-hidden="true"
        className="login-bg-baseline"
        width={1440}
        height={900}
        loading="lazy"
        onError={ocultarNoErro("login-bg-baseline.svg")}
      />

      <div className="login-card">
        <div className="login-brand">
          <div className="login-chip">
            <img
              src="/login/logo/login-logo-symbol-ec-white.png"
              alt="EC Projetos"
              className="login-chip-symbol"
              width={26}
              height={21}
              fetchPriority="high"
              onError={(e) => {
                logFalhaAsset("login-logo-symbol-ec-white.png");
                e.currentTarget.style.display = "none";
                const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                if (fallback) fallback.style.display = "block";
              }}
            />
            <span className="login-chip-fallback">EC</span>
          </div>
          <div className="login-brand-text">
            <span className="login-eyebrow">EC Projetos</span>
            <span className="login-product">CRM SIMUL8</span>
          </div>
        </div>

        <h1 className="login-title">Acessar CRM</h1>
        <p className="login-subtitle">Entre com seu e-mail corporativo para continuar.</p>

        <form onSubmit={onSubmit} className="login-form">
          <div className="login-field">
            <label htmlFor="login-email" className="login-label">
              E-mail
            </label>
            <div className="login-input-wrap">
              <span className="login-input-icon login-icon-mail" aria-hidden="true" />
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={enviando}
                placeholder="nome@ecprojetos.com.br"
                className="login-input"
              />
            </div>
          </div>

          <div className="login-field">
            <label htmlFor="login-senha" className="login-label">
              Senha
            </label>
            <div className="login-input-wrap">
              <span className="login-input-icon login-icon-lock" aria-hidden="true" />
              <input
                id="login-senha"
                type={mostrarSenha ? "text" : "password"}
                autoComplete="current-password"
                required
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                disabled={enviando}
                className="login-input login-input-password"
              />
              <button
                type="button"
                onClick={() => setMostrarSenha((v) => !v)}
                className="login-toggle-senha"
                aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
                tabIndex={-1}
              >
                <span
                  className={mostrarSenha ? "login-icon-eye-off" : "login-icon-eye"}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {erro && (
            <p className="login-error" role="alert">
              {erro}
            </p>
          )}

          <button type="submit" disabled={enviando} className="login-submit">
            {enviando ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <>
                Entrar
                <span className="login-icon-arrow" aria-hidden="true" />
              </>
            )}
          </button>

          <Link to="/esqueci-senha" className="login-forgot">
            Esqueci minha senha
          </Link>
        </form>

        <div className="login-footer-divider">
          <div className="login-footer">
            <img
              src="/login/icons/login-icon-status-dot.svg"
              alt=""
              aria-hidden="true"
              width={12}
              height={12}
              onError={ocultarNoErro("login-icon-status-dot.svg")}
            />
            <span>EC Projetos • Ambiente interno</span>
          </div>
        </div>
      </div>
    </div>
  );
}
