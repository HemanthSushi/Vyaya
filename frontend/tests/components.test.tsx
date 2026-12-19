import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { formatMoney, splitMoneyParts, getCurrencySymbol } from "@/lib/currency";
import { NumericKeypad, applyKeypadInput } from "@/components/transactions/NumericKeypad";
import { SignInForm } from "@/components/auth/SignInForm";
import { SignUpForm } from "@/components/auth/SignUpForm";
import { DeleteAccountSheet } from "@/components/settings/DeleteAccountSheet";
import { TransactionSheet } from "@/components/transactions/TransactionSheet";
import {
  AUTH_USER_QUERY_KEY,
  AuthProvider,
  USER_HINT_STORAGE_KEY,
  useAuth,
} from "@/hooks/useAuth";
import { TRANSACTIONS_KEY_PREFIX, useCreateTransaction } from "@/hooks/useTransactions";
import type { TransactionFeedResponse, User } from "@/types/api";

const apiRequestMock = vi.fn();

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    apiRequest: (...args: unknown[]) => apiRequestMock(...args),
  };
});

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u-1",
    username: "vyaya_qa",
    fullname: "QA User",
    email: "qa@example.com",
    mobile_number: "+919999999999",
    is_verified: true,
    primary_currency: "INR",
    secondary_currency: "USD",
    last_login_at: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function createWrapper(qc?: QueryClient) {
  const client =
    qc ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  return {
    client,
    Wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

beforeEach(() => {
  apiRequestMock.mockReset();
  localStorage.clear();
});

describe("Currency helpers", () => {
  it("formats INR and USD cleanly and handles invalid codes gracefully", () => {
    expect(getCurrencySymbol("INR")).toBe("₹");
    expect(getCurrencySymbol("USD")).toBe("$");
    expect(formatMoney(1500, "INR")).toContain("1,500.00");
    expect(splitMoneyParts(292.5, "USD").symbol).toBe("$");
    expect(formatMoney(10, "INVALID")).toContain("10.00");
  });
});

describe("NumericKeypad", () => {
  it("renders native buttons without an <input> element and prevents duplicate decimals", () => {
    const onKeyPress = vi.fn();
    const { container } = render(<NumericKeypad onKeyPress={onKeyPress} />);
    expect(container.querySelectorAll("input").length).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "1" }));
    fireEvent.click(screen.getByRole("button", { name: "Decimal point" }));
    fireEvent.click(screen.getByRole("button", { name: "Backspace" }));
    expect(onKeyPress).toHaveBeenCalledTimes(3);

    expect(applyKeypadInput("0", "5")).toBe("5");
    expect(applyKeypadInput("12.3", ".")).toBe("12.3");
    expect(applyKeypadInput("12.34", "5")).toBe("12.34");
    expect(applyKeypadInput("9", "backspace")).toBe("0");
  });
});

describe("SignInForm & SignUpForm", () => {
  it("validates empty SignIn inputs and toggles password visibility", async () => {
    const user = userEvent.setup();
    render(
      <SignInForm
        onSuccess={vi.fn()}
        onNeedsVerification={vi.fn()}
        onForgotPassword={vi.fn()}
        onSwitchToSignUp={vi.fn()}
      />
    );

    const pwBtn = screen.getByRole("button", { name: "Show password" });
    await user.click(pwBtn);
    expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign In" }));
    expect(
      await screen.findByText(/Enter your username, email, or mobile number/i)
    ).toBeInTheDocument();
  });

  it("allows editing international country code and validates SignUp fields", async () => {
    const user = userEvent.setup();
    render(<SignUpForm onOtpSent={vi.fn()} />);

    const cc = screen.getByRole("textbox", { name: "Country code" });
    await user.clear(cc);
    await user.type(cc, "+44");
    expect(cc).toHaveValue("+44");

    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      await screen.findByText(/Full name must be at least 2 characters/i)
    ).toBeInTheDocument();
  });
});

describe("DeleteAccountSheet", () => {
  it("requires current password and surfaces server errors", async () => {
    const user = userEvent.setup();
    apiRequestMock.mockRejectedValueOnce(new Error("Current password is incorrect."));
    const { Wrapper } = createWrapper();
    render(
      <Wrapper>
        <DeleteAccountSheet open={true} onOpenChange={vi.fn()} />
      </Wrapper>
    );

    const submit = screen.getByRole("button", { name: "Permanently Delete Account" });
    expect(submit).toBeDisabled();

    const input = screen.getByPlaceholderText("Enter your current password");
    await user.type(input, "wrongpass");
    expect(submit).toBeEnabled();
    await user.click(submit);

    expect(await screen.findByText("Current password is incorrect.")).toBeInTheDocument();
  });
});

describe("Risk 9: Optimistic UI rollback & double-tap Save", () => {
  it("rolls back optimistic feed update when POST /transactions fails", async () => {
    const { client, Wrapper } = createWrapper();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const feedKey = [...TRANSACTIONS_KEY_PREFIX, "feed", tz];
    const initialFeed: TransactionFeedResponse = {
      primary_currency: "INR",
      secondary_currency: "USD",
      weekly_spent: "100.00",
      weekly_spent_secondary: "1.20",
      weekly_income: "0.00",
      total_count: 1,
      has_more: false,
      days: [
        {
          date: "2026-12-13",
          label: "Today",
          expense_total_primary: "100.00",
          income_total_primary: "0.00",
          transactions: [],
        },
      ],
    };
    client.setQueryData(feedKey, initialFeed);

    apiRequestMock.mockRejectedValueOnce(new Error("Server 500"));

    function Harness() {
      const m = useCreateTransaction();
      return (
        <button
          onClick={() =>
            m.mutate({
              type: "expense",
              category_id: "cat-1",
              account_id: null,
              base_amount: "50.00",
              base_currency: "INR",
              secondary_currency: "USD",
              note: "Test",
              transacted_at: new Date().toISOString(),
              _meta: {
                user: makeUser(),
                category: {
                  id: "cat-1",
                  name: "Coffee",
                  emoji: "☕",
                  type: "expense",
                  created_at: "",
                },
                account: null,
                rate: 0.012,
              },
            })
          }
        >
          Trigger
        </button>
      );
    }

    render(
      <Wrapper>
        <Harness />
      </Wrapper>
    );
    fireEvent.click(screen.getByText("Trigger"));

    await waitFor(() => {
      const current = client.getQueryData<TransactionFeedResponse>(feedKey);
      expect(current?.weekly_spent).toBe("100.00");
      expect(current?.total_count).toBe(1);
    });
  });

  it("Risk 9 check: double-tapping Save in TransactionSheet must not submit twice", async () => {
    const user = makeUser();
    const { client, Wrapper } = createWrapper();
    const categories = [
      { id: "cat-1", name: "Coffee", emoji: "☕", type: "expense" as const, created_at: "" },
    ];
    client.setQueryData(AUTH_USER_QUERY_KEY, user);
    client.setQueryData(["categories", "all"], categories);
    client.setQueryData(["accounts"], []);
    client.setQueryData(["currency-rate", "INR", "USD"], {
      from_currency: "INR",
      to_currency: "USD",
      rate: "0.012",
      rate_date: "2026-12-13",
      is_fallback: false,
    });

    apiRequestMock.mockImplementation(async (path: string) => {
      if (path === "/auth/me") return user;
      if (path.startsWith("/categories")) return categories;
      if (path === "/accounts") return [];
      if (path.startsWith("/currencies/rate")) {
        return {
          from_currency: "INR",
          to_currency: "USD",
          rate: "0.012",
          rate_date: "2026-12-13",
          is_fallback: false,
        };
      }
      return {};
    });

    render(
      <Wrapper>
        <AuthProvider>
          <TransactionSheet open={true} onOpenChange={vi.fn()} />
        </AuthProvider>
      </Wrapper>
    );

    await screen.findByText(/Coffee/);
    const btn5 = screen.getByRole("button", { name: "5" });
    fireEvent.click(btn5);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    });
    const saveBtn = screen.getByRole("button", { name: "Save" });
    // Rapid double tap before React re-render
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    await waitFor(() => {
      const postCalls = apiRequestMock.mock.calls.filter(
        (c) => c[0] === "/transactions"
      );
      expect(postCalls.length).toBe(1);
    });
  });
});

describe("M-4: Home Feed pagination beyond 60 entries", () => {
  it("loads earlier transactions via offset when has_more is true", async () => {
    const { HomePage } = await import("@/pages/HomePage");
    const user = makeUser();
    const { client, Wrapper } = createWrapper();
    client.setQueryData(AUTH_USER_QUERY_KEY, user);
    client.setQueryData(["accounts"], []);
    client.setQueryData(["categories", "all"], []);

    const page1: TransactionFeedResponse = {
      primary_currency: "INR",
      secondary_currency: "USD",
      weekly_spent: "150.00",
      weekly_spent_secondary: "1.80",
      weekly_income: "0.00",
      total_count: 2,
      has_more: true,
      days: [
        {
          date: "2026-12-19",
          label: "Today",
          expense_total_primary: "150.00",
          income_total_primary: "0.00",
          transactions: [
            {
              id: "tx-page-1",
              type: "expense",
              account_id: null,
              account_name: null,
              account_icon: null,
              category_id: "cat-1",
              category_name: "Coffee",
              category_emoji: "☕",
              base_amount: "150.00",
              base_currency: "INR",
              converted_amount: "1.8000",
              secondary_currency: "USD",
              exchange_rate_used: "0.01200000",
              display_amount: "150.00",
              display_currency: "INR",
              display_secondary_amount: "1.80",
              display_secondary_currency: "USD",
              note: "Morning coffee",
              transacted_at: "2026-12-19T10:00:00Z",
              created_at: "2026-12-19T10:00:00Z",
            },
          ],
        },
      ],
    };

    const page2: TransactionFeedResponse = {
      primary_currency: "INR",
      secondary_currency: "USD",
      weekly_spent: "150.00",
      weekly_spent_secondary: "1.80",
      weekly_income: "0.00",
      total_count: 2,
      has_more: false,
      days: [
        {
          date: "2026-10-01",
          label: "Oct 1",
          expense_total_primary: "300.00",
          income_total_primary: "0.00",
          transactions: [
            {
              id: "tx-page-2",
              type: "expense",
              account_id: null,
              account_name: null,
              account_icon: null,
              category_id: "cat-2",
              category_name: "Groceries",
              category_emoji: "🥑",
              base_amount: "300.00",
              base_currency: "INR",
              converted_amount: "3.6000",
              secondary_currency: "USD",
              exchange_rate_used: "0.01200000",
              display_amount: "300.00",
              display_currency: "INR",
              display_secondary_amount: "3.60",
              display_secondary_currency: "USD",
              note: "Older entry",
              transacted_at: "2026-10-01T10:00:00Z",
              created_at: "2026-10-01T10:00:00Z",
            },
          ],
        },
      ],
    };

    apiRequestMock.mockImplementation(async (path: string) => {
      if (path === "/auth/me") return user;
      if (path === "/accounts") return [];
      if (path.startsWith("/categories")) return [];
      if (path.includes("offset=1")) return page2;
      if (path.startsWith("/transactions")) return page1;
      return {};
    });

    render(
      <Wrapper>
        <AuthProvider>
          <HomePage />
        </AuthProvider>
      </Wrapper>
    );

    await screen.findByText("Coffee");
    const moreBtn = await screen.findByRole("button", { name: /show earlier/i });
    fireEvent.click(moreBtn);
    await screen.findByText("Groceries");
    expect(screen.queryByRole("button", { name: /show earlier/i })).not.toBeInTheDocument();
  });
});

describe("M-5: Exact decimal arithmetic without IEEE-754 float precision loss", () => {
  it("preserves exact minor units in optimistic feed totals beyond Number.MAX_SAFE_INTEGER cents", async () => {
    const user = makeUser();
    const { client, Wrapper } = createWrapper();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const feedKey = [...TRANSACTIONS_KEY_PREFIX, "feed", tz] as const;
    client.setQueryData<TransactionFeedResponse>(feedKey, {
      primary_currency: "INR",
      secondary_currency: "USD",
      weekly_spent: "900719925474099.01",
      weekly_spent_secondary: "100.00",
      weekly_income: "0.00",
      total_count: 1,
      has_more: false,
      days: [],
    });

    apiRequestMock.mockImplementation(() => new Promise(() => {}));

    function Harness() {
      const m = useCreateTransaction();
      return (
        <button
          onClick={() =>
            m.mutate({
              type: "expense",
              category_id: "cat-1",
              account_id: null,
              base_amount: "0.02",
              base_currency: "INR",
              secondary_currency: "USD",
              note: "Exact decimal",
              transacted_at: new Date().toISOString(),
              _meta: {
                user,
                category: {
                  id: "cat-1",
                  name: "Coffee",
                  emoji: "☕",
                  type: "expense",
                  created_at: "",
                },
                account: null,
                rate: 0.012,
              },
            })
          }
        >
          AddExact
        </button>
      );
    }

    render(
      <Wrapper>
        <Harness />
      </Wrapper>
    );
    fireEvent.click(screen.getByText("AddExact"));

    await waitFor(() => {
      const current = client.getQueryData<TransactionFeedResponse>(feedKey);
      expect(current?.weekly_spent).toBe("900719925474099.03");
    });
  });
});

describe("Risk 10: Logout clears localStorage user hint and React Query cache", () => {
  it("removes vyaya_user_hint and clears cached queries on logout", async () => {
    const user = makeUser();
    localStorage.setItem(USER_HINT_STORAGE_KEY, JSON.stringify(user));
    apiRequestMock.mockImplementation(async (path: string) => {
      if (path === "/auth/me") return user;
      if (path === "/auth/logout") return { message: "ok" };
      return {};
    });

    const { client, Wrapper } = createWrapper();
    client.setQueryData(["transactions", "feed", "UTC"], { total_count: 99 });

    function AuthHarness() {
      const auth = useAuth();
      return (
        <div>
          <span>{auth.user ? auth.user.username : "signed-out"}</span>
          <button onClick={() => void auth.logout()}>Logout</button>
        </div>
      );
    }

    render(
      <Wrapper>
        <AuthProvider>
          <AuthHarness />
        </AuthProvider>
      </Wrapper>
    );

    expect(await screen.findByText("vyaya_qa")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Logout"));

    await waitFor(() => {
      expect(screen.getByText("signed-out")).toBeInTheDocument();
      expect(localStorage.getItem(USER_HINT_STORAGE_KEY)).toBeNull();
      expect(client.getQueryData(["transactions", "feed", "UTC"])).toBeUndefined();
    });
  });
});
