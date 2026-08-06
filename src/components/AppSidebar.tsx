import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard, TrendingUp, Building2, Users, MessageSquare, CheckSquare,
  Target, Briefcase, FileText, Upload, Settings, CopyCheck, UserPlus,
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarHeader,
} from "@/components/ui/sidebar";

const items = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Indicadores Comerciais", url: "/indicadores-comerciais", icon: TrendingUp },
  { title: "Empresas", url: "/empresas", icon: Building2 },
  { title: "Contatos", url: "/contatos", icon: Users },
  { title: "Duplicados", url: "/duplicados", icon: CopyCheck },
  { title: "Atribuição assistida", url: "/atribuicao-assistida", icon: UserPlus },
  { title: "Interações", url: "/interacoes", icon: MessageSquare },
  { title: "Tarefas", url: "/tarefas", icon: CheckSquare },
  { title: "Oportunidades", url: "/oportunidades", icon: Target },
  { title: "Negócios", url: "/negocios", icon: Briefcase },
  { title: "Modelos", url: "/modelos", icon: FileText },
  { title: "Importar contatos", url: "/importar", icon: Upload },
  { title: "Configurações", url: "/configuracoes", icon: Settings },
];

export function AppSidebar() {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const isActive = (url: string) =>
    url === "/" ? pathname === "/" : pathname.startsWith(url);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center px-3 py-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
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
                if (import.meta.env.DEV) console.warn("[AppSidebar] falha ao carregar logo horizontal");
                e.currentTarget.style.display = "none";
                const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                if (fallback) fallback.style.display = "inline";
              }}
            />
            <span className="hidden text-sm font-semibold text-sidebar-foreground">EC Projetos</span>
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
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Comercial</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => (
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
      </SidebarContent>
    </Sidebar>
  );
}
