export interface PasswordCheckResult {
  valid: boolean;
  rules: {
    id: string;
    label: string;
    met: boolean;
  }[];
  error: string | null;
}

export function evaluatePassword(password: string): PasswordCheckResult {
  const rules = [
    {
      id: "length",
      label: "8 to 128 characters",
      met: password.length >= 8 && password.length <= 128,
    },
    {
      id: "upper",
      label: "At least one uppercase letter (A–Z)",
      met: /[A-Z]/.test(password),
    },
    {
      id: "lower",
      label: "At least one lowercase letter (a–z)",
      met: /[a-z]/.test(password),
    },
    {
      id: "digit",
      label: "At least one number (0–9)",
      met: /[0-9]/.test(password),
    },
    {
      id: "special",
      label: "At least one special character (@, #, $, !, etc.)",
      met: /[^A-Za-z0-9\s]/.test(password),
    },
    {
      id: "nospace",
      label: "No spaces",
      met: password.length > 0 && !/\s/.test(password),
    },
  ];
  const unmet = rules.filter((r) => !r.met);
  return {
    valid: unmet.length === 0,
    rules,
    error:
      unmet.length > 0
        ? `Password requirement not met: ${unmet[0].label}`
        : null,
  };
}
