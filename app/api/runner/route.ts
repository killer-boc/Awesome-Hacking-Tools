import { NextResponse } from "next/server"
import { MAX_UPLOAD_BYTES, runnerTools } from "../../../lib/runner-tools"

export const runtime = "nodejs"

const MAX_FORM_BYTES = MAX_UPLOAD_BYTES + 128 * 1024
const RATE_WINDOW_MS = 60_000
const MAX_RUNS_PER_WINDOW = 12
const runTimes: number[] = []

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  })
}

function runnerConfig() {
  const url = process.env.RUNNER_URL?.replace(/\/$/, "")
  const token = process.env.RUNNER_TOKEN
  return url && token ? { url, token } : null
}

async function readRequestBody(request: Request, limit: number) {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()

  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error("Request is too large.")
    }
    chunks.push(value)
  }

  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

async function runnerIsOnline(config: NonNullable<ReturnType<typeof runnerConfig>>) {
  try {
    const response = await fetch(`${config.url}/health`, {
      headers: { Authorization: `Bearer ${config.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(1_500),
    })
    return response.ok
  } catch {
    return false
  }
}

export async function GET() {
  const config = runnerConfig()
  if (!config) {
    return json({
      online: false,
      message: "The isolated runner is only available through the local Docker Compose setup.",
    })
  }

  const online = await runnerIsOnline(config)
  return json({
    online,
    message: online
      ? "Offline runner connected. Network tools remain disabled."
      : "Isolated runner unavailable. Start the local Docker Compose stack.",
  })
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  try {
    if (!origin || new URL(origin).origin !== new URL(request.url).origin) {
      return json({ error: "Same-origin requests only." }, 403)
    }
  } catch {
    return json({ error: "Same-origin requests only." }, 403)
  }

  const now = Date.now()
  while (runTimes.length && runTimes[0] <= now - RATE_WINDOW_MS) runTimes.shift()
  if (runTimes.length >= MAX_RUNS_PER_WINDOW) {
    return json({ error: "Runner request limit reached. Try again in a minute." }, 429)
  }
  runTimes.push(now)

  const config = runnerConfig()
  if (!config || !(await runnerIsOnline(config))) {
    return json({ error: "The isolated runner is offline. Start the local Docker Compose stack." }, 503)
  }

  const contentType = request.headers.get("content-type") || ""
  if (!contentType.startsWith("multipart/form-data;")) {
    return json({ error: "Choose a local file to analyze." }, 415)
  }

  let body: Uint8Array
  try {
    body = await readRequestBody(request, MAX_FORM_BYTES)
  } catch {
    return json({ error: "Request exceeds the 2 MB file limit." }, 413)
  }

  let formData: FormData
  try {
    const requestBody = new ArrayBuffer(body.byteLength)
    new Uint8Array(requestBody).set(body)
    formData = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": contentType },
      body: requestBody,
    }).formData()
  } catch {
    return json({ error: "Invalid file upload." }, 400)
  }

  const toolId = formData.get("toolId")
  const file = formData.get("file")
  if (typeof toolId !== "string" || !runnerTools.some((tool) => tool.id === toolId && tool.enabled)) {
    return json({ error: "This tool is not enabled in the offline runner." }, 403)
  }
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return json({ error: "Select a non-empty file no larger than 2 MB." }, 400)
  }

  try {
    const response = await fetch(`${config.url}/run`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        toolId,
        fileBase64: Buffer.from(await file.arrayBuffer()).toString("base64"),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })

    const result = (await response.json().catch(() => null)) as
      | { output?: string; exitCode?: number; durationMs?: number; error?: string }
      | null

    if (!response.ok || !result) {
      return json({ error: result?.error || "Runner could not complete the request." }, response.status || 502)
    }

    return json({
      output: result.output || "The tool returned no output.",
      exitCode: result.exitCode ?? 1,
      durationMs: result.durationMs ?? 0,
    })
  } catch {
    return json({ error: "The isolated runner did not respond. No result was recorded." }, 502)
  }
}
