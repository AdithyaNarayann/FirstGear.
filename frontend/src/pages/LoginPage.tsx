import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  KeyRound,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { authApi } from "../api/services";
import { ApiError } from "../api/client";
import { evaluatePassword } from "../utils/password";
import {
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
} from "../components/ui/FormControls";

const DEMO_QUICK_ACCOUNTS = [
  {
    group: "Staff & Operations",
    items: [
      {
        label: "Admin",
        name: "Vikram Gokhale",
        role: "admin",
        meta: "Owner • Analytics & Ops",
        email: "admin@firstgear.com",
        password: "AdminPass@12345",
      },
      {
        label: "Receptionist",
        name: "Meera Joshi",
        role: "receptionist",
        meta: "Front Desk • Leads & Billing",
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
        meta: "Morning Shift • Car & Sim",
        email: "anita.sharma@firstgear.com",
        password: "Instructor@12345",
      },
      {
        label: "Instructor",
        name: "Rajesh Kulkarni",
        role: "instructor",
        meta: "Morning Shift • Car & Scooter",
        email: "rajesh.kulkarni@firstgear.com",
        password: "Instructor@12345",
      },
      {
        label: "Instructor",
        name: "Priya Deshmukh",
        role: "instructor",
        meta: "Evening (13:00–20:00) • Scooter & Car",
        email: "priya.deshmukh@firstgear.com",
        password: "Instructor@12345",
      },
    ],
  },
  {
    group: "Learner & Guardian",
    items: [
      {
        label: "Student",
        name: "Aarav Kulkarni",
        role: "student",
        meta: "Car Learner • Student Portal",
        email: "student@firstgear.com",
        password: "Student@12345",
      },
      {
        label: "Parent",
        name: "Sanjay Kulkarni",
        role: "parent",
        meta: "Linked Guardian • Aarav K.",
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

  const roleDotColor = (r: string) => {
    if (r === "admin") return "bg-[#B5503A]";
    if (r === "receptionist") return "bg-[#C27828]";
    if (r === "instructor") return "bg-[#2F6B45]";
    return "bg-[#57544F]";
  };

  return (
    <div className="min-h-screen bg-[#FAF9F7] flex flex-col justify-center items-center p-4 sm:p-6">
      <div
        className={`w-full transition-all duration-200 ${
          mode === "login" && quickOpen
            ? "max-w-[1040px] flex flex-col lg:flex-row lg:items-stretch gap-5"
            : "max-w-[460px]"
        }`}
      >
        <div
          className={`w-full bg-white border border-[#EAE8E4] rounded-[10px] p-7 shadow-xs flex flex-col justify-between ${
            mode === "login" && quickOpen ? "lg:w-[390px] shrink-0" : ""
          }`}
        >
          <div>
            {/* Clean Brand Header without icon box */}
            <div className="mb-6">
              <div className="text-[24px] font-semibold tracking-[-0.03em] text-[#171717] leading-none">
                FirstGear
              </div>
              <p className="text-[13.5px] text-[#73706B] mt-2">
                Driving School Operations · Pune
              </p>
            </div>

            <div className="border-b border-[#EAE8E4] flex gap-6 mb-5">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={`pb-2.5 text-[14px] border-b-2 -mb-px cursor-pointer transition-colors ${
                  mode === "login"
                    ? "border-[#1C1C1B] text-[#171717] font-medium"
                    : "border-transparent text-[#8A8884] hover:text-[#171717]"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setQuickOpen(false);
                  setError(null);
                }}
                className={`pb-2.5 text-[14px] border-b-2 -mb-px cursor-pointer transition-colors ${
                  mode === "register"
                    ? "border-[#1C1C1B] text-[#171717] font-medium"
                    : "border-transparent text-[#8A8884] hover:text-[#171717]"
                }`}
              >
                Learner / Parent Sign Up
              </button>
            </div>

            <ErrorAlert message={error} />

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" && (
                <>
                  <div>
                    <label className={labelCls}>Full Name</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className={inputCls}
                      placeholder="e.g. Aarav Kulkarni"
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
                      <label className={labelCls}>Account Type</label>
                      <select
                        value={role}
                        onChange={(e) =>
                          setRole(e.target.value as "student" | "parent")
                        }
                        className={inputCls}
                      >
                        <option value="student">Learner (Student)</option>
                        <option value="parent">Parent / Guardian</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className={labelCls}>Email Address</label>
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
                  <div className="mt-2.5 rounded-[6px] border border-[#EAE8E4] bg-[#FAF9F7] p-3 space-y-1.5">
                    <div className="text-[12px] font-medium text-[#57544F] mb-1">
                      Password Requirements
                    </div>
                    {pwCheck.rules.map((r) => (
                      <div
                        key={r.id}
                        className={`flex items-center gap-2 text-[12px] ${
                          r.met ? "text-[#2F6B45]" : "text-[#8A8884]"
                        }`}
                      >
                        {r.met ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#2F6B45] shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-[#C5C0B8] shrink-0" />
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
                className={`${btnPrimary} w-full`}
              >
                {submitting
                  ? "Please wait..."
                  : mode === "login"
                  ? "Sign In"
                  : "Create Account"}
              </button>
            </form>
          </div>

          <div>
            {mode === "login" && (
              <div className="mt-5 pt-4 border-t border-[#EAE8E4]">
                <button
                  type="button"
                  onClick={() => setQuickOpen((v) => !v)}
                  className={`${btnSecondary} w-full justify-between`}
                >
                  <span className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#B5503A]" />
                    <span>Quick Login (Demo Panels)</span>
                  </span>
                  {quickOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#8A8884]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#8A8884]" />
                  )}
                </button>
              </div>
            )}

            <p className="text-[12px] text-[#8A8884] mt-4 text-center">
              Privileged staff accounts are managed by the school administrator.
            </p>
          </div>
        </div>

        {mode === "login" && quickOpen && (
          <div className="flex-1 min-w-0 bg-white border border-[#EAE8E4] rounded-[10px] p-6 shadow-xs flex flex-col justify-between fg-animate-pop">
            <div>
              <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-[#EAE8E4]">
                <div>
                  <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#171717]">
                    Demo Panels
                  </h2>
                  <p className="text-[12.5px] text-[#73706B]">
                    Sign into any FirstGear role workspace with one click
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickOpen(false)}
                  className="text-[12px] text-[#8A8884] hover:text-[#171717] cursor-pointer"
                >
                  Hide
                </button>
              </div>

              <div className="space-y-4">
                {DEMO_QUICK_ACCOUNTS.map((grp) => (
                  <div key={grp.group} className="space-y-2">
                    <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#8A8884]">
                      {grp.group}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                            className={`group text-left rounded-[7px] border border-[#E4E1DB] bg-[#FAF9F7] hover:bg-white hover:border-[#B5503A]/55 hover:-translate-y-0.5 hover:shadow-xs active:translate-y-0 active:scale-[0.99] px-3.5 py-2.5 transition-all duration-150 flex flex-col justify-between gap-2 cursor-pointer disabled:opacity-50 ${
                              spanFull ? "sm:col-span-2" : ""
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <span className="text-[13.5px] font-medium text-[#171717] truncate">
                                {acc.name}
                              </span>
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border border-[#E2DFDA] bg-white text-[11px] font-medium text-[#44423E] shrink-0">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${roleDotColor(
                                    acc.role
                                  )}`}
                                />
                                {acc.label}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6C68]">
                              <span className="truncate">{acc.meta}</span>
                              <span className="text-[#171717] font-medium shrink-0 inline-flex items-center gap-1">
                                {busy ? (
                                  "Signing in..."
                                ) : (
                                  <>
                                    Enter{" "}
                                    <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                                  </>
                                )}
                              </span>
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
