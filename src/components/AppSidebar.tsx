import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  TrendingUp,
  Building2,
  Users,
  MessageSquare,
  CheckSquare,
  Filter,
  Target,
  Briefcase,
  FileText,
  Upload,
  BookOpen,
  UserCog,
  ChevronLeft,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { UserMenu } from "@/components/auth/UserMenu";
import { cn } from "@/lib/utils";

/**
 * Navegação agrupada semanticamente (redesign "Precision Enterprise",
 * 2026-08-23) — antes era uma única lista plana de 11 itens sob "Comercial".
 * Mesmas rotas/ícones de sempre, só reorganizados em grupos que espelham como
 * o usuário pensa o fluxo comercial (visão geral -> cadastro -> atividade do
 * dia a dia -> funil -> ferramentas de apoio). "Orientações" (rota
 * `/configuracoes`, renomeada de "Configurações" em 2026-09-10 — passou a ser
 * central de orientação de uso, não administração) e "Administração" (rota
 * `/administracao`, criada em 2026-09-10 para hospedar o CRUD de
 * Responsáveis/Tags que saiu de Orientações) ficam no rodapé, ao lado do
 * usuário — não são áreas de trabalho do funil comercial.
 */
const NAV_GROUPS: { label: string; items: { title: string; url: string; icon: typeof LayoutDashboard }[] }[] = [
  {
    label: "Visão geral",
    items: [
      { title: "Dashboard", url: "/", icon: LayoutDashboard },
      { title: "Indicadores Comerciais", url: "/indicadores-comerciais", icon: TrendingUp },
    ],
  },
  {
    label: "CRM",
    items: [
      { title: "Empresas", url: "/empresas", icon: Building2 },
      { title: "Contatos", url: "/contatos", icon: Users },
    ],
  },
  {
    label: "Atividades",
    items: [
      { title: "Interações", url: "/interacoes", icon: MessageSquare },
      { title: "Tarefas", url: "/tarefas", icon: CheckSquare },
    ],
  },
  {
    label: "Pipeline",
    items: [
      { title: "Leads", url: "/leads", icon: Filter },
      { title: "Oportunidades", url: "/oportunidades", icon: Target },
      { title: "Negócios", url: "/negocios", icon: Briefcase },
    ],
  },
  {
    label: "Ferramentas",
    items: [
      { title: "Modelos", url: "/modelos", icon: FileText },
      { title: "Importar contatos", url: "/importar", icon: Upload },
    ],
  },
];

/**
 * Seta de recolher/expandir a sidebar (2026-08-22, pedido explícito —
 * substitui o antigo botão "painel" que vivia numa barra de topo removida).
 * Um único ChevronLeft que GIRA 180° (nunca troca de ícone) — o mesmo botão
 * conta a história de "recolher" e "expandir" conforme o estado atual.
 */
function SidebarToggleButton() {
  const { state, toggleSidebar } = useSidebar();
  const collapsed = state === "collapsed";
  return (
    <button
      type="button"
      onClick={toggleSidebar}
      aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
      title={collapsed ? "Expandir menu" : "Recolher menu"}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
    >
      <ChevronLeft
        className={cn("h-4 w-4 transition-transform duration-300 ease-out", collapsed && "rotate-180")}
      />
    </button>
  );
}

export function AppSidebar() {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const isActive = (url: string) => (url === "/" ? pathname === "/" : pathname.startsWith(url));

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center justify-between gap-1.5 px-3 py-3 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-1.5 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:py-2">
          {/* Expandida: lockup horizontal já contém "EC projetos" — nenhum texto
              duplicado ao lado (achado da identidade visual: logo + texto repetiam
              a mesma marca). Some inteiramente quando a sidebar recolhe. */}
          <div className="flex items-center group-data-[collapsible=icon]:hidden">
            <img
              src="/login/logo/login-logo-ec-horizontal-white.png"
              alt="EC Projetos"
              width={115}
              height={32}
              className="h-8 w-auto object-contain"
              onError={(e) => {
                if (import.meta.env.DEV)
                  console.warn("[AppSidebar] falha ao carregar logo horizontal");
                e.currentTarget.style.display = "none";
                const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                if (fallback) fallback.style.display = "inline";
              }}
            />
            <span className="hidden text-sm font-semibold text-sidebar-foreground">
              EC Projetos
            </span>
          </div>

          {/* Recolhida: só o símbolo, centralizado, sem texto ao lado — o alt já
              garante nome acessível para leitor de tela mesmo sem texto visível. */}
          <div className="hidden items-center justify-center group-data-[collapsible=icon]:flex">
            <img
              src="/login/logo/login-logo-symbol-ec-white.png"
              alt="EC Projetos"
              width={26}
              height={21}
              className="h-6 w-auto object-contain"
              onError={(e) => {
                if (import.meta.env.DEV) console.warn("[AppSidebar] falha ao carregar símbolo");
                e.currentTarget.style.display = "none";
                const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                if (fallback) fallback.style.display = "flex";
              }}
            />
            <span className="hidden h-6 w-6 items-center justify-center rounded-md bg-sidebar-primary text-[10px] font-bold text-sidebar-primary-foreground">
              EC
            </span>
          </div>

          <SidebarToggleButton />
        </div>
      </SidebarHeader>
      <SidebarContent>
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                      <Link to={item.url}>
                        <item.icon className="h-4 w-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={isActive("/configuracoes")} tooltip="Orientações">
              <Link to="/configuracoes">
                <BookOpen className="h-4 w-4" />
                <span>Orientações</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              isActive={isActive("/administracao")}
              tooltip="Administração"
            >
              <Link to="/administracao">
                <UserCog className="h-4 w-4" />
                <span>Administração</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <UserMenu />
      </SidebarFooter>
    </Sidebar>
  );
}
