import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AtSign,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  User as UserIcon,
} from "lucide-react";
import { z } from "zod";
import { apiRequest } from "@/lib/api";
import { ShimmerButton } from "@/registry/magicui/shimmer-button";
import type { SignUpResponse } from "@/types/api";

const signUpSchema = z.object({
  fullname: z.string().trim().min(2, "Full name must be at least 2 characters"),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9_]{3,30}$/,
      "3–30 chars using letters, numbers, or underscores"
    ),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  countryCode: z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{0,3}$/, "Valid country code (e.g. +91)"),
  mobileLocal: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s\-()]/g, ""))
    .refine((v) => /^\d{6,14}$/.test(v), "Enter a valid mobile number"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long"),
});

type SignUpValues = z.infer<typeof signUpSchema>;

interface SignUpFormProps {
  onOtpSent: (email: string) => void;
}

export function SignUpForm({ onOtpSent }: SignUpFormProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      fullname: "",
      username: "",
      email: "",
      countryCode: "+91",
      mobileLocal: "",
      password: "",
    },
  });

  const onSubmit = async (values: SignUpValues) => {
    setServerError(null);
    const dial = values.countryCode.startsWith("+")
      ? values.countryCode
      : `+${values.countryCode}`;
    const mobile_number = `${dial}${values.mobileLocal}`;

    try {
      const res = await apiRequest<SignUpResponse>("/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          fullname: values.fullname,
          username: values.username,
          email: values.email,
          mobile_number,
          password: values.password,
        }),
      });
      onOtpSent(res.email);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Could not create account."
      );
    }
  };

  const inputCls =
    "h-10 w-full rounded-xl border border-neutral-200/80 bg-neutral-50/75 pl-9 pr-3 text-[14px] text-neutral-950 placeholder:text-neutral-400 transition-all focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-4 focus:ring-neutral-950/[0.06] dark:border-zinc-800/90 dark:bg-zinc-900/75 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:border-zinc-200 dark:focus:bg-zinc-900 dark:focus:ring-zinc-100/[0.08]";
  const labelCls =
    "mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400 dark:text-zinc-500";
  const iconCls =
    "pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400 transition-colors group-focus-within:text-neutral-900 dark:text-zinc-500 dark:group-focus-within:text-zinc-100";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-2.5" noValidate>
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className={labelCls}>Full name</label>
          <div className="group relative">
            <UserIcon className={iconCls} />
            <input
              type="text"
              autoComplete="name"
              placeholder="Aarav Sharma"
              {...register("fullname")}
              className={inputCls}
            />
          </div>
          {errors.fullname && (
            <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
              {errors.fullname.message}
            </p>
          )}
        </div>

        <div>
          <label className={labelCls}>Username</label>
          <div className="group relative">
            <AtSign className={iconCls} />
            <input
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              placeholder="aarav_s"
              {...register("username")}
              className={inputCls}
            />
          </div>
          {errors.username && (
            <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
              {errors.username.message}
            </p>
          )}
        </div>
      </div>

      <div>
        <label className={labelCls}>Email</label>
        <div className="group relative">
          <Mail className={iconCls} />
          <input
            type="email"
            autoComplete="email"
            placeholder="aarav@example.com"
            {...register("email")}
            className={inputCls}
          />
        </div>
        {errors.email && (
          <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
            {errors.email.message}
          </p>
        )}
      </div>

      <div>
        <label className={labelCls}>Mobile number</label>
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="tel"
            aria-label="Country code"
            placeholder="+91"
            {...register("countryCode")}
            className="h-10 w-18 shrink-0 rounded-xl border border-neutral-200/80 bg-neutral-50/75 px-2 text-center text-[14px] font-medium text-neutral-950 transition-all focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-4 focus:ring-neutral-950/[0.06] dark:border-zinc-800/90 dark:bg-zinc-900/75 dark:text-zinc-50 dark:focus:border-zinc-200 dark:focus:bg-zinc-900 dark:focus:ring-zinc-100/[0.08]"
          />
          <input
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="9876543210"
            {...register("mobileLocal")}
            className="h-10 w-full rounded-xl border border-neutral-200/80 bg-neutral-50/75 px-3 text-[14px] text-neutral-950 placeholder:text-neutral-400 transition-all focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-4 focus:ring-neutral-950/[0.06] dark:border-zinc-800/90 dark:bg-zinc-900/75 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:border-zinc-200 dark:focus:bg-zinc-900 dark:focus:ring-zinc-100/[0.08]"
          />
        </div>
        {(errors.countryCode || errors.mobileLocal) && (
          <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
            {errors.countryCode?.message || errors.mobileLocal?.message}
          </p>
        )}
      </div>

      <div>
        <label className={labelCls}>Password</label>
        <div className="group relative">
          <Lock className={iconCls} />
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            {...register("password")}
            className={`${inputCls} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 transition hover:text-neutral-700 dark:text-zinc-500 dark:hover:text-zinc-200"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {errors.password && (
          <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
            {errors.password.message}
          </p>
        )}
      </div>

      {serverError && (
        <div className="rounded-xl border border-red-200/70 bg-red-50/90 px-3.5 py-2.5 text-xs font-medium text-red-600 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400">
          {serverError}
        </div>
      )}

      <ShimmerButton
        type="submit"
        disabled={isSubmitting}
        borderRadius="14px"
        background="#0A0A0A"
        className="mt-1 h-11 w-full text-[14px] font-semibold tracking-tight shadow-lg shadow-black/10 dark:shadow-black/40"
      >
        <span className="inline-flex items-center justify-center gap-2">
          {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continue"}
        </span>
      </ShimmerButton>
    </form>
  );
}
