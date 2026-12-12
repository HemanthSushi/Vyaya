import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/hooks/useAuth";
import { OtpVerifyView } from "./OtpVerifyView";
import { SignInForm } from "./SignInForm";
import { SignUpForm } from "./SignUpForm";

type AuthStep = "signin" | "signup" | "otp";

export function AuthScreen() {
  const { setAuthenticatedUser } = useAuth();
  const [step, setStep] = useState<AuthStep>("signin");
  const [pendingEmail, setPendingEmail] = useState("");

  const openOtpFor = (email: string) => {
    setPendingEmail(email);
    setStep("otp");
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between bg-white px-6 pb-safe pt-12">
      <div>
        <header className="mb-8">
          <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0A0A0A] text-lg font-bold text-white">
            V
          </div>
          {step !== "otp" && (
            <>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-950">
                {step === "signin" ? "Welcome back" : "Create your Vyaya"}
              </h1>
              <p className="mt-1 text-sm text-neutral-500">
                {step === "signin"
                  ? "Minimalist dual-currency expense tracking."
                  : "Track every expense in INR & USD seamlessly."}
              </p>
            </>
          )}
        </header>

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {step === "signin" && (
              <SignInForm
                onSuccess={setAuthenticatedUser}
                onNeedsVerification={openOtpFor}
                onSwitchToSignUp={() => setStep("signup")}
              />
            )}
            {step === "signup" && (
              <SignUpForm
                onOtpSent={openOtpFor}
                onSwitchToSignIn={() => setStep("signin")}
              />
            )}
            {step === "otp" && (
              <OtpVerifyView
                email={pendingEmail}
                onVerified={setAuthenticatedUser}
                onBack={() => setStep("signin")}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <footer className="py-6 text-center text-xs text-neutral-400">
        Protected with Argon2id &amp; HttpOnly JWT sessions
      </footer>
    </main>
  );
}
