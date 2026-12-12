import { useEffect, useState } from "react";
import { Drawer } from "vaul";
import { ArrowLeft, Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { OTPInput, type SlotProps } from "input-otp";
import { useAuth } from "@/hooks/useAuth";
import {
  useChangePassword,
  useSendPasswordOtp,
  useUpdateProfile,
} from "@/hooks/useSettingsMutations";

function PasswordOtpSlot(slot: SlotProps) {
  return (
    <div
      className={`flex h-11 w-10 items-center justify-center rounded-2xl border text-base font-semibold transition-all ${
        slot.isActive
          ? "border-neutral-950 bg-white ring-2 ring-neutral-950/15 dark:border-zinc-100 dark:bg-zinc-800 dark:ring-zinc-100/20"
          : "border-transparent bg-white text-neutral-950 dark:bg-zinc-800 dark:text-zinc-50"
      }`}
    >
      {slot.char !== null ? slot.char : ""}
      {slot.hasFakeCaret && (
        <div className="pointer-events-none h-4 w-px animate-pulse bg-neutral-950 dark:bg-zinc-100" />
      )}
    </div>
  );
}

interface ProfileDetailsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProfileDetailsSheet({
  open,
  onOpenChange,
}: ProfileDetailsSheetProps) {
  const { user } = useAuth();
  const updateProfile = useUpdateProfile();
  const sendPasswordOtp = useSendPasswordOtp();
  const changePassword = useChangePassword();

  const [fullname, setFullname] = useState(user?.fullname ?? "");
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (open && user) {
      setFullname(user.fullname);
      setNameSaved(false);
      setNameError(null);
      setCurrentPassword("");
      setNewPassword("");
      setOtpStep(false);
      setOtp("");
      setResendCooldown(0);
      setPasswordSaved(false);
      setPasswordError(null);
    }
  }, [open, user]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleSaveName = async () => {
    const trimmed = fullname.trim();
    if (trimmed.length < 2) {
      setNameError("Name must be at least 2 characters.");
      return;
    }
    setNameError(null);
    setNameSaved(false);
    try {
      await updateProfile.mutateAsync({ fullname: trimmed });
      setNameSaved(true);
    } catch (err) {
      setNameError(
        err instanceof Error ? err.message : "Could not update name."
      );
    }
  };

  const handleSendPasswordOtp = async () => {
    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("New password must be different from current password.");
      return;
    }
    setPasswordError(null);
    setPasswordSaved(false);
    try {
      await sendPasswordOtp.mutateAsync();
      setOtp("");
      setOtpStep(true);
      setResendCooldown(60);
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : "Could not send verification code."
      );
    }
  };

  const handleResendPasswordOtp = async () => {
    if (resendCooldown > 0 || sendPasswordOtp.isPending) return;
    setPasswordError(null);
    try {
      await sendPasswordOtp.mutateAsync();
      setOtp("");
      setResendCooldown(60);
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : "Could not resend verification code."
      );
    }
  };

  const handleChangePassword = async (codeOverride?: string) => {
    const code = (codeOverride ?? otp).trim();
    if (code.length !== 6) {
      setPasswordError("Enter the 6-digit verification code.");
      return;
    }
    if (changePassword.isPending) return;
    setPasswordError(null);
    setPasswordSaved(false);
    try {
      await changePassword.mutateAsync({
        current_password: currentPassword,
        new_password: newPassword,
        otp: code,
      });
      setCurrentPassword("");
      setNewPassword("");
      setOtp("");
      setOtpStep(false);
      setResendCooldown(0);
      setPasswordSaved(true);
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : "Could not update password."
      );
      setOtp("");
    }
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] dark:bg-black/60" />
        <Drawer.Content className="fixed bottom-0 left-1/2 z-50 flex max-h-[86dvh] w-full max-w-md -translate-x-1/2 flex-col rounded-t-[28px] bg-white px-5 pt-3 pb-safe outline-none dark:bg-zinc-950">
          <Drawer.Handle className="mx-auto mb-4 h-1 w-10 shrink-0 rounded-full bg-neutral-200 dark:bg-zinc-800" />
          <Drawer.Title className="text-lg font-bold tracking-tight text-neutral-950 dark:text-zinc-50">
            Profile details
          </Drawer.Title>
          <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-400">
            @{user?.username} · {user?.email} · {user?.mobile_number}
          </p>

          <div className="mt-5 space-y-5 overflow-y-auto pb-4">
            {/* Edit Full Name */}
            <div className="space-y-2.5 rounded-3xl bg-[#F5F5F7] p-4 dark:bg-zinc-900">
              <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 dark:text-zinc-500">
                Full name
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={fullname}
                  onChange={(e) => {
                    setFullname(e.target.value);
                    setNameSaved(false);
                  }}
                  placeholder="Your full name"
                  className="h-11 min-w-0 flex-1 rounded-2xl bg-white px-3.5 text-sm font-medium text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:focus:ring-zinc-100"
                />
                <button
                  type="button"
                  disabled={updateProfile.isPending}
                  onClick={() => void handleSaveName()}
                  className="flex h-11 shrink-0 items-center justify-center gap-1 rounded-2xl bg-[#0A0A0A] px-4 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                >
                  {updateProfile.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : nameSaved ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Saved
                    </>
                  ) : (
                    "Save"
                  )}
                </button>
              </div>
              {nameError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {nameError}
                </p>
              )}
            </div>

            {/* Change Password */}
            <div className="space-y-3 rounded-3xl bg-[#F5F5F7] p-4 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 dark:text-zinc-500">
                  Change password
                </p>
                {otpStep && (
                  <button
                    type="button"
                    onClick={() => {
                      setOtpStep(false);
                      setOtp("");
                      setPasswordError(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Edit passwords
                  </button>
                )}
              </div>

              {!otpStep ? (
                <>
                  <div className="relative">
                    <input
                      type={showCurrent ? "text" : "password"}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setPasswordSaved(false);
                        setPasswordError(null);
                      }}
                      placeholder="Current password"
                      className="h-11 w-full rounded-2xl bg-white pl-3.5 pr-11 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrent((prev) => !prev)}
                      aria-label={showCurrent ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700 dark:text-zinc-500 dark:hover:text-zinc-200"
                    >
                      {showCurrent ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <div className="relative">
                    <input
                      type={showNew ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setPasswordSaved(false);
                        setPasswordError(null);
                      }}
                      placeholder="New password (min 8 characters)"
                      className="h-11 w-full rounded-2xl bg-white pl-3.5 pr-11 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((prev) => !prev)}
                      aria-label={showNew ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700 dark:text-zinc-500 dark:hover:text-zinc-200"
                    >
                      {showNew ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  {passwordError && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      {passwordError}
                    </p>
                  )}
                  {passwordSaved && (
                    <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      Password updated successfully.
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={sendPasswordOtp.isPending}
                    onClick={() => void handleSendPasswordOtp()}
                    className="flex h-11 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                  >
                    {sendPasswordOtp.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Send Verification Code"
                    )}
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs text-neutral-500 dark:text-zinc-400">
                    Enter the 6-digit code sent to{" "}
                    <span className="font-medium text-neutral-900 dark:text-zinc-100">
                      {user?.email}
                    </span>
                  </p>

                  <div className="flex justify-center py-1">
                    <OTPInput
                      maxLength={6}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={otp}
                      onChange={(value) => {
                        setOtp(value.replace(/\D/g, ""));
                        if (passwordError) setPasswordError(null);
                      }}
                      onComplete={(value) => void handleChangePassword(value)}
                      render={({ slots }) => (
                        <div className="flex gap-1.5">
                          {slots.map((slot, idx) => (
                            <PasswordOtpSlot key={idx} {...slot} />
                          ))}
                        </div>
                      )}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || sendPasswordOtp.isPending}
                      onClick={() => void handleResendPasswordOtp()}
                      className="font-medium text-neutral-600 hover:text-neutral-950 disabled:text-neutral-400 dark:text-zinc-400 dark:hover:text-zinc-100 dark:disabled:text-zinc-600"
                    >
                      {resendCooldown > 0
                        ? `Resend code in ${resendCooldown}s`
                        : "Resend code"}
                    </button>
                  </div>

                  {passwordError && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      {passwordError}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={otp.length !== 6 || changePassword.isPending}
                    onClick={() => void handleChangePassword()}
                    className="flex h-11 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                  >
                    {changePassword.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Verify & Update Password"
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
