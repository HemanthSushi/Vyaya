import { useEffect, useState } from "react";
import { OTPInput, type SlotProps } from "input-otp";
import { ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import { apiRequest } from "@/lib/api";
import type { AuthResponse, User } from "@/types/api";

interface ForgotPasswordViewProps {
  onSuccess: (user: User) => void;
  onBack: () => void;
}

function OtpSlot(props: SlotProps) {
  return (
    <div
      className={`flex h-12 w-10 items-center justify-center rounded-2xl border text-lg font-semibold transition-all ${
        props.isActive
          ? "border-neutral-950 bg-white ring-2 ring-neutral-950/15 dark:border-zinc-100 dark:bg-zinc-900 dark:ring-zinc-100/20"
          : "border-transparent bg-[#F5F5F7] text-neutral-950 dark:bg-zinc-900 dark:text-zinc-50"
      }`}
    >
      {props.char ??
        (props.hasFakeCaret ? (
          <span className="h-5 w-0.5 animate-pulse bg-neutral-950 dark:bg-zinc-100" />
        ) : (
          ""
        ))}
    </div>
  );
}

export function ForgotPasswordView({
  onSuccess,
  onBack,
}: ForgotPasswordViewProps) {
  const [stage, setStage] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const sendCode = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.includes("@")) {
      setErrorMessage("Enter a valid email address.");
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await apiRequest("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: cleanEmail }),
      });
      setEmail(cleanEmail);
      setStage("reset");
      setCooldown(60);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not send reset code."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitReset = async () => {
    if (otp.length !== 6) {
      setErrorMessage("Enter the 6-digit code sent to your email.");
      return;
    }
    if (newPassword.length < 8) {
      setErrorMessage("New password must be at least 8 characters.");
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiRequest<AuthResponse>("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          email,
          otp,
          new_password: newPassword,
        }),
      });
      onSuccess(res.user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Reset failed. Check your code and try again."
      );
      setOtp("");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={stage === "reset" ? () => setStage("email") : onBack}
        className="-ml-1 inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-neutral-950 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>

      {stage === "email" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendCode();
          }}
          className="space-y-4"
        >
          <div>
            <h2 className="text-xl font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
              Reset password
            </h2>
            <p className="mt-1 text-sm text-neutral-500 dark:text-zinc-400">
              Enter your account email and we will send a 6-digit code.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-neutral-500 dark:text-zinc-400">
              Email address
            </label>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-900 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:bg-zinc-900 dark:focus:ring-zinc-100"
            />
          </div>

          {errorMessage && (
            <div className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-600 dark:bg-red-950/50 dark:text-red-400">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-[15px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950"
          >
            {isSubmitting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              "Send Reset Code"
            )}
          </button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitReset();
          }}
          className="space-y-4"
        >
          <div>
            <h2 className="text-xl font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
              Enter code &amp; new password
            </h2>
            <p className="mt-1 text-sm text-neutral-500 dark:text-zinc-400">
              Code sent to{" "}
              <span className="font-medium text-neutral-900 dark:text-zinc-100">
                {email}
              </span>
              .
            </p>
          </div>

          <div className="flex justify-center py-1">
            <OTPInput
              maxLength={6}
              value={otp}
              onChange={(val) => {
                if (errorMessage) setErrorMessage(null);
                setOtp(val.replace(/\D/g, ""));
              }}
              autoComplete="one-time-code"
              inputMode="numeric"
              autoFocus
              disabled={isSubmitting}
              render={({ slots }) => (
                <div className="flex items-center gap-2">
                  {slots.map((slot, idx) => (
                    <OtpSlot key={idx} {...slot} />
                  ))}
                </div>
              )}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-neutral-500 dark:text-zinc-400">
              New password
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="h-12 w-full rounded-2xl bg-[#F5F5F7] pl-4 pr-12 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-900 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:bg-zinc-900 dark:focus:ring-zinc-100"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-neutral-400 hover:text-neutral-700 dark:text-zinc-500 dark:hover:text-zinc-200"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {errorMessage && (
            <div className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-600 dark:bg-red-950/50 dark:text-red-400">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || otp.length !== 6}
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-[15px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-45 dark:bg-zinc-100 dark:text-zinc-950"
          >
            {isSubmitting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              "Update Password & Sign In"
            )}
          </button>

          <div className="text-center text-sm text-neutral-500 dark:text-zinc-400">
            {cooldown > 0 ? (
              <span>Resend code in {cooldown}s</span>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void sendCode()}
                className="font-semibold text-neutral-950 underline-offset-4 hover:underline dark:text-zinc-50"
              >
                Resend code
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
