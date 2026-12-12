import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { z } from "zod";
import { ApiClientError, apiRequest } from "@/lib/api";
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
  onSwitchToSignUp: () => void;
}

export function SignInForm({
  onSuccess,
  onNeedsVerification,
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

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-neutral-500">
          Username, email, or mobile
        </label>
        <input
          type="text"
          autoComplete="username"
          placeholder="you@example.com or +919876543210"
          {...register("identifier")}
          className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
        />
        {errors.identifier && (
          <p className="mt-1.5 text-xs text-red-600">
            {errors.identifier.message}
          </p>
        )}
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-medium text-neutral-500">
          Password
        </label>
        <div className="relative">
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            {...register("password")}
            className="h-12 w-full rounded-2xl bg-[#F5F5F7] pl-4 pr-12 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-neutral-400 hover:text-neutral-700"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {errors.password && (
          <p className="mt-1.5 text-xs text-red-600">{errors.password.message}</p>
        )}
      </div>

      {serverError && (
        <div className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-600">
          {serverError}
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#0A0A0A] text-[15px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
      >
        {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : "Sign In"}
      </button>

      <p className="pt-2 text-center text-sm text-neutral-500">
        New to Vyaya?{" "}
        <button
          type="button"
          onClick={onSwitchToSignUp}
          className="font-semibold text-neutral-950 underline-offset-4 hover:underline"
        >
          Create account
        </button>
      </p>
    </form>
  );
}
