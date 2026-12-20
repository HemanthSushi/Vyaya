import AxeBuilder from "@axe-core/playwright";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const DEFAULT_OTP_LOG =
  "C:\\Users\\Hemanth Sushi\\.gemini\\antigravity\\brain\\e39f5f34-966f-4401-849c-3fe0e25f6bdd\\scratch\\backend_8000.log";

function getOtpLogPath(): string {
  return process.env.VYAYA_OTP_LOG_FILE || DEFAULT_OTP_LOG;
}

async function waitForOtpInLog(
  logPath: string,
  fromOffset: number,
  email: string,
  kind: "signup" | "reset",
  timeoutMs = 15000
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `Vyaya ${kind} OTP for ${escaped} \\([^)]+\\): (\\d{6})`
  );

  while (Date.now() < deadline) {
    if (fs.existsSync(logPath)) {
      const buf = fs.readFileSync(logPath);
      const slice = buf.subarray(fromOffset).toString("utf8");
      const match = slice.match(pattern);
      if (match?.[1]) {
        return match[1];
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${kind} OTP for ${email} in ${logPath}`);
}

async function signInDemo(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Welcome back")).toBeVisible();
  await page
    .getByPlaceholder("you@example.com or +919876543210")
    .fill("vyaya_demo");
  await page.getByPlaceholder("••••••••").fill("VyayaDemo@2026");
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByText("Spent this week")).toBeVisible({ timeout: 15000 });
}

test.describe("Remaining QA Test Gaps (Axe, Keyboard/Focus, Viewports, Auth E2E, PWA Preview)", () => {
  test("Accessibility (axe-core), keyboard & Escape focus checks across Auth, Home, Sheet, Analytics & Settings", async ({
    page,
  }) => {
    const violationsByView: Record<
      string,
      Array<{ id: string; impact?: string | null; targets: string[] }>
    > = {};
    const scanView = async (name: string) => {
      const res = await new AxeBuilder({ page }).analyze();
      if (res.violations.length > 0) {
        violationsByView[name] = res.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          targets: v.nodes.flatMap((n) => n.target.map(String)),
        }));
      }
    };

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByText("Welcome back")).toBeVisible();
    await scanView("SignIn");

    await page.getByRole("button", { name: "Create Account", exact: true }).click();
    await expect(page.getByText("Create your Vyaya")).toBeVisible();
    await page.waitForTimeout(250);
    await scanView("SignUp");

    await page.getByRole("button", { name: "Sign In", exact: true }).first().click();
    await signInDemo(page);
    await scanView("Home");

    // Open Add Transaction Vaul Sheet + verify Escape & focus management + axe
    const addBtn = page.getByRole("button", { name: "Add transaction" });
    await addBtn.click();
    await expect(page.getByRole("button", { name: "Expense" })).toBeVisible();
    await scanView("TransactionSheet");

    // Keyboard tab move + Escape closes Vaul sheet cleanly
    await page.keyboard.press("Tab");
    const activeInSheet = await page.evaluate(() => {
      const active = document.activeElement;
      return Boolean(active && active !== document.body);
    });
    expect(activeInSheet).toBe(true);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Expense" })).toBeHidden({
      timeout: 5000,
    });

    // Analytics + Statement drawer axe
    await page.getByRole("button", { name: "Analytics", exact: true }).click();
    await expect(page.getByRole("button", { name: "Week", exact: true })).toBeVisible({
      timeout: 15000,
    });
    await page.waitForTimeout(250);
    await scanView("Analytics");

    await page
      .getByRole("button", { name: "Analytics options and PDF export" })
      .click();
    await expect(page.getByText("Statement & Display")).toBeVisible();
    await scanView("StatementSheet");
    await page.keyboard.press("Escape");

    // Settings + Profile drawer axe
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByText("Profile details")).toBeVisible();
    await page.waitForTimeout(250);
    await scanView("Settings");

    await page.getByRole("button", { name: /Profile details/i }).click();
    await expect(
      page.getByRole("heading", { name: "Profile details" })
    ).toBeVisible();
    await scanView("ProfileSheet");
    await page.keyboard.press("Escape");

    expect(
      violationsByView,
      `Axe accessibility violations: ${JSON.stringify(violationsByView, null, 2)}`
    ).toEqual({});
  });

  test("360px and 390px viewports have zero horizontal overflow across Home, Sheet, Analytics, Settings", async ({
    page,
  }) => {
    await signInDemo(page);

    for (const width of [360, 390]) {
      const height = width === 360 ? 800 : 844;
      await page.setViewportSize({ width, height });

      // Home Feed
      await page.getByRole("button", { name: "Home", exact: true }).click();
      await expect(page.getByText("Spent this week")).toBeVisible();
      const homeOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
      expect(homeOverflow, `Home overflow at ${width}px`).toBe(0);

      // Add Transaction Sheet
      await page.getByRole("button", { name: "Add transaction" }).click();
      await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
      const sheetOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
      expect(sheetOverflow, `TransactionSheet overflow at ${width}px`).toBe(0);
      await page.getByRole("button", { name: "Cancel" }).click();

      // Analytics
      await page.getByRole("button", { name: "Analytics", exact: true }).click();
      await expect(page.getByRole("button", { name: "Week", exact: true })).toBeVisible({
        timeout: 15000,
      });
      const analyticsOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
      expect(analyticsOverflow, `Analytics overflow at ${width}px`).toBe(0);

      // Settings
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await expect(page.getByText("Profile details")).toBeVisible();
      const settingsOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
      expect(settingsOverflow, `Settings overflow at ${width}px`).toBe(0);
    }
  });

  test("Browser E2E: Sign Up -> console OTP auto-submit -> Sign Out -> Forgot Password reset", async ({
    page,
  }) => {
    const logPath = getOtpLogPath();
    const uniqueSuffix = `${Date.now()}`.slice(-7);
    const email = `e2e_${uniqueSuffix}@example.com`;
    const username = `e2e_${uniqueSuffix}`;
    const mobileLocal = `91${uniqueSuffix}1`.slice(0, 10);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "Create Account", exact: true }).click();

    await page.getByPlaceholder("Aarav Sharma").fill("E2E QA User");
    await page.getByPlaceholder("aarav_s").fill(username);
    await page.getByPlaceholder("aarav@example.com").fill(email);
    await page.getByPlaceholder("9876543210").fill(mobileLocal);
    await page.getByPlaceholder("At least 8 characters").fill("InitialPass#99");

    const offsetBeforeSignup = fs.existsSync(logPath)
      ? fs.statSync(logPath).size
      : 0;
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Enter verification code")).toBeVisible({
      timeout: 10000,
    });

    const signupOtp = await waitForOtpInLog(
      logPath,
      offsetBeforeSignup,
      email,
      "signup"
    );
    await page.locator('input[autocomplete="one-time-code"]').fill(signupOtp);

    // Auto-submit signs user straight into Home Feed
    await expect(page.getByText("Spent this week")).toBeVisible({
      timeout: 15000,
    });

    // Sign out
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page.getByText("Welcome back")).toBeVisible({
      timeout: 10000,
    });

    // Forgot password flow via console OTP
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(page.getByText("Reset password")).toBeVisible();
    await page.getByPlaceholder("you@example.com").fill(email);

    const offsetBeforeReset = fs.existsSync(logPath)
      ? fs.statSync(logPath).size
      : 0;
    await page.getByRole("button", { name: "Send Reset Code" }).click();
    await expect(page.getByText("Enter code & new password")).toBeVisible({
      timeout: 10000,
    });

    const resetOtp = await waitForOtpInLog(
      logPath,
      offsetBeforeReset,
      email,
      "reset"
    );
    await page.locator('input[autocomplete="one-time-code"]').fill(resetOtp);
    await page
      .getByPlaceholder("At least 8 characters")
      .fill("UpdatedPass#99");
    await page
      .getByRole("button", { name: "Update Password & Sign In" })
      .click();

    await expect(
      page.getByRole("button", { name: "Home", exact: true })
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.getByText("Spent this week")).toBeVisible({
      timeout: 15000,
    });
  });
});

test.describe("PWA Install & Offline via vite preview", () => {
  let previewProc: ChildProcess | null = null;
  const previewOrigin = "http://127.0.0.1:4173";

  test.beforeAll(async () => {
    const frontendDir = path.resolve(process.cwd());
    const distManifest = path.join(frontendDir, "dist", "manifest.webmanifest");
    const viteBin = path.join(frontendDir, "node_modules", "vite", "bin", "vite.js");
    if (!fs.existsSync(distManifest)) {
      execFileSync(process.execPath, [viteBin, "build"], {
        cwd: frontendDir,
        stdio: "inherit",
      });
    }

    previewProc = spawn(
      process.execPath,
      [viteBin, "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"],
      { cwd: frontendDir, stdio: "ignore", shell: false }
    );

    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${previewOrigin}/manifest.webmanifest`);
        if (res.ok) break;
      } catch {
        // retry until preview listens
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  });

  test.afterAll(() => {
    if (previewProc?.pid) {
      try {
        execFileSync("taskkill", ["/T", "/F", "/PID", String(previewProc.pid)], {
          stdio: "ignore",
        });
      } catch {
        previewProc.kill();
      }
    }
  });

  test("serves valid manifest, registers active Workbox service worker, and renders precached shell offline", async ({
    page,
    context,
  }) => {
    const manifestRes = await page.request.get(
      `${previewOrigin}/manifest.webmanifest`
    );
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      display: string;
      icons: Array<{ src: string; sizes: string }>;
    };
    expect(manifest.name).toContain("Vyaya");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    await page.goto(previewOrigin, { waitUntil: "networkidle" });
    await expect(page.getByText("Welcome back")).toBeVisible();

    // Wait for Workbox SW registration and reload so it controls the client
    const swReady = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swReady).toBe(true);

    await page.reload({ waitUntil: "networkidle" });
    const hasController = await page.evaluate(() =>
      Boolean(navigator.serviceWorker.controller)
    );
    expect(hasController).toBe(true);

    // Go offline and verify precached app shell loads without network
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText("Welcome back")).toBeVisible({
      timeout: 10000,
    });
    await context.setOffline(false);
  });
});
