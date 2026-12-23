import { ChevronDown, ChevronUp, Terminal } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function ConsoleDrawer() {
  const { consoleOpen, toggleConsole, consoleLogs } = useWorkbenchStore();

  return (
    <footer className="vz-panel flex flex-col">
      <button
        type="button"
        onClick={toggleConsole}
        className="flex items-center justify-between px-3 py-1.5 text-xs font-bold"
      >
        <span className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5" />
          Console
          <span className="rounded bg-[#C4B5FD] px-1.5 py-0.5 text-[10px] font-black text-[#111111]">
            {consoleLogs.length}
          </span>
        </span>
        {consoleOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
      </button>

      {consoleOpen && (
        <div className="max-h-40 overflow-y-auto border-t border-[var(--vz-divider)] px-3 py-2 font-mono text-xs">
          {consoleLogs.map((log) => (
            <div key={log.id} className="flex items-center gap-2 py-0.5">
              <span className="rounded bg-[#6EE7B7] px-1 text-[10px] font-black uppercase text-[#111111]">
                {log.level}
              </span>
              <span>{log.message}</span>
            </div>
          ))}
        </div>
      )}
    </footer>
  );
}
