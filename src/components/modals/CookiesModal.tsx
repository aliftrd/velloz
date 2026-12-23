import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { clearCookies, deleteCookie, upsertCookie } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function CookiesModal() {
  const { cookiesModalOpen, setCookiesModalOpen, cookies, setCookies } = useWorkbenchStore();
  const [domain, setDomain] = useState("localhost");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");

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
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="vz-panel flex w-full max-w-xl flex-col gap-3 rounded-md p-4 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase">Cookie Manager ({cookies.length})</h2>
          <button type="button" onClick={() => setCookiesModalOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-1.5">
          <input
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="Domain"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 outline-none"
          />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 outline-none"
          />
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Value"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 outline-none"
          />
          <button
            type="button"
            onClick={handleAdd}
            className="vz-btn flex items-center gap-1 rounded bg-[#6EE7B7] px-2.5 py-1 font-black text-[#111111]"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </div>

        <div className="max-h-56 overflow-y-auto border-t border-[var(--vz-divider)] pt-2">
          {cookies.length === 0 ? (
            <p className="text-[var(--vz-muted)]">No cookies stored yet.</p>
          ) : (
            cookies.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between border-b border-[var(--vz-divider)] py-1 font-mono"
              >
                <span className="truncate">
                  <strong>{c.domain}</strong> · {c.name}={c.value}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteCookie(c.id);
                    setCookies(cookies.filter((x) => x.id !== c.id));
                  }}
                  className="p-1 text-[#FB7185]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        {cookies.length > 0 && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={async () => {
                await clearCookies();
                setCookies([]);
              }}
              className="rounded border border-[#FB7185] px-2.5 py-1 font-bold text-[#FB7185]"
            >
              Clear All
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
