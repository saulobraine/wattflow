import React, { ReactNode, useState, useEffect } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { Zap, Sliders, Settings, Activity, LogOut, User, BarChart3, Monitor, Cpu } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { TransitionLink } from "./TransitionLink";
import { Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip";
import { ConnectionStatusIndicator } from "./ConnectionStatusIndicator";
import { PwaInstallPrompt } from "./PwaInstallPrompt";

// Bottom nav mobile com 5 abas fixas, safe-area e alvos de toque >= 44x44px
const BottomNav = ({
  navItems,
  pathname,
}: {
  navItems: { href: string; label: string; icon: React.ElementType }[];
  pathname: string;
}) => (
  <nav
    role="navigation"
    aria-label="Navegação Mobile Inferior"
    className="mobile-navigation md:hidden print:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#070A0D]/95 backdrop-blur-lg border-t border-[#222F3E] shadow-2xl pb-[env(safe-area-inset-bottom,0px)]"
  >
    <div className="flex items-stretch justify-around h-[var(--app-nav-height)] mx-auto px-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href;
        return (
          <TransitionLink
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            aria-label={item.label}
            className={`relative flex flex-1 flex-col items-center justify-center min-w-[44px] min-h-[44px] py-1 gap-0.5 text-[11px] font-medium transition-all duration-200 active:scale-95 ${
              isActive
                ? "text-[#10B981] font-semibold"
                : "text-slate-400 hover:text-[#DDE3EA]"
            }`}
          >
            {isActive && (
              <span
                className="absolute top-0 inset-x-2 h-0.5 bg-[#10B981] rounded-full shadow-sm shadow-[#10B981]/50"
                aria-hidden="true"
              />
            )}
            <div
              className={`p-1 rounded-[4px] transition-all duration-200 ${
                isActive
                  ? "bg-[#10B981]/15 text-[#10B981]"
                  : "text-slate-400"
              }`}
            >
              <Icon
                className={`w-5 h-5 transition-transform duration-200 ${
                  isActive ? "scale-110" : ""
                }`}
                aria-hidden="true"
              />
            </div>
            <span className="leading-tight text-center">
              {item.label}
            </span>
          </TransitionLink>
        );
      })}
    </div>
  </nav>
);

interface LayoutProps {
  children: ReactNode;
  title?: string;
}

export function Layout({ children, title }: LayoutProps) {
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 25);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const navItems = [
    { href: "/", label: "Painel", icon: Activity },
    { href: "/statistics", label: "Estatísticas", icon: BarChart3 },
    { href: "/automations", label: "Automações", icon: Sliders },
    { href: "/devices", label: "Dispositivos", icon: Cpu },
    { href: "/settings", label: "Configurações", icon: Settings },
  ];

  const bottomNavItems = [
    { href: "/", label: "Painel", icon: Activity },
    { href: "/statistics", label: "Estatísticas", icon: BarChart3 },
    { href: "/automations", label: "Automações", icon: Sliders },
    { href: "/devices", label: "Dispositivos", icon: Cpu },
    { href: "/settings", label: "Configurações", icon: Settings },
  ];

  const browserTitle = title
    ? `${title} | WattFlow`
    : "WattFlow - Orquestrador de Energia Inteligente";

  if (isLoading) {
    return (
      <>
        <Head>
          <title>{browserTitle}</title>
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
          <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png" />
          <link rel="alternate icon" href="/favicon.ico" />
        </Head>
        <div
          role="status"
          aria-live="polite"
          className="min-h-screen bg-background flex items-center justify-center text-on-surface-variant"
        >
          <div className="flex items-center gap-3 px-4 py-3 rounded-[8px] bg-[#11171C] border border-[#222F3E] backdrop-blur animate-fade-in shadow-xl">
            <Zap className="w-5 h-5 text-[#10B981] animate-pulse" aria-hidden="true" />
            <span className="text-sm font-mono font-medium tracking-wide text-[#DDE3EA]">Carregando WattFlow...</span>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Head>
        <title>{browserTitle}</title>
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png" />
        <link rel="alternate icon" href="/favicon.ico" />
      </Head>
      <div className="min-h-screen flex flex-col bg-background text-on-surface app-shell">
        <header
          role="banner"
          className={`site-header print:hidden border-b border-[#222F3E] backdrop-blur-md sticky top-0 z-40 transition-all duration-300 ease-in-out ${
            isScrolled
              ? "bg-[#070A0D]/95 shadow-lg shadow-black/50"
              : "bg-[#070A0D]/90"
          }`}
        >
          <div
            className={`app-gutter app-header-row max-w-[1600px] mx-auto flex items-center justify-between gap-2 transition-all duration-300 ease-in-out ${
              isScrolled ? "h-12" : "h-12 md:h-16"
            }`}
          >
            <TransitionLink
              href="/"
              aria-label="WattFlow Início"
              className="flex items-center gap-2.5 group transition-transform active:scale-95 duration-150 flex-1"
            >
              <div
                className={`rounded-[4px] bg-[#10B981]/10 border border-[#10B981]/30 text-[#10B981] group-hover:scale-105 group-hover:bg-[#10B981]/20 group-hover:border-[#10B981]/50 transition-all duration-300 ${
                  isScrolled ? "p-1.5" : "p-2"
                }`}
              >
                <Zap
                  className={`transition-all duration-300 group-hover:rotate-6 ${
                    isScrolled ? "w-4 h-4" : "w-5 h-5"
                  }`}
                  aria-hidden="true"
                />
              </div>
              <span className="font-bold text-lg tracking-tight text-[#DDE3EA]">
                WattFlow
              </span>
            </TransitionLink>

            {/* Nav como 3º item direto do header (mock: logo | nav | ações) para o `justify-between` centralizar a nav */}
            <nav
              role="navigation"
              aria-label="Navegação Principal"
              className="desktop-navigation hidden md:flex items-center gap-1 p-1 rounded-[8px] bg-[#11171C] border border-[#222F3E]"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = router.pathname === item.href;
                return (
                  <Tooltip key={item.href} enabled={true}>
                    <TooltipTrigger asChild>
                      <TransitionLink
                        href={item.href}
                        aria-current={isActive ? "page" : undefined}
                        aria-label={item.label}
                        className={`flex items-center rounded-[4px] font-medium transition-all duration-200 active:scale-95 ${
                          isScrolled
                            ? "px-2.5 py-1 text-xs gap-1.5"
                            : "px-3 py-1.5 text-xs gap-1.5"
                        } ${
                          isActive
                            ? "bg-[#10B981] text-[#052E1E] font-semibold shadow-sm"
                            : "text-slate-400 hover:text-[#DDE3EA] hover:bg-[#182026]"
                        }`}
                      >
                        <Icon
                          className={`transition-all duration-200 ${
                            isScrolled ? "w-3.5 h-3.5" : "w-3.5 h-3.5"
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`hidden lg:inline overflow-hidden whitespace-nowrap transition-all duration-300 ease-in-out ${
                            isScrolled ? "max-w-0 opacity-0 -ml-0.5" : "max-w-[160px] opacity-100 ml-0"
                          }`}
                        >
                          {item.label}
                        </span>
                      </TransitionLink>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className={isScrolled ? "" : "lg:hidden"}>
                      {item.label}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </nav>

            <div className="flex items-center justify-end gap-2 sm:gap-3 flex-1">
              {/* Indicador de Status SSE / Conexão em Tempo Real (mock: dot + rótulo "Ao Vivo") */}
              <ConnectionStatusIndicator className="app-connection-status" />

              {/* Botão de Acesso Direto ao Modo Kiosk (apenas ícone) */}
              <Tooltip enabled={true}>
                <TooltipTrigger asChild>
                  <TransitionLink
                    href="/kiosk"
                    aria-label="Abrir Modo Kiosk (Painel de Parede)"
                    className={`flex items-center justify-center rounded-[4px] font-medium transition-all duration-200 active:scale-95 text-slate-400 hover:text-[#10B981] bg-[#11171C] hover:bg-[#182026] border border-[#222F3E] hover:border-[#10B981]/40 ${
                      isScrolled ? "h-7 w-7" : "h-8 w-8"
                    }`}
                  >
                    <Monitor
                      className={isScrolled ? "w-3.5 h-3.5" : "w-4 h-4"}
                      aria-hidden="true"
                    />
                  </TransitionLink>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Modo Kiosk
                  <br />
                  (Painel de Parede)
                </TooltipContent>
              </Tooltip>

              {user && (
                <div className="flex items-center gap-2 sm:border-l sm:border-[#222F3E] sm:pl-3">
                  <Tooltip enabled={true}>
                    <TooltipTrigger asChild>
                      <TransitionLink
                        href="/profile"
                        aria-label={`Meu Perfil (${user.fullName || user.email})`}
                        className={`flex items-center gap-2 text-xs rounded-[4px] border transition-all duration-200 ${
                          router.pathname === "/profile"
                            ? "bg-[#10B981]/10 text-[#10B981] border-[#10B981]/40"
                            : "text-[#DDE3EA] bg-[#11171C] border-[#222F3E] hover:bg-[#182026] hover:border-[#2E3E52]"
                        } ${isScrolled ? "px-2 py-1" : "px-2 py-1"}`}
                      >
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                            router.pathname === "/profile"
                              ? "bg-[#10B981] text-[#052E1E]"
                              : "bg-[#10B981] text-[#052E1E]"
                          }`}
                        >
                          <User className="w-3.5 h-3.5" aria-hidden="true" />
                        </div>
                        <span
                          className={`hidden xl:inline truncate font-medium transition-all duration-300 ${
                            isScrolled ? "max-w-[80px] text-[11px]" : "max-w-[140px]"
                          }`}
                        >
                          {user.fullName || user.email}
                        </span>
                      </TransitionLink>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="xl:hidden">
                      {user.fullName || user.email}
                    </TooltipContent>
                  </Tooltip>

                  <Tooltip enabled={true}>
                    <TooltipTrigger asChild>
                      <button
                        onClick={logout}
                        aria-label="Sair da Conta"
                        className={`flex items-center justify-center rounded-[4px] text-slate-400 hover:text-rose-400 bg-[#11171C] hover:bg-[#182026] border border-[#222F3E] hover:border-rose-500/30 active:scale-95 transition-all duration-200 cursor-pointer ${
                          isScrolled ? "h-7 w-7" : "h-8 w-8"
                        }`}
                      >
                        <LogOut className={isScrolled ? "w-3.5 h-3.5" : "w-4 h-4"} aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Sair da Conta</TooltipContent>
                  </Tooltip>
                </div>
              )}
            </div>
          </div>
        </header>

        <main
          role="main"
          className="app-gutter max-w-[1600px] w-full min-w-0 mx-auto py-4 sm:py-6 md:pb-8 page-content flex-1 animate-fade-in"
        >
          {title && (
            <div className="mb-4 md:mb-6 animate-slide-down">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#DDE3EA]">{title}</h1>
            </div>
          )}
          {children}
        </main>

        <footer
          role="contentinfo"
          className="print:hidden mt-6 border-t border-[#222F3E] bg-[#070A0D]/60 py-4 text-xs text-slate-500 app-footer"
        >
          <div className="app-gutter max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
              SISTEMA ATS INTEGRADO • ECOFLOW POWER OCEAN
            </span>
            <p>
              <strong className="font-semibold text-slate-300">wattflow</strong> - desenvolvido com ♥ por Braine
              <span className="text-slate-500"> • v2.4 Pro</span>
            </p>
          </div>
        </footer>

        <div className="print:hidden">
          <PwaInstallPrompt />
        </div>
        <BottomNav navItems={bottomNavItems} pathname={router.pathname} />
      </div>
    </>
  );
}
