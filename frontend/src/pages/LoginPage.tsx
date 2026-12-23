import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  KeyRound,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { authApi } from "../api/services";
import { ApiError } from "../api/client";
import { evaluatePassword } from "../utils/password";
import { getStatusTextClass } from "../components/ui/StatusBadge";
import {
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
} from "../components/ui/FormControls";

const DEMO_QUICK_ACCOUNTS = [
  {
    group: "Staff",
    items: [
      {
        label: "Admin",
        name: "Vikram Gokhale",
        role: "admin",
        meta: "Owner",
        email: "admin@firstgear.com",
        password: "AdminPass@12345",
      },
      {
        label: "Receptionist",
        name: "Meera Joshi",
        role: "receptionist",
        meta: "Front desk",
        email: "reception@firstgear.com",
        password: "Reception@12345",
      },
    ],
  },
  {
    group: "Instructors",
    items: [
      {
        label: "Instructor",
        name: "Anita Sharma",
        role: "instructor",
        meta: "Morning · Car",
        email: "anita.sharma@firstgear.com",
        password: "Instructor@12345",
      },
      {
        label: "Instructor",
        name: "Rajesh Kulkarni",
        role: "instructor",
        meta: "Morning · Car & Scooter",
        email: "rajesh.kulkarni@firstgear.com",
        password: "Instructor@12345",
      },
      {
        label: "Instructor",
        name: "Priya Deshmukh",
        role: "instructor",
        meta: "Evening · Scooter & Car",
        email: "priya.deshmukh@firstgear.com",
        password: "Instructor@12345",
      },
    ],
  },
  {
    group: "Learners",
    items: [
      {
        label: "Student",
        name: "Aarav Kulkarni",
        role: "student",
        meta: "Learner",
        email: "student@firstgear.com",
        password: "Student@12345",
      },
      {
        label: "Parent",
        name: "Sanjay Kulkarni",
        role: "parent",
        meta: "Guardian",
        email: "parent@firstgear.com",
        password: "Parent@12345",
      },
    ],
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [quickOpen, setQuickOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"student" | "parent">("student");
  const [submitting, setSubmitting] = useState(false);
  const [quickLoadingEmail, setQuickLoadingEmail] = useState<string | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const pwCheck = useMemo(() => evaluatePassword(password), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "register" && !pwCheck.valid) {
      setError(pwCheck.error || "Please satisfy all password rules.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
        notify("Signed in to FirstGear ERP");
        navigate("/");
      } else {
        await authApi.register({
          email: email.trim(),
          password,
          full_name: fullName.trim() || undefined,
          phone: phone.trim() || undefined,
          role,
        });
        await login(email.trim(), password);
        notify("Account registered and signed in");
        navigate("/");
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : "Unable to authenticate"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickLogin = async (acc: {
    label: string;
    name: string;
    email: string;
    password: string;
  }) => {
    setError(null);
    setQuickLoadingEmail(acc.email);
    try {
      await login(acc.email, acc.password);
      notify(`Signed in as ${acc.name} (${acc.label})`);
      navigate("/");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : `Failed quick login for ${acc.email}`
      );
    } finally {
      setQuickLoadingEmail(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F7] flex flex-col justify-center items-center p-4 sm:p-6">
      <div
        className={`w-full transition-all duration-200 ${
          mode === "login" && quickOpen
            ? "max-w-[980px] flex flex-col lg:flex-row lg:items-stretch gap-5"
            : "max-w-[420px]"
        }`}
      >
        <div
          className={`w-full bg-white border border-[#EAE8E4] rounded-[10px] p-7 shadow-xs flex flex-col justify-between ${
            mode === "login" && quickOpen ? "lg:w-[370px] shrink-0" : ""
          }`}
        >
          <div>
            <div className="mb-6 flex items-baseline justify-between">
              <div className="text-[24px] font-semibold tracking-[-0.03em] text-[#171717] leading-none">
                FirstGear<span className="text-[#D94E34]">.</span>
              </div>
              <span className="text-[12px] text-[#8A8884]">Pune</span>
            </div>

            <div className="relative border-b border-[#EAE8E4] grid grid-cols-2 mb-5">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={`fg-press pb-2.5 text-[13.5px] cursor-pointer transition-colors ${
                  mode === "login"
                    ? "text-[#171717] font-semibold"
                    : "text-[#8A8884] hover:text-[#171717]"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setQuickOpen(false);
                  setError(null);
                }}
                className={`fg-press pb-2.5 text-[13.5px] cursor-pointer transition-colors ${
                  mode === "register"
                    ? "text-[#171717] font-semibold"
                    : "text-[#8A8884] hover:text-[#171717]"
                }`}
              >
                Sign up
              </button>
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute bottom-0 left-0 h-[2px] w-1/2 bg-[#D94E34] rounded-full transition-transform duration-220 ease-[cubic-bezier(0.22,1.15,0.36,1)] ${
                  mode === "register" ? "translate-x-full" : "translate-x-0"
                }`}
              />
            </div>

            <ErrorAlert message={error} />

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === "register" && (
                <>
                  <div>
                    <label className={labelCls}>Name</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className={inputCls}
                      placeholder="Aarav Kulkarni"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={labelCls}>Phone</label>
                      <input
                        type="text"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className={inputCls}
                        placeholder="9822001122"
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Role</label>
                      <select
                        value={role}
                        onChange={(e) =>
                          setRole(e.target.value as "student" | "parent")
                        }
                        className={inputCls}
                      >
                        <option value="student">Student</option>
                        <option value="parent">Parent</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className={labelCls}>Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                  placeholder="name@firstgear.com"
                />
              </div>

              <div>
                <label className={labelCls}>Password</label>
                <input
                  type="password"
                  required
                  minLength={mode === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputCls}
                  placeholder="••••••••"
                />
                {mode === "register" && (
                  <div className="mt-2.5 pt-2.5 border-t border-[#F0EDE8] grid grid-cols-1 gap-1">
                    {pwCheck.rules.map((r) => (
                      <div
                        key={r.id}
                        className={`flex items-center gap-2 text-[11.5px] transition-colors ${
                          r.met ? "text-[#157347]" : "text-[#8A8884]"
                        }`}
                      >
                        {r.met ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#157347] shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-[#D0CCC4] shrink-0" />
                        )}
                        <span>{r.label}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || (mode === "register" && !pwCheck.valid)}
                className={`${btnPrimary} w-full mt-1`}
              >
                {submitting
                  ? "Signing in..."
                  : mode === "login"
                  ? "Sign in"
                  : "Create account"}
              </button>
            </form>
          </div>

          {mode === "login" && (
            <div className="mt-5 pt-4 border-t border-[#EAE8E4]">
              <button
                type="button"
                onClick={() => setQuickOpen((v) => !v)}
                className={`${btnSecondary} w-full justify-between`}
              >
                <span className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#D94E34]" />
                  <span>Demo accounts</span>
                </span>
                <ChevronRight
                  className={`w-4 h-4 text-[#8A8884] transition-transform duration-200 ${
                    quickOpen ? "rotate-180 text-[#D94E34]" : ""
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        {mode === "login" && quickOpen && (
          <div className="flex-1 min-w-0 bg-white border border-[#EAE8E4] rounded-[10px] p-6 shadow-xs flex flex-col justify-between fg-animate-panel-right">
            <div>
              <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-[#EAE8E4]">
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#171717]">
                  Demo accounts
                </h2>
                <button
                  type="button"
                  onClick={() => setQuickOpen(false)}
                  aria-label="Close demo accounts"
                  className="fg-press p-1 rounded-[5px] text-[#8A8884] hover:text-[#D94E34] hover:bg-[#FAF9F7] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-4">
                {DEMO_QUICK_ACCOUNTS.map((grp) => (
                  <div key={grp.group} className="space-y-2">
                    <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#8A8884]">
                      {grp.group}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {grp.items.map((acc, idx) => {
                        const busy = quickLoadingEmail === acc.email;
                        const spanFull =
                          grp.items.length % 2 === 1 &&
                          idx === grp.items.length - 1;
                        return (
                          <button
                            key={acc.email}
                            type="button"
                            disabled={quickLoadingEmail !== null}
                            onClick={() => void handleQuickLogin(acc)}
                            className={`fg-btn fg-btn-secondary group text-left rounded-[7px] border border-[#E6E3DC] bg-[#FAF9F7]/70 hover:bg-white hover:border-[#D94E34]/50 px-3.5 py-2.5 flex flex-col justify-between gap-1.5 cursor-pointer disabled:opacity-50 ${
                              spanFull ? "sm:col-span-2" : ""
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <span className="text-[13.5px] font-medium text-[#171717] truncate">
                                {acc.name}
                              </span>
                              <span
                                className={`text-[11.5px] font-medium shrink-0 ${getStatusTextClass(
                                  acc.role
                                )}`}
                              >
                                {acc.label}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[12px] text-[#73706B]">
                              <span className="truncate">{acc.meta}</span>
                              {busy ? (
                                <span className="text-[#D94E34] font-medium shrink-0">
                                  Signing in...
                                </span>
                              ) : (
                                <ArrowRight className="w-3.5 h-3.5 text-[#8A8884] group-hover:text-[#D94E34] group-hover:translate-x-0.5 transition-all shrink-0" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
