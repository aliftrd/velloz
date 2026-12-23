import { describe, expect, it } from "vitest";
import { useWorkbenchStore } from "../store/useWorkbenchStore";

describe("useWorkbenchStore", () => {
  it("supports tab creation, reordering, duplication, and keeps sidebar view active", () => {
    const store = useWorkbenchStore.getState();
    const initialCount = store.tabs.length;

    const created = store.openNewTab("graphql", "GQL Query");
    expect(useWorkbenchStore.getState().tabs.length).toBe(initialCount + 1);

    useWorkbenchStore.getState().reorderTabs(0, 1);
    expect(useWorkbenchStore.getState().tabs[0].id).toBe(created.id);

    useWorkbenchStore.getState().duplicateTab(created.id);
    expect(useWorkbenchStore.getState().tabs.length).toBe(initialCount + 2);

    // Minimum 1 sidebar menu always active
    useWorkbenchStore.getState().setActiveSidebarView("collections");
    expect(useWorkbenchStore.getState().activeSidebarView).toBe("collections");
  });

  it("quick-edits active environment variables", () => {
    const env = useWorkbenchStore.getState().environments[0];
    useWorkbenchStore.getState().updateEnvironment({
      ...env,
      name: "Local Dev Updated",
      variables: [
        ...env.variables,
        {
          id: "var-api",
          key: "apiKey",
          initialValue: "init",
          currentValue: "override",
          enabled: true,
          secret: true,
        },
      ],
    });
    const updated = useWorkbenchStore.getState().environments.find((e) => e.id === env.id);
    expect(updated?.name).toBe("Local Dev Updated");
    expect(useWorkbenchStore.getState().getActiveEnvMap().apiKey).toBe("override");
  });
});
