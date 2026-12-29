import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { STANDALONE_COLLECTION_ID } from "../store/defaults";
import { useWorkbenchStore } from "../store/useWorkbenchStore";

const initialState = useWorkbenchStore.getState();

describe("App — Velloz Stitch Workbench Integration", () => {
  beforeEach(() => {
    window.localStorage?.clear();
    useWorkbenchStore.setState(initialState, true);
    document.documentElement.dataset.theme = "light";
  });

  it("starts completely empty with pure vector Pingo mascot and zero raster images", () => {
    const { container } = render(<App />);

    expect(screen.getByRole("navigation", { name: "Primary Navigation" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Collections" })).toBeInTheDocument();
    expect(screen.getByText("No collections yet")).toBeInTheDocument();
    expect(screen.getByText("Ready to explore your APIs")).toBeInTheDocument();

    // Pure vector mascot guarantee across entire app
    expect(container.querySelectorAll('svg[role="img"]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector("img")).toBeNull();

    // Console empty state when expanded
    fireEvent.click(screen.getByRole("button", { name: "Expand console" }));
    expect(screen.getByText("No console output yet")).toBeInTheDocument();
  });

  it("navigates across all 6 IconRail views cleanly in empty state and hides sidebar toggle when not applicable", async () => {
    render(<App />);

    // AI Assistant removed
    expect(screen.queryByRole("button", { name: /Postbot AI/i })).not.toBeInTheDocument();
    // Collections has collapsible sidebar
    expect(screen.getByRole("button", { name: /Collapse sidebar/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Environments" }));
    expect(screen.getByRole("heading", { name: "Environments" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Collapse sidebar|Expand sidebar/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mocks" }));
    expect(screen.getByRole("heading", { name: "Mock Servers" })).toBeInTheDocument();
    expect(screen.getByText("No mock servers yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Collapse sidebar|Expand sidebar/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "History" }));
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Collapse sidebar|Expand sidebar/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Runner" }));
    expect(screen.getByRole("heading", { name: "Run Suites" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collapse sidebar/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "MCP Server" }));
    expect(await screen.findByRole("heading", { name: /MCP Tools/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Collapse sidebar|Expand sidebar/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collections" }));
    expect(screen.getByRole("heading", { name: "Collections" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collapse sidebar/i })).toBeInTheDocument();
  });

  it("opens and Escape-closes Command Palette, Variables Inspector, Import, Env Switcher, and Settings dialogs", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Global search" }));
    expect(screen.getByRole("dialog", { name: "Command Palette" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Command Palette" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Variables quick inspector" }));
    expect(screen.getByRole("dialog", { name: "Variables Inspector" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /^Import$/i }));
    expect(screen.getByRole("dialog", { name: /Import/i })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /No Env/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "Workspace settings" }));
    expect(screen.getByRole("dialog", { name: "Workspace Settings" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
  });

  it("confirms closing unsaved tabs on Cmd+W and closes saved tabs immediately", () => {
    render(<App />);
    act(() => {
      const t1 = useWorkbenchStore.getState().openNewTab("http", "Tab One");
      useWorkbenchStore.getState().openNewTab("http", "Tab Two");
      // Mark Tab One as saved (clean), keep Tab Two dirty
      useWorkbenchStore.setState((s) => ({
        tabs: s.tabs.map((t) => (t.id === t1.id ? { ...t, dirty: false } : t)),
      }));
    });
    expect(useWorkbenchStore.getState().tabs).toHaveLength(2);

    // Cmd+W on dirty Tab Two opens confirmation dialog; Cancel keeps it
    fireEvent.keyDown(window, { key: "w", metaKey: true });
    const dlg = screen.getByRole("alertdialog");
    expect(within(dlg).getByText(/Unsaved changes in "Tab Two"/i)).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancel" }));
    expect(useWorkbenchStore.getState().tabs).toHaveLength(2);

    // Cmd+W again -> Don't Save closes Tab Two
    fireEvent.keyDown(window, { key: "w", metaKey: true });
    const dlg2 = screen.getByRole("alertdialog");
    fireEvent.click(within(dlg2).getByRole("button", { name: "Don't Save" }));
    expect(useWorkbenchStore.getState().tabs).toHaveLength(1);
    expect(useWorkbenchStore.getState().tabs[0].title).toBe("Tab One");

    // Cmd+W on clean Tab One closes immediately without dialog
    fireEvent.keyDown(window, { key: "w", metaKey: true });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(useWorkbenchStore.getState().tabs).toHaveLength(0);
  });

  it("toggles Dark/Light mode and switches Response Layout", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Toggle color theme" }));
    expect(useWorkbenchStore.getState().theme).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "Layout preferences" }));
    fireEvent.click(screen.getByRole("button", { name: /^Right$/i }));
    expect(useWorkbenchStore.getState().responseLayout).toBe("right");
  });

  it("creates, renames, duplicates, moves out of folder, and deletes collections, folders, and requests", () => {
    render(<App />);
    const sidebar = screen.getByRole("complementary", { name: "Collections Explorer" });

    // Create collection, folder, and request
    const col = useWorkbenchStore.getState().createCollection("Main API");
    act(() => {
      useWorkbenchStore.getState().createFolder(col.id, "Users");
    });
    const folderId = useWorkbenchStore.getState().collections[0].folders[0].id;
    act(() => {
      useWorkbenchStore.getState().createRequestInCollection(col.id, folderId, "http");
    });

    // Rename Collection inline
    fireEvent.click(within(sidebar).getByRole("button", { name: "Rename collection Main API" }));
    const colInput = within(sidebar).getByRole("textbox", { name: "Rename collection Main API" });
    fireEvent.change(colInput, { target: { value: "Core API" } });
    fireEvent.keyDown(colInput, { key: "Enter" });
    expect(useWorkbenchStore.getState().collections[0].name).toBe("Core API");

    // Rename Folder inline
    fireEvent.click(within(sidebar).getByRole("button", { name: "Rename folder Users" }));
    const fldInput = within(sidebar).getByRole("textbox", { name: "Rename folder Users" });
    fireEvent.change(fldInput, { target: { value: "Accounts" } });
    fireEvent.keyDown(fldInput, { key: "Enter" });
    expect(useWorkbenchStore.getState().collections[0].folders[0].name).toBe("Accounts");

    // Move request OUT of folder via context menu
    fireEvent.click(within(sidebar).getByRole("button", { name: "More actions for New Request" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move Out of Folder" }));
    expect(useWorkbenchStore.getState().collections[0].requests).toHaveLength(1);
    expect(useWorkbenchStore.getState().collections[0].folders[0].requests).toHaveLength(0);

    // Duplicate & delete folder (with confirmation dialog: cancel keeps it, confirm deletes it)
    fireEvent.click(within(sidebar).getByRole("button", { name: "Duplicate folder Accounts" }));
    expect(within(sidebar).getByText("Accounts (Copy)")).toBeInTheDocument();
    fireEvent.click(within(sidebar).getByRole("button", { name: "Delete folder Accounts (Copy)" }));
    const cancelDialog = screen.getByRole("alertdialog");
    expect(within(cancelDialog).getByText(/Delete folder "Accounts \(Copy\)"/i)).toBeInTheDocument();
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    expect(within(sidebar).getByText("Accounts (Copy)")).toBeInTheDocument();

    fireEvent.click(within(sidebar).getByRole("button", { name: "Delete folder Accounts (Copy)" }));
    const confirmFolderDialog = screen.getByRole("alertdialog");
    fireEvent.click(within(confirmFolderDialog).getByRole("button", { name: "Delete" }));
    expect(within(sidebar).queryByText("Accounts (Copy)")).not.toBeInTheDocument();

    // Delete collection cleanly via confirmation dialog
    fireEvent.click(within(sidebar).getByRole("button", { name: "Delete collection Core API" }));
    const confirmColDialog = screen.getByRole("alertdialog");
    expect(within(confirmColDialog).getByText(/Delete "Core API"/i)).toBeInTheDocument();
    fireEvent.click(within(confirmColDialog).getByRole("button", { name: "Delete" }));
    expect(useWorkbenchStore.getState().collections).toHaveLength(0);
    expect(within(sidebar).getByText("No collections yet")).toBeInTheDocument();
  });

  it("renders Docs (Markdown), unified Body raw/binary, Scripts (vz), Settings, Cookies, and Colored Response", () => {
    render(<App />);
    act(() => {
      useWorkbenchStore.getState().openNewTab("http", "Users Endpoint");
    });

    const tablist = screen.getByRole("tablist", { name: "Request configuration sections" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent?.replace(/\d+/g, "").trim())).toEqual([
      "Docs",
      "Params",
      "Authorization",
      "Headers",
      "Body",
      "Scripts",
      "Settings",
    ]);

    // Docs Markdown editing & preview
    fireEvent.click(within(tablist).getByRole("tab", { name: /Docs/i }));
    const mdInput = screen.getByRole("textbox", { name: "Request Markdown documentation" });
    fireEvent.change(mdInput, { target: { value: "# Custom MD Heading\n\nHello **Velloz**" } });
    expect(screen.getByText("Custom MD Heading")).toBeInTheDocument();

    // Body unified raw (no redundant json button) + binary
    fireEvent.click(within(tablist).getByRole("tab", { name: /Body/i }));
    expect(screen.queryByRole("button", { name: /^json$/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^raw$/i }));
    expect(screen.getByRole("combobox", { name: "Raw body language" })).toHaveValue("json");
    fireEvent.click(screen.getByRole("button", { name: "binary" }));
    expect(screen.getByLabelText("Binary File Path")).toBeInTheDocument();

    // Unsaved dot lives inside close button slot
    const closeBtn = screen.getByRole("button", { name: "Close Users Endpoint" });
    expect(within(closeBtn).getByLabelText("Unsaved changes")).toBeInTheDocument();

    // Scripts tab uses vz
    fireEvent.click(within(tablist).getByRole("tab", { name: /Scripts/i }));
    fireEvent.click(screen.getByRole("button", { name: "+ Response < 2s" }));
    expect(useWorkbenchStore.getState().tabs[0].request?.testScript).toContain(
      "vz.response.responseTime",
    );

    // Settings tab toggles update request.settings
    fireEvent.click(within(tablist).getByRole("tab", { name: /Settings/i }));
    fireEvent.change(screen.getByRole("combobox", { name: "HTTP version" }), {
      target: { value: "http2" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "Enable SSL certificate verification" }));
    expect(useWorkbenchStore.getState().tabs[0].request?.settings?.httpVersion).toBe("http2");
    expect(useWorkbenchStore.getState().tabs[0].request?.settings?.verifySsl).toBe(false);

    // Colored response viewer
    const firstTabId = useWorkbenchStore.getState().tabs[0].id;
    act(() => {
      useWorkbenchStore.getState().setTabResponse(firstTabId, {
        status: 200,
        statusText: "OK",
        headers: [{ id: "h1", key: "content-type", value: "application/json", enabled: true }],
        body: JSON.stringify({ id: 42, ok: true, empty: null, name: "Pingo" }),
        isBinary: false,
        sizeBytes: 48,
        timing: { dnsMs: 1, tcpMs: 2, tlsMs: 3, ttfbMs: 12, downloadMs: 1, totalMs: 19 },
        tests: [],
        consoleLogs: [],
        contentType: "application/json",
      });
    });
    expect(screen.getByText('"name"')).toBeInTheDocument();
    expect(screen.getByText('"Pingo"')).toBeInTheDocument();
  });

  it("highlights unresolved vs resolved {{variables}} in URL bar and renders request ERROR in ResponsePane", () => {
    const { container } = render(<App />);
    act(() => {
      useWorkbenchStore.getState().openNewTab("http", "Login Request");
    });

    const urlInput = screen.getByRole("textbox", { name: "Request URL" });
    fireEvent.change(urlInput, { target: { value: "http://{{baseurl}}/fp/api/login" } });

    // Unresolved {{baseurl}} token is highlighted in red/unresolved state
    const unresolvedToken = container.querySelector('[data-var-state="unresolved"]');
    expect(unresolvedToken).not.toBeNull();
    expect(unresolvedToken?.textContent).toBe("{{baseurl}}");

    // Once active environment defines baseurl, token switches to resolved blue state
    act(() => {
      useWorkbenchStore.getState().addEnvironment({
        id: "env-local",
        workspaceId: useWorkbenchStore.getState().activeWorkspaceId,
        name: "Local",
        revision: 1,
        variables: [
          {
            id: "v-base",
            key: "baseurl",
            initialValue: "localhost:8080",
            currentValue: "localhost:8080",
            enabled: true,
            secret: false,
          },
        ],
      });
    });
    const resolvedToken = container.querySelector('[data-var-state="resolved"]') as HTMLElement | null;
    expect(resolvedToken).not.toBeNull();
    expect(resolvedToken?.textContent).toBe("{{baseurl}}");
    // Ensure pill highlight uses zero-layout-width styling so caret never drifts
    expect(resolvedToken?.className).not.toMatch(/\bpx-/);
    expect(resolvedToken?.className).not.toMatch(/\bfont-semibold\b/);

    // Hovering over the {{baseurl}} token shows value popover with scope + value
    resolvedToken!.getBoundingClientRect = () =>
      ({
        left: 60,
        right: 140,
        top: 10,
        bottom: 30,
        width: 80,
        height: 20,
        x: 60,
        y: 10,
        toJSON: () => ({}),
      }) as DOMRect;
    fireEvent.mouseMove(urlInput, { clientX: 90, clientY: 20 });
    const tooltip = screen.getByRole("tooltip", { name: "Variable baseurl" });
    expect(within(tooltip).getByText("{{baseurl}}")).toBeInTheDocument();
    expect(within(tooltip).getByText("ENV · Local")).toBeInTheDocument();
    expect(within(tooltip).getByText("localhost:8080")).toBeInTheDocument();

    // Typing {{ opens portal autocomplete listbox; Enter inserts suggestion
    fireEvent.change(urlInput, { target: { value: "http://{{", selectionStart: 9 } });
    const listbox = screen.getByRole("listbox", { name: "Variable suggestions" });
    expect(within(listbox).getByRole("option", { name: /\{\{baseurl\}\}/i })).toBeInTheDocument();
    fireEvent.keyDown(urlInput, { key: "Enter" });
    expect(urlInput).toHaveValue("http://{{baseurl}}");
    expect(screen.queryByRole("listbox", { name: "Variable suggestions" })).not.toBeInTheDocument();

    // Render request error directly in ResponsePane
    const tabId = useWorkbenchStore.getState().tabs[0].id;
    act(() => {
      useWorkbenchStore.getState().setTabResponse(tabId, {
        status: 0,
        statusText: "Error",
        headers: [],
        body: "",
        isBinary: false,
        sizeBytes: 0,
        timing: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: 0, downloadMs: 0, totalMs: 0 },
        tests: [],
        consoleLogs: [],
        error: "builder error for url (http://{{baseurl}}/fp/api/login)",
      });
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("builder error for url (http://{{baseurl}}/fp/api/login)");
    expect(screen.getByText("ERROR")).toBeInTheDocument();
    expect(screen.getByText("Could not send request")).toBeInTheDocument();
    expect(screen.getByText(/Unresolved variable/i)).toBeInTheDocument();
  });

  it("opens Create New dialog from + button to create collection, folder, and protocol request", () => {
    render(<App />);
    const sidebar = screen.getByRole("complementary", { name: "Collections Explorer" });

    // Create Collection via + dialog
    fireEvent.click(within(sidebar).getByRole("button", { name: "Create new item" }));
    const dlg1 = screen.getByRole("dialog", { name: "Create new item" });
    fireEvent.change(within(dlg1).getByLabelText("Collection Name"), {
      target: { value: "Billing API" },
    });
    fireEvent.click(within(dlg1).getByRole("button", { name: "Create Collection" }));
    expect(useWorkbenchStore.getState().collections[0].name).toBe("Billing API");

    // Create Folder via + dialog
    fireEvent.click(within(sidebar).getByRole("button", { name: "Create new item" }));
    const dlg2 = screen.getByRole("dialog", { name: "Create new item" });
    fireEvent.click(within(dlg2).getByRole("tab", { name: "Folder" }));
    fireEvent.change(within(dlg2).getByLabelText("Folder Name"), {
      target: { value: "Invoices" },
    });
    fireEvent.click(within(dlg2).getByRole("button", { name: "Create Folder" }));
    expect(useWorkbenchStore.getState().collections[0].folders[0].name).toBe("Invoices");

    // Create GraphQL Request inside Invoices folder via + dialog
    fireEvent.click(within(sidebar).getByRole("button", { name: "Create new item" }));
    const dlg3 = screen.getByRole("dialog", { name: "Create new item" });
    fireEvent.click(within(dlg3).getByRole("tab", { name: "Request" }));
    fireEvent.change(within(dlg3).getByLabelText("Request Name"), {
      target: { value: "ListInvoices" },
    });
    fireEvent.click(within(dlg3).getByRole("button", { name: /GraphQL/i }));
    const folderId = useWorkbenchStore.getState().collections[0].folders[0].id;
    fireEvent.change(within(dlg3).getByLabelText("Folder (Optional)"), {
      target: { value: folderId },
    });
    fireEvent.click(within(dlg3).getByRole("button", { name: "Create Request" }));

    const createdReq = useWorkbenchStore.getState().collections[0].folders[0].requests[0];
    expect(createdReq.name).toBe("ListInvoices");
    expect(createdReq.protocol).toBe("graphql");
  });

  it("syncs Initial Value to Current Value, toggles secret cleanly, shows save toast, and supports rename/duplicate/delete in EnvSwitcherModal", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /No Env/i }));
    const dlg = screen.getByRole("dialog", { name: "Active Environment Quick Edit" });

    // Create a new environment via aligned "+ New Env" button
    fireEvent.click(within(dlg).getByRole("button", { name: /New Env/i }));
    fireEvent.change(within(dlg).getByPlaceholderText("Environment name..."), {
      target: { value: "Staging" },
    });
    fireEvent.click(within(dlg).getByRole("button", { name: "Create environment" }));

    // Add a new variable and type multi-char Initial Value — Current Value must stay synced
    fireEvent.click(within(dlg).getByRole("button", { name: /Add Var/i }));
    const keyInputs = within(dlg).getAllByPlaceholderText("baseUrl");
    const initInputs = within(dlg).getAllByPlaceholderText("Shared value");
    const curInputs = within(dlg).getAllByPlaceholderText("Local override");

    const lastIdx = keyInputs.length - 1;
    fireEvent.change(keyInputs[lastIdx], { target: { value: "baseUrl" } });
    fireEvent.change(initInputs[lastIdx], { target: { value: "h" } });
    fireEvent.change(initInputs[lastIdx], { target: { value: "http://staging.local" } });
    expect(curInputs[lastIdx]).toHaveValue("http://staging.local");

    // Toggle secret ON then OFF consistently
    const secretBtn = within(dlg).getByRole("button", { name: "Toggle secret for baseUrl" });
    expect(secretBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(secretBtn);
    expect(secretBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(secretBtn);
    expect(secretBtn).toHaveAttribute("aria-pressed", "false");

    // Save shows bottom-right toast notification
    fireEvent.click(within(dlg).getByRole("button", { name: "Save Environment" }));
    expect(screen.getByText('Saved environment "Staging"')).toBeInTheDocument();
    const saved = useWorkbenchStore.getState().environments[0];
    const savedVar = saved.variables.find((v) => v.key === "baseUrl");
    expect(savedVar?.currentValue).toBe("http://staging.local");

    // Duplicate environment
    fireEvent.click(within(dlg).getByRole("button", { name: "Duplicate environment Staging" }));
    expect(useWorkbenchStore.getState().environments).toHaveLength(2);
    expect(useWorkbenchStore.getState().environments[1].name).toBe("Staging (Copy)");

    // Rename duplicated environment inline
    fireEvent.click(within(dlg).getByRole("button", { name: "Rename environment Staging (Copy)" }));
    const renameInput = within(dlg).getByRole("textbox", {
      name: "Rename environment Staging (Copy)",
    });
    fireEvent.change(renameInput, { target: { value: "QA" } });
    fireEvent.keyDown(renameInput, { key: "Enter" });
    expect(useWorkbenchStore.getState().environments[1].name).toBe("QA");

    // Delete QA environment via confirmation dialog
    fireEvent.click(within(dlg).getByRole("button", { name: "Delete Environment" }));
    const confirm = screen.getByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    expect(useWorkbenchStore.getState().environments).toHaveLength(1);
  });

  it("shows CMD + K shortcut badge and routes Cmd+S to environment save instead of background request tab", () => {
    render(<App />);
    expect(screen.getByText("CMD + K")).toBeInTheDocument();

    // Open a dirty Login request tab and create an environment
    act(() => {
      useWorkbenchStore.getState().openNewTab("http", "Login");
      useWorkbenchStore.getState().addEnvironment({
        id: "env-dev-s",
        workspaceId: useWorkbenchStore.getState().activeWorkspaceId,
        name: "Dev",
        revision: 1,
        variables: [],
      });
    });
    expect(useWorkbenchStore.getState().tabs[0].dirty).toBe(true);

    // Navigate to Environments view and press Cmd+S -> saves env, leaves Login tab dirty
    fireEvent.click(screen.getByRole("button", { name: "Environments" }));
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    expect(screen.getByText('Saved environment "Dev"')).toBeInTheDocument();
    expect(useWorkbenchStore.getState().tabs[0].dirty).toBe(true);

    // Go back to Collections and open EnvSwitcherModal -> edit name + Cmd+S saves modal draft, leaves Login tab dirty
    fireEvent.click(screen.getByRole("button", { name: "Collections" }));
    fireEvent.click(screen.getByRole("button", { name: /^Dev$/i }));
    const dlg = screen.getByRole("dialog", { name: "Active Environment Quick Edit" });
    fireEvent.change(within(dlg).getByLabelText("Name"), { target: { value: "Dev Renamed" } });
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    expect(useWorkbenchStore.getState().environments[0].name).toBe("Dev Renamed");
    expect(useWorkbenchStore.getState().tabs[0].dirty).toBe(true);
  });

  it("reorders environment variables via drag handle in EnvironmentsView", () => {
    render(<App />);
    act(() => {
      useWorkbenchStore.getState().addEnvironment({
        id: "env-sort",
        workspaceId: useWorkbenchStore.getState().activeWorkspaceId,
        name: "Sortable",
        revision: 1,
        variables: [
          { id: "v1", key: "firstVar", initialValue: "1", currentValue: "1", enabled: true },
          { id: "v2", key: "secondVar", initialValue: "2", currentValue: "2", enabled: true },
          { id: "v3", key: "thirdVar", initialValue: "3", currentValue: "3", enabled: true },
        ],
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "Environments" }));
    const rows = document.querySelectorAll<HTMLElement>("[data-env-var-index]");
    expect(rows).toHaveLength(3);
    rows[0].getBoundingClientRect = () =>
      ({ top: 100, bottom: 140, left: 0, right: 500, width: 500, height: 40, x: 0, y: 100, toJSON: () => ({}) }) as DOMRect;
    rows[1].getBoundingClientRect = () =>
      ({ top: 140, bottom: 180, left: 0, right: 500, width: 500, height: 40, x: 0, y: 140, toJSON: () => ({}) }) as DOMRect;
    rows[2].getBoundingClientRect = () =>
      ({ top: 180, bottom: 220, left: 0, right: 500, width: 500, height: 40, x: 0, y: 180, toJSON: () => ({}) }) as DOMRect;

    const handle = screen.getByRole("button", { name: "Drag to reorder firstVar" });
    fireEvent.mouseDown(handle, { button: 0, clientY: 120 });
    fireEvent.mouseMove(window, { clientY: 200 });
    fireEvent.mouseUp(window);

    expect(useWorkbenchStore.getState().environments[0].variables.map((v) => v.key)).toEqual([
      "secondVar",
      "thirdVar",
      "firstVar",
    ]);
  });

  it("drags a request out of a collection to standalone sidebar root and supports Move Out of Collection menu", () => {
    render(<App />);
    const sidebar = screen.getByRole("complementary", { name: "Collections Explorer" });
    const col = useWorkbenchStore.getState().createCollection("Fingerprint");
    act(() => {
      useWorkbenchStore.getState().createFolder(col.id, "Auth");
    });
    const authId = useWorkbenchStore.getState().collections[0].folders[0].id;
    let req1Id = "";
    let req2Id = "";
    act(() => {
      req1Id = useWorkbenchStore.getState().createRequestInCollection(col.id, authId, "http", "Login").id;
      req2Id = useWorkbenchStore.getState().createRequestInCollection(col.id, null, "http", "Health").id;
    });

    // 1. Move Login out of collection via drag onto pinned standalone drop bar
    const origElementsFromPoint = document.elementsFromPoint;
    const req1Row = sidebar.querySelector<HTMLElement>(`[data-tree-kind="request"][data-tree-id="${req1Id}"]`)!;
    expect(req1Row).toBeTruthy();

    fireEvent.mouseDown(req1Row, { button: 0, clientX: 80, clientY: 160 });
    // Start drag (> 5px) so pinned drop bar mounts
    document.elementsFromPoint = () => [];
    fireEvent.mouseMove(window, { clientX: 80, clientY: 140 });

    const pinnedDropBar = sidebar.querySelector<HTMLElement>('[data-tree-kind="standalone-root"]')!;
    expect(pinnedDropBar).toBeTruthy();
    document.elementsFromPoint = () => [pinnedDropBar];
    fireEvent.mouseMove(window, { clientX: 80, clientY: 90 });
    fireEvent.mouseUp(window);
    document.elementsFromPoint = origElementsFromPoint;

    const standaloneAfterDrag = useWorkbenchStore
      .getState()
      .collections.find((c) => c.id === STANDALONE_COLLECTION_ID);
    expect(standaloneAfterDrag?.requests.map((r) => r.id)).toEqual([req1Id]);
    expect(
      useWorkbenchStore.getState().collections.find((c) => c.id === col.id)?.folders[0].requests,
    ).toHaveLength(0);

    // 2. Move Health out of collection via context menu "Move Out of Collection"
    fireEvent.click(within(sidebar).getByRole("button", { name: "More actions for Health" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move Out of Collection" }));
    const standaloneAfterMenu = useWorkbenchStore
      .getState()
      .collections.find((c) => c.id === STANDALONE_COLLECTION_ID);
    expect(standaloneAfterMenu?.requests.map((r) => r.id)).toEqual([req1Id, req2Id]);

    // 3. Delete standalone Login -> removes from sidebar AND destroys its open workbench tab
    fireEvent.click(within(sidebar).getByRole("button", { name: "Delete Login" }));
    const dlg = screen.getByRole("alertdialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Delete" }));
    expect(useWorkbenchStore.getState().tabs.some((t) => t.entityId === req1Id)).toBe(false);
    expect(
      useWorkbenchStore
        .getState()
        .collections.find((c) => c.id === STANDALONE_COLLECTION_ID)
        ?.requests.map((r) => r.id),
    ).toEqual([req2Id]);
  });

  it("creates, renames, and deletes workspaces inside the redesigned TopBar popover", () => {
    render(<App />);

    // Open workspace popover
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    const menu = screen.getByRole("dialog", { name: "Workspaces menu" });

    // Create a new workspace inside the popover
    fireEvent.click(within(menu).getByRole("button", { name: "New Workspace" }));
    fireEvent.change(within(menu).getByLabelText("New workspace name"), {
      target: { value: "Client API" },
    });
    fireEvent.click(within(menu).getByRole("button", { name: "Create" }));
    expect(useWorkbenchStore.getState().workspaces.map((w) => w.name)).toEqual([
      "Default Workspace",
      "Client API",
    ]);

    // Reopen popover and rename "Client API" -> "Client Prod"
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    const menu2 = screen.getByRole("dialog", { name: "Workspaces menu" });
    fireEvent.click(within(menu2).getByRole("button", { name: "Rename workspace Client API" }));
    const renameInput = within(menu2).getByLabelText("Rename workspace Client API");
    fireEvent.change(renameInput, { target: { value: "Client Prod" } });
    fireEvent.click(within(menu2).getByRole("button", { name: "Save workspace name" }));
    expect(useWorkbenchStore.getState().workspaces.map((w) => w.name)).toEqual([
      "Default Workspace",
      "Client Prod",
    ]);

    // Delete "Client Prod" via confirmation dialog
    fireEvent.click(within(menu2).getByRole("button", { name: "Delete workspace Client Prod" }));
    const confirmDlg = screen.getByRole("alertdialog");
    expect(within(confirmDlg).getByText(/Delete workspace "Client Prod"/i)).toBeInTheDocument();
    fireEvent.click(within(confirmDlg).getByRole("button", { name: "Delete" }));
    expect(useWorkbenchStore.getState().workspaces.map((w) => w.name)).toEqual([
      "Default Workspace",
    ]);
  });

  it("opens Flows view, adds nodes from palette, connects wires, inspects node, and deletes flow", () => {
    render(<App />);
    const col = useWorkbenchStore.getState().createCollection("Demo API");
    act(() => {
      useWorkbenchStore.getState().createRequestInCollection(col.id, null, "http", "Login");
    });

    // Navigate to Flows via IconRail
    fireEvent.click(screen.getByRole("button", { name: "Flows" }));
    const sidebar = screen.getByRole("complementary", { name: "Flows Explorer" });
    expect(within(sidebar).getByText("Flows")).toBeInTheDocument();

    // Create flow from empty hero button
    fireEvent.click(screen.getByRole("button", { name: "Create Flow" }));
    expect(useWorkbenchStore.getState().flows).toHaveLength(1);
    const flowId = useWorkbenchStore.getState().flows[0].id;
    const startNodeId = useWorkbenchStore.getState().flows[0].nodes[0].id;

    // Click saved "Login" request in palette -> adds Request node & opens inspector
    fireEvent.click(within(sidebar).getByRole("button", { name: /Login/i }));
    const flowAfterAdd = useWorkbenchStore.getState().flows[0];
    expect(flowAfterAdd.nodes).toHaveLength(2);
    const loginNode = flowAfterAdd.nodes[1];
    expect(screen.getByRole("complementary", { name: "Flow node inspector" })).toBeInTheDocument();

    // Connect Start -> Login via port drag
    const origElementsFromPoint = document.elementsFromPoint;
    const outPort = screen.getByRole("button", { name: "Connect from Start Out" });
    const inPort = document.querySelector<HTMLElement>(
      `[data-flow-port="in"][data-flow-port-node="${loginNode.id}"]`,
    )!;
    expect(inPort).toBeTruthy();

    fireEvent.mouseDown(outPort, { button: 0, clientX: 200, clientY: 200 });
    document.elementsFromPoint = () => [inPort];
    fireEvent.mouseMove(window, { clientX: 360, clientY: 200 });
    fireEvent.mouseUp(window);
    document.elementsFromPoint = origElementsFromPoint;

    const flowAfterWire = useWorkbenchStore.getState().flows[0];
    expect(flowAfterWire.edges).toHaveLength(1);
    expect(flowAfterWire.edges[0].sourceNodeId).toBe(startNodeId);
    expect(flowAfterWire.edges[0].targetNodeId).toBe(loginNode.id);

    // Delete flow with confirmation dialog
    fireEvent.click(within(sidebar).getByRole("button", { name: "Delete flow My First Flow" }));
    const confirmDlg = screen.getByRole("alertdialog");
    fireEvent.click(within(confirmDlg).getByRole("button", { name: "Delete" }));
    expect(useWorkbenchStore.getState().flows.some((f) => f.id === flowId)).toBe(false);
  });

  it("edits request params, headers, auth, body, and resets Flow Override in FlowNodeInspector", () => {
    render(<App />);
    const col = useWorkbenchStore.getState().createCollection("Demo API");
    let origUrl = "";
    act(() => {
      const req = useWorkbenchStore.getState().createRequestInCollection(col.id, null, "http", "Signup");
      origUrl = req.url;
    });

    fireEvent.click(screen.getByRole("button", { name: "Flows" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Flow" }));
    const sidebar = screen.getByRole("complementary", { name: "Flows Explorer" });
    fireEvent.click(within(sidebar).getByRole("button", { name: /Signup/i }));

    const inspector = screen.getByRole("complementary", { name: "Flow node inspector" });
    expect(within(inspector).getByRole("tablist", { name: "Flow request sections" })).toBeInTheDocument();

    // Update URL with query param -> creates Flow Override & syncs Params tab
    const urlInput = within(inspector).getByRole("textbox", { name: "Node request URL" });
    fireEvent.change(urlInput, { target: { value: "https://api.example.com/signup?ref=flow" } });
    expect(within(inspector).getByText("Flow Override")).toBeInTheDocument();

    const overriddenNode = useWorkbenchStore.getState().flows[0].nodes[1];
    expect(overriddenNode.config.inlineRequest?.params[0]).toMatchObject({
      key: "ref",
      value: "flow",
      enabled: true,
    });
    // Original collection request stays untouched
    expect(useWorkbenchStore.getState().collections[0].requests[0].url).toBe(origUrl);

    // Switch through Headers, Auth, Body, Scripts tabs cleanly
    fireEvent.click(within(inspector).getByRole("tab", { name: /Headers/i }));
    fireEvent.click(within(inspector).getByRole("tab", { name: /Auth/i }));
    expect(within(inspector).getByRole("listbox", { name: "Authentication type" })).toBeInTheDocument();
    fireEvent.click(within(inspector).getByRole("option", { name: /Bearer Token/i }));
    expect(useWorkbenchStore.getState().flows[0].nodes[1].config.inlineRequest?.auth?.type).toBe("bearer");

    fireEvent.click(within(inspector).getByRole("tab", { name: /Body/i }));
    fireEvent.click(within(inspector).getByRole("button", { name: "urlencoded" }));
    expect(useWorkbenchStore.getState().flows[0].nodes[1].config.inlineRequest?.body.mode).toBe("urlencoded");

    fireEvent.click(within(inspector).getByRole("tab", { name: /Scripts/i }));
    expect(within(inspector).getByText("Pre-request")).toBeInTheDocument();

    // Reset reverts flow override back to linked collection request
    fireEvent.click(within(inspector).getByRole("button", { name: "Reset" }));
    expect(useWorkbenchStore.getState().flows[0].nodes[1].config.inlineRequest).toBeNull();
    expect(within(inspector).queryByText("Flow Override")).not.toBeInTheDocument();
  });

  it("keeps a started mock server after switching away from the Mocks tab", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Mocks" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Mock Server" }));
    fireEvent.click(screen.getByRole("button", { name: /Start Server/i }));

    expect(screen.getByRole("heading", { name: "Local Mock #1" })).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collections" }));
    expect(screen.getByRole("heading", { name: "Collections" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mocks" }));
    expect(screen.queryByText("No mock servers yet")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Local Mock #1" })).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(useWorkbenchStore.getState().mockServers).toHaveLength(1);
    expect(useWorkbenchStore.getState().mockServers[0].running).toBe(true);
  });

  it("blocks default WebView right-click reload menu outside editable inputs and auto-reloads on focus", () => {
    const hydrateSpy = vi.fn().mockResolvedValue(undefined);
    useWorkbenchStore.setState({ hydrateFromBackend: hydrateSpy });
    render(<App />);
    hydrateSpy.mockClear();

    const outsideEv = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    screen.getByRole("heading", { name: "Collections" }).dispatchEvent(outsideEv);
    expect(outsideEv.defaultPrevented).toBe(true);

    const searchInput = screen.getByPlaceholderText("Filter tree...");
    const inputEv = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    searchInput.dispatchEvent(inputEv);
    expect(inputEv.defaultPrevented).toBe(false);

    fireEvent(window, new Event("focus"));
    expect(hydrateSpy).toHaveBeenCalledTimes(1);
  });

  it("disables Save Environment in EnvSwitcherModal until draft is dirty", () => {
    render(<App />);
    act(() => {
      useWorkbenchStore.getState().addEnvironment({
        id: "env-clean",
        workspaceId: useWorkbenchStore.getState().activeWorkspaceId,
        name: "Local",
        revision: 1,
        variables: [
          {
            id: "v-1",
            key: "host",
            initialValue: "localhost",
            currentValue: "localhost",
            enabled: true,
            secret: false,
          },
        ],
      });
    });

    fireEvent.click(screen.getByRole("button", { name: /^Local$/i }));
    const dlg = screen.getByRole("dialog", { name: "Active Environment Quick Edit" });
    const saveBtn = within(dlg).getByRole("button", { name: "Save Environment" });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(within(dlg).getByLabelText("Name"), { target: { value: "Local Edited" } });
    expect(saveBtn).not.toBeDisabled();

    fireEvent.change(within(dlg).getByLabelText("Name"), { target: { value: "Local" } });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(within(dlg).getByLabelText("Name"), { target: { value: "Local Saved" } });
    fireEvent.click(saveBtn);
    expect(within(dlg).getByRole("button", { name: /Saved!|Save Environment/i })).toBeDisabled();
  });

  it("prevents Cmd+S from spamming saves once a request is already saved", () => {
    render(<App />);
    act(() => {
      useWorkbenchStore.getState().openNewTab("http", "Users");
    });

    const saveBtn = screen.getByRole("button", { name: "Save request" });
    expect(saveBtn).not.toBeDisabled();

    // First Cmd+S saves once and disables the Save button
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    expect(saveBtn).toBeDisabled();
    const revAfterFirstSave = useWorkbenchStore.getState().collections[0].revision;
    const logsAfterFirstSave = useWorkbenchStore.getState().consoleLogs.length;
    const toastsAfterFirstSave = useWorkbenchStore.getState().toasts.length;

    // Repeated Cmd+S presses (and key-hold repeat) are no-ops
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    fireEvent.keyDown(window, { key: "s", metaKey: true, repeat: true });
    expect(useWorkbenchStore.getState().collections[0].revision).toBe(revAfterFirstSave);
    expect(useWorkbenchStore.getState().consoleLogs.length).toBe(logsAfterFirstSave);
    expect(useWorkbenchStore.getState().toasts.length).toBe(toastsAfterFirstSave);

    // Editing re-enables Save and allows saving once again
    act(() => {
      const tabId = useWorkbenchStore.getState().activeTabId!;
      useWorkbenchStore.getState().updateTabUrl(tabId, "https://api.example.com/users");
    });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    expect(saveBtn).toBeDisabled();
    expect(useWorkbenchStore.getState().collections[0].revision).toBe(revAfterFirstSave + 1);
  });

  it("toggles collapsible sidebar with Cmd+B and ignores key repeat", () => {
    render(<App />);
    expect(useWorkbenchStore.getState().sidebarCollapsed).toBe(false);
    expect(screen.getByRole("heading", { name: "Collections" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(useWorkbenchStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.queryByRole("heading", { name: "Collections" })).not.toBeInTheDocument();

    // Key hold repeat should not immediately flicker sidebar back open
    fireEvent.keyDown(window, { key: "b", metaKey: true, repeat: true });
    expect(useWorkbenchStore.getState().sidebarCollapsed).toBe(true);

    // Pressing Cmd+B again expands it
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(useWorkbenchStore.getState().sidebarCollapsed).toBe(false);
    expect(screen.getByRole("heading", { name: "Collections" })).toBeInTheDocument();

    // Views without a collapsible sidebar ignore Cmd+B
    fireEvent.click(screen.getByRole("button", { name: "Environments" }));
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(useWorkbenchStore.getState().sidebarCollapsed).toBe(false);
  });

  it("handles in-app updates inside SettingsModal without external browser download links", async () => {
    const tauriMod = await import("../lib/tauri");
    const checkSpy = vi.spyOn(tauriMod, "checkOtaUpdate").mockResolvedValue({
      currentVersion: "1.1.1",
      latestVersion: "1.2.0",
      available: true,
      releaseNotes: "Bug fixes and improvements",
      downloadUrl: null,
      source: "in-app-updater",
      message: "Version v1.2.0 is ready to install.",
      checkedAt: new Date().toISOString(),
    });
    const installSpy = vi.spyOn(tauriMod, "installOtaUpdate").mockResolvedValue(undefined);

    render(<App />);
    act(() => {
      useWorkbenchStore.getState().setSettingsModalOpen(true);
    });
    const dlg = screen.getByRole("dialog", { name: "Workspace Settings" });
    fireEvent.click(within(dlg).getByRole("button", { name: "OTA Updates" }));
    expect(within(dlg).queryByPlaceholderText("GitHub owner/repo")).not.toBeInTheDocument();

    fireEvent.click(within(dlg).getByRole("button", { name: "Check for Updates" }));
    const updateBtn = await within(dlg).findByRole("button", { name: /Update & Restart \(v1\.2\.0\)/i });
    expect(within(dlg).queryAllByRole("link")).toHaveLength(0);
    expect(within(dlg).getByText("Bug fixes and improvements")).toBeInTheDocument();

    fireEvent.click(updateBtn);
    await waitFor(() => {
      expect(installSpy).toHaveBeenCalledTimes(1);
    });

    checkSpy.mockRestore();
    installSpy.mockRestore();
  });

  it("supports Git Sync setup, status counters, conflict resolution, deletion confirmation, and Pull-first error", async () => {
    const tauriMod = await import("../lib/tauri");
    const configuredStatus = {
      configured: true,
      repoPath: "/tmp/team-api",
      repoUrl: "git@github.com:team/api.git",
      branch: "main",
      aheadCommits: 0,
      behindCommits: 2,
      unexportedChanges: 1,
      pendingPushCount: 1,
      pendingPullCount: 2,
      lastSyncedAt: "2026-12-29T02:00:00Z",
      pendingImport: false,
      mergeInProgress: false,
      conflicts: [],
    };
    const statusSpy = vi
      .spyOn(tauriMod, "gitSyncStatus")
      .mockResolvedValueOnce({
        configured: false,
        aheadCommits: 0,
        behindCommits: 0,
        unexportedChanges: 0,
        pendingPushCount: 0,
        pendingPullCount: 0,
        pendingImport: false,
        mergeInProgress: false,
        conflicts: [],
      })
      .mockResolvedValue(configuredStatus);
    const setupSpy = vi.spyOn(tauriMod, "gitSyncSetup").mockResolvedValue(configuredStatus);
    const pushSpy = vi
      .spyOn(tauriMod, "gitSyncPush")
      .mockRejectedValue(new Error("Remote lebih baru (2 commit). Pull dulu sebelum Push."));
    const pullSpy = vi.spyOn(tauriMod, "gitSyncPull").mockResolvedValueOnce({
      status: "conflicts",
      importedCollections: 0,
      importedEnvironments: 0,
      deletedItems: [],
      pendingDeletions: [],
      conflicts: [
        {
          path: "core-api/get-users.toml",
          itemName: "Get Users",
          itemKind: "request",
          oursPreview: 'url = "https://local/users"',
          theirsPreview: 'url = "https://team/users"',
        },
      ],
      message: "Ditemukan 1 konflik.",
    });
    const resolveSpy = vi.spyOn(tauriMod, "gitSyncResolveConflicts").mockResolvedValue({
      status: "ok",
      importedCollections: 1,
      importedEnvironments: 1,
      deletedItems: [],
      pendingDeletions: [],
      conflicts: [],
      message: "Konflik diselesaikan dan perubahan berhasil di-import.",
    });

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Git Sync" }));
    const dlg = await screen.findByRole("dialog", { name: "Git Sync (TOML)" });

    fireEvent.change(within(dlg).getByLabelText(/URL Repo Git/i), {
      target: { value: "git@github.com:team/api.git" },
    });
    fireEvent.click(within(dlg).getByRole("button", { name: /Hubungkan Repo/i }));

    expect(await within(dlg).findByTestId("gitsync-pending-pull")).toHaveTextContent("2");
    expect(within(dlg).getByTestId("gitsync-pending-push")).toHaveTextContent("1");

    // Push while behind shows "Pull dulu" error
    fireEvent.click(within(dlg).getByRole("button", { name: /^Push$/i }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Pull dulu");

    // Pull returns conflict -> choose "Punya Tim" -> resolve
    statusSpy.mockResolvedValue({
      configured: true,
      repoPath: "/tmp/team-api",
      repoUrl: "git@github.com:team/api.git",
      branch: "main",
      aheadCommits: 0,
      behindCommits: 0,
      unexportedChanges: 0,
      pendingPushCount: 0,
      pendingPullCount: 0,
      lastSyncedAt: "2026-12-29T02:10:00Z",
      pendingImport: false,
      mergeInProgress: false,
      conflicts: [],
    });
    fireEvent.click(within(dlg).getByRole("button", { name: /^Pull$/i }));
    expect(await within(dlg).findByText("Get Users")).toBeInTheDocument();

    const applyBtn = within(dlg).getByRole("button", { name: "Terapkan Resolusi" });
    expect(applyBtn).toBeDisabled();
    fireEvent.click(within(dlg).getByRole("button", { name: "Punya Tim" }));
    expect(applyBtn).not.toBeDisabled();
    fireEvent.click(applyBtn);

    await waitFor(() => {
      expect(resolveSpy).toHaveBeenCalledWith(
        expect.any(String),
        { "core-api/get-users.toml": "theirs" },
        false,
      );
    });

    statusSpy.mockRestore();
    setupSpy.mockRestore();
    pushSpy.mockRestore();
    pullSpy.mockRestore();
    resolveSpy.mockRestore();
  });
});
