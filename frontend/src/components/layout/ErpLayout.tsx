import React, { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Calendar,
  Car,
  Check,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Headphones,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  MoreHorizontal,
  Search,
  Settings,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { notificationsApi, searchApi } from "../../api/services";
import type { GlobalSearchResult, NotificationItem, UserRole } from "../../types/api";
import { formatDateIST, formatDateTimeIST, humanizeEnum, todayLocalISO } from "../../utils/format";
import { Drawer, Modal } from "../ui/Modal";
import { StatusBadge } from "../ui/StatusBadge";
import { btnSecondary } from "../ui/FormControls";

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  section: "operations" | "finance";
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    to: "/",
    label: "Overview",
    section: "operations",
    icon: <Home className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "instructor", "student", "parent"],
  },
  {
    to: "/enquiries",
    label: "Enquiries",
    section: "operations",
    icon: <Headphones className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist"],
  },
  {
    to: "/students",
    label: "Students",
    section: "operations",
    icon: <Users className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "instructor"],
  },
  {
    to: "/courses",
    label: "Courses",
    section: "operations",
    icon: <GraduationCap className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "student", "parent"],
  },
  {
    to: "/scheduling",
    label: "Scheduling",
    section: "operations",
    icon: <Calendar className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "instructor", "student", "parent"],
  },
  {
    to: "/instructors",
    label: "Instructors",
    section: "operations",
    icon: <UserCheck className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist"],
  },
  {
    to: "/fleet",
    label: "Vehicles",
    section: "operations",
    icon: <Car className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "instructor"],
  },
  {
    to: "/progress",
    label: "Progress",
    section: "finance",
    icon: <BookOpen className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "instructor", "student", "parent"],
  },
  {
    to: "/assessments",
    label: "Practice Tests",
    section: "finance",
    icon: <ClipboardCheck className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "instructor", "student"],
  },
  {
    to: "/finance",
    label: "Payments & GST",
    section: "finance",
    icon: <Wallet className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "instructor", "student", "parent"],
  },
  {
    to: "/licensing",
    label: "Licensing & RTO",
    section: "finance",
    icon: <Award className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "student", "parent"],
  },
  {
    to: "/documents",
    label: "Documents",
    section: "finance",
    icon: <FileText className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "student", "parent"],
  },
];

export function ErpLayout() {
  const { user, logout } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeSearchIdx, setActiveSearchIdx] = useState(0);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [mobileAccountOpen, setMobileAccountOpen] = useState(false);

  useEffect(() => {
    setMobileMoreOpen(false);
    setMobileAccountOpen(false);
    setMobileMenuOpen(false);
  }, [pathname]);

  const mobilePrimaryConfig = useMemo(() => {
    const role = user?.role;
    const specs: { to: string; shortLabel: string }[] =
      role === "instructor"
        ? [
            { to: "/", shortLabel: "Home" },
            { to: "/scheduling", shortLabel: "Schedule" },
            { to: "/students", shortLabel: "Students" },
            { to: "/progress", shortLabel: "Progress" },
          ]
        : role === "student"
        ? [
            { to: "/", shortLabel: "Home" },
            { to: "/scheduling", shortLabel: "Schedule" },
            { to: "/progress", shortLabel: "Progress" },
            { to: "/assessments", shortLabel: "Practice" },
          ]
        : role === "parent"
        ? [
            { to: "/", shortLabel: "Home" },
            { to: "/scheduling", shortLabel: "Schedule" },
            { to: "/progress", shortLabel: "Progress" },
            { to: "/finance", shortLabel: "Payments" },
          ]
        : [
            { to: "/", shortLabel: "Home" },
            { to: "/enquiries", shortLabel: "Leads" },
            { to: "/scheduling", shortLabel: "Schedule" },
            { to: "/students", shortLabel: "Students" },
          ];

    return specs
      .map((s) => {
        const match = NAV_ITEMS.find((n) => n.to === s.to);
        return match ? { ...match, shortLabel: s.shortLabel } : null;
      })
      .filter((x): x is NavItem & { shortLabel: string } => Boolean(x));
  }, [user?.role]);

  const opsItems = useMemo(
    () =>
      user
        ? NAV_ITEMS.filter(
            (n) => n.section === "operations" && n.roles.includes(user.role)
          )
        : [],
    [user]
  );

  const financeItems = useMemo(
    () =>
      user
        ? NAV_ITEMS.filter(
            (n) => n.section === "finance" && n.roles.includes(user.role)
          )
        : [],
    [user]
  );

  const mobileMoreModules = useMemo(() => {
    const primarySet = new Set(mobilePrimaryConfig.map((m) => m.to));
    const allowed = [...opsItems, ...financeItems].filter(
      (n) => !primarySet.has(n.to)
    );
    return [
      ...allowed,
      {
        to: "/notifications",
        label: "Alerts",
        section: "finance" as const,
        icon: <Bell className="w-4 h-4 stroke-[1.75]" />,
        roles: ["admin", "receptionist", "instructor", "student", "parent"] as UserRole[],
      },
      {
        to: "/settings",
        label: "Settings",
        section: "finance" as const,
        icon: <Settings className="w-4 h-4 stroke-[1.75]" />,
        roles: ["admin", "receptionist", "instructor", "student", "parent"] as UserRole[],
      },
    ];
  }, [mobilePrimaryConfig, opsItems, financeItems]);

  const mobilePageTitle = useMemo(() => {
    if (pathname === "/") return "FirstGear";
    if (pathname.startsWith("/students/")) return "Learner Profile";
    if (pathname === "/notifications") return "Notifications";
    if (pathname === "/settings") return "Settings";
    const found = NAV_ITEMS.find((n) => n.to === pathname);
    return found?.label || "FirstGear";
  }, [pathname]);

  const isMoreRouteActive = useMemo(() => {
    const primaryPaths = new Set(mobilePrimaryConfig.map((m) => m.to));
    if (pathname === "/") return false;
    if (pathname.startsWith("/students/") && primaryPaths.has("/students")) {
      return false;
    }
    return !primaryPaths.has(pathname);
  }, [mobilePrimaryConfig, pathname]);

  const initials = useMemo(() => {
    const source = user?.full_name || user?.email || "FG";
    const parts = source.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }, [user]);

  const quickNavEntries = useMemo(() => {
    const base = [...opsItems, ...financeItems].map((n) => ({
      id: n.to,
      title: n.label,
      subtitle: n.section === "operations" ? "Operations module" : "Records & Finance",
      path: n.to,
      icon: n.icon,
    }));
    base.push({
      id: "/settings",
      title: "Settings",
      subtitle: user?.role === "admin" ? "Account, users & audit logs" : "Profile & password",
      path: "/settings",
      icon: <Settings className="w-4 h-4 stroke-[1.75]" />,
    });
    const q = searchTerm.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );
  }, [opsItems, financeItems, user, searchTerm]);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.acknowledged_at).length,
    [notifications]
  );

  const resolveNotificationRoute = (n: NotificationItem): string => {
    const et = (n.event_type || "").toLowerCase();
    const ent = (n.subject || "").toLowerCase();
    if (et.includes("lesson") || ent.includes("booking")) return "/scheduling";
    if (et.includes("payment") || et.includes("invoice") || ent.includes("invoice"))
      return "/finance";
    if (et.includes("licence") || et.includes("test") || ent.includes("licence"))
      return "/licensing";
    if (et.includes("vehicle") || et.includes("insurance") || et.includes("service"))
      return "/fleet";
    if (et.includes("enquir") || ent.includes("lead")) return "/enquiries";
    return "/notifications";
  };

  const loadNotifications = async () => {
    try {
      const res = await notificationsApi.list({ page: 1, page_size: 20 });
      setNotifications(res.items);
    } catch {
      // Quietly handle initial bell poll failure
    }
  };

  useEffect(() => {
    void loadNotifications();
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [userMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isInput = tag === "input" || tag === "textarea" || tag === "select";
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "/" && !isInput && !searchOpen) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    setActiveSearchIdx(0);
    setTimeout(() => searchInputRef.current?.focus(), 30);
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await searchApi.search(trimmed);
        setSearchResults(res.results);
        setActiveSearchIdx(0);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchTerm, searchOpen]);

  const handleAck = async (id: number) => {
    try {
      const updated = await notificationsApi.acknowledge(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? updated : n))
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to acknowledge", "error");
    }
  };

  const renderSidebarNav = (isCompact: boolean) => (
    <div className="flex flex-col h-full justify-between">
      <div>
        {/* Clean Brand Wordmark without icon box */}
        <div className="h-16 px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="fg-press flex items-center text-left cursor-pointer min-w-0"
          >
            <span className="text-[20px] font-semibold tracking-[-0.025em] text-[#171717] truncate">
              {isCompact ? "FG" : "FirstGear"}
              <span className="text-[#D94E34]">.</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="fg-press hidden lg:inline-flex p-1.5 rounded-[5px] text-[#8A8884] hover:text-[#D94E34] hover:bg-[#EAE7E1] cursor-pointer"
            title={isCompact ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCompact ? (
              <ChevronsRight className="w-4 h-4" />
            ) : (
              <ChevronsLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <div className="px-3 pt-2 space-y-6">
          {/* Operations Group */}
          <div>
            {!isCompact && (
              <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8A8884] px-3 mb-2">
                Operations
              </div>
            )}
            <nav className="space-y-1">
              {opsItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  title={isCompact ? item.label : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `fg-press group flex items-center ${
                      isCompact ? "justify-center px-2.5" : "gap-3 px-3"
                    } py-2.5 rounded-[6px] text-[14px] transition-all duration-150 ${
                      isActive
                        ? "bg-[#FDF2EE] text-[#171717] font-medium [&_svg]:text-[#D94E34]"
                        : "text-[#57544F] hover:bg-[#EFECE7]/80 hover:text-[#171717] hover:[&_svg]:text-[#D94E34] [&_svg]:transition-all group-hover:[&_svg]:scale-105"
                    }`
                  }
                >
                  {item.icon}
                  {!isCompact && <span>{item.label}</span>}
                </NavLink>
              ))}
            </nav>
          </div>

          {/* Finance & Licensing Group */}
          {financeItems.length > 0 && (
            <div>
              {!isCompact && (
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8A8884] px-3 mb-2">
                  Records & Finance
                </div>
              )}
              <nav className="space-y-1">
                {financeItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={isCompact ? item.label : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `fg-press group flex items-center ${
                        isCompact ? "justify-center px-2.5" : "gap-3 px-3"
                      } py-2.5 rounded-[6px] text-[14px] transition-all duration-150 ${
                        isActive
                          ? "bg-[#FDF2EE] text-[#171717] font-medium [&_svg]:text-[#D94E34]"
                          : "text-[#57544F] hover:bg-[#EFECE7]/80 hover:text-[#171717] hover:[&_svg]:text-[#D94E34] [&_svg]:transition-all group-hover:[&_svg]:scale-105"
                      }`
                    }
                  >
                    {item.icon}
                    {!isCompact && <span>{item.label}</span>}
                  </NavLink>
                ))}
              </nav>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Settings + Profile Footer */}
      <div>
        <div className="px-3 pb-2">
          <NavLink
            to="/settings"
            title={
              isCompact
                ? user?.role === "admin"
                  ? "Settings & User Admin"
                  : "Settings"
                : undefined
            }
            onClick={() => setMobileMenuOpen(false)}
            className={({ isActive }) =>
              `fg-press group flex items-center ${
                isCompact ? "justify-center px-2.5" : "gap-3 px-3"
              } py-2.5 rounded-[6px] text-[14px] transition-all duration-150 ${
                isActive
                  ? "bg-[#FDF2EE] text-[#171717] font-medium [&_svg]:text-[#D94E34]"
                  : "text-[#57544F] hover:bg-[#EFECE7]/80 hover:text-[#171717] hover:[&_svg]:text-[#D94E34] [&_svg]:transition-all group-hover:[&_svg]:scale-105"
              }`
            }
          >
            <Settings className="w-4 h-4 stroke-[1.75]" />
            {!isCompact && <span>Settings</span>}
          </NavLink>
        </div>

        <div ref={userMenuRef} className="relative p-3 border-t border-[#EAE8E4]">
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            className={`fg-press w-full flex items-center ${
              isCompact ? "justify-center" : "justify-between"
            } gap-2.5 px-2 py-1.5 rounded-[6px] hover:bg-[#EFECE7] transition-colors cursor-pointer`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-[#E8E5DF] text-[#171717] flex items-center justify-center text-[12px] font-semibold shrink-0">
                {initials}
              </span>
              {!isCompact && (
                <div className="text-left min-w-0">
                  <div className="text-[13.5px] font-medium text-[#171717] truncate">
                    {user?.full_name || user?.email}
                  </div>
                  <div className="truncate leading-tight">
                    <StatusBadge status={user?.role} className="!text-[11.5px]" />
                  </div>
                </div>
              )}
            </div>
            {!isCompact && (
              <MoreHorizontal className="w-4 h-4 text-[#8A8884] shrink-0" />
            )}
          </button>

          {userMenuOpen && (
            <div className="absolute bottom-16 left-3 right-3 rounded-[8px] border border-[#E4E1DC] bg-white shadow-xl py-1.5 z-50 fg-animate-pop origin-bottom-left">
              <div className="px-3.5 py-2 border-b border-[#F0EDE8]">
                <div className="text-[13px] font-semibold text-[#171717] truncate">
                  {user?.full_name || "Account"}
                </div>
                <div className="text-[12px] text-[#8A8884] truncate">
                  {user?.email}
                </div>
                <div className="mt-1">
                  <StatusBadge status={user?.role} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  navigate("/settings");
                }}
                className="fg-press w-full text-left px-3.5 py-2 text-[13px] text-[#171717] hover:bg-[#FAF9F7] flex items-center gap-2 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-[#8A8884]" />
                <span>
                  {user?.role === "admin"
                    ? "Settings & User Admin"
                    : "Account Settings"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  logout();
                  navigate("/login");
                }}
                className="fg-press w-full text-left px-3.5 py-2 text-[13px] text-[#C23B2B] hover:bg-[#FEF5F4] flex items-center gap-2 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-[100dvh] md:h-screen overflow-hidden flex bg-[#FAF9F7] text-[#171717]">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-[#EAE8E4] bg-[#F6F5F2] transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          collapsed ? "w-[72px]" : "w-[252px]"
        } h-full overflow-y-auto`}
      >
        {renderSidebarNav(collapsed)}
      </aside>

      {/* Tablet Drawer Sidebar (768px - 1023px) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 hidden md:flex lg:hidden">
          <div className="w-[256px] bg-[#F6F5F2] border-r border-[#EAE8E4] h-full shadow-2xl">
            <div className="flex justify-end p-2">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded text-[#57544F] hover:bg-[#EAE7E1]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-[calc(100%-3rem)] overflow-y-auto">{renderSidebarNav(false)}</div>
          </div>
          <div
            className="flex-1 bg-[#171717]/25"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Native Mobile App Top Bar (<768px) */}
        <header className="md:hidden h-[56px] shrink-0 border-b border-[#EAE8E4] bg-[#FAF9F7]/95 backdrop-blur-md px-4 flex items-center justify-between gap-2.5 z-20">
          <div className="flex items-center gap-2 min-w-0">
            {pathname.startsWith("/students/") ? (
              <button
                type="button"
                onClick={() => navigate("/students")}
                className="fg-press inline-flex items-center gap-1 min-h-[40px] -ml-1.5 px-2 rounded-[8px] text-[#171717] active:bg-[#EFECE7] cursor-pointer"
                aria-label="Back to Students"
              >
                <ChevronLeft className="w-5 h-5 text-[#57544F] shrink-0" />
                <span className="text-[16px] font-semibold tracking-[-0.02em] truncate">
                  {mobilePageTitle}
                </span>
              </button>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[18px] font-semibold tracking-[-0.025em] leading-none text-[#171717] truncate">
                  {mobilePageTitle}
                  {pathname === "/" && <span className="text-[#D94E34]">.</span>}
                </span>
                {user && (
                  <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[#EFECE7] text-[#57544F] shrink-0 leading-tight">
                    {humanizeEnum(user.role)}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="fg-press h-[40px] w-[40px] rounded-full border border-[#E2DFDA] bg-white active:bg-[#F3F1ED] flex items-center justify-center text-[#57544F] cursor-pointer"
              aria-label="Search"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                void loadNotifications();
                setNotifOpen(true);
              }}
              className="fg-press relative h-[40px] w-[40px] rounded-full border border-[#E2DFDA] bg-white active:bg-[#F3F1ED] flex items-center justify-center text-[#57544F] cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#D94E34] border-2 border-[#FAF9F7] text-white text-[9.5px] font-semibold flex items-center justify-center tabular-nums">
                  {unreadNotifCount > 9 ? "9+" : unreadNotifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileAccountOpen(true)}
              className="fg-press h-[40px] w-[40px] rounded-full bg-[#18181B] text-white text-[12px] font-semibold flex items-center justify-center cursor-pointer"
              aria-label="Account menu"
            >
              {initials}
            </button>
          </div>
        </header>

        {/* Minimal Desktop/Tablet Top Utility Bar (Unchanged >= 768px) */}
        <header className="hidden md:flex h-16 shrink-0 border-b border-[#EAE8E4] bg-[#FAF9F7] px-6 lg:px-10 items-center justify-between z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded text-[#57544F] hover:bg-[#EFECE7] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="lg:hidden text-[15px] font-semibold text-[#171717]">
              FirstGear
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="fg-btn fg-btn-secondary inline-flex items-center justify-between gap-3 h-9 px-3.5 rounded-[6px] border border-[#E2DFDA] bg-white hover:border-[#D94E34]/45 hover:bg-[#FCFBF9] text-[13px] text-[#8A8884] min-w-[150px] sm:min-w-[210px] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="w-4 h-4 text-[#8A8884]" />
                <span>Search</span>
              </span>
              <kbd className="text-[11px] font-sans px-1.5 py-0.5 rounded bg-[#F6F5F2] border border-[#E4E1DC] text-[#6E6C68]">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                void loadNotifications();
                setNotifOpen(true);
              }}
              title={
                unreadNotifCount > 0
                  ? `Notifications (${unreadNotifCount} unread)`
                  : "Notifications"
              }
              className="fg-btn fg-btn-secondary h-9 w-9 rounded-[6px] border border-[#E2DFDA] bg-white hover:border-[#D94E34]/45 hover:bg-[#FCFBF9] flex items-center justify-center text-[#57544F] hover:text-[#171717] cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate("/scheduling")}
              title="Open today's live timetable"
              className="fg-btn fg-btn-secondary hidden sm:inline-flex items-center gap-2 h-9 px-3.5 rounded-[6px] border border-[#E2DFDA] bg-white hover:border-[#2563EB]/45 hover:bg-[#FCFBF9] text-[13px] text-[#171717] font-medium tabular-nums cursor-pointer"
            >
              <Calendar className="w-4 h-4 text-[#2563EB]" />
              <span>{formatDateIST(todayLocalISO())}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain">
          <div
            key={pathname}
            className="max-w-[1440px] mx-auto px-4 pt-4 pb-8 md:px-8 md:py-7 lg:px-10 fg-animate-page"
          >
            <Outlet />
          </div>
        </main>

        {/* Native Mobile Bottom Navigation Bar (<768px) */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden shrink-0 border-t border-[#EAE8E4] bg-white/95 backdrop-blur-md shadow-[0_-1px_10px_rgba(23,23,23,0.04)] px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] z-30"
        >
          <div className="grid grid-cols-5 gap-1 w-full">
            {mobilePrimaryConfig.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) => {
                  const studentDetailActive =
                    item.to === "/students" && pathname.startsWith("/students/");
                  const active = isActive || studentDetailActive;
                  return `fg-press flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-[10px] min-h-[46px] transition-all duration-150 ${
                    active
                      ? "text-[#D94E34] font-semibold bg-[#FDF2EE]"
                      : "text-[#6E6C68] font-medium active:bg-[#F3F1ED]"
                  }`;
                }}
              >
                <span className="[&_svg]:w-[18px] [&_svg]:h-[18px]">
                  {item.icon}
                </span>
                <span className="text-[10.5px] leading-tight truncate max-w-full">
                  {item.shortLabel}
                </span>
              </NavLink>
            ))}

            <button
              type="button"
              onClick={() => setMobileMoreOpen(true)}
              className={`fg-press flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-[10px] min-h-[46px] transition-all duration-150 cursor-pointer ${
                mobileMoreOpen || isMoreRouteActive
                  ? "text-[#D94E34] font-semibold bg-[#FDF2EE]"
                  : "text-[#6E6C68] font-medium active:bg-[#F3F1ED]"
              }`}
            >
              <LayoutGrid className="w-[18px] h-[18px] stroke-[1.75]" />
              <span className="text-[10.5px] leading-tight">More</span>
            </button>
          </div>
        </nav>
      </div>

      {/* Global Search / Command Palette Modal */}
      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Command & Search"
        subtitle="Jump to any module or search students, enquiries, vehicles, or instructors"
      >
        {(() => {
          const hasQuery = searchTerm.trim().length > 0;
          const totalItems = hasQuery
            ? searchResults.length + quickNavEntries.length
            : quickNavEntries.length;

          const selectIndex = (idx: number) => {
            if (hasQuery) {
              if (idx < searchResults.length) {
                const res = searchResults[idx];
                setSearchOpen(false);
                setSearchTerm("");
                navigate(res.path);
                return;
              }
              const qIdx = idx - searchResults.length;
              if (quickNavEntries[qIdx]) {
                setSearchOpen(false);
                setSearchTerm("");
                navigate(quickNavEntries[qIdx].path);
              }
            } else if (quickNavEntries[idx]) {
              setSearchOpen(false);
              setSearchTerm("");
              navigate(quickNavEntries[idx].path);
            }
          };

          return (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8A8884] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  autoFocus
                  type="text"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setActiveSearchIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (totalItems === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActiveSearchIdx((i) => (i + 1) % totalItems);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActiveSearchIdx((i) => (i - 1 + totalItems) % totalItems);
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      selectIndex(activeSearchIdx);
                    }
                  }}
                  placeholder="Search learners, leads, modules..."
                  className="w-full h-11 md:h-10 rounded-[6px] border border-[#E2DFDA] bg-white text-[#171717] placeholder:text-[#9C9993] pl-9 pr-3 text-[13.5px] focus:outline-none focus:border-[#D94E34] focus:ring-3 focus:ring-[#D94E34]/12 transition-all duration-150"
                />
              </div>

              {searching && (
                <p className="text-xs text-[#8A8884]">Searching records...</p>
              )}

              {!searching &&
                hasQuery &&
                searchResults.length === 0 &&
                quickNavEntries.length === 0 && (
                  <p className="text-xs text-[#8A8884] py-4 text-center">
                    No matching records or modules found.
                  </p>
                )}

              <div className="divide-y divide-[#F0EDE8] max-h-72 overflow-y-auto">
                {hasQuery &&
                  searchResults.map((res, idx) => {
                    const active = idx === activeSearchIdx;
                    return (
                      <button
                        key={`${res.type}-${res.id}`}
                        type="button"
                        onMouseEnter={() => setActiveSearchIdx(idx)}
                        onClick={() => selectIndex(idx)}
                        className={`fg-press w-full text-left py-2.5 px-2.5 flex items-center justify-between gap-3 rounded-[6px] transition-all cursor-pointer ${
                          active
                            ? "bg-[#FDF2EE]/75"
                            : "hover:bg-[#FAF9F7]"
                        }`}
                      >
                        <div>
                          <div className="text-[13px] font-medium text-[#171717]">
                            {res.title}
                          </div>
                          <div className="text-xs text-[#8A8884]">
                            {res.subtitle}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge status={res.type} />
                          {active && (
                            <ArrowRight className="w-3.5 h-3.5 text-[#D94E34]" />
                          )}
                        </div>
                      </button>
                    );
                  })}

                {quickNavEntries.map((item, qIdx) => {
                  const overallIdx = hasQuery
                    ? searchResults.length + qIdx
                    : qIdx;
                  const active = overallIdx === activeSearchIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveSearchIdx(overallIdx)}
                      onClick={() => selectIndex(overallIdx)}
                      className={`fg-press w-full text-left py-2.5 px-2.5 flex items-center justify-between gap-3 rounded-[6px] transition-all cursor-pointer ${
                        active
                          ? "bg-[#FDF2EE]/75"
                          : "hover:bg-[#FAF9F7]"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`shrink-0 transition-colors ${
                            active ? "text-[#D94E34]" : "text-[#8A8884]"
                          }`}
                        >
                          {item.icon}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[#171717] truncate">
                            {item.title}
                          </div>
                          <div className="text-xs text-[#8A8884] truncate">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <ArrowRight
                        className={`w-3.5 h-3.5 shrink-0 transition-all ${
                          active
                            ? "text-[#D94E34] translate-x-0.5"
                            : "text-[#C5C0B8]"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Notification Drawer */}
      <Drawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        title="Notification Centre"
        subtitle="Click any alert to open its workspace"
        footer={
          <button
            type="button"
            className={btnSecondary + " w-full sm:w-auto"}
            onClick={() => {
              setNotifOpen(false);
              navigate("/notifications");
            }}
          >
            Open Notification Outbox
          </button>
        }
      >
        {notifications.length === 0 ? (
          <p className="text-sm text-[#8A8884] text-center py-8">
            No notifications found.
          </p>
        ) : (
          <div className="space-y-3">
            {notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => {
                  setNotifOpen(false);
                  navigate(resolveNotificationRoute(n));
                }}
                className={`group rounded-[8px] border p-3.5 text-[13px] transition-all duration-150 cursor-pointer hover:border-[#C5C0B8] ${
                  n.acknowledged_at
                    ? "border-[#EAE8E4] bg-[#FAF9F7]"
                    : "border-[#DEDAD3] bg-white hover:bg-[#FCFBF9]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-[#171717] group-hover:text-[#D94E34] transition-colors">
                    {n.subject || humanizeEnum(n.event_type)}
                  </div>
                  <StatusBadge status={n.status} />
                </div>
                <p className="text-[#57544F] mt-1 leading-relaxed break-words">{n.body}</p>
                <div className="flex items-center justify-between gap-2 mt-2.5 text-[12px] text-[#8A8884]">
                  <span className="truncate">
                    {n.channel.toUpperCase()} • {formatDateTimeIST(n.scheduled_for)}
                  </span>
                  {!n.acknowledged_at ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleAck(n.id);
                      }}
                      className="fg-press shrink-0 inline-flex items-center gap-1 min-h-[40px] px-2.5 -mr-1.5 rounded-[6px] text-[#D94E34] hover:text-[#B83B23] active:bg-[#FDF2EE] font-medium cursor-pointer transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Acknowledge
                    </button>
                  ) : (
                    <span className="shrink-0 inline-flex items-center gap-1 text-[#8A8884] group-hover:text-[#171717] transition-colors">
                      Open <ArrowRight className="w-3 h-3" />
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Drawer>

      {/* Mobile "More" App Launcher Sheet */}
      <Modal
        open={mobileMoreOpen}
        onClose={() => setMobileMoreOpen(false)}
        title="More Modules"
        subtitle={
          user
            ? `${user.full_name || user.email} · ${formatDateIST(todayLocalISO())}`
            : undefined
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5">
            {mobileMoreModules.map((mod) => {
              const active = pathname === mod.to;
              return (
                <button
                  key={mod.to}
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    navigate(mod.to);
                  }}
                  className={`fg-press relative rounded-[10px] border p-2.5 flex flex-col items-center justify-center gap-1.5 text-center min-h-[84px] transition-all cursor-pointer ${
                    active
                      ? "border-[#D94E34]/50 bg-[#FDF2EE] text-[#171717]"
                      : "border-[#EAE8E4] bg-[#FAF9F7] active:bg-[#F0EDE8] text-[#44423E]"
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                      active
                        ? "bg-white text-[#D94E34]"
                        : "bg-white text-[#57544F] border border-[#EAE8E4]"
                    }`}
                  >
                    {mod.icon}
                  </span>
                  <span className="text-[11.5px] font-medium leading-tight line-clamp-2">
                    {mod.label}
                  </span>
                  {mod.to === "/notifications" && unreadNotifCount > 0 && (
                    <span className="absolute top-2 right-2 min-w-[17px] h-[17px] px-1 rounded-full bg-[#D94E34] text-white text-[10px] font-semibold flex items-center justify-center">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#EAE8E4] grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                navigate("/scheduling");
              }}
              className="fg-press inline-flex items-center justify-center gap-2 min-h-[44px] text-[13px] font-medium text-[#2563EB] px-3 rounded-[8px] border border-[#DCE6F7] bg-[#EFF6FF]/60 active:bg-[#EFF6FF] cursor-pointer"
            >
              <Calendar className="w-4 h-4 shrink-0" />
              <span>Timetable</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                logout();
                navigate("/login");
              }}
              className="fg-press inline-flex items-center justify-center gap-1.5 min-h-[44px] text-[13px] font-medium text-[#C23B2B] px-3 rounded-[8px] border border-[#EBD5D2] bg-[#FEF8F7] active:bg-[#FAE6DF] cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Mobile Account Sheet */}
      <Modal
        open={mobileAccountOpen}
        onClose={() => setMobileAccountOpen(false)}
        title={user?.full_name || "Account"}
        subtitle={user?.email || ""}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-[8px] border border-[#EAE8E4] bg-[#FAF9F7] px-3.5 py-3">
            <span className="text-[13px] text-[#6E6C68]">Active Role</span>
            <StatusBadge status={user?.role} />
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileAccountOpen(false);
              navigate("/notifications");
            }}
            className="fg-press w-full flex items-center justify-between rounded-[8px] border border-[#EAE8E4] bg-white px-3.5 py-3 text-[13.5px] font-medium text-[#171717] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              <Bell className="w-4 h-4 text-[#57544F]" />
              <span>Notification Outbox</span>
            </span>
            {unreadNotifCount > 0 && (
              <span className="text-[11.5px] font-semibold px-2 py-0.5 rounded-full bg-[#FDF2EE] text-[#D94E34]">
                {unreadNotifCount} unread
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileAccountOpen(false);
              navigate("/settings");
            }}
            className="fg-press w-full flex items-center justify-between rounded-[8px] border border-[#EAE8E4] bg-white px-3.5 py-3 text-[13.5px] font-medium text-[#171717] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              <Settings className="w-4 h-4 text-[#57544F]" />
              <span>
                {user?.role === "admin"
                  ? "Settings & User Admin"
                  : "Account Settings"}
              </span>
            </span>
            <ArrowRight className="w-4 h-4 text-[#8A8884]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileAccountOpen(false);
              logout();
              navigate("/login");
            }}
            className="fg-press w-full flex items-center justify-center gap-2 rounded-[8px] border border-[#EBD5D2] bg-[#FEF8F7] px-3.5 py-3 text-[13.5px] font-medium text-[#C23B2B] cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </Modal>
    </div>
  );
}
