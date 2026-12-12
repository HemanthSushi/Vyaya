import { useCallback, useEffect, useState } from "react";
import { OTPInput, type SlotProps } from "input-otp";
import { ArrowLeft, Loader2 } from "lucide-react";
import { apiRequest } from "@/lib/api";
import type { AuthResponse, User } from "@/types/api";

interface OtpVerifyViewProps {
  email: string;
  onVerified: (user: User) => void;
  onBack: () => void;
}

function OtpSlot(props: SlotProps) {
  return (
    <div
      className={`flex h-13 w-11 items-center justify-center rounded-2xl border text-xl font-semibold transition-all ${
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

export function OtpVerifyView({
  email,
  onVerified,
  onBack,
}: OtpVerifyViewProps) {
  const [otp, setOtp] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(60);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const submitCode = useCallback(
    async (code: string) => {
      if (code.length !== 6 || isVerifying) return;
      setIsVerifying(true);
      setErrorMessage(null);
      try {
        const res = await apiRequest<AuthResponse>("/auth/verify-otp", {
          method: "POST",
          body: JSON.stringify({ email, otp: code }),
        });
        onVerified(res.user);
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Verification failed. Please enter the code again."
        );
        // Clear so the user can immediately re-enter from slot 1
        setOtp("");
      } finally {
        setIsVerifying(false);
      }
    },
    [email, isVerifying, onVerified]
  );

  const handleResend = async () => {
    if (cooldown > 0 || isResending) return;
    setIsResending(true);
    setErrorMessage(null);
    try {
      await apiRequest("/auth/resend-otp", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setCooldown(60);
      setOtp("");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not resend code."
      );
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="-ml-1 inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-neutral-950 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>

      <div>
        <h2 className="text-xl font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
          Enter verification code
        </h2>
        <p className="mt-1.5 text-sm text-neutral-500 dark:text-zinc-400">
          We sent a 6-digit code to{" "}
          <span className="font-medium text-neutral-900 dark:text-zinc-100">
            {email}
          </span>
          .
        </p>
      </div>

      <div className="flex justify-center py-2">
        <OTPInput
          maxLength={6}
          value={otp}
          onChange={(val) => {
            if (errorMessage) setErrorMessage(null);
            setOtp(val.replace(/\D/g, ""));
          }}
          onComplete={(val) => void submitCode(val)}
          autoComplete="one-time-code"
          inputMode="numeric"
          autoFocus
          disabled={isVerifying}
          render={({ slots }) => (
            <div className="flex items-center gap-2">
              {slots.map((slot, idx) => (
                <OtpSlot key={idx} {...slot} />
              ))}
            </div>
          )}
        />
      </div>

      {errorMessage && (
        <div className="rounded-2xl bg-red-50 px-4 py-3 text-center text-xs font-medium text-red-600 dark:bg-red-950/50 dark:text-red-400">
          {errorMessage}
        </div>
      )}

      <button
        type="button"
        disabled={otp.length !== 6 || isVerifying}
        onClick={() => void submitCode(otp)}
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-[15px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-950"
      >
        {isVerifying ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          "Verify & Continue"
        )}
      </button>

      <div className="text-center text-sm text-neutral-500 dark:text-zinc-400">
        {cooldown > 0 ? (
          <span>Resend code in {cooldown}s</span>
        ) : (
          <button
            type="button"
            disabled={isResending}
            onClick={() => void handleResend()}
            className="font-semibold text-neutral-950 underline-offset-4 hover:underline disabled:opacity-50 dark:text-zinc-50"
          >
            {isResending ? "Sending..." : "Resend code"}
          </button>
        )}
      </div>
    </div>
  );
}
