"use client";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  Building2,
  ChevronRight,
  ClipboardList,
  FileText,
  Globe2,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Route,
  Search,
  Sun,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "@/components/providers/theme-provider";
import styles from "./app-shell.module.css";

type AppShellProps = {
  children: ReactNode;
  incidentName?: string | null;
  incidentId?: string | null;
};

type NavigationItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
};

type NavigationGroup = {
  label: string;
  items: NavigationItem[];
};

function pageLabel(pathname: string) {
  if (pathname === "/") return "Incident registry";
  if (pathname === "/incidents/new") return "Register incident";
  if (pathname.startsWith("/incidents/")) return "Incident overview";
  if (pathname === "/evacuation") return "Evacuation";
  if (pathname === "/shelters") return "Shelters & facilities";
  if (pathname === "/routes") return "Route planner";
  if (pathname.startsWith("/shelters/global")) return "Global shelters";
  if (pathname.startsWith("/shelters/updates")) return "Facility update review";
  if (pathname === "/roads") return "Road network";
  if (pathname === "/reports") return "Field reports";
  if (pathname === "/activity") return "Activity";
  return "Operations workspace";
}

function isActiveRoute(pathname: string, href: string) {
  const route = href.split("?")[0];
  if (route === "/") return pathname === "/";
  if (route === "/shelters") return pathname === "/shelters";
  return pathname === route || pathname.startsWith(`${route}/`);
}

function NavigationLink({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavigationItem;
  active: boolean;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      className={`${styles.navLink} ${active ? styles.navLinkActive : ""}`}
      aria-current={active ? "page" : undefined}
      aria-label={item.label}
      title={collapsed ? `${item.label} — ${item.description}` : undefined}
      onClick={onNavigate}
    >
      <span className={styles.navIconWrap}>
        <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span className={styles.navCopy}>
        <span className={styles.navLabel}>{item.label}</span>
        {!collapsed && <span className={styles.navDescription}>{item.description}</span>}
      </span>
      {active && <span className={styles.activeMarker} aria-hidden="true" />}
    </Link>
  );
}

function AppShellContent({
  children,
  incidentName = null,
  incidentId = null,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, ready, toggleTheme } = useTheme();

  const [collapsed, setCollapsed] = useState(false);
  const [collapseReady, setCollapseReady] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [commandIndex, setCommandIndex] = useState(0);

  const commandInputRef = useRef<HTMLInputElement>(null);
  const commandTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileCloseButtonRef = useRef<HTMLButtonElement>(null);
  const previousCommandOpen = useRef(false);
  const previousMobileOpen = useRef(false);

  const incidentParam = incidentId
    ? `?incidentId=${encodeURIComponent(incidentId)}`
    : "";
  const incidentPath = incidentId
    ? `/incidents/${encodeURIComponent(incidentId)}`
    : null;

  const groups = useMemo<NavigationGroup[]>(() => {
    const globalItems: NavigationItem[] = [
      {
        label: "Incident registry",
        href: "/",
        icon: ClipboardList,
        description: "Browse, select and monitor incidents",
      },
      {
        label: "Shelters & facilities",
        href: incidentId ? `/shelters${incidentParam}` : "/shelters",
        icon: Building2,
        description: "Find shelters, hospitals, clinics and health posts",
      },
      {
        label: "Route planner",
        href: "/routes",
        icon: Route,
        description: "Plan road routes to any shelter or facility",
      },
      {
        label: "Global shelters map",
        href: "/shelters/global",
        icon: Globe2,
        description: "Explore mapped shelter and healthcare candidates worldwide",
      },
      {
        label: "Field reports",
        href: incidentId ? `/reports${incidentParam}` : "/reports",
        icon: FileText,
        description: "Review incoming reports from the field",
      },
      {
        label: "Register incident",
        href: "/incidents/new",
        icon: Plus,
        description: "Create a new incident record",
      },
    ];

    const nextGroups: NavigationGroup[] = [
      { label: "GENERAL", items: globalItems },
    ];

    // Incident-specific tools are revealed only when the current route
    // supplies a validated incident context. They are never shown as locks.
    if (incidentId && incidentPath) {
      nextGroups.push({
        label: "INCIDENT OPERATIONS",
        items: [
          {
            label: "Overview",
            href: incidentPath,
            icon: LayoutDashboard,
            description: "Incident command overview",
          },
          {
            label: "Evacuation",
            href: `/evacuation${incidentParam}`,
            icon: Users,
            description: "Manage requests, assignments and people",
          },
          {
            label: "Road network",
            href: `/roads${incidentParam}`,
            icon: Route,
            description: "Review road conditions and closures",
          },
          {
            label: "Activity log",
            href: `/activity${incidentParam}`,
            icon: Activity,
            description: "Review the incident audit trail",
          },
        ],
      });
    }

    return nextGroups;
  }, [incidentId, incidentParam, incidentPath]);

  const commandItems = useMemo<NavigationItem[]>(
    () => groups.flatMap((group) => group.items),
    [groups],
  );

  const filteredCommands = useMemo(() => {
    const query = commandQuery.trim().toLowerCase();
    if (!query) return commandItems;

    return commandItems.filter((item) =>
      `${item.label} ${item.description}`.toLowerCase().includes(query),
    );
  }, [commandItems, commandQuery]);

  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const closeCommand = useCallback(() => setCommandOpen(false), []);

  const openCommand = useCallback(() => {
    setCommandQuery("");
    setCommandIndex(0);
    setCommandOpen(true);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 900px)");
    const updateViewport = () => {
      const mobile = mediaQuery.matches;
      setIsMobileViewport(mobile);
      if (!mobile) setMobileOpen(false);
    };

    updateViewport();
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    try {
      setCollapsed(
        window.localStorage.getItem("kernel0-sidebar-collapsed") === "true",
      );
    } catch {
      setCollapsed(false);
    } finally {
      setCollapseReady(true);
    }
  }, []);

  useEffect(() => {
    if (!collapseReady) return;
    try {
      window.localStorage.setItem(
        "kernel0-sidebar-collapsed",
        String(collapsed),
      );
    } catch {
      // The sidebar still works for this session when storage is unavailable.
    }
  }, [collapsed, collapseReady]);

  useEffect(() => {
    setMobileOpen(false);
    setCommandOpen(false);
    setCommandQuery("");
    setCommandIndex(0);
  }, [pathname]);

  useEffect(() => {
    if (mobileOpen) {
      mobileCloseButtonRef.current?.focus();
      previousMobileOpen.current = true;
    } else if (previousMobileOpen.current) {
      mobileMenuButtonRef.current?.focus();
      previousMobileOpen.current = false;
    }
  }, [mobileOpen]);

  useEffect(() => {
    if (commandOpen) {
      commandInputRef.current?.focus();
      previousCommandOpen.current = true;
    } else if (previousCommandOpen.current) {
      commandTriggerRef.current?.focus();
      previousCommandOpen.current = false;
    }
  }, [commandOpen]);

  useEffect(() => {
    if (!mobileOpen && !commandOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen, commandOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(
        target?.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? ""),
      );

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
        return;
      }

      if (event.key === "Escape") {
        setCommandOpen(false);
        setMobileOpen(false);
        return;
      }

      if (mobileOpen && event.key === "Tab") {
        const drawer = document.getElementById("kernel-primary-sidebar");
        const focusable = drawer?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusable?.length) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
        return;
      }

      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        openCommand();
        return;
      }

      if (!commandOpen) return;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setCommandIndex((index) =>
          Math.min(index + 1, Math.max(filteredCommands.length - 1, 0)),
        );
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setCommandIndex((index) => Math.max(index - 1, 0));
      } else if (event.key === "Enter" && filteredCommands[commandIndex]) {
        event.preventDefault();
        router.push(filteredCommands[commandIndex].href);
        setCommandOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandOpen, commandIndex, filteredCommands, mobileOpen, openCommand, router]);

  useEffect(() => setCommandIndex(0), [commandQuery]);

  const shellClassName = [
    styles.app,
    collapsed ? styles.collapsed : "",
    mobileOpen ? styles.mobileOpen : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={shellClassName}>
      <a href="#main-content" className={styles.skipLink}>
        Skip to main content
      </a>

      {mobileOpen && (
        <button
          type="button"
          className={styles.backdrop}
          aria-label="Close navigation"
          onClick={closeMobile}
        />
      )}

      <aside
        id="kernel-primary-sidebar"
        className={styles.sidebar}
        aria-label="Primary navigation"
        aria-hidden={isMobileViewport && !mobileOpen}
        inert={isMobileViewport && !mobileOpen}
      >
        <div className={styles.sidebarHeader}>
          <Link href="/" className={styles.brand} aria-label="Kernel0 home">
            <span className={styles.brandMark} aria-hidden="true">
              K<span>0</span>
            </span>
            <span className={styles.brandCopy}>
              <strong>KERNEL<span>0</span></strong>
            </span>
          </Link>

          <button
            type="button"
            ref={mobileCloseButtonRef}
            className={styles.mobileClose}
            onClick={closeMobile}
            aria-label="Close navigation"
          >
            <X size={19} />
          </button>
        </div>

        <div className={styles.sidebarContext}>
          {incidentId ? (
            <>
              <span className={styles.contextEyebrow}>CURRENT INCIDENT</span>
              <strong className={styles.contextTitle} title={incidentName ?? undefined}>
                {incidentName || "Incident workspace"}
              </strong>
              <Link
                href={incidentPath ?? "/"}
                className={styles.contextLink}
                onClick={closeMobile}
              >
                Open incident overview <ArrowUpRight size={14} />
              </Link>
            </>
          ) : (
            <>
              <strong className={styles.contextTitle}>Start with an incident</strong>
              <p className={styles.contextText}>
                Choose an incident to open evacuation, road and activity tools.
                Shelter discovery and field reports are also available.
              </p>
              <Link href="/" className={styles.contextLink} onClick={closeMobile}>
                Browse incident registry <ArrowUpRight size={14} />
              </Link>
            </>
          )}
        </div>

        <nav className={styles.navigation} aria-label="Workspace navigation">
          {groups.map((group) => (
            <section className={styles.navGroup} key={group.label}>
              <h2 className={styles.groupHeading}>{group.label}</h2>
              <div className={styles.navList}>
                {group.items.map((item) => (
                  <NavigationLink
                    key={item.label}
                    item={item}
                    active={isActiveRoute(pathname, item.href)}
                    collapsed={collapsed}
                    onNavigate={closeMobile}
                  />
                ))}
              </div>
            </section>
          ))}
        </nav>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <button
              type="button"
              ref={mobileMenuButtonRef}
              className={styles.mobileMenu}
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              aria-controls="kernel-primary-sidebar"
              aria-expanded={mobileOpen}
            >
              <Menu size={19} />
            </button>

            <button
              type="button"
              className={styles.desktopToggle}
              onClick={() => setCollapsed((value) => !value)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-controls="kernel-primary-sidebar"
              aria-expanded={!collapsed}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
            </button>

            <div className={styles.breadcrumb}>
              <span>Kernel0</span>
              <ChevronRight size={14} aria-hidden="true" />
              <strong>{pageLabel(pathname)}</strong>
            </div>
          </div>

          <div className={styles.topbarRight}>
            {incidentName && (
              <div className={styles.incidentChip} title={incidentName}>
                <span className={styles.incidentDot} />
                <span>{incidentName}</span>
              </div>
            )}

            <button
              ref={commandTriggerRef}
              type="button"
              className={styles.searchTrigger}
              onClick={openCommand}
              aria-label="Search pages and navigation"
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Search size={16} />
              <span>Find a page</span>
              <kbd>⌘ K</kbd>
            </button>

            <button
              type="button"
              className={styles.themeToggle}
              onClick={toggleTheme}
              disabled={!ready}
              aria-pressed={theme === "dark"}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <Link href="/incidents/new" className={styles.newIncident} onClick={closeMobile}>
              <Plus size={16} />
              <span>New incident</span>
            </Link>
          </div>
        </header>

        <main id="main-content" className={styles.main} tabIndex={-1}>
          <div className={styles.content}>{children}</div>
        </main>
      </div>

      {commandOpen && (
        <div
          className={styles.commandOverlay}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeCommand();
          }}
        >
          <section
            className={styles.commandPanel}
            role="dialog"
            aria-modal="true"
            aria-label="Navigate Kernel0"
          >
            <div className={styles.commandInputRow}>
              <Search size={18} aria-hidden="true" />
              <input
                ref={commandInputRef}
                value={commandQuery}
                onChange={(event) => setCommandQuery(event.target.value)}
                placeholder="Search incidents, pages and operations..."
                aria-label="Search pages and operations"
              />
              <kbd>ESC</kbd>
              <button type="button" onClick={closeCommand} aria-label="Close search">
                <X size={18} />
              </button>
            </div>

            <div className={styles.commandResults} role="listbox" aria-label="Navigation results">
              <p className={styles.commandHeading}>NAVIGATION</p>
              {filteredCommands.length ? (
                filteredCommands.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`${styles.commandResult} ${commandIndex === index ? styles.commandResultActive : ""}`}
                      role="option"
                      aria-selected={commandIndex === index}
                      onMouseEnter={() => setCommandIndex(index)}
                      onClick={closeCommand}
                    >
                      <span className={styles.commandIcon}><Icon size={17} /></span>
                      <span className={styles.commandCopy}>
                        <strong>{item.label}</strong>
                        <small>{item.description}</small>
                      </span>
                      <ArrowUpRight size={15} />
                    </Link>
                  );
                })
              ) : (
                <div className={styles.commandEmpty}>No matching destinations.</div>
              )}
            </div>

            <div className={styles.commandHints}>
              <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
              <span><kbd>↵</kbd> Open</span>
              <span><kbd>ESC</kbd> Close</span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default function AppShell(props: AppShellProps) {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen bg-(--bg)"
          role="status"
          aria-label="Loading workspace"
        />
      }
    >
      <AppShellContent {...props} />
    </Suspense>
  );
}
