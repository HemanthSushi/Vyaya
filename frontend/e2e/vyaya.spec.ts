import { expect, test } from "@playwright/test";

test.describe("Vyaya E2E Flows, Mobile Viewports, Theme, Accessibility & Risk Checks", () => {
  test("Auth screen layout, accessibility, and mobile overflow at 360px & 390px", async ({
    page,
  }) => {
    for (const vp of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/");

      await expect(
        page.getByRole("heading", { name: "Welcome back" })
      ).toBeVisible();
      await expect(page.getByAltText("Vyaya")).toBeVisible();

      // Check viewport-fit=cover & zero horizontal overflow on Sign In
      const metaViewport = await page
        .locator('meta[name="viewport"]')
        .getAttribute("content");
      expect(metaViewport).toContain("viewport-fit=cover");

      const signInOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(signInOverflow).toBe(false);

      // Switch to Create Account and verify zero horizontal and vertical scroll at 390x844
      await page.getByRole("button", { name: "Create Account", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Create your Vyaya" })
      ).toBeVisible();
      const signUpOverflowX = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(signUpOverflowX).toBe(false);
      if (vp.width === 390) {
        const signUpOverflowY = await page.evaluate(
          () => document.documentElement.scrollHeight > document.documentElement.clientHeight
        );
        expect(signUpOverflowY).toBe(false);
      }
      // Reset back to Sign In pill for next viewport iteration
      await page.getByRole("button", { name: "Sign In" }).first().click();
    }
  });

  test("Demo account Sign In -> Home Feed -> Analytics -> Settings -> Theme -> Logout", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await page
      .getByPlaceholder("you@example.com or +919876543210")
      .fill("vyaya_demo");
    await page.getByPlaceholder("••••••••").fill("VyayaDemo@2026");
    await page.locator("form").getByRole("button", { name: "Sign In" }).click();

    // Home feed loads seeded 160-day demo data
    await expect(page.getByText("Spent this week")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("Today")).toBeVisible();
    await expect(page.getByText("Yesterday")).toBeVisible();

    // Verify safe-area bottom nav & accessibility buttons
    const nav = page.locator("nav");
    await expect(nav).toHaveClass(/pb-safe/);
    await expect(
      page.getByRole("button", { name: "Add transaction" })
    ).toBeVisible();

    // Analytics tab + period switching + PDF export drawer
    await page.getByRole("button", { name: "Analytics" }).click();
    await expect(page.getByText(/Total spent this week/i)).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Month" }).click();
    await expect(page.getByText(/Total spent this month/i)).toBeVisible();
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(page.getByText(/Total spent ·/i)).toBeVisible();

    await page
      .getByRole("button", { name: "Analytics options and PDF export" })
      .click();
    await expect(page.getByText("Monthly PDF Statement")).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PDF" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^vyaya-statement-\d{4}-\d{2}\.pdf$/);

    // Settings tab + Theme toggle + Profile & Delete Account dialog accessibility
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByText("Aarav Sharma")).toBeVisible();
    await expect(page.getByText("Vyaya v0.1.0")).toBeVisible();

    const themeBtn = page.getByRole("button", { name: /Switch to dark theme/i });
    await themeBtn.click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const isDarkAfterToggle = await page.evaluate(() =>
      localStorage.getItem("vyaya_theme")
    );
    expect(isDarkAfterToggle).toBe("dark");
    // Toggle back to light theme cleanly
    await page.getByRole("button", { name: /Switch to light theme/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Verify Delete Account sheet opens and requires password
    await page.getByRole("button", { name: "Delete Account" }).click();
    await expect(
      page.getByRole("heading", { name: "Delete account" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Permanently Delete Account" })
    ).toBeDisabled();
    await page.getByRole("button", { name: "Cancel" }).click();

    // Sign out clears localStorage vyaya_user_hint and returns to Welcome back
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(
      page.getByRole("heading", { name: "Welcome back" })
    ).toBeVisible({ timeout: 10_000 });
    const hintAfterLogout = await page.evaluate(() =>
      localStorage.getItem("vyaya_user_hint")
    );
    expect(hintAfterLogout).toBeNull();
  });

  test("Add Transaction keypad persists expense via POST /transactions (C-1 regression)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await page
      .getByPlaceholder("you@example.com or +919876543210")
      .fill("vyaya_demo");
    await page.getByPlaceholder("••••••••").fill("VyayaDemo@2026");
    await page.locator("form").getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText("Spent this week")).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Add transaction" }).click();
    await expect(page.getByRole("button", { name: "5" })).toBeVisible();

    const responsePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/transactions") &&
        res.request().method() === "POST"
    );
    await page.getByRole("button", { name: "5" }).click();
    await page.getByRole("button", { name: "0" }).click();
    await page.getByRole("button", { name: "Save" }).click();

    const postRes = await responsePromise;
    expect(postRes.status()).toBe(201);

    // H-4: Vite /api proxy forwards Origin; spoofed cross-site Origin via proxy returns 403
    const evilProxyRes = await page.request.post(
      "http://127.0.0.1:5173/api/v1/accounts",
      {
        headers: { Origin: "https://evil.example" },
        data: {
          name: "CSRFBlocked",
          type: "cash",
          icon: "💵",
          initial_balance: "10.00",
        },
      }
    );
    expect(evilProxyRes.status()).toBe(403);
  });
});
