"use client"

import { useMemo, useState } from "react"
import useSWR from "swr"
import { MAX_UPLOAD_BYTES, runnerTools } from "../lib/runner-tools"

type RunnerStatus = { online: boolean; message: string }
type RunResult = { output?: string; exitCode?: number; durationMs?: number; error?: string }

const fetcher = async (url: string): Promise<RunnerStatus> => {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) throw new Error("Runner status request failed")
  return response.json()
}

function formatSize(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

export default function RunnerWorkspace() {
  const categories = useMemo(() => ["All", ...new Set(runnerTools.map((tool) => tool.category))], [])
  const [category, setCategory] = useState("All")
  const [search, setSearch] = useState("")
  const [selectedId, setSelectedId] = useState(() => runnerTools.find((tool) => tool.enabled)?.id ?? runnerTools[0].id)
  const [file, setFile] = useState<File | null>(null)
  const [output, setOutput] = useState("Select a tool to inspect its runner policy.")
  const [error, setError] = useState("")
  const [running, setRunning] = useState(false)
  const [copied, setCopied] = useState(false)

  const { data: runnerStatus, mutate: refreshRunnerStatus } = useSWR<RunnerStatus>("/api/runner", fetcher, {
    refreshInterval: 10_000,
    revalidateOnFocus: true,
  })

  const selectedTool = runnerTools.find((tool) => tool.id === selectedId) ?? runnerTools[0]
  const filteredTools = runnerTools.filter((tool) => {
    const matchesCategory = category === "All" || tool.category === category
    const query = search.trim().toLowerCase()
    const matchesSearch = !query || `${tool.name} ${tool.description} ${tool.category}`.toLowerCase().includes(query)
    return matchesCategory && matchesSearch
  })

  function selectTool(toolId: string) {
    setSelectedId(toolId)
    setFile(null)
    setError("")
    setOutput("Select a local file for analysis. Uploaded files are deleted after each run.")
  }

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(selectedTool.command)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1_500)
    } catch {
      setError("Clipboard access is unavailable in this browser.")
    }
  }

  async function runTool() {
    if (!selectedTool.enabled || !file || !runnerStatus?.online || running) return

    setRunning(true)
    setError("")
    setOutput(`Sending ${file.name} to the isolated runner…`)

    const formData = new FormData()
    formData.set("toolId", selectedTool.id)
    formData.set("file", file, file.name)

    try {
      const response = await fetch("/api/runner", { method: "POST", body: formData })
      const result = (await response.json()) as RunResult
      if (!response.ok) throw new Error(result.error || "Analysis failed.")

      setOutput(`${result.output || "No output."}\n\nExit code: ${result.exitCode ?? "unknown"} · ${result.durationMs ?? 0} ms`)
      await refreshRunnerStatus()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The run failed."
      setError(message)
      setOutput("No execution result was returned.")
    } finally {
      setRunning(false)
    }
  }

  const runnerReady = runnerStatus?.online === true

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">A/H</div>
          <div>
            <strong>Awesome Hacking Tools</strong>
            <span>LOCAL SCRIPT WORKSPACE</span>
          </div>
        </div>
        <div className="connection" role="status" aria-live="polite">
          <i className={runnerReady ? "online" : "offline"} aria-hidden="true" />
          <span>{runnerReady ? "ISOLATED RUNNER ONLINE" : "ISOLATED RUNNER OFFLINE"}</span>
        </div>
      </header>

      <section className="intro" aria-labelledby="page-title">
        <div>
          <div className="eyebrow">CURATED TOOL INDEX / LOCAL EXECUTION</div>
          <h1 id="page-title">Inspect safely.<br /><em>Stay offline.</em></h1>
          <p className="lede">Analyze local files in a constrained container. Only approved file-analysis tools run here; network-based tools are blocked.</p>
        </div>
        <div className="stats" aria-label="Tool counts">
          <div><strong>{runnerTools.length.toString().padStart(2, "0")}</strong><span>catalogued</span></div>
          <div><strong>{runnerTools.filter((tool) => tool.enabled).length.toString().padStart(2, "0")}</strong><span>enabled offline</span></div>
        </div>
      </section>

      <section className="workspace" aria-label="Tool workspace">
        <aside className="catalog" aria-labelledby="catalog-title">
          <div className="section-head">
            <div><div className="label">TOOL INDEX</div><h2 id="catalog-title">Browse tools</h2></div>
            <span className="count">{filteredTools.length.toString().padStart(2, "0")} TOOLS</span>
          </div>
          <label className="sr-only" htmlFor="tool-search">Search tools</label>
          <input id="tool-search" className="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search catalog…" />
          <div className="categories" aria-label="Filter tools by category">
            {categories.map((item) => (
              <button key={item} type="button" className={category === item ? "active" : ""} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>
            ))}
          </div>
          <div className="tool-list" role="listbox" aria-label="Available tools">
            {filteredTools.map((tool) => (
              <button key={tool.id} type="button" role="option" aria-selected={selectedId === tool.id} className={`tool ${selectedId === tool.id ? "selected" : ""}`} onClick={() => selectTool(tool.id)}>
                <span className="tool-icon" aria-hidden="true">{tool.enabled ? "[L]" : "[N]"}</span>
                <span className="tool-copy"><b>{tool.name}</b><small>{tool.description}</small></span>
                <span className={`risk ${tool.risk.toLowerCase()}`}>{tool.enabled ? "LOCAL" : "BLOCKED"}</span>
              </button>
            ))}
            {filteredTools.length === 0 && <p className="empty-list">No matching tools.</p>}
          </div>
        </aside>

        <section className="console" aria-labelledby="console-title">
          <div className="console-head">
            <div><div className="label">EXECUTION CONSOLE</div><h2 id="console-title">{selectedTool.name}</h2></div>
            <span className={`risk ${selectedTool.risk.toLowerCase()}`}>{selectedTool.risk.toUpperCase()} RISK</span>
          </div>
          <p className="description">{selectedTool.description}</p>

          <div className="command-box">
            <span>APPROVED COMMAND</span>
            <code>{selectedTool.command}</code>
            <button type="button" onClick={copyCommand} aria-label="Copy approved command">{copied ? "COPIED" : "COPY"}</button>
          </div>

          {selectedTool.enabled ? (
            <div className="upload-area">
              <label htmlFor="analysis-file" className="file-label">LOCAL INPUT FILE <span>MAX 2 MB</span></label>
              <input
                key={selectedTool.id}
                id="analysis-file"
                className="file-input"
                type="file"
                onChange={(event) => {
                  const candidate = event.currentTarget.files?.[0] ?? null
                  setFile(candidate && candidate.size <= MAX_UPLOAD_BYTES ? candidate : null)
                  setError(candidate && candidate.size > MAX_UPLOAD_BYTES ? "Choose a file no larger than 2 MB." : "")
                  setOutput(candidate && candidate.size <= MAX_UPLOAD_BYTES ? "Ready to analyze. The file will be removed when the run ends." : "Select a local file to begin.")
                }}
                aria-describedby="file-help"
              />
              <p id="file-help" className="field-help">Files are temporary, never executed, and deleted after analysis.</p>
            </div>
          ) : (
            <div className="policy-box" role="note">
              <strong>Blocked by offline policy</strong>
              <span>This tool needs network access. The isolated runner has no external network, so it cannot execute this tool.</span>
            </div>
          )}

          <div className="terminal" aria-label="Execution output">
            <div className="terminal-bar"><span><i /><i /><i /></span><span>{running ? "RUNNING" : "RUNNER OUTPUT"}</span></div>
            <pre className="terminal-body" role="log" aria-live="polite">{error ? `${error}\n\n${output}` : output}</pre>
          </div>

          <div className="actions">
            <button className="run" type="button" onClick={runTool} disabled={running || !selectedTool.enabled || !file || !runnerReady}>
              {running ? "Analyzing…" : !runnerReady ? "Runner unavailable" : !selectedTool.enabled ? "Blocked by offline policy" : !file ? "Choose a file to analyze" : "Run local analysis"}
              <span aria-hidden="true">↗</span>
            </button>
            <button className="secondary" type="button" onClick={() => { setError(""); setOutput("Output cleared.") }} disabled={running}>CLEAR</button>
          </div>
          {!runnerReady && <p className="runner-hint">{runnerStatus?.message ?? "Checking isolated runner status…"}</p>}
          <p className="notice">SANDBOX POLICY: no network · no arbitrary commands · 2 MB upload cap · output is temporary and not stored</p>
        </section>
      </section>
    </main>
  )
}
