const http = require("node:http")
const { spawn } = require("node:child_process")
const { mkdtemp, rm, writeFile } = require("node:fs/promises")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const { timingSafeEqual } = require("node:crypto")

const PORT = Number(process.env.PORT || 4318)
const TOKEN = process.env.RUNNER_TOKEN
const MAX_FILE_BYTES = 2 * 1024 * 1024
const MAX_BODY_BYTES = 3 * 1024 * 1024
const MAX_OUTPUT_CHARS = 48 * 1024
const PROCESS_TIMEOUT_MS = 15_000

const supportedTools = Object.freeze({
  binwalk: { executable: "/usr/bin/binwalk", args: (filePath) => ["--", filePath] },
  checksec: { executable: "/usr/bin/checksec", args: (filePath) => [`--file=${filePath}`] },
})

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  })
  response.end(JSON.stringify(body))
}

function hasValidToken(request) {
  if (!TOKEN) return false
  const expected = Buffer.from(`Bearer ${TOKEN}`)
  const received = Buffer.from(request.headers.authorization || "")
  return expected.length === received.length && timingSafeEqual(expected, received)
}

async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"))
  } catch {
    return undefined
  }
}

function runProcess(tool, filePath, cwd) {
  return new Promise((resolve) => {
    const startedAt = Date.now()
    const child = spawn(tool.executable, tool.args(filePath), {
      cwd,
      env: { PATH: "/usr/bin:/bin", HOME: cwd, LANG: "C", LC_ALL: "C" },
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    })

    let output = ""
    let timedOut = false
    let truncated = false
    let settled = false
    const append = (label, chunk) => {
      if (settled) return
      const text = chunk.toString("utf8")
      const remaining = MAX_OUTPUT_CHARS - output.length
      if (remaining > 0) output += `${label}${text.slice(0, remaining)}`
      if (text.length > remaining) {
        truncated = true
        child.kill("SIGKILL")
      }
    }

    child.stdout.on("data", (chunk) => append("", chunk))
    child.stderr.on("data", (chunk) => append("", chunk))

    const timeout = setTimeout(() => {
      timedOut = true
      child.kill("SIGKILL")
    }, PROCESS_TIMEOUT_MS)

    child.on("error", () => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      resolve({ output: "The approved local tool could not be started.", exitCode: 127, durationMs: Date.now() - startedAt })
    })

    child.on("close", (code) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (timedOut) output += "\nExecution stopped: the 15-second limit was reached."
      if (truncated) output += "\nOutput truncated at the 48 KB limit."
      resolve({ output: output.trim() || "The tool completed without output.", exitCode: code ?? (timedOut || truncated ? 1 : 0), durationMs: Date.now() - startedAt })
    })
  })
}

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", "http://runner.local").pathname

  if (request.method === "GET" && pathname === "/health") {
    return sendJson(response, TOKEN ? 200 : 503, { online: Boolean(TOKEN) })
  }

  if (!hasValidToken(request)) {
    return sendJson(response, 401, { error: "Runner authorization failed." })
  }

  if (request.method !== "POST" || pathname !== "/run") {
    return sendJson(response, 404, { error: "Route not found." })
  }

  if (!String(request.headers["content-type"] || "").startsWith("application/json")) {
    return sendJson(response, 415, { error: "JSON request body required." })
  }

  const payload = await readJson(request)
  if (payload === null) return sendJson(response, 413, { error: "Request exceeds the runner limit." })
  if (!payload || typeof payload !== "object") return sendJson(response, 400, { error: "Invalid request body." })

  if (typeof payload.toolId !== "string" || !Object.hasOwn(supportedTools, payload.toolId)) {
    return sendJson(response, 403, { error: "This tool is not enabled in the offline runner." })
  }
  const tool = supportedTools[payload.toolId]
  if (typeof payload.fileBase64 !== "string" || payload.fileBase64.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 8) {
    return sendJson(response, 400, { error: "A file of up to 2 MB is required." })
  }

  const fileBytes = Buffer.from(payload.fileBase64, "base64")
  if (!fileBytes.length || fileBytes.length > MAX_FILE_BYTES || fileBytes.toString("base64") !== payload.fileBase64) {
    return sendJson(response, 400, { error: "Invalid file data or file size." })
  }

  let workDirectory
  try {
    workDirectory = await mkdtemp(join(tmpdir(), "ah-run-"))
    const inputPath = join(workDirectory, "input.bin")
    await writeFile(inputPath, fileBytes, { flag: "wx", mode: 0o400 })
    const result = await runProcess(tool, inputPath, workDirectory)
    return sendJson(response, 200, result)
  } catch {
    return sendJson(response, 500, { error: "The isolated analysis could not be completed." })
  } finally {
    if (workDirectory) await rm(workDirectory, { recursive: true, force: true }).catch(() => {})
  }
})

server.requestTimeout = 20_000
server.headersTimeout = 5_000
server.listen(PORT, "0.0.0.0")
