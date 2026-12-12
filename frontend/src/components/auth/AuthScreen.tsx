import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/hooks/useAuth";
import { AnimatedThemeToggler } from "@/registry/magicui/animated-theme-toggler";
import { ForgotPasswordView } from "./ForgotPasswordView";
import { OtpVerifyView } from "./OtpVerifyView";
import { SignInForm } from "./SignInForm";
import { SignUpForm } from "./SignUpForm";

type AuthStep = "signin" | "signup" | "otp" | "forgot";

export function AuthScreen() {
  const { setAuthenticatedUser } = useAuth();
  const [step, setStep] = useState<AuthStep>("signin");
  const [pendingEmail, setPendingEmail] = useState("");

  const openOtpFor = (email: string) => {
    setPendingEmail(email);
    setStep("otp");
  };

  const isFormStep = step === "signin" || step === "signup";

  return (
    <main className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between overflow-x-clip bg-transparent px-5 pb-safe pt-4">
      {/* Minimal floating theme switcher */}
      <div className="absolute right-5 top-4 z-10">
        <AnimatedThemeToggler variant="square" />
      </div>

      <div className="relative my-auto w-full pt-4 pb-2">
        {/* Subtle ambient studio aura behind the auth stage */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/2 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(0,0,0,0.06)_0%,transparent_70%)] blur-2xl dark:bg-[radial-gradient(circle,rgba(255,255,255,0.07)_0%,transparent_70%)]"
        />

        {/* Centered Editorial Brand Header */}
        <header className="mb-4 text-center">
          <div className="mx-auto inline-flex rounded-2xl p-0.5 shadow-[0_14px_30px_-12px_rgba(0,0,0,0.2)] ring-1 ring-black/8 dark:shadow-[0_14px_30px_-12px_rgba(0,0,0,0.8)] dark:ring-white/12">
            <img
              src="/vyaya-logo.png"
              alt="Vyaya"
              className="h-11 w-11 rounded-[14px] object-cover"
            />
          </div>

          <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.36em] text-neutral-400 dark:text-zinc-500">
            Vyaya
          </p>

          {isFormStep && (
            <>
              <h1 className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.03em] text-neutral-950 dark:text-zinc-50">
                {step === "signin" ? "Welcome back" : "Create your Vyaya"}
              </h1>
              <p className="mt-0.5 text-xs tracking-wide text-neutral-500 dark:text-zinc-400">
                The rhythm of your money.
              </p>
            </>
          )}
        </header>

        {/* Frosted Quiet-Luxury Auth Surface */}
        <div className="rounded-[26px] border border-neutral-200/80 bg-white/85 p-4 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.12)] backdrop-blur-xl dark:border-zinc-800/80 dark:bg-zinc-950/75 dark:shadow-[0_24px_60px_-24px_rgba(0,0,0,0.75)]">
          {isFormStep && (
            <div className="mb-3.5 grid grid-cols-2 rounded-2xl bg-neutral-100/90 p-1 dark:bg-zinc-900/90">
              {(
                [
                  { id: "signin", label: "Sign In" },
                  { id: "signup", label: "Create Account" },
                ] as const
              ).map((tab) => {
                const active = step === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStep(tab.id)}
                    className={`relative z-10 h-9 rounded-xl text-xs font-semibold tracking-tight transition-colors ${
                      active
                        ? "text-neutral-950 dark:text-zinc-50"
                        : "text-neutral-500 hover:text-neutral-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="auth-mode-pill"
                        transition={{
                          type: "spring",
                          stiffness: 420,
                          damping: 34,
                        }}
                        className="absolute inset-0 -z-10 rounded-xl bg-white shadow-[0_1px_4px_rgba(0,0,0,0.08)] dark:bg-zinc-800 dark:shadow-[0_1px_4px_rgba(0,0,0,0.4)]"
                      />
                    )}
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
            >
              {step === "signin" && (
                <SignInForm
                  onSuccess={setAuthenticatedUser}
                  onNeedsVerification={openOtpFor}
                  onForgotPassword={() => setStep("forgot")}
                  onSwitchToSignUp={() => setStep("signup")}
                />
              )}
              {step === "signup" && <SignUpForm onOtpSent={openOtpFor} />}
              {step === "otp" && (
                <OtpVerifyView
                  email={pendingEmail}
                  onVerified={setAuthenticatedUser}
                  onBack={() => setStep("signin")}
                />
              )}
              {step === "forgot" && (
                <ForgotPasswordView
                  onSuccess={setAuthenticatedUser}
                  onBack={() => setStep("signin")}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <footer className="py-3 text-center text-[11px] font-semibold uppercase tracking-[0.28em] text-neutral-400 dark:text-zinc-500">
        Studio HS
      </footer>
    </main>
  );
}
