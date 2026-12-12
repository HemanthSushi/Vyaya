import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { z } from "zod";
import { apiRequest } from "@/lib/api";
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
  onSwitchToSignIn: () => void;
}

export function SignUpForm({ onOtpSent, onSwitchToSignIn }: SignUpFormProps) {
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

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-neutral-500">
          Full name
        </label>
        <input
          type="text"
          autoComplete="name"
          placeholder="Aarav Sharma"
          {...register("fullname")}
          className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
        />
        {errors.fullname && (
          <p className="mt-1 text-xs text-red-600">{errors.fullname.message}</p>
        )}
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-medium text-neutral-500">
          Username
        </label>
        <input
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          placeholder="aarav_s"
          {...register("username")}
          className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
        />
        {errors.username && (
          <p className="mt-1 text-xs text-red-600">{errors.username.message}</p>
        )}
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-medium text-neutral-500">
          Email
        </label>
        <input
          type="email"
          autoComplete="email"
          placeholder="aarav@example.com"
          {...register("email")}
          className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
        />
        {errors.email && (
          <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
        )}
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-medium text-neutral-500">
          Mobile number
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="tel"
            aria-label="Country code"
            placeholder="+91"
            {...register("countryCode")}
            className="h-12 w-20 shrink-0 rounded-2xl bg-[#F5F5F7] px-3 text-center text-[15px] font-medium text-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
          />
          <input
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="9876543210"
            {...register("mobileLocal")}
            className="h-12 w-full rounded-2xl bg-[#F5F5F7] px-4 text-[15px] text-neutral-950 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950"
          />
        </div>
        {(errors.countryCode || errors.mobileLocal) && (
          <p className="mt-1 text-xs text-red-600">
            {errors.countryCode?.message || errors.mobileLocal?.message}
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
            autoComplete="new-password"
            placeholder="At least 8 characters"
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
          <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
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
        {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : "Continue"}
      </button>

      <p className="pt-2 text-center text-sm text-neutral-500">
        Already have an account?{" "}
        <button
          type="button"
          onClick={onSwitchToSignIn}
          className="font-semibold text-neutral-950 underline-offset-4 hover:underline"
        >
          Sign In
        </button>
      </p>
    </form>
  );
}
