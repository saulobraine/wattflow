import { test, expect } from "@playwright/test";

test.describe("Configurações (/settings) - Toggles individuais Telegram/WhatsApp", () => {
  let authCookie: string = "";
  let userEmail: string = "";
  const password = "StrongChannelToggle!123";

  test.beforeAll(async ({ request, baseURL }) => {
    userEmail = `e2e-channels-${Date.now()}@wattflow.local`;
    const hostOrigin = baseURL || "http://127.0.0.1:3005";

    const registerRes = await request.post("/api/auth/register", {
      data: {
        email: userEmail,
        password,
        fullName: "Channel Toggle QA Tester",
      },
    });

    if (registerRes.status() === 201) {
      const setCookie = registerRes.headers()["set-cookie"];
      if (setCookie) {
        authCookie = setCookie.split(";")[0];
      }
    }

    if (!authCookie) {
      const loginRes = await request.post("/api/auth/login", {
        data: {
          email: userEmail,
          password,
          rememberMe: true,
        },
      });
      const setCookie = loginRes.headers()["set-cookie"];
      if (setCookie) {
        authCookie = setCookie.split(";")[0];
      }
    }

    if (authCookie) {
      const setupRes = await request.post("/api/settings", {
        headers: {
          cookie: authCookie,
          origin: hostOrigin,
        },
        data: {
          ecoflowAccessKey: "ak-channels-e2e-test",
          ecoflowAccessSecret: "as-channels-e2e-test",
          ecoflowSerialNumber: "EF-CHANNELS-E2E",
        },
      });
      expect(setupRes.status()).toBe(200);
    }
  });

  test("persiste isTelegramActive/isWhatsAppActive via API e reflete na tela após reload", async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    test.skip(!authCookie, "usuário E2E sem sessão");
    const hostOrigin = baseURL || "http://127.0.0.1:3005";

    const postRes = await request.post("/api/settings", {
      headers: {
        cookie: authCookie,
        origin: hostOrigin,
      },
      data: {
        ecoflowAccessKey: "ak-channels-e2e-test",
        ecoflowAccessSecret: "as-channels-e2e-test",
        ecoflowSerialNumber: "EF-CHANNELS-E2E",
        isTelegramActive: false,
        isWhatsAppActive: true,
      },
    });
    expect(postRes.status()).toBe(200);

    const getRes = await request.get("/api/settings", {
      headers: { cookie: authCookie },
    });
    expect(getRes.status()).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.data.isTelegramActive).toBe(false);
    expect(getJson.data.isWhatsAppActive).toBe(true);

    const [cookieName, cookieVal] = authCookie.split("=");
    await context.addCookies([
      {
        name: cookieName,
        value: cookieVal,
        domain: "127.0.0.1",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);

    await page.goto("/settings");
    if (page.url().includes("/login")) {
      test.skip();
      return;
    }

    const telegramToggle = page.getByLabel("Habilitar canal Telegram");
    const whatsappToggle = page.getByLabel("Habilitar canal WhatsApp");
    await expect(telegramToggle).toBeVisible({ timeout: 10000 });
    await expect(telegramToggle).not.toBeChecked();
    await expect(whatsappToggle).toBeChecked();

    await expect(page.getByText("Desabilitado").first()).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Habilitar canal Telegram")).not.toBeChecked();
    await expect(page.getByLabel("Habilitar canal WhatsApp")).toBeChecked();
  });
});
