import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, Lock, User as UserIcon } from "lucide-react";
import { z } from "zod";
import { ApiClientError, apiRequest } from "@/lib/api";
import { ShimmerButton } from "@/registry/magicui/shimmer-button";
import type { AuthResponse, User } from "@/types/api";

const signInSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3, "Enter your username, email, or mobile number"),
  password: z.string().min(1, "Enter your password"),
});

type SignInValues = z.infer<typeof signInSchema>;

interface SignInFormProps {
  onSuccess: (user: User) => void;
  onNeedsVerification: (email: string) => void;
  onForgotPassword: () => void;
  onSwitchToSignUp: () => void;
}

export function SignInForm({
  onSuccess,
  onNeedsVerification,
  onForgotPassword,
  onSwitchToSignUp,
}: SignInFormProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { identifier: "", password: "" },
  });

  const onSubmit = async (values: SignInValues) => {
    setServerError(null);
    try {
      const res = await apiRequest<AuthResponse>("/auth/signin", {
        method: "POST",
        body: JSON.stringify(values),
      });
      onSuccess(res.user);
    } catch (err) {
      if (
        err instanceof ApiClientError &&
        err.code === "ACCOUNT_NOT_VERIFIED" &&
        err.email
      ) {
        onNeedsVerification(err.email);
        return;
      }
      setServerError(
        err instanceof Error ? err.message : "Unable to sign in right now."
      );
    }
  };

  const inputCls =
    "h-12 w-full rounded-2xl border border-neutral-200/80 bg-neutral-50/75 pl-10 pr-4 text-[15px] text-neutral-950 placeholder:text-neutral-400 transition-all focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-4 focus:ring-neutral-950/[0.06] dark:border-zinc-800/90 dark:bg-zinc-900/75 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:border-zinc-200 dark:focus:bg-zinc-900 dark:focus:ring-zinc-100/[0.08]";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div>
        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500 dark:text-zinc-400">
          Username, email, or mobile
        </label>
        <div className="group relative">
          <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 transition-colors group-focus-within:text-neutral-900 dark:text-zinc-400 dark:group-focus-within:text-zinc-100" />
          <input
            type="text"
            autoComplete="username"
            placeholder="you@example.com or +919876543210"
            {...register("identifier")}
            className={inputCls}
          />
        </div>
        {errors.identifier && (
          <p className="mt-1.5 text-xs text-red-700 dark:text-red-400">
            {errors.identifier.message}
          </p>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500 dark:text-zinc-400">
            Password
          </label>
          <button
            type="button"
            onClick={onForgotPassword}
            className="text-xs font-medium text-neutral-600 transition hover:text-neutral-950 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            Forgot password?
          </button>
        </div>
        <div className="group relative">
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 transition-colors group-focus-within:text-neutral-900 dark:text-zinc-400 dark:group-focus-within:text-zinc-100" />
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            {...register("password")}
            className={`${inputCls} pr-11`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-neutral-500 transition hover:text-neutral-700 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {errors.password && (
          <p className="mt-1.5 text-xs text-red-700 dark:text-red-400">
            {errors.password.message}
          </p>
        )}
      </div>

      {serverError && (
        <div className="rounded-2xl border border-red-200/70 bg-red-50/90 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400">
          {serverError}
        </div>
      )}

      <ShimmerButton
        type="submit"
        disabled={isSubmitting}
        borderRadius="16px"
        background="#0A0A0A"
        className="mt-1 h-12 w-full text-[15px] font-semibold tracking-tight shadow-lg shadow-black/10 dark:shadow-black/40"
      >
        <span className="inline-flex items-center justify-center gap-2">
          {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : "Sign In"}
        </span>
      </ShimmerButton>

      <p className="pt-1 text-center text-xs text-neutral-500 dark:text-zinc-400">
        New to Vyaya?{" "}
        <button
          type="button"
          onClick={onSwitchToSignUp}
          className="font-semibold text-neutral-950 underline-offset-4 hover:underline dark:text-zinc-50"
        >
          Create account
        </button>
      </p>
    </form>
  );
}
