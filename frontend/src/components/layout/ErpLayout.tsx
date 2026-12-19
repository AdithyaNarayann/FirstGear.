import React, { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  Car,
  Check,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Headphones,
  Home,
  LogOut,
  Menu,
  MoreHorizontal,
  Search,
  Settings,
  UserCheck,
  Users,
  Wallet,
  X,
  Zap,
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
    roles: ["student", "parent"],
  },
  {
    to: "/assessments",
    label: "Practice Tests",
    section: "finance",
    icon: <ClipboardCheck className="w-4 h-4 stroke-[1.75]" />,
    roles: ["admin", "receptionist", "student"],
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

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

  const initials = useMemo(() => {
    const source = user?.full_name || user?.email || "FG";
    const parts = source.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }, [user]);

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
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchTerm, searchOpen]);

  const unacknowledgedCount = useMemo(
    () => notifications.filter((n) => !n.acknowledged_at).length,
    [notifications]
  );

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
        {/* Brand Header with Collapse Arrow matching Ledgerline */}
        <div className="h-14 px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
          >
            <span className="w-6 h-6 rounded-[5px] bg-[#1C1C1B] flex items-center justify-center shrink-0">
              <Zap className="w-3.5 h-3.5 text-white fill-white" />
            </span>
            {!isCompact && (
              <span className="text-[15px] font-semibold tracking-[-0.015em] text-[#171717] truncate">
                FirstGear
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="hidden lg:inline-flex p-1 rounded-[5px] text-[#8A8884] hover:text-[#171717] hover:bg-[#EAE7E1] cursor-pointer"
            title={isCompact ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCompact ? (
              <ChevronsRight className="w-4 h-4" />
            ) : (
              <ChevronsLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <div className="px-3 pt-2 space-y-5">
          {/* Operations Group */}
          <div>
            {!isCompact && (
              <div className="text-[10.5px] font-medium uppercase tracking-[0.07em] text-[#93908A] px-2.5 mb-1.5">
                Operations
              </div>
            )}
            <nav className="space-y-0.5">
              {opsItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  title={isCompact ? item.label : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center ${
                      isCompact ? "justify-center px-2" : "gap-2.5 px-2.5"
                    } py-2 rounded-[6px] text-[13px] transition-colors ${
                      isActive
                        ? "bg-[#F5EBE7] text-[#171717] font-medium [&_svg]:text-[#B5503A]"
                        : "text-[#57544F] hover:bg-[#EFECE7] hover:text-[#171717]"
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
                <div className="text-[10.5px] font-medium uppercase tracking-[0.07em] text-[#93908A] px-2.5 mb-1.5">
                  Records & Finance
                </div>
              )}
              <nav className="space-y-0.5">
                {financeItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={isCompact ? item.label : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center ${
                        isCompact ? "justify-center px-2" : "gap-2.5 px-2.5"
                      } py-2 rounded-[6px] text-[13px] transition-colors ${
                        isActive
                          ? "bg-[#F5EBE7] text-[#171717] font-medium [&_svg]:text-[#B5503A]"
                          : "text-[#57544F] hover:bg-[#EFECE7] hover:text-[#171717]"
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

          {/* Workspaces Group (matching Ledgerline's Workspaces + Gear section) */}
          {!isCompact && (
            <div>
              <div className="flex items-center justify-between px-2.5 mb-1.5">
                <span className="text-[10.5px] font-medium uppercase tracking-[0.07em] text-[#93908A]">
                  Workspace
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate("/settings");
                  }}
                  className="text-[#8A8884] hover:text-[#171717] cursor-pointer"
                  title="Settings & User Admin"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 px-2.5 py-1.5 text-[13px] font-medium text-[#171717]">
                  <span className="w-2 h-2 rounded-full bg-[#B5503A] shrink-0" />
                  <span className="truncate">Pune Flagship</span>
                </div>
                <NavLink
                  to="/notifications"
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center justify-between px-2.5 py-1.5 rounded-[6px] text-[12.5px] transition-colors ${
                      isActive
                        ? "bg-[#F5EBE7] text-[#171717] font-medium"
                        : "text-[#6E6C68] hover:bg-[#EFECE7] hover:text-[#171717]"
                    }`
                  }
                >
                  <span>Notification Outbox</span>
                  {unacknowledgedCount > 0 && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#FBF0ED] border border-[#ECD1C9] text-[#B5503A] tabular-nums">
                      {unacknowledgedCount}
                    </span>
                  )}
                </NavLink>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Profile Footer matching Ledgerline */}
      <div ref={userMenuRef} className="relative p-3 border-t border-[#EAE8E4]">
        <button
          type="button"
          onClick={() => setUserMenuOpen((v) => !v)}
          className={`w-full flex items-center ${
            isCompact ? "justify-center" : "justify-between"
          } gap-2 px-1.5 py-1 rounded-[6px] hover:bg-[#EFECE7] transition-colors cursor-pointer`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-full bg-[#E8E5DF] text-[#171717] flex items-center justify-center text-[11px] font-semibold shrink-0">
              {initials}
            </span>
            {!isCompact && (
              <div className="text-left min-w-0">
                <div className="text-xs font-medium text-[#171717] truncate">
                  {user?.full_name || user?.email}
                </div>
                <div className="text-[10.5px] text-[#8A8884] truncate">
                  {humanizeEnum(user?.role)}
                </div>
              </div>
            )}
          </div>
          {!isCompact && (
            <MoreHorizontal className="w-4 h-4 text-[#8A8884] shrink-0" />
          )}
        </button>

        {userMenuOpen && (
          <div className="absolute bottom-14 left-3 right-3 rounded-[8px] border border-[#E4E1DC] bg-white shadow-xl py-1.5 z-50">
            <div className="px-3.5 py-2 border-b border-[#F0EDE8]">
              <div className="text-xs font-semibold text-[#171717] truncate">
                {user?.full_name || "Account"}
              </div>
              <div className="text-[11px] text-[#8A8884] truncate">
                {user?.email}
              </div>
              <div className="mt-1.5">
                <StatusBadge status={user?.role} />
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen(false);
                navigate("/settings");
              }}
              className="w-full text-left px-3.5 py-2 text-xs text-[#171717] hover:bg-[#FAF9F7] flex items-center gap-2 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-[#8A8884]" />
              <span>Account & Admin Settings</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen(false);
                logout();
                navigate("/login");
              }}
              className="w-full text-left px-3.5 py-2 text-xs text-[#B5503A] hover:bg-[#FBF0ED] flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF9F7] text-[#171717]">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-[#EAE8E4] bg-[#F6F5F2] transition-all ${
          collapsed ? "w-16" : "w-[228px]"
        } sticky top-0 h-screen`}
      >
        {renderSidebarNav(collapsed)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[240px] bg-[#F6F5F2] border-r border-[#EAE8E4] h-full shadow-2xl">
            <div className="flex justify-end p-2">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded text-[#57544F] hover:bg-[#EAE7E1]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-[calc(100%-3rem)]">{renderSidebarNav(false)}</div>
          </div>
          <div
            className="flex-1 bg-[#171717]/25"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal Editorial Top Utility Strip matching Ledgerline */}
        <header className="h-14 border-b border-[#EAE8E4] bg-[#FAF9F7] px-5 lg:px-8 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded text-[#57544F] hover:bg-[#EFECE7] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="lg:hidden text-sm font-semibold text-[#171717]">
              FirstGear
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center justify-between gap-3 h-8 px-3 rounded-[6px] border border-[#E2DFDA] bg-white hover:border-[#C5C0B8] text-xs text-[#8A8884] min-w-[140px] sm:min-w-[190px] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-[#8A8884]" />
                <span>Search</span>
              </span>
              <kbd className="text-[10px] font-sans px-1.5 py-0.5 rounded bg-[#F6F5F2] border border-[#E4E1DC] text-[#6E6C68]">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                void loadNotifications();
                setNotifOpen(true);
              }}
              className="relative h-8 w-8 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#F5F3EF] flex items-center justify-center text-[#57544F] cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-3.5 h-3.5" />
              {unacknowledgedCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#B5503A]" />
              )}
            </button>

            <div className="hidden sm:inline-flex items-center gap-2 h-8 px-3 rounded-[6px] border border-[#E2DFDA] bg-white text-xs text-[#171717] font-medium tabular-nums">
              <Calendar className="w-3.5 h-3.5 text-[#8A8884]" />
              <span>{formatDateIST(todayLocalISO())}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0">
          <div className="max-w-[1440px] mx-auto px-5 sm:px-6 lg:px-8 py-6">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Global Search Modal */}
      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Global Search"
        subtitle="Search students, enquiries, vehicles, or instructors across FirstGear"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A8884] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              autoFocus
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Type a name, phone, email, or registration number..."
              className="w-full h-9 rounded-[6px] border border-[#E2DFDA] bg-white text-[#171717] placeholder:text-[#9C9993] pl-9 pr-3 text-[13px] focus:outline-none focus:border-[#1C1C1B]"
            />
          </div>
          {searching && (
            <p className="text-xs text-[#8A8884]">Searching records...</p>
          )}
          {!searching && searchTerm.trim() && searchResults.length === 0 && (
            <p className="text-xs text-[#8A8884] py-4 text-center">
              No matching records found.
            </p>
          )}
          <div className="divide-y divide-[#F0EDE8] max-h-72 overflow-y-auto">
            {searchResults.map((res) => (
              <button
                key={`${res.type}-${res.id}`}
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchTerm("");
                  navigate(res.path);
                }}
                className="w-full text-left py-2.5 px-2 hover:bg-[#FAF9F7] flex items-center justify-between gap-3 rounded-[6px] cursor-pointer"
              >
                <div>
                  <div className="text-[13px] font-medium text-[#171717]">
                    {res.title}
                  </div>
                  <div className="text-xs text-[#8A8884]">{res.subtitle}</div>
                </div>
                <StatusBadge status={res.type} />
              </button>
            ))}
          </div>
        </div>
      </Modal>

      {/* Notification Drawer */}
      <Drawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        title="Notification Centre"
        subtitle="Real-time alerts from the FirstGear event outbox"
        footer={
          <button
            type="button"
            className={btnSecondary}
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
                className={`rounded-[8px] border p-3.5 text-xs ${
                  n.acknowledged_at
                    ? "border-[#EAE8E4] bg-[#FAF9F7]"
                    : "border-[#ECD1C9] bg-[#FBF0ED]/60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-[#171717]">
                    {n.subject || humanizeEnum(n.event_type)}
                  </div>
                  <StatusBadge status={n.status} />
                </div>
                <p className="text-[#57544F] mt-1">{n.body}</p>
                <div className="flex items-center justify-between mt-2.5 text-[11px] text-[#8A8884]">
                  <span>
                    {n.channel.toUpperCase()} • {formatDateTimeIST(n.scheduled_for)}
                  </span>
                  {!n.acknowledged_at && (
                    <button
                      type="button"
                      onClick={() => handleAck(n.id)}
                      className="inline-flex items-center gap-1 text-[#B5503A] hover:underline font-medium cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Acknowledge
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Drawer>
    </div>
  );
}
