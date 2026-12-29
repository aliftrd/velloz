import { useEffect, useState } from "react";
import { Cookie, Plus, Trash2, X } from "lucide-react";
import { clearCookies, deleteCookie, upsertCookie } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function CookiesModal() {
  const { cookiesModalOpen, setCookiesModalOpen, cookies, setCookies, requestConfirm } =
    useWorkbenchStore();
  const [domain, setDomain] = useState("localhost");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");

  useEffect(() => {
    if (!cookiesModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCookiesModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cookiesModalOpen, setCookiesModalOpen]);

  if (!cookiesModalOpen) return null;

  const handleAdd = async () => {
    if (!name.trim()) return;
    const item = {
      id: `ck-${Date.now()}`,
      domain: domain.trim() || "localhost",
      path: "/",
      name: name.trim(),
      value,
      secure: false,
      httpOnly: false,
    };
    const next = await upsertCookie(item);
    setCookies(next.length ? next : [...cookies, item]);
    setName("");
    setValue("");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cookie Jar Manager"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCookiesModalOpen(false);
      }}
    >
      <div className="vz-modal flex w-full max-w-xl flex-col overflow-hidden rounded-[20px]">
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <Cookie className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
                Cookie Jar ({cookies.length})
              </h2>
              <p className="text-xs text-[var(--vz-text-muted)]">
                Manage cookies sent automatically with local requests
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close cookie manager"
            onClick={() => setCookiesModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-6">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
            <input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="Domain"
              className="h-9 w-full min-w-0 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3.5 text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
            />
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Cookie name"
              className="h-9 w-full min-w-0 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3.5 text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
            />
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Value"
              className="h-9 w-full min-w-0 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3.5 text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
            />
            <button
              type="button"
              onClick={handleAdd}
              className="vz-btn-primary inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              Add
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)]">
            {cookies.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--vz-text-muted)]">
                No cookies stored in the local jar yet.
              </div>
            ) : (
              cookies.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 border-b border-[var(--vz-border-card)] px-4 py-2.5 text-xs last:border-b-0"
                >
                  <div className="min-w-0 truncate font-mono">
                    <span className="rounded-full bg-[var(--vz-primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--vz-primary)]">
                      {c.domain}
                    </span>{" "}
                    <span className="font-semibold text-[var(--vz-text-primary)]">{c.name}</span>
                    <span className="text-[var(--vz-text-muted)]">={c.value}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete cookie ${c.name}`}
                    onClick={() =>
                      requestConfirm({
                        title: `Delete cookie "${c.name}"?`,
                        message: `Remove cookie "${c.name}" for ${c.domain} from the local cookie jar?`,
                        confirmLabel: "Delete",
                        onConfirm: async () => {
                          await deleteCookie(c.id);
                          setCookies(cookies.filter((x) => x.id !== c.id));
                        },
                      })
                    }
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-6 py-3.5">
          {cookies.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                requestConfirm({
                  title: "Clear all cookies?",
                  message: `This will remove all ${cookies.length} cookies from the local cookie jar.`,
                  confirmLabel: "Clear All",
                  onConfirm: async () => {
                    await clearCookies();
                    setCookies([]);
                  },
                })
              }
              className="rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors"
              style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
            >
              Clear All Cookies
            </button>
          ) : (
            <span className="text-xs text-[var(--vz-text-muted)]">Scoped per domain</span>
          )}
          <button
            type="button"
            onClick={() => setCookiesModalOpen(false)}
            className="vz-btn-pill h-9 rounded-xl px-4 text-xs font-semibold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
