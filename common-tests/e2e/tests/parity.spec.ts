import fs from "node:fs";
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

const LOCALE = process.env.NEXT_PUBLIC_LOCALE === "en" ? "en" : "es";

const LABELS = {
  es: {
    signIn: "Iniciar sesión",
    welcomePrefix: "Bienvenido,",
    search: "Buscar",
    create: "Crear",
    save: "Guardar",
    edit: "Editar",
    delete: "Eliminar",
    newUser: "Nuevo usuario",
    newClient: "Nuevo cliente",
    newRole: "Nuevo rol",
    auditActionPlaceholder: "Acción",
    eventDetails: "Detalles del evento",
    requestExport: "Solicitar exportación",
    refresh: "Actualizar",
    download: "Descargar",
    completedStatus: "Completado",
    navClients: "Clientes",
    navReports: "Reportes y exportaciones",
    navUsers: "Usuarios",
    navRoles: "Roles y permisos",
    navAuditLogs: "Auditoría",
  },
  en: {
    signIn: "Sign in",
    welcomePrefix: "Welcome back,",
    search: "Search",
    create: "Create",
    save: "Save",
    edit: "Edit",
    delete: "Delete",
    newUser: "New User",
    newClient: "New Client",
    newRole: "New Role",
    auditActionPlaceholder: "Action",
    eventDetails: "Event Details",
    requestExport: "Request Export",
    refresh: "Refresh",
    download: "Download",
    completedStatus: "Completed",
    navClients: "Clients",
    navReports: "Reports & Exports",
    navUsers: "Users",
    navRoles: "Roles & Permissions",
    navAuditLogs: "Audit Logs",
  },
}[LOCALE];

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "superadmin@example.com";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "ChangeMe12345!";

async function searchTable(page: Page, query: string) {
  const searchInput = page.getByRole("searchbox", { name: LABELS.search });
  await searchInput.fill(query);
  await page.getByRole("button", { name: LABELS.search, exact: true }).click();
}

async function openSidebarAdminLink(page: Page, label: string) {
  const userMenuTrigger = page
    .locator('[data-slot="sidebar-footer"] button')
    .first();
  await userMenuTrigger.click();
  await page.getByRole("menuitem", { name: label }).click();
}

async function toggleCheckboxInDialog(dialog: Locator, labelText: string) {
  const label = dialog.locator("label", { hasText: labelText }).first();
  await expect(label).toBeVisible();
  await label.click();
}

test.describe.serial("Full-Stack Backend Interchangeability E2E Parity", () => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const userEmail = `e2e-user-${runId}@example.com`;
  const clientEmail = `e2e-client-${runId}@example.com`;
  const roleKey = `e2e_role_${runId}`;

  let context: BrowserContext;
  let page: Page;
  let runtimeErrors: string[] = [];

  test.beforeAll(async ({ browser, baseURL }) => {
    context = await browser.newContext({
      baseURL: baseURL || process.env.WEB_BASE_URL || "http://localhost:3000",
      acceptDownloads: true,
    });
    page = await context.newPage();

    page.on("pageerror", (err) => {
      runtimeErrors.push(`pageerror: ${err.message}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        runtimeErrors.push(
          `HTTP ${res.status()} ${res.request().method()} ${res.url()}`
        );
      }
    });
  });

  test.beforeEach(() => {
    runtimeErrors = [];
  });

  test.afterEach(async ({}, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus && page) {
      await testInfo.attach("failure-screenshot", {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
    expect(
      runtimeErrors,
      `Unexpected runtime/5xx errors: ${runtimeErrors.join("; ")}`
    ).toEqual([]);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test("1. Auth: login and HttpOnly refresh cookie survives full reload", async () => {
    await page.goto("/login");
    await page.locator("#email").fill(ADMIN_EMAIL);
    await page.locator("#password").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: LABELS.signIn }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      LABELS.welcomePrefix
    );

    // Reload clears in-memory accessToken and forces POST /api/v1/auth/refresh
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      LABELS.welcomePrefix
    );
  });

  test("2. Users: create, edit, soft-delete, and re-create with same email", async () => {
    await openSidebarAdminLink(page, LABELS.navUsers);
    await expect(page).toHaveURL(/\/users/);

    await page.getByRole("button", { name: LABELS.newUser }).click();
    const createUserDialog = page.getByRole("dialog");
    await expect(createUserDialog).toBeVisible();

    await createUserDialog.locator("#user-email").fill(userEmail);
    await createUserDialog.locator("#user-first").fill("E2E");
    await createUserDialog.locator("#user-last").fill("Original");
    await createUserDialog.locator("#user-password").fill("ParityPass123!");
    await toggleCheckboxInDialog(createUserDialog, "Viewer");
    await createUserDialog.getByRole("button", { name: LABELS.create }).click();
    await expect(createUserDialog).toBeHidden();

    await searchTable(page, userEmail);
    const userRow = page.locator("tbody tr", { hasText: userEmail });
    await expect(userRow).toHaveCount(1);
    await expect(userRow).toContainText("E2E Original");

    // Edit user
    await userRow.getByRole("button", { name: LABELS.edit }).click();
    const editUserDialog = page.getByRole("dialog");
    await expect(editUserDialog).toBeVisible();
    await editUserDialog.locator("#edit-first").fill("E2EUpdated");
    await editUserDialog.getByRole("button", { name: LABELS.save }).click();
    await expect(editUserDialog).toBeHidden();
    await expect(userRow).toContainText("E2EUpdated Original");

    // Soft-delete user
    await userRow.getByRole("button", { name: LABELS.delete }).click();
    const deleteUserAlert = page.getByRole("alertdialog");
    await expect(deleteUserAlert).toBeVisible();
    await deleteUserAlert.getByRole("button", { name: LABELS.delete }).click();
    await expect(deleteUserAlert).toBeHidden();
    await expect(page.locator("tbody tr", { hasText: userEmail })).toHaveCount(0);

    // Re-create user with exact same email (verifies .delete.<epoch_ms> liberation)
    await page.getByRole("button", { name: LABELS.newUser }).click();
    const recreateUserDialog = page.getByRole("dialog");
    await expect(recreateUserDialog).toBeVisible();
    await recreateUserDialog.locator("#user-email").fill(userEmail);
    await recreateUserDialog.locator("#user-first").fill("E2ERecreated");
    await recreateUserDialog.locator("#user-last").fill("User");
    await recreateUserDialog.locator("#user-password").fill("ParityPass123!");
    await recreateUserDialog
      .getByRole("button", { name: LABELS.create })
      .click();
    await expect(recreateUserDialog).toBeHidden();

    await searchTable(page, userEmail);
    const recreatedUserRow = page.locator("tbody tr", { hasText: userEmail });
    await expect(recreatedUserRow).toHaveCount(1);
    await expect(recreatedUserRow).toContainText("E2ERecreated User");
  });

  test("3. Clients: create, edit, soft-delete, and re-create with same email", async () => {
    await page.getByRole("link", { name: LABELS.navClients }).click();
    await expect(page).toHaveURL(/\/clients/);

    await page.getByRole("button", { name: LABELS.newClient }).click();
    const createClientDialog = page.getByRole("dialog");
    await expect(createClientDialog).toBeVisible();
    await createClientDialog.locator("#client-name").fill(`Client ${runId}`);
    await createClientDialog.locator("#client-email").fill(clientEmail);
    await createClientDialog.locator("#client-phone").fill("+1-555-0100");
    await createClientDialog.locator("#client-company").fill("Parity Corp");
    await createClientDialog.getByRole("button", { name: LABELS.save }).click();
    await expect(createClientDialog).toBeHidden();

    await searchTable(page, clientEmail);
    const clientRow = page.locator("tbody tr", { hasText: clientEmail });
    await expect(clientRow).toHaveCount(1);
    await expect(clientRow).toContainText(`Client ${runId}`);

    // Edit client
    await clientRow.getByRole("button", { name: LABELS.edit }).click();
    const editClientDialog = page.getByRole("dialog");
    await expect(editClientDialog).toBeVisible();
    await editClientDialog
      .locator("#client-name")
      .fill(`Client Updated ${runId}`);
    await editClientDialog.getByRole("button", { name: LABELS.save }).click();
    await expect(editClientDialog).toBeHidden();
    await expect(clientRow).toContainText(`Client Updated ${runId}`);

    // Soft-delete client
    await clientRow.getByRole("button", { name: LABELS.delete }).click();
    const deleteClientAlert = page.getByRole("alertdialog");
    await expect(deleteClientAlert).toBeVisible();
    await deleteClientAlert.getByRole("button", { name: LABELS.delete }).click();
    await expect(deleteClientAlert).toBeHidden();
    await expect(
      page.locator("tbody tr", { hasText: clientEmail })
    ).toHaveCount(0);

    // Re-create client with exact same email (verifies .delete.<epoch_ms> liberation)
    await page.getByRole("button", { name: LABELS.newClient }).click();
    const recreateClientDialog = page.getByRole("dialog");
    await expect(recreateClientDialog).toBeVisible();
    await recreateClientDialog
      .locator("#client-name")
      .fill(`Client Recreated ${runId}`);
    await recreateClientDialog.locator("#client-email").fill(clientEmail);
    await recreateClientDialog.getByRole("button", { name: LABELS.save }).click();
    await expect(recreateClientDialog).toBeHidden();

    await searchTable(page, clientEmail);
    const recreatedClientRow = page.locator("tbody tr", {
      hasText: clientEmail,
    });
    await expect(recreatedClientRow).toHaveCount(1);
    await expect(recreatedClientRow).toContainText(`Client Recreated ${runId}`);
  });

  test("4. Roles & Permissions: create role, edit permissions, and delete role", async () => {
    await openSidebarAdminLink(page, LABELS.navRoles);
    await expect(page).toHaveURL(/\/roles/);

    await page.getByRole("button", { name: LABELS.newRole }).click();
    const createRoleDialog = page.getByRole("dialog");
    await expect(createRoleDialog).toBeVisible();
    await createRoleDialog.locator("#role-name").fill(roleKey);
    await createRoleDialog.locator("#role-display").fill(`E2E Role ${runId}`);
    await createRoleDialog
      .locator("#role-desc")
      .fill("Temporary E2E role for parity check");
    await toggleCheckboxInDialog(createRoleDialog, "clients:read");
    await toggleCheckboxInDialog(createRoleDialog, "reports:read");
    await createRoleDialog.getByRole("button", { name: LABELS.save }).click();
    await expect(createRoleDialog).toBeHidden();

    await searchTable(page, roleKey);
    const roleRow = page.locator("tbody tr", { hasText: roleKey });
    await expect(roleRow).toHaveCount(1);
    await expect(roleRow).toContainText("2");

    // Edit role permissions (add clients:create -> 3)
    await roleRow.getByRole("button", { name: LABELS.edit }).click();
    const editRoleDialog = page.getByRole("dialog");
    await expect(editRoleDialog).toBeVisible();
    await toggleCheckboxInDialog(editRoleDialog, "clients:create");
    await editRoleDialog.getByRole("button", { name: LABELS.save }).click();
    await expect(editRoleDialog).toBeHidden();
    await expect(roleRow).toContainText("3");

    // Delete temporary role
    await roleRow.getByRole("button", { name: LABELS.delete }).click();
    const deleteRoleAlert = page.getByRole("alertdialog");
    await expect(deleteRoleAlert).toBeVisible();
    await deleteRoleAlert.getByRole("button", { name: LABELS.delete }).click();
    await expect(deleteRoleAlert).toBeHidden();
    await expect(page.locator("tbody tr", { hasText: roleKey })).toHaveCount(0);
  });

  test("5. Audit Logs: filter events and verify USER_DELETED preserves original email", async () => {
    await openSidebarAdminLink(page, LABELS.navAuditLogs);
    await expect(page).toHaveURL(/\/audit-logs/);

    const actionInput = page.getByPlaceholder(LABELS.auditActionPlaceholder);
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/audit-logs") &&
          res.url().includes("action=USER_DELETED") &&
          res.status() === 200
      ),
      actionInput.fill("USER_DELETED"),
    ]);

    const firstAuditRow = page
      .locator("tbody tr", { hasText: "USER_DELETED" })
      .first();
    await expect(firstAuditRow).toBeVisible();

    await firstAuditRow
      .getByRole("button", { name: LABELS.eventDetails })
      .click();
    const auditDrawer = page.getByRole("dialog");
    await expect(auditDrawer).toBeVisible();
    await expect(auditDrawer).toContainText(userEmail);
    await page.keyboard.press("Escape");
    await expect(auditDrawer).toBeHidden();

    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/audit-logs") &&
          res.url().includes("action=CLIENT_CREATED") &&
          res.status() === 200
      ),
      actionInput.fill("CLIENT_CREATED"),
    ]);
    await expect(
      page.locator("tbody tr", { hasText: "CLIENT_CREATED" }).first()
    ).toBeVisible();
  });

  test("6. Reports & Exports: request async CSV export and verify downloaded file", async () => {
    await page.getByRole("link", { name: LABELS.navReports }).click();
    await expect(page).toHaveURL(/\/reports/);

    await expect(
      page.getByRole("button", { name: LABELS.requestExport })
    ).toBeVisible();

    const [createExportRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/reports/exports") &&
          res.request().method() === "POST"
      ),
      page.getByRole("button", { name: LABELS.requestExport }).click(),
    ]);
    expect(createExportRes.status()).toBe(202);
    const createdExport = (await createExportRes.json()) as {
      data?: { id?: string };
    };
    const createdExportId = createdExport.data?.id;
    expect(createdExportId).toBeTruthy();

    let expectedTotal: number | undefined;
    await expect
      .poll(
        async () => {
          const [listRes] = await Promise.all([
            page.waitForResponse(
              (res) =>
                res.url().includes("/reports/exports") &&
                !res.url().includes("/download") &&
                res.request().method() === "GET"
            ),
            page.getByRole("button", { name: LABELS.refresh }).click(),
          ]);
          const body = (await listRes.json()) as {
            data?: Array<{ id: string; status: string }>;
            meta?: { total?: number };
          };
          expectedTotal = body.meta?.total;
          return body.data?.find((item) => item.id === createdExportId)?.status;
        },
        {
          timeout: 30_000,
          intervals: [1000, 1500, 2000, 2500],
        }
      )
      .toBe("completed");

    if (typeof expectedTotal === "number") {
      await expect(page.getByText(`(${expectedTotal} total)`)).toBeVisible();
    }

    const firstExportRow = page.locator("tbody tr").first();
    await expect(firstExportRow).toContainText(LABELS.completedStatus);

    const downloadBtn = firstExportRow.getByRole("button", {
      name: LABELS.download,
    });
    await expect(downloadBtn).toBeEnabled();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.waitForResponse(
        (res) =>
          res.url().includes(`/reports/exports/${createdExportId}/download`) &&
          res.status() === 200
      ),
      downloadBtn.click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/\.csv$/i);
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    if (downloadedPath) {
      const content = fs.readFileSync(downloadedPath, "utf8");
      expect(content.trim().length).toBeGreaterThan(0);
      expect(content).toMatch(/email/i);
      expect(content).toContain(userEmail);
    }
  });
});
