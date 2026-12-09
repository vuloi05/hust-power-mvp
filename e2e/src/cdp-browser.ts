import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface CdpViewport {
  width: number;
  height: number;
  deviceScaleFactor?: number;
  mobile?: boolean;
}

export interface CdpCookieParam {
  name: string;
  value: string;
  url?: string;
  domain?: string;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
}

export interface CdpAuditOptions {
  cookies?: readonly CdpCookieParam[];
  skipIntroSplash?: boolean;
  openFirstDeskReportOnMap?: boolean;
}

export interface CdpGeometryMetrics {
  route: string;
  resolvedPathname: string;
  viewport: string;
  scrollWidth: number;
  innerWidth: number;
  overflowX: boolean;
  linkButtonsUnderlined: number;
  mobileControlsVisible: boolean;
  adjacentControlHeightDiffPx: number;
  searchFormButtonHeightDiffPx: number;
  minSegmentedButtonHeightPx: number | null;
  hasSvgChart: boolean;
  consoleErrorCount: number;
  searchSubmitHeightPx: number | null;
  searchSubmitWidthPx: number | null;
  searchSubmitLineCount: number | null;
  searchSubmitHasAriaLabel: boolean | null;
  searchSubmitTextVisible: boolean | null;
  aiTriggerVisible: boolean;
  aiTriggerOverlapNav: boolean;
  aiTriggerOverlapFooter: boolean;
  aiTriggerOverlapInteractive: boolean;
  desktopCompactControlsActive: boolean;
  minAuthControlHeightPx: number | null;
}

interface CdpTargetEntry {
  id: string;
  type: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

interface CdpRpcMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

const EDGE_VENDOR_SEGMENT = ["Micro", "soft"].join("");

const DEFAULT_BROWSER_CANDIDATES: readonly string[] = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  `C:\\Program Files (x86)\\${EDGE_VENDOR_SEGMENT}\\Edge\\Application\\msedge.exe`,
  `C:\\Program Files\\${EDGE_VENDOR_SEGMENT}\\Edge\\Application\\msedge.exe`,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

export function findBrowserExecutable(env: NodeJS.ProcessEnv = process.env): string | null {
  const override = env["E2E_BROWSER_PATH"]?.trim();
  if (override && existsSync(override)) {
    return override;
  }
  for (const candidate of DEFAULT_BROWSER_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }
  if (typeof err === "string") {
    return new Error(err);
  }
  try {
    return new Error(JSON.stringify(err));
  } catch {
    return new Error("Unknown CDP error");
  }
}

function formatCdpRemoteArg(raw: unknown): string {
  if (!isRecord(raw)) {
    return String(raw);
  }
  if ("value" in raw && raw["value"] !== undefined) {
    const val = raw["value"];
    return typeof val === "string" ? val : JSON.stringify(val);
  }
  if (typeof raw["description"] === "string" && raw["description"].length > 0) {
    return raw["description"];
  }
  if (typeof raw["type"] === "string") {
    return `[${raw["type"]}]`;
  }
  return "[object]";
}

export class CdpPageSession {
  private readonly ws: WebSocket;
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<
    number,
    { resolve: (result: Record<string, unknown>) => void; reject: (err: Error) => void }
  >();
  private readonly onceListeners = new Map<
    string,
    Array<{ resolve: () => void; reject: (err: Error) => void }>
  >();
  private readonly persistentListeners = new Map<
    string,
    Set<(params: Record<string, unknown>) => void>
  >();
  readonly consoleErrors: string[] = [];
  readonly pageErrors: string[] = [];
  readonly httpErrors: string[] = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.addEventListener("close", () => {
      this.failAllPending(new Error("CDP WebSocket closed"));
    });
    this.ws.addEventListener("error", () => {
      this.failAllPending(new Error("CDP WebSocket error"));
    });
    this.ws.addEventListener("message", (event) => {
      const rawText = typeof event.data === "string" ? event.data : String(event.data);
      let msg: CdpRpcMessage;
      try {
        msg = JSON.parse(rawText) as CdpRpcMessage;
      } catch {
        return;
      }
      if (typeof msg.id === "number") {
        const waiter = this.pending.get(msg.id);
        if (waiter) {
          this.pending.delete(msg.id);
          if (msg.error) {
            waiter.reject(new Error(`CDP error ${msg.error.code}: ${msg.error.message}`));
          } else {
            waiter.resolve(msg.result ?? {});
          }
        }
        return;
      }
      if (typeof msg.method === "string") {
        const params = isRecord(msg.params) ? msg.params : {};
        const listeners = this.onceListeners.get(msg.method);
        if (listeners && listeners.length > 0) {
          this.onceListeners.delete(msg.method);
          for (const entry of listeners) {
            entry.resolve();
          }
        }
        const persistent = this.persistentListeners.get(msg.method);
        if (persistent && persistent.size > 0) {
          for (const cb of persistent) {
            cb(params);
          }
        }
      }
    });

    this.onEvent("Runtime.consoleAPICalled", (params) => {
      if (params["type"] === "error") {
        const args = Array.isArray(params["args"]) ? params["args"] : [];
        const formatted = args.map((item) => formatCdpRemoteArg(item)).join(" ").trim();
        this.consoleErrors.push(formatted.length > 0 ? formatted : "console.error()");
      }
    });

    this.onEvent("Runtime.exceptionThrown", (params) => {
      const details = isRecord(params["exceptionDetails"]) ? params["exceptionDetails"] : null;
      if (!details) {
        this.pageErrors.push("Uncaught runtime exception");
        return;
      }
      const text = typeof details["text"] === "string" ? details["text"] : "Uncaught exception";
      const exObj = isRecord(details["exception"]) ? details["exception"] : null;
      const desc =
        exObj && typeof exObj["description"] === "string" ? exObj["description"] : "";
      this.pageErrors.push(desc.length > 0 ? `${text}: ${desc}` : text);
    });

    this.onEvent("Log.entryAdded", (params) => {
      const entry = isRecord(params["entry"]) ? params["entry"] : null;
      if (entry && entry["level"] === "error") {
        const text = typeof entry["text"] === "string" ? entry["text"] : "Browser log error";
        const rawUrl = typeof entry["url"] === "string" ? entry["url"] : "";
        const url = rawUrl.length > 0 ? ` (${rawUrl})` : "";
        this.consoleErrors.push(`${text}${url}`);
      }
    });

    this.onEvent("Network.responseReceived", (params) => {
      const response = isRecord(params["response"]) ? params["response"] : null;
      if (!response) {
        return;
      }
      const status = typeof response["status"] === "number" ? response["status"] : 0;
      const url = typeof response["url"] === "string" ? response["url"] : "";
      if (status >= 400) {
        this.httpErrors.push(`HTTP ${status} (${url})`);
      }
    });
  }

  private failAllPending(err: Error): void {
    this.closed = true;
    for (const waiter of this.pending.values()) {
      waiter.reject(err);
    }
    this.pending.clear();
    for (const listeners of this.onceListeners.values()) {
      for (const entry of listeners) {
        entry.reject(err);
      }
    }
    this.onceListeners.clear();
  }

  static async connect(wsUrl: string, timeoutMs: number): Promise<CdpPageSession> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (err?: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (err) {
          try {
            ws.close();
          } catch {
            // Ignore close failures during timed-out/failed connects.
          }
          reject(err);
        } else {
          resolve();
        }
      };
      const timer = setTimeout(() => {
        finish(new Error(`Timed out connecting to CDP WebSocket ${wsUrl}`));
      }, timeoutMs);
      ws.addEventListener("open", () => finish(), { once: true });
      ws.addEventListener(
        "error",
        () => finish(new Error(`Failed connecting to CDP WebSocket ${wsUrl}`)),
        { once: true },
      );
      ws.addEventListener(
        "close",
        () => finish(new Error(`CDP WebSocket closed before open: ${wsUrl}`)),
        { once: true },
      );
    });
    return new CdpPageSession(ws);
  }

  onEvent(eventName: string, handler: (params: Record<string, unknown>) => void): () => void {
    let set = this.persistentListeners.get(eventName);
    if (!set) {
      set = new Set();
      this.persistentListeners.set(eventName, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  getErrors(): string[] {
    return [...this.consoleErrors, ...this.pageErrors, ...this.httpErrors];
  }

  getHttpErrors(): string[] {
    return [...this.httpErrors];
  }

  clearErrors(): void {
    this.consoleErrors.length = 0;
    this.pageErrors.length = 0;
    this.httpErrors.length = 0;
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 10_000,
  ): Promise<Record<string, unknown>> {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP session closed before sending ${method}`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(eventName: string, timeoutMs = 10_000): Promise<void> {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP session closed before waiting for ${eventName}`));
    }
    return new Promise((resolve, reject) => {
      const list = this.onceListeners.get(eventName) ?? [];
      const entry = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (err: Error) => {
          clearTimeout(timer);
          reject(err);
        },
      };
      const timer = setTimeout(() => {
        const current = this.onceListeners.get(eventName);
        if (current) {
          const idx = current.indexOf(entry);
          if (idx >= 0) {
            current.splice(idx, 1);
          }
          if (current.length === 0) {
            this.onceListeners.delete(eventName);
          }
        }
        reject(new Error(`Timed out waiting for CDP event ${eventName}`));
      }, timeoutMs);
      list.push(entry);
      this.onceListeners.set(eventName, list);
    });
  }

  async evaluate<T>(expression: string, timeoutMs = 10_000): Promise<T> {
    const res = await this.send(
      "Runtime.evaluate",
      {
        expression,
        returnByValue: true,
        awaitPromise: true,
      },
      timeoutMs,
    );
    const resultObj = res["result"];
    if (isRecord(resultObj) && "value" in resultObj) {
      return resultObj["value"] as T;
    }
    const details = res["exceptionDetails"];
    if (isRecord(details)) {
      throw new Error(`CDP evaluate exception: ${JSON.stringify(details)}`);
    }
    throw new Error(`CDP evaluate returned no value: ${JSON.stringify(res)}`);
  }

  close(): void {
    this.failAllPending(new Error("CDP session closed"));
    try {
      this.ws.close();
    } catch {
      // Ignore close errors on teardown.
    }
  }
}

async function launchBrowserAndWaitForPort(
  executablePath: string,
  userDataDir: string,
  timeoutMs: number,
): Promise<{ child: ChildProcess; debugPort: number }> {
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--disable-crash-reporter",
    "--no-crash-upload",
    "--disable-breakpad",
    "--disable-background-networking",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
  ];
  const child = spawn(executablePath, args, {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  try {
    const debugPort = await new Promise<number>((resolve, reject) => {
      let buffer = "";
      let settled = false;

      const cleanupListeners = () => {
        clearTimeout(timer);
        child.stderr?.off("data", onChunk);
        child.stdout?.off("data", onChunk);
        child.off("error", onError);
        child.off("exit", onExit);
      };

      const onChunk = (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(buffer);
        if (!settled && match && match[1]) {
          settled = true;
          cleanupListeners();
          resolve(Number.parseInt(match[1], 10));
        }
      };

      const onError = (err: Error) => {
        if (!settled) {
          settled = true;
          cleanupListeners();
          reject(err);
        }
      };

      const onExit = (code: number | null) => {
        if (!settled) {
          settled = true;
          cleanupListeners();
          reject(new Error(`Headless browser exited prematurely with code ${String(code)}: ${buffer}`));
        }
      };

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanupListeners();
          reject(new Error(`Headless browser did not emit DevTools URL within ${timeoutMs}ms: ${buffer}`));
        }
      }, timeoutMs);

      child.stderr?.on("data", onChunk);
      child.stdout?.on("data", onChunk);
      child.once("error", onError);
      child.once("exit", onExit);
    });

    return { child, debugPort };
  } catch (err) {
    await stopChildProcess(child, false);
    throw err;
  }
}

async function resolvePageWebSocketUrl(debugPort: number, timeoutMs: number): Promise<string> {
  const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (listRes.ok) {
    const targets = (await listRes.json()) as CdpTargetEntry[];
    const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (page?.webSocketDebuggerUrl) {
      return page.webSocketDebuggerUrl;
    }
  }
  const newRes = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, {
    method: "PUT",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!newRes.ok) {
    throw new Error(`Failed creating CDP page target: HTTP ${newRes.status}`);
  }
  const created = (await newRes.json()) as CdpTargetEntry;
  if (!created.webSocketDebuggerUrl) {
    throw new Error("Created CDP target has no webSocketDebuggerUrl");
  }
  return created.webSocketDebuggerUrl;
}

function isChildExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (isChildExited(child)) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolve(isChildExited(child));
    }, timeoutMs);
    child.once("exit", onExit);
  });
}

async function killProcessTreeWindows(pid: number): Promise<void> {
  if (process.platform !== "win32") {
    return;
  }
  await new Promise<void>((resolve) => {
    const killer = spawn("taskkill", ["/F", "/T", "/PID", String(pid)], {
      stdio: "ignore",
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try {
        killer.kill();
      } catch {
        // Ignore taskkill timeout termination failure.
      }
      resolve();
    }, 3000);
    killer.once("error", () => {
      clearTimeout(timer);
      resolve();
    });
    killer.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function stopChildProcess(child: ChildProcess | null, gracefulCloseSent: boolean): Promise<void> {
  if (!child) {
    return;
  }
  // When Browser.close was sent, give the browser tree time to flush handles and exit cleanly
  // before escalating to SIGTERM / SIGKILL / taskkill, avoiding orphaned crashpad handles on Windows.
  if (gracefulCloseSent && !isChildExited(child)) {
    await waitForChildExit(child, 2000);
  }
  if (!isChildExited(child)) {
    try {
      child.kill("SIGTERM");
    } catch {
      // Ignore SIGTERM delivery failures.
    }
    await waitForChildExit(child, 1000);
  }
  if (!isChildExited(child)) {
    if (process.platform === "win32" && child.pid !== undefined) {
      await killProcessTreeWindows(child.pid);
      await waitForChildExit(child, 1000);
    }
    if (!isChildExited(child)) {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore SIGKILL delivery failures.
      }
      await waitForChildExit(child, 1000);
    }
  }
}

async function stopChildAndCleanupDir(
  child: ChildProcess | null,
  userDataDir: string,
  gracefulCloseSent = false,
): Promise<void> {
  await stopChildProcess(child, gracefulCloseSent);

  const rmOptions = { recursive: true, force: true, maxRetries: 30, retryDelay: 200 } as const;
  try {
    await rm(userDataDir, rmOptions);
  } catch (firstErr) {
    if (process.platform === "win32" && child?.pid !== undefined) {
      await killProcessTreeWindows(child.pid);
    }
    try {
      await rm(userDataDir, rmOptions);
    } catch (secondErr) {
      if (existsSync(userDataDir)) {
        const message = secondErr instanceof Error ? secondErr.message : toError(firstErr).message;
        throw new Error(`Failed removing CDP temp directory ${userDataDir}: ${message}`);
      }
    }
  }

  if (existsSync(userDataDir)) {
    throw new Error(`CDP temp directory still exists after cleanup: ${userDataDir}`);
  }
}

const AI_TRIGGER_FINDER_JS = `() => {
  for (const sel of ['.pl-ai-robot-trigger', '[data-pl-ai-trigger="true"]', '.pl-ai-floating-trigger']) {
    const explicit = document.querySelector(sel);
    if (explicit) {
      const r = explicit.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return explicit;
    }
  }
  for (const b of document.querySelectorAll('button[aria-label]')) {
    const aria = b.getAttribute('aria-label') ?? '';
    if (/HustPower AI|trợ lý ảo/i.test(aria)) {
      const r = b.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.right > window.innerWidth * 0.5 && r.bottom > window.innerHeight * 0.5) {
        return b;
      }
    }
  }
  return null;
}`;

const TEXT_METRICS_HELPERS_JS = `
  const isLabelHidden = (el, rootBoundary) => {
    let cur = el;
    const stopEl = rootBoundary ? rootBoundary.parentElement : null;
    while (cur && cur !== stopEl) {
      const st = getComputedStyle(cur);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') {
        return true;
      }
      if (cur.classList.contains('pl-sr-only')) {
        return true;
      }
      const r = cur.getBoundingClientRect();
      if (r.width <= 2 && r.height <= 2) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  const collectVisibleTextMetrics = (rootEl) => {
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    let visibleText = '';
    const lineBands = [];
    let node = walker.nextNode();
    while (node) {
      const txt = (node.textContent ?? '').trim();
      if (txt.length > 0 && node.parentElement && !isLabelHidden(node.parentElement, rootEl)) {
        visibleText += txt;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width > 0 && rect.height > 0 && !lineBands.some((topVal) => Math.abs(topVal - rect.top) <= 4)) {
            lineBands.push(rect.top);
          }
        }
      }
      node = walker.nextNode();
    }
    return { visibleText, lineBands };
  };
`;

const AI_TRIGGER_FOOTER_OVERLAP_JS = `(triggerRect) => {
  if (!triggerRect || triggerRect.width <= 0 || triggerRect.height <= 0) {
    return false;
  }
  ${TEXT_METRICS_HELPERS_JS}
  const intersectsRect = (a, b) => !(
    a.right <= b.left ||
    a.left >= b.right ||
    a.bottom <= b.top ||
    a.top >= b.bottom
  );
  for (const footerEl of document.querySelectorAll('.pl-footer, .pl-ws-footer-inner')) {
    const fs = getComputedStyle(footerEl);
    const fr = footerEl.getBoundingClientRect();
    if (fs.display === 'none' || fs.visibility === 'hidden' || fr.width <= 0 || fr.height <= 0) {
      continue;
    }
    const walker = document.createTreeWalker(footerEl, NodeFilter.SHOW_TEXT);
    let textNode = walker.nextNode();
    while (textNode) {
      if ((textNode.textContent ?? '').trim().length > 0 && textNode.parentElement && !isLabelHidden(textNode.parentElement, footerEl)) {
        const range = document.createRange();
        range.selectNodeContents(textNode);
        for (const rect of range.getClientRects()) {
          if (rect.width > 0 && rect.height > 0 && intersectsRect(triggerRect, rect)) {
            return true;
          }
        }
      }
      textNode = walker.nextNode();
    }
    for (const ctrl of footerEl.querySelectorAll('a, button, input, select')) {
      const cs = getComputedStyle(ctrl);
      const cr = ctrl.getBoundingClientRect();
      if (cs.display === 'none' || cr.width <= 0 || cr.height <= 0) {
        continue;
      }
      if (intersectsRect(triggerRect, cr)) {
        return true;
      }
    }
  }
  return false;
}`;

export async function runCdpRoutesAudit(
  baseUrl: string,
  routes: readonly string[],
  viewports: readonly CdpViewport[],
  timeoutMs = 15_000,
  options: CdpAuditOptions = {},
): Promise<CdpGeometryMetrics[]> {
  const executable = findBrowserExecutable();
  if (!executable) {
    throw new Error("No headless Chrome or Edge executable found on host for CDP browser audit.");
  }

  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "hust-power-e2e-cdp-"));
  let child: ChildProcess | null = null;
  let session: CdpPageSession | null = null;
  let results: CdpGeometryMetrics[] = [];
  let primaryError: Error | null = null;
  let browserCloseSent = false;

  try {
    const launched = await launchBrowserAndWaitForPort(executable, userDataDir, timeoutMs);
    child = launched.child;
    const pageWsUrl = await resolvePageWebSocketUrl(launched.debugPort, timeoutMs);
    session = await CdpPageSession.connect(pageWsUrl, timeoutMs);
    await session.send("Page.enable");
    await session.send("Runtime.enable");
    await session.send("Log.enable");

    if (options.skipIntroSplash === true || options.openFirstDeskReportOnMap === true) {
      const preloadScripts = [
        options.skipIntroSplash === true
          ? "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');"
          : "",
        options.openFirstDeskReportOnMap === true
          ? "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');localStorage.setItem('powerlink.spatial.viewMode','2d');"
          : "",
      ]
        .filter(Boolean)
        .join("");
      await setPreloadScript(session, preloadScripts);
    }

    await session.send("Network.enable");
    if (options.cookies && options.cookies.length > 0) {
      await setContextCookies(session, baseUrl, options.cookies);
    }

    const settleDeadlineMs = Math.min(timeoutMs, 5000);
    const collectedResults: CdpGeometryMetrics[] = [];

    for (const vp of viewports) {
      await setViewport(session, vp);

      for (const route of routes) {
        session.clearErrors();
        const targetUrl = `${baseUrl.replace(/\/+$/, "")}${route}`;
        await navigatePage(session, targetUrl, timeoutMs);
        await waitForAppReady(session, settleDeadlineMs);

        if (options.openFirstDeskReportOnMap === true && route.startsWith("/map")) {
          const deskClicked = await waitForCondition<boolean>(
            session,
            `() => {
              const deskTile = document.querySelector('.pl-desk-tile[data-desk-status="AVAILABLE"]:not([disabled])');
              if (!(deskTile instanceof HTMLElement)) return false;
              deskTile.click();
              return true;
            }`,
            settleDeadlineMs,
          );
          if (!deskClicked.ok) {
            throw new Error(`No clickable desk tile found on ${targetUrl} (${vp.width}x${vp.height})`);
          }
          const reportToggleReady = await waitForCondition<boolean>(
            session,
            `() => {
              const toggle = document.querySelector('.pl-ws-report-toggle');
              if (!(toggle instanceof HTMLElement)) return false;
              toggle.click();
              return Boolean(document.querySelector('.pl-ws-report-form button[type="submit"]'));
            }`,
            settleDeadlineMs,
          );
          if (!reportToggleReady.ok) {
            throw new Error(`Report desk form submit did not open on ${targetUrl} (${vp.width}x${vp.height})`);
          }
        }

        const evalResult = await session.evaluate<
          { ok: true; metrics: Omit<CdpGeometryMetrics, "consoleErrorCount"> } | { ok: false; error: string }
        >(`(async () => {
          if (window.location.protocol === 'chrome-error:' || window.location.href.startsWith('chrome-error://')) {
            return { ok: false, error: 'Navigation landed on browser error page: ' + window.location.href };
          }

          const scrollWidth = document.documentElement.scrollWidth;
          const innerWidth = window.innerWidth;

          let linkButtonsUnderlined = 0;
          for (const el of document.querySelectorAll('a.pl-btn')) {
            const style = getComputedStyle(el);
            if (style.textDecorationLine !== 'none') {
              linkButtonsUnderlined += 1;
            }
          }

          let mobileControlsVisible = false;
          for (const el of document.querySelectorAll('.pl-ws-mobile-controls')) {
            const style = getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            if (style.display !== 'none' && rect.width > 0 && rect.height > 0) {
              mobileControlsVisible = true;
            }
          }

          let maxDiff = 0;
          for (const form of document.querySelectorAll('.pl-ws-student-form, .pl-ws-search-form, .pl-ws-extend-actions, .pl-ws-staff-btn-pair, .pl-header-actions')) {
            const controls = Array.from(form.querySelectorAll('input, select, button, a.pl-btn'));
            const visible = controls
              .map((c) => c.getBoundingClientRect())
              .filter((r) => r.height > 0 && r.width > 0);
            if (visible.length >= 2) {
              // Group controls on the same horizontal row so mobile flex-wrapping does not cross-compare rows.
              const rows = [];
              for (const rect of visible) {
                const row = rows.find((r) => Math.abs(r.top - rect.top) <= 6);
                if (row) {
                  row.heights.push(rect.height);
                } else {
                  rows.push({ top: rect.top, heights: [rect.height] });
                }
              }
              for (const row of rows) {
                if (row.heights.length >= 2) {
                  const diff = Math.max(...row.heights) - Math.min(...row.heights);
                  if (diff > maxDiff) {
                    maxDiff = diff;
                  }
                }
              }
            }
          }

          let searchFormButtonHeightDiffPx = 0;
          for (const searchForm of document.querySelectorAll('.pl-ws-search-form')) {
            const btns = Array.from(searchForm.querySelectorAll('button, a.pl-btn'))
              .map((b) => b.getBoundingClientRect())
              .filter((r) => r.height > 0 && r.width > 0);
            if (btns.length >= 2) {
              const rows = [];
              for (const rect of btns) {
                const row = rows.find((r) => Math.abs(r.top - rect.top) <= 6);
                if (row) {
                  row.heights.push(rect.height);
                } else {
                  rows.push({ top: rect.top, heights: [rect.height] });
                }
              }
              for (const row of rows) {
                if (row.heights.length >= 2) {
                  const diff = Math.max(...row.heights) - Math.min(...row.heights);
                  if (diff > searchFormButtonHeightDiffPx) {
                    searchFormButtonHeightDiffPx = diff;
                  }
                }
              }
            }
          }

          const segHeights = Array.from(document.querySelectorAll('.pl-spatial-seg-btn'))
            .map((el) => el.getBoundingClientRect().height)
            .filter((h) => h > 0);
          const minSegmentedButtonHeightPx =
            segHeights.length > 0 ? Math.round(Math.min(...segHeights) * 100) / 100 : null;

          const hasSvgChart = document.querySelectorAll('svg.pl-admin-ai-chart').length > 0;

          ${TEXT_METRICS_HELPERS_JS}

          const searchSubmit = document.querySelector('.pl-ws-search-form button[type="submit"]');
          let searchSubmitHeightPx = null;
          let searchSubmitWidthPx = null;
          let searchSubmitLineCount = null;
          let searchSubmitHasAriaLabel = null;
          let searchSubmitTextVisible = null;
          if (searchSubmit) {
            const btnRect = searchSubmit.getBoundingClientRect();
            searchSubmitHeightPx = Math.round(btnRect.height * 100) / 100;
            searchSubmitWidthPx = Math.round(btnRect.width * 100) / 100;
            searchSubmitHasAriaLabel = (searchSubmit.getAttribute('aria-label') ?? '').trim().length > 0;
            const textMetrics = collectVisibleTextMetrics(searchSubmit);
            searchSubmitTextVisible = textMetrics.visibleText.length > 0;
            searchSubmitLineCount = searchSubmitTextVisible
              ? Math.max(1, textMetrics.lineBands.length)
              : 0;
          }

          const rootControlH = Number.parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue('--pl-control-h')
          );
          const desktopCompactControlsActive =
            window.innerWidth >= 768 && Number.isFinite(rootControlH) && rootControlH > 0 && rootControlH < 44;

          const authCtrlHeights = Array.from(
            document.querySelectorAll('.pl-auth-shell button, .pl-auth-shell input, .pl-auth-form button, .pl-auth-form input'),
          )
            .filter((el) => {
              const st = getComputedStyle(el);
              return st.display !== 'none' && st.visibility !== 'hidden';
            })
            .map((el) => el.getBoundingClientRect().height)
            .filter((h) => h > 0);
          const minAuthControlHeightPx =
            authCtrlHeights.length > 0 ? Math.round(Math.min(...authCtrlHeights) * 100) / 100 : null;

          const triggerEl = (${AI_TRIGGER_FINDER_JS})();
          const triggerRect = triggerEl ? triggerEl.getBoundingClientRect() : null;
          const aiTriggerVisible = Boolean(triggerRect && triggerRect.width > 0 && triggerRect.height > 0);
          let aiTriggerOverlapNav = false;
          if (triggerRect && triggerRect.width > 0 && triggerRect.height > 0) {
            for (const navEl of document.querySelectorAll('.pl-ws-mobile-nav, .pl-ws-pinned-bar, .pl-mobile-bottom-nav, .pl-pinned-active-bar')) {
              const nr = navEl.getBoundingClientRect();
              const ns = getComputedStyle(navEl);
              if (ns.display === 'none' || nr.width <= 0 || nr.height <= 0) {
                continue;
              }
              const intersects = !(
                triggerRect.right <= nr.left ||
                triggerRect.left >= nr.right ||
                triggerRect.bottom <= nr.top ||
                triggerRect.top >= nr.bottom
              );
              if (intersects) {
                aiTriggerOverlapNav = true;
              }
            }
          }
          const aiTriggerOverlapFooter = (${AI_TRIGGER_FOOTER_OVERLAP_JS})(triggerRect);
          let aiTriggerOverlapInteractive = false;
          if (triggerEl && triggerRect && triggerRect.width > 0 && triggerRect.height > 0) {
            const trStyle = getComputedStyle(triggerEl);
            if (trStyle.display !== 'none' && trStyle.visibility !== 'hidden') {
              const interactiveSelectors = '.pl-ws-report-form button[type="submit"], .pl-admin-ai-actions button[type="submit"]';
              const initialScrollY = window.scrollY;
              for (const actionEl of document.querySelectorAll(interactiveSelectors)) {
                const as = getComputedStyle(actionEl);
                if (as.display === 'none' || as.visibility === 'hidden') {
                  continue;
                }
                const checkBox = () => {
                  const ar = actionEl.getBoundingClientRect();
                  const curTr = triggerEl.getBoundingClientRect();
                  if (ar.width <= 0 || ar.height <= 0 || curTr.width <= 0 || curTr.height <= 0) {
                    return false;
                  }
                  return !(
                    curTr.right <= ar.left ||
                    curTr.left >= ar.right ||
                    curTr.bottom <= ar.top ||
                    curTr.top >= ar.bottom
                  );
                };
                if (checkBox()) {
                  aiTriggerOverlapInteractive = true;
                  break;
                }
                actionEl.scrollIntoView({ block: 'end' });
                if (checkBox()) {
                  aiTriggerOverlapInteractive = true;
                  break;
                }
              }
              window.scrollTo(0, initialScrollY);
            }
          }

          return {
            ok: true,
            metrics: {
              route: ${JSON.stringify(route)},
              resolvedPathname: window.location.pathname,
              viewport: ${JSON.stringify(`${vp.width}x${vp.height}`)},
              scrollWidth,
              innerWidth,
              overflowX: scrollWidth > innerWidth,
              linkButtonsUnderlined,
              mobileControlsVisible,
              adjacentControlHeightDiffPx: Math.round(maxDiff * 100) / 100,
              searchFormButtonHeightDiffPx: Math.round(searchFormButtonHeightDiffPx * 100) / 100,
              minSegmentedButtonHeightPx,
              hasSvgChart,
              searchSubmitHeightPx,
              searchSubmitWidthPx,
              searchSubmitLineCount,
              searchSubmitHasAriaLabel,
              searchSubmitTextVisible,
              aiTriggerVisible,
              aiTriggerOverlapNav,
              aiTriggerOverlapFooter,
              aiTriggerOverlapInteractive,
              desktopCompactControlsActive,
              minAuthControlHeightPx,
            },
          };
        })()`);

        if (!evalResult.ok) {
          throw new Error(`CDP audit failed on ${targetUrl} (${vp.width}x${vp.height}): ${evalResult.error}`);
        }
        collectedResults.push({
          ...evalResult.metrics,
          consoleErrorCount: session.getErrors().length,
        });
      }
    }

    results = collectedResults;
  } catch (err) {
    primaryError = toError(err);
  } finally {
    if (session) {
      try {
        await session.send("Browser.close", {}, 1500);
        browserCloseSent = true;
      } catch {
        // Ignore Browser.close errors if connection already closed.
      }
      session.close();
    }
  }

  let cleanupError: Error | null = null;
  try {
    await stopChildAndCleanupDir(child, userDataDir, browserCloseSent);
  } catch (err) {
    cleanupError = toError(err);
  }

  if (primaryError !== null) {
    if (cleanupError !== null) {
      console.error(`CDP cleanup warning after primary failure: ${cleanupError.message}`);
    }
    throw primaryError;
  }
  if (cleanupError !== null) {
    throw cleanupError;
  }
  return results;
}

export interface CdpBrowserHandle {
  debugPort: number;
  browserSession: CdpPageSession;
  close: () => Promise<void>;
}

export interface CdpIsolatedPage {
  session: CdpPageSession;
  browserContextId: string;
  targetId: string;
}

export interface WaitForConditionResult<T> {
  ok: boolean;
  elapsedMs: number;
  value: T | null;
}

export interface ClickTargetSpec {
  selector?: string;
  finderJs?: string;
}

interface CdpVersionInfo {
  webSocketDebuggerUrl?: string;
}

async function resolveBrowserWebSocketUrl(debugPort: number, timeoutMs: number): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Failed querying CDP /json/version: HTTP ${res.status}`);
  }
  const info = (await res.json()) as CdpVersionInfo;
  if (!info.webSocketDebuggerUrl) {
    throw new Error("CDP /json/version did not return webSocketDebuggerUrl");
  }
  return info.webSocketDebuggerUrl;
}

export async function launchCdpBrowser(timeoutMs = 15_000): Promise<CdpBrowserHandle> {
  const executable = findBrowserExecutable();
  if (!executable) {
    throw new Error("No headless Chrome or Edge executable found on host for CDP browser audit.");
  }
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), "hust-power-e2e-cdp-"));
  let child: ChildProcess | null = null;
  let browserSession: CdpPageSession | null = null;

  try {
    const launched = await launchBrowserAndWaitForPort(executable, userDataDir, timeoutMs);
    child = launched.child;
    const browserWsUrl = await resolveBrowserWebSocketUrl(launched.debugPort, timeoutMs);
    browserSession = await CdpPageSession.connect(browserWsUrl, timeoutMs);
    const activeSession = browserSession;
    const activeChild = child;

    return {
      debugPort: launched.debugPort,
      browserSession: activeSession,
      close: async () => {
        let browserCloseSent = false;
        try {
          await activeSession.send("Browser.close", {}, 1500);
          browserCloseSent = true;
        } catch {
          // Ignore Browser.close errors if socket already closed.
        }
        activeSession.close();
        await stopChildAndCleanupDir(activeChild, userDataDir, browserCloseSent);
      },
    };
  } catch (err) {
    if (browserSession) {
      browserSession.close();
    }
    await stopChildAndCleanupDir(child, userDataDir, false);
    throw err;
  }
}

export async function withIsolatedCdpPage<T>(
  timeoutMs: number,
  fn: (page: CdpIsolatedPage) => Promise<T>,
  existingBrowser?: CdpBrowserHandle,
): Promise<T> {
  const ownedBrowser = existingBrowser ? null : await launchCdpBrowser(timeoutMs);
  const browser = existingBrowser ?? ownedBrowser;
  if (!browser) {
    throw new Error("Failed initializing CDP browser handle");
  }

  let browserContextId: string | null = null;
  let targetId: string | null = null;
  let session: CdpPageSession | null = null;

  try {
    const ctxRes = await browser.browserSession.send("Target.createBrowserContext", {}, timeoutMs);
    const rawContextId = ctxRes["browserContextId"];
    if (typeof rawContextId !== "string" || rawContextId.length === 0) {
      throw new Error("Target.createBrowserContext returned no browserContextId");
    }
    browserContextId = rawContextId;

    const targetRes = await browser.browserSession.send(
      "Target.createTarget",
      { url: "about:blank", browserContextId },
      timeoutMs,
    );
    const rawTargetId = targetRes["targetId"];
    if (typeof rawTargetId !== "string" || rawTargetId.length === 0) {
      throw new Error("Target.createTarget returned no targetId");
    }
    targetId = rawTargetId;

    const pageWsUrl = `ws://127.0.0.1:${browser.debugPort}/devtools/page/${targetId}`;
    session = await CdpPageSession.connect(pageWsUrl, timeoutMs);
    await session.send("Page.enable", {}, timeoutMs);
    await session.send("Runtime.enable", {}, timeoutMs);
    await session.send("Log.enable", {}, timeoutMs);
    await session.send("Network.enable", {}, timeoutMs);

    return await fn({ session, browserContextId, targetId });
  } finally {
    if (session) {
      session.close();
    }
    if (targetId) {
      try {
        await browser.browserSession.send("Target.closeTarget", { targetId }, 2000);
      } catch {
        // Ignore target teardown errors.
      }
    }
    if (browserContextId) {
      try {
        await browser.browserSession.send(
          "Target.disposeBrowserContext",
          { browserContextId },
          2000,
        );
      } catch {
        // Ignore context disposal errors.
      }
    }
    if (ownedBrowser) {
      await ownedBrowser.close();
    }
  }
}

export async function setPreloadScript(session: CdpPageSession, source: string): Promise<void> {
  await session.send("Page.addScriptToEvaluateOnNewDocument", { source });
}

export async function setReducedMotion(session: CdpPageSession, enabled: boolean): Promise<void> {
  await session.send("Emulation.setEmulatedMedia", {
    features: [
      {
        name: "prefers-reduced-motion",
        value: enabled ? "reduce" : "no-preference",
      },
    ],
  });
}

export async function setViewport(session: CdpPageSession, vp: CdpViewport): Promise<void> {
  await session.send("Emulation.setDeviceMetricsOverride", {
    width: vp.width,
    height: vp.height,
    deviceScaleFactor: vp.deviceScaleFactor ?? 1,
    mobile: vp.mobile ?? vp.width < 768,
  });
}

export async function setContextCookies(
  session: CdpPageSession,
  baseUrl: string,
  cookies: readonly CdpCookieParam[],
): Promise<void> {
  for (const cookie of cookies) {
    const setRes = await session.send("Network.setCookie", {
      name: cookie.name,
      value: cookie.value,
      url: cookie.url ?? baseUrl,
      path: cookie.path ?? "/",
      httpOnly: cookie.httpOnly ?? true,
      sameSite: cookie.sameSite ?? "Lax",
      ...(cookie.domain ? { domain: cookie.domain } : {}),
      ...(cookie.secure !== undefined ? { secure: cookie.secure } : {}),
    });
    if (setRes["success"] === false) {
      throw new Error(`CDP Network.setCookie failed for ${cookie.name}`);
    }
  }
}

export async function waitForCondition<T>(
  session: CdpPageSession,
  predicateFnJs: string,
  timeoutMs = 5000,
): Promise<WaitForConditionResult<T>> {
  const evalTimeoutMs = Math.max(10_000, timeoutMs + 5000);
  return session.evaluate<WaitForConditionResult<T>>(
    `(() => {
      const predicate = (${predicateFnJs});
      const start = performance.now();
      const immediate = predicate();
      if (immediate !== null && immediate !== undefined && immediate !== false) {
        return { ok: true, elapsedMs: Math.round((performance.now() - start) * 100) / 100, value: immediate };
      }
      return new Promise((resolve) => {
        let settled = false;
        const rootEl = document.documentElement || document.body;
        let obs = null;
        const finish = (ok, value) => {
          if (settled) return;
          settled = true;
          if (obs) obs.disconnect();
          resolve({
            ok,
            elapsedMs: Math.round((performance.now() - start) * 100) / 100,
            value: ok ? value : null,
          });
        };
        const check = () => {
          if (settled) return;
          try {
            const out = predicate();
            if (out !== null && out !== undefined && out !== false) {
              finish(true, out);
              return;
            }
          } catch {
            // Keep waiting if DOM nodes are transiently mutating.
          }
          if (performance.now() - start >= ${timeoutMs}) {
            finish(false, null);
          }
        };
        if (rootEl) {
          obs = new MutationObserver(() => check());
          obs.observe(rootEl, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true,
          });
        }
        const tick = () => {
          if (settled) return;
          check();
          if (!settled) {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });
    })()`,
    evalTimeoutMs,
  );
}

export async function dispatchClickAtSelector(
  session: CdpPageSession,
  target: string | ClickTargetSpec,
): Promise<void> {
  const finderExpr =
    typeof target === "string"
      ? `document.querySelector(${JSON.stringify(target)})`
      : target.finderJs
        ? `(${target.finderJs})()`
        : `document.querySelector(${JSON.stringify(target.selector ?? "")})`;
  const label = typeof target === "string" ? target : (target.selector ?? "customFinder");

  const hitInfo = await session.evaluate<
    | { ok: true; x: number; y: number; width: number; height: number }
    | { ok: false; error: string }
  >(`(() => {
    const el = ${finderExpr};
    if (!el || !(el instanceof Element)) {
      return { ok: false, error: 'Target element not found for click: ' + ${JSON.stringify(label)} };
    }
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { ok: false, error: 'Target element has zero size: ' + ${JSON.stringify(label)} };
    }
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || (hit !== el && !el.contains(hit))) {
      const hitDesc = hit ? (hit.tagName + '.' + String(hit.className || '')) : 'null';
      return {
        ok: false,
        error: 'Click target ' + ${JSON.stringify(label)} + ' obscured at (' + Math.round(cx) + ',' + Math.round(cy) + ') by ' + hitDesc,
      };
    }
    return { ok: true, x: cx, y: cy, width: rect.width, height: rect.height };
  })()`);

  if (!hitInfo.ok) {
    throw new Error(hitInfo.error);
  }

  await session.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: hitInfo.x,
    y: hitInfo.y,
    button: "none",
  });
  await session.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: hitInfo.x,
    y: hitInfo.y,
    button: "left",
    clickCount: 1,
  });
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: hitInfo.x,
    y: hitInfo.y,
    button: "left",
    clickCount: 1,
  });
}

export async function dispatchEscapeKey(session: CdpPageSession): Promise<void> {
  await session.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  });
  await session.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  });
}

export async function dispatchInputText(
  session: CdpPageSession,
  selector: string,
  text: string,
): Promise<void> {
  await dispatchClickAtSelector(session, selector);
  const prepared = await session.evaluate<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) {
      return false;
    }
    el.focus();
    el.select();
    return true;
  })()`);
  if (!prepared) {
    throw new Error(`Input target not found or not an input/textarea: ${selector}`);
  }
  await session.send("Input.insertText", { text });
  await session.evaluate(`new Promise((resolve) => requestAnimationFrame(() => resolve(true)))`);
}

async function navigatePage(
  session: CdpPageSession,
  url: string,
  timeoutMs: number,
): Promise<void> {
  const loadPromise = session.waitForEvent("Page.loadEventFired", timeoutMs);
  const navRes = await session.send("Page.navigate", { url }, timeoutMs);
  const navError = typeof navRes["errorText"] === "string" ? navRes["errorText"] : "";
  if (navError.length > 0) {
    void loadPromise.catch(() => undefined);
    throw new Error(`CDP navigation error on ${url}: ${navError}`);
  }
  await loadPromise;
}

async function waitForAppReady(session: CdpPageSession, timeoutMs: number): Promise<void> {
  const ready = await waitForCondition<boolean>(
    session,
    `() => {
      if (window.location.protocol === 'chrome-error:' || window.location.href.startsWith('chrome-error://')) {
        return false;
      }
      const root = document.getElementById('root');
      if (!root || root.childElementCount === 0) return false;
      if (root.querySelector('[aria-busy="true"], .pl-loading, .pl-route-loading')) return false;
      const statusCard = root.querySelector('.pl-status-card[role="status"]');
      const hasWorkspaceShell = root.querySelector(
        'main, header, nav, .pl-main, .pl-ws-header, .pl-admin-ai-grid, svg.pl-admin-ai-chart',
      );
      if (statusCard && !hasWorkspaceShell) return false;
      return (
        root.querySelectorAll('main, header, nav, form, button, a, svg, canvas, h1, h2, table').length > 0 ||
        (root.textContent ?? '').trim().length > 0
      );
    }`,
    timeoutMs,
  );
  if (!ready.ok) {
    throw new Error("Timed out waiting for app root to render non-loading content");
  }
  await session.evaluate(`(async () => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    return true;
  })()`);
}

export interface CdpRound7AuditOptions {
  baseUrl: string;
  timeoutMs?: number;
  aiReplyTimeoutMs?: number;
  allowAiPromptDispatch?: boolean;
  studentCookie?: string;
  staffCookie?: string;
  adminCookie?: string;
}

export interface CdpRound7AuditReport {
  splashElapsedByViewport: Record<string, number>;
  splashNonBlockingVerified: boolean;
  splashAntiCaroVerified: boolean;
  authRoutesAiHiddenChecked: number;
  robotRoutesChecked: number;
  mobileClearanceChecked: boolean;
  footerOverlapChecked: boolean;
  headerControlsChecked: boolean;
  webglFallbackChecked: boolean;
  aiChatRoundTripChecked: boolean;
  popupBoundsDesktop: { width: number; height: number; innerHeight: number; right: number; bottom: number };
  popupHeaderHeightPx: number;
  popupMessagesRatio: number;
  composerGrammarlyDisabled: boolean;
  responsiveChecksCount: number;
  consoleErrorsObserved: number;
}

const SPLASH_VISIBLE_PREDICATE_JS = `() => {
  const candidates = Array.from(document.body ? document.body.children : []).filter((el) => el.id !== 'root');
  for (const el of candidates) {
    const st = getComputedStyle(el);
    const z = Number.parseFloat(st.zIndex || '0');
    const r = el.getBoundingClientRect();
    if (
      st.position === 'fixed' &&
      st.display !== 'none' &&
      st.visibility !== 'hidden' &&
      Number.isFinite(z) &&
      z >= 90 &&
      r.width > 0 &&
      r.height > 0 &&
      (el.textContent ?? '').includes('Hust Power')
    ) {
      if (typeof window.__plR7SplashStartMs !== 'number') {
        window.__plR7SplashStartMs = performance.now();
      }
      const svg = el.querySelector('svg');
      const svgRect = svg ? svg.getBoundingClientRect() : null;
      const buttonCount = el.querySelectorAll('button').length;
      const isNonBlocking =
        el.getAttribute('aria-hidden') === 'true' &&
        st.pointerEvents === 'none';
      const forbiddenLegacyCount = el.querySelectorAll(
        '.pl-splash-progress-track, .pl-splash-progress-fill, [role="progressbar"], .pl-splash-halo-svg, .pl-splash-badge, .pl-splash-corner, .pl-splash-backdrop-grid, .pl-splash-skip-btn',
      ).length;
      let hasCaroBackground = false;
      for (const node of [el, ...Array.from(el.querySelectorAll('*'))]) {
        const nodeStyle = getComputedStyle(node);
        const bgImg = nodeStyle.backgroundImage || '';
        const bgSize = nodeStyle.backgroundSize || '';
        if (!bgImg || bgImg === 'none') continue;
        if (bgImg.includes('repeating-linear-gradient')) {
          hasCaroBackground = true;
          break;
        }
        if (bgImg.includes('data:image/svg+xml') && /grid|pattern|rect/i.test(bgImg)) {
          hasCaroBackground = true;
          break;
        }
        const linearCount = (bgImg.match(/linear-gradient\\(/g) || []).length;
        if (linearCount >= 2 && (/to right|90deg/i.test(bgImg) && /to bottom|180deg|0deg/i.test(bgImg))) {
          hasCaroBackground = true;
          break;
        }
        if (bgImg.includes('radial-gradient') && /\\b\\d{1,2}px\\s+\\d{1,2}px\\b/.test(bgSize)) {
          hasCaroBackground = true;
          break;
        }
      }
      return {
        zIndex: z,
        svgWidth: svgRect ? svgRect.width : 0,
        svgHeight: svgRect ? svgRect.height : 0,
        buttonCount,
        isNonBlocking,
        forbiddenLegacyCount,
        hasCaroBackground,
      };
    }
  }
  return false;
}`;

const SPLASH_GONE_PREDICATE_JS = `() => {
  const candidates = Array.from(document.body ? document.body.children : []).filter((el) => el.id !== 'root');
  for (const el of candidates) {
    const st = getComputedStyle(el);
    const z = Number.parseFloat(st.zIndex || '0');
    const r = el.getBoundingClientRect();
    if (
      st.position === 'fixed' &&
      st.display !== 'none' &&
      st.visibility !== 'hidden' &&
      Number.parseFloat(st.opacity || '1') > 0.05 &&
      Number.isFinite(z) &&
      z >= 90 &&
      r.width > 0 &&
      r.height > 0 &&
      (el.textContent ?? '').includes('Hust Power')
    ) {
      return false;
    }
  }
  const totalElapsedMs =
    typeof window.__plR7SplashStartMs === 'number'
      ? Math.round((performance.now() - window.__plR7SplashStartMs) * 100) / 100
      : null;
  return { gone: true, totalElapsedMs };
}`;

const POPUP_SETTLED_PREDICATE_JS = `() => {
  const drawer = document.querySelector('.pl-ai-drawer[role="dialog"], [role="dialog"].pl-ai-drawer');
  if (!drawer) return false;
  const st = getComputedStyle(drawer);
  const opacity = Number.parseFloat(st.opacity || '1');
  if (!Number.isFinite(opacity) || opacity < 0.98) return false;
  if (typeof drawer.getAnimations === 'function') {
    const running = drawer.getAnimations().some((a) => a.playState === 'running');
    if (running) return false;
  }
  const r = drawer.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const now = performance.now();
  const prev = drawer.__plR7SettlePrev;
  const tf = st.transform || 'none';
  if (!prev) {
    drawer.__plR7SettlePrev = {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      transform: tf,
      ts: now,
      stableCount: 0,
    };
    return false;
  }
  if (now - prev.ts < 12) {
    return false;
  }
  const moved =
    Math.abs(r.left - prev.left) > 0.5 ||
    Math.abs(r.top - prev.top) > 0.5 ||
    Math.abs(r.width - prev.width) > 0.5 ||
    Math.abs(r.height - prev.height) > 0.5 ||
    tf !== prev.transform;
  if (moved) {
    drawer.__plR7SettlePrev = {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      transform: tf,
      ts: now,
      stableCount: 0,
    };
    return false;
  }
  const nextStable = prev.stableCount + 1;
  drawer.__plR7SettlePrev = {
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
    transform: tf,
    ts: now,
    stableCount: nextStable,
  };
  if (nextStable < 2) {
    return false;
  }
  return {
    width: Math.round(r.width * 100) / 100,
    height: Math.round(r.height * 100) / 100,
    left: Math.round(r.left * 100) / 100,
    right: Math.round(r.right * 100) / 100,
    top: Math.round(r.top * 100) / 100,
    bottom: Math.round(r.bottom * 100) / 100,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  };
}`;

export async function runCdpRound7UiAudit(
  options: CdpRound7AuditOptions,
): Promise<CdpRound7AuditReport> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const aiReplyTimeoutMs = options.aiReplyTimeoutMs ?? Math.max(timeoutMs, 60_000);
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const browser = await launchCdpBrowser(timeoutMs);

  const splashElapsedByViewport: Record<string, number> = {};
  let splashNonBlockingVerified = false;
  let splashAntiCaroVerified = false;
  let authRoutesAiHiddenChecked = 0;
  let robotRoutesChecked = 0;
  let mobileClearanceChecked = false;
  let footerOverlapChecked = false;
  let headerControlsChecked = false;
  let webglFallbackChecked = false;
  let aiChatRoundTripChecked = false;
  let popupBoundsDesktop = { width: 0, height: 0, innerHeight: 0, right: 0, bottom: 0 };
  let popupHeaderHeightPx = 0;
  let popupMessagesRatio = 0;
  let composerGrammarlyDisabled = false;
  let responsiveChecksCount = 0;
  let consoleErrorsObserved = 0;

  const assertNoSessionErrors = (session: CdpPageSession, step: string) => {
    const errs = session.getErrors();
    consoleErrorsObserved += errs.length;
    if (errs.length > 0) {
      throw new Error(`Console/page errors detected in ${step}: ${errs.join(" | ")}`);
    }
  };

  try {
    // Group A1 + A2: Brand Intro Splash auto-dismiss (2.2s-3.8s), logo/text, non-blocking, and once-per-session gating.
    for (const vp of [
      { width: 1280, height: 720, mobile: false },
      { width: 375, height: 812, mobile: true },
    ] as const) {
      const vpKey = `${vp.width}x${vp.height}`;
      await withIsolatedCdpPage(
        timeoutMs,
        async ({ session }) => {
          await setViewport(session, vp);
          if (options.studentCookie) {
            await setContextCookies(session, baseUrl, [
              { name: "HUST_POWER_SESSION", value: options.studentCookie, url: baseUrl },
            ]);
          }
          await navigatePage(session, `${baseUrl}/login`, timeoutMs);

          const shown = await waitForCondition<{
            zIndex: number;
            svgWidth: number;
            svgHeight: number;
            buttonCount: number;
            isNonBlocking: boolean;
            forbiddenLegacyCount: number;
            hasCaroBackground: boolean;
          }>(session, SPLASH_VISIBLE_PREDICATE_JS, 4000);
          if (!shown.ok || !shown.value) {
            throw new Error(`BrandIntroSplash did not appear on clean session @ ${vpKey}`);
          }
          if (shown.value.svgWidth < 44 || shown.value.svgHeight < 44) {
            throw new Error(
              `BrandIntroSplash logo SVG too small (${shown.value.svgWidth}x${shown.value.svgHeight}) @ ${vpKey}`,
            );
          }
          if (shown.value.buttonCount !== 0 || !shown.value.isNonBlocking) {
            throw new Error(
              `BrandIntroSplash must be non-blocking without skip button @ ${vpKey}: ${JSON.stringify(shown.value)}`,
            );
          }
          if (shown.value.forbiddenLegacyCount > 0) {
            throw new Error(
              `BrandIntroSplash rendered ${shown.value.forbiddenLegacyCount} forbidden legacy progress/halo/badge/corner/grid/skip elements @ ${vpKey}`,
            );
          }
          if (shown.value.hasCaroBackground) {
            throw new Error(`BrandIntroSplash rendered forbidden caro/grid background @ ${vpKey}`);
          }
          splashAntiCaroVerified = true;

          // While splash is active, verify .pl-app-route-frame is non-blocking and layout does not overflow.
          await waitForAppReady(session, timeoutMs);
          const frameCheck = await session.evaluate<{
            hasInert: boolean;
            ariaHidden: string | null;
            hasLoading: boolean;
            overflowX: boolean;
          }>(`(() => {
            const frame = document.querySelector('.pl-app-route-frame');
            const root = document.getElementById('root');
            return {
              hasInert: frame ? frame.hasAttribute('inert') : false,
              ariaHidden: frame ? frame.getAttribute('aria-hidden') : null,
              hasLoading: Boolean(root && root.querySelector('[aria-busy="true"], .pl-loading, .pl-route-loading')),
              overflowX: document.documentElement.scrollWidth > window.innerWidth,
            };
          })()`);
          if (frameCheck.hasInert || frameCheck.ariaHidden === "true" || frameCheck.hasLoading) {
            throw new Error(
              `BrandIntroSplash blocked .pl-app-route-frame or leaked loading state: ${JSON.stringify(frameCheck)}`,
            );
          }
          if (frameCheck.overflowX) {
            throw new Error(`BrandIntroSplash caused horizontal overflow @ ${vpKey}`);
          }

          // Wait via MutationObserver + rAF for natural auto-dismissal within [2200, 3800]ms
          // measured from window.__plR7SplashStartMs captured when splash first appeared.
          const gone = await waitForCondition<{ gone: true; totalElapsedMs: number | null }>(
            session,
            SPLASH_GONE_PREDICATE_JS,
            5500,
          );
          if (!gone.ok) {
            throw new Error(`BrandIntroSplash failed to auto-dismiss within 5500ms @ ${vpKey}`);
          }
          const splashElapsedMs = gone.value?.totalElapsedMs ?? gone.elapsedMs;
          if (splashElapsedMs < 2200 || splashElapsedMs > 3800) {
            throw new Error(
              `BrandIntroSplash auto-dismiss elapsed ${splashElapsedMs}ms outside expected [2200, 3800]ms @ ${vpKey}`,
            );
          }
          splashElapsedByViewport[vpKey] = splashElapsedMs;

          const seenFlag = await session.evaluate<string | null>(
            `sessionStorage.getItem('hust_power.intro_splash.seen')`,
          );
          if (!seenFlag) {
            throw new Error(`sessionStorage['hust_power.intro_splash.seen'] was not set @ ${vpKey}`);
          }

          // A2: Reload and navigate within same session -> splash must NOT re-appear.
          await navigatePage(session, `${baseUrl}/login`, timeoutMs);
          await waitForAppReady(session, timeoutMs);
          const onReload = await session.evaluate<boolean>(`Boolean((${SPLASH_VISIBLE_PREDICATE_JS})())`);
          if (onReload) {
            throw new Error(`BrandIntroSplash re-appeared after reload in same session @ ${vpKey}`);
          }

          if (options.studentCookie) {
            await navigatePage(session, `${baseUrl}/map`, timeoutMs);
            await waitForAppReady(session, timeoutMs);
            const onMapNav = await session.evaluate<boolean>(`Boolean((${SPLASH_VISIBLE_PREDICATE_JS})())`);
            if (onMapNav) {
              throw new Error(`BrandIntroSplash re-appeared on /map navigation @ ${vpKey}`);
            }
          }
          assertNoSessionErrors(session, `Splash A1/A2 @ ${vpKey}`);
        },
        browser,
      );
    }

    // Group A3: U8 non-blocking BrandIntroSplash permits immediate underlying form hit-testing while visible.
    await withIsolatedCdpPage(
      timeoutMs,
      async ({ session }) => {
        await setViewport(session, { width: 1280, height: 720, mobile: false });
        await navigatePage(session, `${baseUrl}/login`, timeoutMs);
        await waitForAppReady(session, timeoutMs);
        const shown = await waitForCondition<{
          buttonCount: number;
          isNonBlocking: boolean;
        }>(session, SPLASH_VISIBLE_PREDICATE_JS, 4000);
        if (!shown.ok || !shown.value) {
          throw new Error("BrandIntroSplash did not appear for U8 non-blocking check");
        }
        const hitCheck = await session.evaluate<{
          loginHitOk: boolean;
        }>(`(() => {
          const input = document.querySelector('#root input, #root button');
          let loginHitOk = false;
          if (input) {
            const r = input.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            loginHitOk = Boolean(hit && (hit === input || input.contains(hit)));
          }
          return { loginHitOk };
        })()`);
        if (!hitCheck.loginHitOk || shown.value.buttonCount !== 0 || !shown.value.isNonBlocking) {
          throw new Error(
            `BrandIntroSplash blocked underlying form or rendered skip button: ${JSON.stringify({ shown: shown.value, hitCheck })}`,
          );
        }
        splashNonBlockingVerified = true;
        assertNoSessionErrors(session, "Splash A3 U8 non-blocking");
      },
      browser,
    );

    // Group A4: prefers-reduced-motion: reduce.
    await withIsolatedCdpPage(
      timeoutMs,
      async ({ session }) => {
        await setViewport(session, { width: 1280, height: 720, mobile: false });
        await setReducedMotion(session, true);
        await navigatePage(session, `${baseUrl}/login`, timeoutMs);
        await waitForAppReady(session, timeoutMs);
        const gone = await waitForCondition<{ gone: true; totalElapsedMs: number | null }>(
          session,
          SPLASH_GONE_PREDICATE_JS,
          4000,
        );
        if (!gone.ok) {
          throw new Error("BrandIntroSplash remained stuck under prefers-reduced-motion: reduce");
        }
        const seen = await session.evaluate<string | null>(
          `sessionStorage.getItem('hust_power.intro_splash.seen')`,
        );
        if (!seen) {
          throw new Error("sessionStorage['hust_power.intro_splash.seen'] missing under reduced motion");
        }
        assertNoSessionErrors(session, "Splash A4 reduced-motion");
      },
      browser,
    );

    // Group A5: Non-interference with /admin/ai svg.pl-admin-ai-chart on clean sessionStorage.
    if (options.adminCookie) {
      for (const vp of [
        { width: 375, height: 812, mobile: true },
        { width: 1280, height: 720, mobile: false },
      ] as const) {
        await withIsolatedCdpPage(
          timeoutMs,
          async ({ session }) => {
            await setViewport(session, vp);
            await setContextCookies(session, baseUrl, [
              { name: "HUST_POWER_SESSION", value: options.adminCookie ?? "", url: baseUrl },
            ]);
            await navigatePage(session, `${baseUrl}/admin/ai`, timeoutMs);
            await waitForAppReady(session, timeoutMs);
            const chartCheck = await waitForCondition<boolean>(
              session,
              `() => {
                const svg = document.querySelector('svg.pl-admin-ai-chart');
                if (!svg) return false;
                const r = svg.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
              }`,
              4000,
            );
            if (!chartCheck.ok) {
              throw new Error(`/admin/ai svg.pl-admin-ai-chart missing with clean sessionStorage @ ${vp.width}x${vp.height}`);
            }
            const overflowX = await session.evaluate<boolean>(
              `document.documentElement.scrollWidth > window.innerWidth`,
            );
            if (overflowX) {
              throw new Error(`Horizontal overflow on /admin/ai with Splash @ ${vp.width}x${vp.height}`);
            }
            assertNoSessionErrors(session, `Splash A5 /admin/ai @ ${vp.width}x${vp.height}`);
          },
          browser,
        );
      }
    }

    // Group B1: AI Robot Trigger MUST be hidden on unauthenticated public auth routes (/login, /forgot-password),
    // and visible, >= 44x44px, hit-testable across authenticated workspace routes.
    const authRoutes = ["/login", "/forgot-password"];
    for (const authRoute of authRoutes) {
      for (const vp of [
        { width: 375, height: 812, mobile: true },
        { width: 1280, height: 720, mobile: false },
      ] as const) {
        await withIsolatedCdpPage(
          timeoutMs,
          async ({ session }) => {
            await setPreloadScript(
              session,
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');",
            );
            await setViewport(session, vp);
            await navigatePage(session, `${baseUrl}${authRoute}`, timeoutMs);
            await waitForAppReady(session, timeoutMs);

            const leaked = await session.evaluate<{ hasTrigger: boolean; hasDrawer: boolean }>(`(() => {
              const trigger = (${AI_TRIGGER_FINDER_JS})();
              const drawer = document.querySelector('.pl-ai-drawer');
              return { hasTrigger: Boolean(trigger), hasDrawer: Boolean(drawer) };
            })()`);
            if (leaked.hasTrigger || leaked.hasDrawer) {
              throw new Error(
                `Unauthenticated route ${authRoute} leaked AI assistant UI (${JSON.stringify(leaked)}) @ ${vp.width}x${vp.height}`,
              );
            }
            authRoutesAiHiddenChecked += 1;
            assertNoSessionErrors(session, `Auth-hidden AI B1 ${authRoute} @ ${vp.width}x${vp.height}`);
          },
          browser,
        );
      }
    }

    const routeConfigs: Array<{ route: string; cookie: string }> = [];
    if (options.studentCookie) {
      routeConfigs.push({ route: "/map", cookie: options.studentCookie });
      routeConfigs.push({ route: "/lending", cookie: options.studentCookie });
    }
    if (options.staffCookie) {
      routeConfigs.push({ route: "/staff", cookie: options.staffCookie });
    }
    if (options.adminCookie) {
      routeConfigs.push({ route: "/admin/ai", cookie: options.adminCookie });
    }

    for (const rc of routeConfigs) {
      for (const vp of [
        { width: 375, height: 812, mobile: true },
        { width: 1280, height: 720, mobile: false },
        { width: 1920, height: 1080, mobile: false },
      ] as const) {
        await withIsolatedCdpPage(
          timeoutMs,
          async ({ session }) => {
            await setPreloadScript(
              session,
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');",
            );
            await setViewport(session, vp);
            if (rc.cookie) {
              await setContextCookies(session, baseUrl, [
                { name: "HUST_POWER_SESSION", value: rc.cookie, url: baseUrl },
              ]);
            }
            await navigatePage(session, `${baseUrl}${rc.route}`, timeoutMs);
            await waitForAppReady(session, timeoutMs);

            const triggerResult = await waitForCondition<{
              width: number;
              height: number;
              left: number;
              right: number;
              top: number;
              bottom: number;
              hitOk: boolean;
              overlapFooter: boolean;
              innerWidth: number;
              innerHeight: number;
            }>(
              session,
              `() => {
                const el = (${AI_TRIGGER_FINDER_JS})();
                if (!el) return false;
                const r = el.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) return false;
                const cx = r.left + r.width / 2;
                const cy = r.top + r.height / 2;
                const hit = document.elementFromPoint(cx, cy);
                const hitOk = Boolean(hit && (hit === el || el.contains(hit)));
                const overlapFooter = (${AI_TRIGGER_FOOTER_OVERLAP_JS})(r);
                return {
                  width: r.width,
                  height: r.height,
                  left: r.left,
                  right: r.right,
                  top: r.top,
                  bottom: r.bottom,
                  hitOk,
                  overlapFooter,
                  innerWidth: window.innerWidth,
                  innerHeight: window.innerHeight,
                };
              }`,
              4000,
            );
            if (!triggerResult.ok || !triggerResult.value) {
              throw new Error(`AI Robot Trigger missing on ${rc.route} @ ${vp.width}x${vp.height}`);
            }
            const tv = triggerResult.value;
            if (tv.width < 44 || tv.height < 44) {
              throw new Error(
                `AI Robot Trigger too small (${tv.width}x${tv.height}) on ${rc.route} @ ${vp.width}x${vp.height}`,
              );
            }
            if (tv.left < 0 || tv.top < 0 || tv.right > tv.innerWidth || tv.bottom > tv.innerHeight) {
              throw new Error(
                `AI Robot Trigger outside viewport (${JSON.stringify(tv)}) on ${rc.route} @ ${vp.width}x${vp.height}`,
              );
            }
            if (!tv.hitOk) {
              throw new Error(
                `AI Robot Trigger obscured on ${rc.route} @ ${vp.width}x${vp.height}`,
              );
            }
            if (tv.overlapFooter) {
              throw new Error(
                `AI Robot Trigger overlaps footer text/controls on ${rc.route} @ ${vp.width}x${vp.height}`,
              );
            }
            if (!vp.mobile) {
              footerOverlapChecked = true;
            }
            robotRoutesChecked += 1;
            assertNoSessionErrors(session, `Robot B1 ${rc.route} @ ${vp.width}x${vp.height}`);
          },
          browser,
        );
      }
    }

    // Group B2: Mobile clearance above .pl-ws-mobile-nav & .pl-ws-pinned-bar at 375x812.
    if (options.studentCookie) {
      await withIsolatedCdpPage(
        timeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');",
          );
          await setViewport(session, { width: 375, height: 812, mobile: true });
          await setContextCookies(session, baseUrl, [
            { name: "HUST_POWER_SESSION", value: options.studentCookie ?? "", url: baseUrl },
          ]);
          await navigatePage(session, `${baseUrl}/map`, timeoutMs);
          await waitForAppReady(session, timeoutMs);

          const clearance = await waitForCondition<{
            triggerBottom: number;
            mobileNavTop: number;
            pinnedOverlap: boolean;
          }>(
            session,
            `() => {
              const trigger = (${AI_TRIGGER_FINDER_JS})();
              const mobileNav = document.querySelector('.pl-ws-mobile-nav, .pl-mobile-bottom-nav');
              const pinnedBar = document.querySelector('.pl-ws-pinned-bar, .pl-pinned-active-bar');
              if (!trigger || !mobileNav || !pinnedBar) return false;
              const tr = trigger.getBoundingClientRect();
              const mr = mobileNav.getBoundingClientRect();
              const pr = pinnedBar.getBoundingClientRect();
              if (tr.width <= 0 || mr.height <= 0 || pr.height <= 0) return false;
              const pinnedOverlap = !(
                tr.right <= pr.left ||
                tr.left >= pr.right ||
                tr.bottom <= pr.top ||
                tr.top >= pr.bottom
              );
              return {
                triggerBottom: tr.bottom,
                mobileNavTop: mr.top,
                pinnedOverlap,
              };
            }`,
            5000,
          );
          if (!clearance.ok || !clearance.value) {
            throw new Error("Timed out waiting for .pl-ws-mobile-nav and .pl-ws-pinned-bar on /map @ 375x812");
          }
          if (clearance.value.triggerBottom > clearance.value.mobileNavTop) {
            throw new Error(
              `AI Trigger bottom (${clearance.value.triggerBottom}) overlaps MobileBottomNav top (${clearance.value.mobileNavTop})`,
            );
          }
          if (clearance.value.pinnedOverlap) {
            throw new Error("AI Trigger overlaps PinnedActiveBar on /map @ 375x812");
          }
          mobileClearanceChecked = true;
          assertNoSessionErrors(session, "Robot B2 mobile clearance");
        },
        browser,
      );
    }

    // Group B3: WebGL unavailable fallback + webglcontextlost recovery.
    if (options.studentCookie) {
      await withIsolatedCdpPage(
        timeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "const origGetContext = HTMLCanvasElement.prototype.getContext;",
              "HTMLCanvasElement.prototype.getContext = function(type, ...args) {",
              "  if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;",
              "  return origGetContext.call(this, type, ...args);",
              "};",
            ].join("\n"),
          );
          await setViewport(session, { width: 1280, height: 720, mobile: false });
          await setContextCookies(session, baseUrl, [
            { name: "HUST_POWER_SESSION", value: options.studentCookie ?? "", url: baseUrl },
          ]);
          await navigatePage(session, `${baseUrl}/map`, timeoutMs);
          await waitForAppReady(session, timeoutMs);

          const fallbackCheck = await waitForCondition<{
            svgCount: number;
            canvasCount: number;
          }>(
            session,
            `() => {
              const trigger = (${AI_TRIGGER_FINDER_JS})();
              if (!trigger) return false;
              const svgs = Array.from(trigger.querySelectorAll('svg')).filter((s) => {
                const r = s.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
              });
              const canvases = trigger.querySelectorAll('canvas').length;
              if (svgs.length === 0) return false;
              return { svgCount: svgs.length, canvasCount: canvases };
            }`,
            4000,
          );
          if (!fallbackCheck.ok || !fallbackCheck.value || fallbackCheck.value.canvasCount !== 0) {
            throw new Error(
              `WebGL fallback failed: expected SVG fallback with 0 canvas, got ${JSON.stringify(fallbackCheck)}`,
            );
          }
          await dispatchClickAtSelector(session, { finderJs: AI_TRIGGER_FINDER_JS });
          const popupOpened = await waitForCondition<Record<string, unknown>>(
            session,
            POPUP_SETTLED_PREDICATE_JS,
            3000,
          );
          if (!popupOpened.ok) {
            throw new Error("Clicking AI Robot SVG fallback did not open and settle dialog popup");
          }
          webglFallbackChecked = true;
          assertNoSessionErrors(session, "Robot B3 WebGL fallback");
        },
        browser,
      );

      // Group B4: Compact bottom-right popup geometry + SSE chat + Escape focus restoration + mobile fit.
      await withIsolatedCdpPage(
        timeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');",
          );
          await setViewport(session, { width: 1280, height: 720, mobile: false });
          await setContextCookies(session, baseUrl, [
            { name: "HUST_POWER_SESSION", value: options.studentCookie ?? "", url: baseUrl },
          ]);
          await navigatePage(session, `${baseUrl}/map`, timeoutMs);
          await waitForAppReady(session, timeoutMs);

          // If a <canvas> WebGL robot is rendered, wait for R3F onCreated to attach its
          // webglcontextlost listener (defaultPrevented === true) and verify clean SVG recovery.
          const hasCanvas = await session.evaluate<boolean>(`(() => {
            const trigger = (${AI_TRIGGER_FINDER_JS})();
            return Boolean(trigger && trigger.querySelector('canvas'));
          })()`);
          if (hasCanvas) {
            const lostDispatched = await waitForCondition<boolean>(
              session,
              `() => {
                const trigger = (${AI_TRIGGER_FINDER_JS})();
                if (!trigger) return false;
                const svgReady = Array.from(trigger.querySelectorAll('svg')).some((s) => {
                  const r = s.getBoundingClientRect();
                  return r.width > 0 && r.height > 0;
                });
                if (svgReady && !trigger.querySelector('canvas')) return true;
                const canvas = trigger.querySelector('canvas');
                if (!canvas) return false;
                const ev = new Event('webglcontextlost', { cancelable: true });
                return !canvas.dispatchEvent(ev);
              }`,
              4000,
            );
            if (!lostDispatched.ok) {
              throw new Error("webglcontextlost listener was not attached to AI robot canvas");
            }
            const recovered = await waitForCondition<boolean>(
              session,
              `() => {
                const trigger = (${AI_TRIGGER_FINDER_JS})();
                if (!trigger) return false;
                if (trigger.querySelector('canvas')) return false;
                return Array.from(trigger.querySelectorAll('svg')).some((s) => {
                  const r = s.getBoundingClientRect();
                  return r.width > 0 && r.height > 0;
                });
              }`,
              3000,
            );
            if (!recovered.ok) {
              throw new Error("webglcontextlost did not recover to AiRobotSvg2D fallback");
            }
          }

          await dispatchClickAtSelector(session, { finderJs: AI_TRIGGER_FINDER_JS });
          const popupReady = await waitForCondition<{
            width: number;
            height: number;
            left: number;
            right: number;
            top: number;
            bottom: number;
            scrollWidth: number;
            innerWidth: number;
            innerHeight: number;
          }>(session, POPUP_SETTLED_PREDICATE_JS, 3000);
          if (!popupReady.ok || !popupReady.value) {
            throw new Error("Compact AI chat popup did not open and settle on /map @ 1280x720");
          }
          const pb = popupReady.value;
          if (pb.width < 320 || pb.width > 460) {
            throw new Error(`Desktop AI popup width ${pb.width}px outside [320, 460]`);
          }
          if (pb.height >= pb.innerHeight * 0.88) {
            throw new Error(`Desktop AI popup height ${pb.height}px >= 88% of ${pb.innerHeight}px`);
          }
          if (pb.left <= pb.innerWidth * 0.45 || pb.right > pb.innerWidth || pb.bottom > pb.innerHeight || pb.bottom < pb.innerHeight - 120) {
            throw new Error(`Desktop AI popup not anchored at bottom-right: ${JSON.stringify(pb)}`);
          }
          popupBoundsDesktop = {
            width: pb.width,
            height: pb.height,
            innerHeight: pb.innerHeight,
            right: pb.right,
            bottom: pb.bottom,
          };

          const uxMetrics = await session.evaluate<{
            ok: boolean;
            issue: string;
            headerHeight: number;
            messagesRatio: number;
            suggestionCount: number;
            hasRoleBadge: boolean;
            grammarlyDisabled: boolean;
            hasTriggerGraphic: boolean;
          }>(`(() => {
            const drawer = document.querySelector('.pl-ai-drawer');
            const header = drawer ? drawer.querySelector('.pl-ai-drawer-header') : null;
            const messages = drawer ? drawer.querySelector('.pl-ai-messages') : null;
            const roleBadge = drawer ? drawer.querySelector('.pl-ai-role-badge') : null;
            const suggestions = drawer ? drawer.querySelectorAll('.pl-ai-suggestions .pl-ai-suggestion-btn') : [];
            const pill = drawer ? drawer.querySelector('.pl-ai-composer-pill') : null;
            const input = drawer ? drawer.querySelector('textarea.pl-ai-composer-input') : null;
            const trigger = (${AI_TRIGGER_FINDER_JS})();
            if (!drawer || !header || !messages) {
              return { ok: false, issue: 'missing drawer/header/messages', headerHeight: 0, messagesRatio: 0, suggestionCount: 0, hasRoleBadge: false, grammarlyDisabled: false, hasTriggerGraphic: false };
            }
            const dr = drawer.getBoundingClientRect();
            const hr = header.getBoundingClientRect();
            const mr = messages.getBoundingClientRect();
            const headerHeight = Math.round(hr.height * 100) / 100;
            const messagesRatio = dr.height > 0 ? Math.round((mr.height / dr.height) * 1000) / 1000 : 0;
            const suggestionCount = suggestions.length;
            const hasRoleBadge = Boolean(roleBadge && (roleBadge.textContent ?? '').trim().length > 0);
            const grammarlyDisabled = Boolean(
              pill &&
              input &&
              input.getAttribute('data-gramm') === 'false' &&
              input.getAttribute('data-gramm_editor') === 'false' &&
              input.getAttribute('data-enable-grammarly') === 'false' &&
              input.getAttribute('spellcheck') === 'false'
            );
            const canvas = trigger ? trigger.querySelector('canvas') : null;
            const svg = trigger ? trigger.querySelector('svg') : null;
            const hasTriggerGraphic = Boolean(
              (canvas && canvas.getBoundingClientRect().width > 0 && canvas.getBoundingClientRect().height > 0) ||
              (svg && svg.getBoundingClientRect().width > 0 && svg.getBoundingClientRect().height > 0)
            );
            const issues = [];
            if (headerHeight <= 0 || headerHeight > 56) issues.push('headerHeight=' + headerHeight + 'px');
            if (messagesRatio < 0.70) issues.push('messagesRatio=' + messagesRatio);
            if (suggestionCount < 3) issues.push('suggestionCount=' + suggestionCount);
            if (!hasRoleBadge) issues.push('missing role badge');
            if (!grammarlyDisabled) issues.push('composer pill/Grammarly attributes missing');
            if (!hasTriggerGraphic) issues.push('trigger missing canvas/svg graphic');
            return {
              ok: issues.length === 0,
              issue: issues.join('; '),
              headerHeight,
              messagesRatio,
              suggestionCount,
              hasRoleBadge,
              grammarlyDisabled,
              hasTriggerGraphic,
            };
          })()`);
          if (!uxMetrics.ok) {
            throw new Error(`AI popup UX audit failed on /map @ 1280x720: ${uxMetrics.issue}`);
          }
          popupHeaderHeightPx = uxMetrics.headerHeight;
          popupMessagesRatio = uxMetrics.messagesRatio;
          composerGrammarlyDisabled = uxMetrics.grammarlyDisabled;

          // Permanent AI Free-Tier Anti-Spam Policy:
          // Only dispatch a chat prompt when explicitly opted in for the mock server (allowAiPromptDispatch === true).
          // In live mode, verify the drawer, suggestion chips, and composer submit button render cleanly without calling live LLMs.
          if (options.allowAiPromptDispatch === true) {
            await dispatchInputText(session, ".pl-ai-drawer textarea", "Tim phong D9 con o cam");
            await dispatchClickAtSelector(session, '.pl-ai-drawer .pl-ai-composer button[type="submit"]');
            const replyReady = await waitForCondition<boolean>(
              session,
              `() => {
                const msgs = document.querySelectorAll('.pl-ai-drawer .pl-ai-msg.is-assistant');
                return Array.from(msgs).some((m) => {
                  const body = m.querySelector('.pl-ai-msg-body');
                  if (body) {
                    return (body.textContent ?? '').trim().length > 0;
                  }
                  if (m.querySelector('.pl-ai-msg-meta, .pl-ai-msg-author')) {
                    const clone = m.cloneNode(true);
                    for (const meta of clone.querySelectorAll('.pl-ai-msg-meta, .pl-ai-msg-author')) {
                      meta.remove();
                    }
                    return (clone.textContent ?? '').trim().length > 0;
                  }
                  return (m.textContent ?? '').trim().length > 0;
                });
              }`,
              aiReplyTimeoutMs,
            );
            if (!replyReady.ok) {
              throw new Error("AI popup did not render assistant reply after sending message");
            }
            aiChatRoundTripChecked = true;
          } else {
            const composerReady = await session.evaluate<boolean>(`(() => {
              const drawer = document.querySelector('.pl-ai-drawer');
              const textarea = drawer ? drawer.querySelector('textarea.pl-ai-composer-input') : null;
              const submit = drawer ? drawer.querySelector('.pl-ai-composer button[type="submit"]') : null;
              if (!textarea || !submit) return false;
              const tr = textarea.getBoundingClientRect();
              const sr = submit.getBoundingClientRect();
              return tr.width > 0 && tr.height > 0 && sr.width > 0 && sr.height > 0;
            })()`);
            if (!composerReady) {
              throw new Error("AI popup composer textarea/submit not visible on /map @ 1280x720");
            }
          }

          await dispatchEscapeKey(session);
          const closed = await waitForCondition<boolean>(
            session,
            `() => !document.querySelector('.pl-ai-drawer[role="dialog"], [role="dialog"].pl-ai-drawer')`,
            2000,
          );
          if (!closed.ok) {
            throw new Error("Escape did not close AI popup");
          }
          const focusRestored = await session.evaluate<boolean>(`(() => {
            const trigger = (${AI_TRIGGER_FINDER_JS})();
            if (!trigger) return false;
            return document.activeElement === trigger || trigger.contains(document.activeElement);
          })()`);
          if (!focusRestored) {
            throw new Error("Closing AI popup via Escape did not restore focus to trigger");
          }

          // Verify header controls (AccountMenu theme switch & LanguageSwitcher) respond cleanly while AI drawer is open (light-dismiss + toggle/menu).
          await dispatchClickAtSelector(session, { finderJs: AI_TRIGGER_FINDER_JS });
          const reopenedTheme = await waitForCondition<boolean>(session, `() => Boolean((${POPUP_SETTLED_PREDICATE_JS})())`, 3000);
          if (!reopenedTheme.ok) {
            throw new Error("AI popup failed to reopen before AccountMenu theme switch interaction check");
          }
          await dispatchClickAtSelector(session, "button.pl-ws-account-trigger");
          const menuAndDismissOk = await waitForCondition<string | null>(
            session,
            `() => {
              const drawerGone = !document.querySelector('.pl-ai-drawer[role="dialog"], [role="dialog"].pl-ai-drawer');
              const switchEl = document.querySelector('[data-testid="header-menu-theme-switch"][role="switch"]');
              if (!drawerGone || !switchEl) return null;
              return switchEl.getAttribute('aria-checked');
            }`,
            3000,
          );
          if (!menuAndDismissOk.ok || menuAndDismissOk.value === null) {
            throw new Error("Clicking AccountMenu trigger while AI drawer was open did not light-dismiss drawer and open [data-testid='header-menu-theme-switch']");
          }
          const initialThemeChecked = menuAndDismissOk.value;
          await dispatchClickAtSelector(session, '[data-testid="header-menu-theme-switch"][role="switch"]');
          const themeToggledInMenuOk = await waitForCondition<boolean>(
            session,
            `() => {
              const switchEl = document.querySelector('[data-testid="header-menu-theme-switch"][role="switch"]');
              const checked = switchEl?.getAttribute('aria-checked');
              return checked !== null && checked !== ${JSON.stringify(initialThemeChecked)};
            }`,
            3000,
          );
          if (!themeToggledInMenuOk.ok) {
            throw new Error("Clicking [data-testid='header-menu-theme-switch'] inside AccountMenu did not toggle aria-checked while keeping menu open");
          }
          await dispatchEscapeKey(session);

          await dispatchClickAtSelector(session, { finderJs: AI_TRIGGER_FINDER_JS });
          const reopenedLang = await waitForCondition<boolean>(session, `() => Boolean((${POPUP_SETTLED_PREDICATE_JS})())`, 3000);
          if (!reopenedLang.ok) {
            throw new Error("AI popup failed to reopen before LanguageSwitcher interaction check");
          }
          await dispatchClickAtSelector(session, "button.pl-ws-lang-trigger");
          const langAndDismissOk = await waitForCondition<boolean>(
            session,
            `() => {
              const drawerGone = !document.querySelector('.pl-ai-drawer[role="dialog"], [role="dialog"].pl-ai-drawer');
              const menuOpen = Boolean(document.querySelector('.pl-ws-lang-menu'));
              return drawerGone && menuOpen;
            }`,
            3000,
          );
          if (!langAndDismissOk.ok) {
            throw new Error("Clicking LanguageSwitcher while AI drawer was open did not light-dismiss drawer and open .pl-ws-lang-menu");
          }
          await dispatchEscapeKey(session);
          headerControlsChecked = true;

          // Mobile 375x812 popup geometry check.
          await setViewport(session, { width: 375, height: 812, mobile: true });
          await dispatchClickAtSelector(session, { finderJs: AI_TRIGGER_FINDER_JS });
          const mobilePopup = await waitForCondition<{
            left: number;
            right: number;
            top: number;
            bottom: number;
            scrollWidth: number;
            innerWidth: number;
            innerHeight: number;
          }>(session, POPUP_SETTLED_PREDICATE_JS, 3000);
          if (!mobilePopup.ok || !mobilePopup.value) {
            throw new Error("AI popup failed to open and settle on /map @ 375x812");
          }
          const mp = mobilePopup.value;
          if (mp.left < 0 || mp.top < 0 || mp.right > mp.innerWidth || mp.bottom > mp.innerHeight || mp.scrollWidth > mp.innerWidth) {
            throw new Error(`Mobile AI popup overflows viewport: ${JSON.stringify(mp)}`);
          }
          assertNoSessionErrors(session, "Robot B4 popup interaction");
        },
        browser,
      );
    }

    // Group C: Responsive Icon-Only (<768px) vs Icon+Text (>=768px) across 4 viewports and vi/en/ja.
    if (options.studentCookie) {
      const responsiveMatrix: Array<{
        lang: "vi" | "en" | "ja";
        vp: CdpViewport;
      }> = [
        { lang: "vi", vp: { width: 375, height: 812, mobile: true } },
        { lang: "vi", vp: { width: 768, height: 1024, mobile: false } },
        { lang: "vi", vp: { width: 1280, height: 720, mobile: false } },
        { lang: "vi", vp: { width: 1920, height: 1080, mobile: false } },
        { lang: "en", vp: { width: 375, height: 812, mobile: true } },
        { lang: "en", vp: { width: 768, height: 1024, mobile: false } },
        { lang: "ja", vp: { width: 375, height: 812, mobile: true } },
        { lang: "ja", vp: { width: 768, height: 1024, mobile: false } },
      ];

      for (const entry of responsiveMatrix) {
        const vpLabel = `${entry.lang}@${entry.vp.width}x${entry.vp.height}`;
        await withIsolatedCdpPage(
          timeoutMs,
          async ({ session }) => {
            await setPreloadScript(
              session,
              [
                "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
                "localStorage.setItem('powerlink.onboarding.dismissed','1');",
                `localStorage.setItem('powerlink.language', ${JSON.stringify(entry.lang)});`,
              ].join("\n"),
            );
            await setViewport(session, entry.vp);
            await setContextCookies(session, baseUrl, [
              { name: "HUST_POWER_SESSION", value: options.studentCookie ?? "", url: baseUrl },
            ]);
            await navigatePage(session, `${baseUrl}/map`, timeoutMs);
            await waitForAppReady(session, timeoutMs);

            // Type "D9" into search input so the Clear button becomes visible alongside Search.
            await dispatchInputText(session, ".pl-ws-search-form input", "D9");
            const clearReady = await waitForCondition<boolean>(
              session,
              `() => {
                const form = document.querySelector('.pl-ws-search-form');
                if (!form) return false;
                const buttons = Array.from(form.querySelectorAll('button'));
                return buttons.some((b) => !b.classList.contains('pl-ws-filter-mobile-toggle') && b.type !== 'submit' && b.getBoundingClientRect().width > 0);
              }`,
              2000,
            );
            if (!clearReady.ok) {
              throw new Error(`Clear button did not appear after typing search query in ${vpLabel}`);
            }

            // Open AI popup briefly and wait for spring settlement so composer Send button is audited at rest.
            await dispatchClickAtSelector(session, { finderJs: AI_TRIGGER_FINDER_JS });
            const drawerSettled = await waitForCondition<Record<string, unknown>>(
              session,
              `() => {
                const settled = (${POPUP_SETTLED_PREDICATE_JS})();
                if (!settled) return false;
                return Boolean(document.querySelector('.pl-ai-drawer .pl-ai-composer button[type="submit"]')) ? settled : false;
              }`,
              3000,
            );
            if (!drawerSettled.ok) {
              throw new Error(`AI popup failed to settle for Send button check in ${vpLabel}`);
            }

            const geom = await session.evaluate<{
              ok: boolean;
              issues: string[];
              scrollWidth: number;
              innerWidth: number;
            }>(`(() => {
              const issues = [];
              const isMobile = window.innerWidth < 768;
              const rootControlH = Number.parseFloat(
                getComputedStyle(document.documentElement).getPropertyValue('--pl-control-h')
              ) || 44;
              const isCompactDesktop = !isMobile && rootControlH < 44;
              const minBtnTarget = isMobile ? 44 : (isCompactDesktop ? 34 : 44);
              const maxBtnHeight = isCompactDesktop ? 42 : 48;

              ${TEXT_METRICS_HELPERS_JS}

              const inspectBtn = (btn, name) => {
                const r = btn.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) {
                  issues.push(name + ': not visible');
                  return;
                }
                if (r.width < minBtnTarget || r.height < minBtnTarget) {
                  issues.push(name + ': target ' + r.width.toFixed(1) + 'x' + r.height.toFixed(1) + ' < ' + minBtnTarget + 'x' + minBtnTarget);
                }
                const svg = btn.querySelector('svg');
                const sr = svg ? svg.getBoundingClientRect() : null;
                if (!sr || sr.width < 12 || sr.height < 12) {
                  issues.push(name + ': missing visible SVG icon');
                }
                const aria = (btn.getAttribute('aria-label') ?? '').trim();
                const { visibleText, lineBands } = collectVisibleTextMetrics(btn);

                if (isMobile) {
                  if (!aria) {
                    issues.push(name + ': missing aria-label on mobile Icon-Only');
                  }
                  if (visibleText.length > 0) {
                    issues.push(name + ': expected Icon-Only on <768px, found visible text "' + visibleText + '"');
                  }
                } else {
                  if (visibleText.length === 0) {
                    issues.push(name + ': expected Icon+Text on >=768px, text is hidden');
                  }
                  if (r.height > maxBtnHeight) {
                    issues.push(name + ': height ' + r.height.toFixed(1) + 'px > ' + maxBtnHeight + 'px');
                  }
                  if (lineBands.length > 1) {
                    issues.push(name + ': wrapped onto ' + lineBands.length + ' lines');
                  }
                }
              };

              const searchForm = document.querySelector('.pl-ws-search-form');
              if (!searchForm) {
                issues.push('missing .pl-ws-search-form');
              } else {
                const submitBtn = searchForm.querySelector('button[type="submit"]');
                if (submitBtn) inspectBtn(submitBtn, 'search-submit');
                else issues.push('missing search submit button');

                const clearBtn = Array.from(searchForm.querySelectorAll('button')).find(
                  (b) => !b.classList.contains('pl-ws-filter-mobile-toggle') && b.type !== 'submit',
                );
                if (clearBtn) inspectBtn(clearBtn, 'search-clear');
                else issues.push('missing search clear button');

                if (isMobile) {
                  const filterToggle = searchForm.querySelector('.pl-ws-filter-mobile-toggle');
                  if (filterToggle) inspectBtn(filterToggle, 'filter-toggle');
                }

                const visibleBtns = Array.from(searchForm.querySelectorAll('button'))
                  .map((b) => b.getBoundingClientRect())
                  .filter((r) => r.width > 0 && r.height > 0);
                if (visibleBtns.length >= 2) {
                  const diff = Math.max(...visibleBtns.map((r) => r.height)) - Math.min(...visibleBtns.map((r) => r.height));
                  if (diff > 2) {
                    issues.push('search-form button height diff ' + diff.toFixed(1) + 'px > 2px');
                  }
                }
              }

              const aiSend = document.querySelector('.pl-ai-drawer .pl-ai-composer button[type="submit"]');
              if (aiSend) inspectBtn(aiSend, 'ai-send');

              if (!isMobile) {
                for (const btn of document.querySelectorAll('.pl-btn:not(.pl-ai-suggestion-btn)')) {
                  const st = getComputedStyle(btn);
                  const br = btn.getBoundingClientRect();
                  if (st.display === 'none' || br.width <= 0 || br.height <= 0) continue;
                  const { lineBands: bands } = collectVisibleTextMetrics(btn);
                  if (bands.length > 1) {
                    issues.push('button "' + (btn.textContent ?? '').trim() + '" wrapped to ' + bands.length + ' lines');
                  }
                }
              }

              const scrollWidth = document.documentElement.scrollWidth;
              const innerWidth = window.innerWidth;
              if (scrollWidth > innerWidth) {
                issues.push('horizontal overflow: scrollWidth=' + scrollWidth + ' > innerWidth=' + innerWidth);
              }
              return { ok: issues.length === 0, issues, scrollWidth, innerWidth };
            })()`);

            if (!geom.ok) {
              throw new Error(`Responsive Icon/Text check failed for ${vpLabel}: ${geom.issues.join("; ")}`);
            }
            responsiveChecksCount += 1;
            assertNoSessionErrors(session, `Responsive C ${vpLabel}`);
          },
          browser,
        );
      }
    }

    // Also check Admin AI Refresh button on 375x812 (Icon-Only) and 1280x720 (Icon+Text) even when studentCookie is omitted.
    if (options.adminCookie) {
      for (const vp of [
        { width: 375, height: 812, mobile: true },
        { width: 1280, height: 720, mobile: false },
      ] as const) {
        await withIsolatedCdpPage(
          timeoutMs,
          async ({ session }) => {
            await setPreloadScript(
              session,
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');",
            );
            await setViewport(session, vp);
            await setContextCookies(session, baseUrl, [
              { name: "HUST_POWER_SESSION", value: options.adminCookie ?? "", url: baseUrl },
            ]);
            await navigatePage(session, `${baseUrl}/admin/ai`, timeoutMs);
            await waitForAppReady(session, timeoutMs);

            const refreshCheck = await session.evaluate<{ ok: boolean; issue: string }>(`(() => {
              const isMobile = window.innerWidth < 768;
              const rootControlH = Number.parseFloat(
                getComputedStyle(document.documentElement).getPropertyValue('--pl-control-h')
              ) || 44;
              const isCompactDesktop = !isMobile && rootControlH < 44;
              const minBtnTarget = isMobile ? 44 : (isCompactDesktop ? 34 : 44);
              const maxBtnHeight = isCompactDesktop ? 42 : 48;
              ${TEXT_METRICS_HELPERS_JS}
              const btn = Array.from(document.querySelectorAll('#root button')).find((b) =>
                /Làm mới|Refresh|更新/i.test((b.textContent ?? '') + ' ' + (b.getAttribute('aria-label') ?? '')),
              );
              if (!btn) return { ok: false, issue: 'missing /admin/ai refresh button' };
              const r = btn.getBoundingClientRect();
              if (r.width < minBtnTarget || r.height < minBtnTarget) {
                return { ok: false, issue: 'refresh button < ' + minBtnTarget + 'x' + minBtnTarget + ' (' + r.width + 'x' + r.height + ')' };
              }
              const svg = btn.querySelector('svg');
              if (!svg || svg.getBoundingClientRect().width < 12) {
                return { ok: false, issue: 'refresh button missing SVG icon' };
              }
              const { visibleText, lineBands: bands } = collectVisibleTextMetrics(btn);
              if (isMobile) {
                if (!(btn.getAttribute('aria-label') ?? '').trim()) {
                  return { ok: false, issue: 'refresh button missing aria-label on mobile' };
                }
                if (visibleText.length > 0) {
                  return { ok: false, issue: 'refresh button leaked text on mobile: ' + visibleText };
                }
              } else {
                if (visibleText.length === 0 || bands.length > 1 || r.height > maxBtnHeight) {
                  return { ok: false, issue: 'refresh button desktop text/line/height check failed (' + r.height + 'px)' };
                }
              }
              return { ok: true, issue: '' };
            })()`);
            if (!refreshCheck.ok) {
              throw new Error(`/admin/ai refresh button check failed @ ${vp.width}x${vp.height}: ${refreshCheck.issue}`);
            }
            responsiveChecksCount += 1;
            assertNoSessionErrors(session, `Admin AI refresh @ ${vp.width}x${vp.height}`);
          },
          browser,
        );
      }
    }

    return {
      splashElapsedByViewport,
      splashNonBlockingVerified,
      splashAntiCaroVerified,
      authRoutesAiHiddenChecked,
      robotRoutesChecked,
      mobileClearanceChecked,
      footerOverlapChecked,
      headerControlsChecked,
      webglFallbackChecked,
      aiChatRoundTripChecked,
      popupBoundsDesktop,
      popupHeaderHeightPx,
      popupMessagesRatio,
      composerGrammarlyDisabled,
      responsiveChecksCount,
      consoleErrorsObserved,
    };
  } finally {
    await browser.close();
  }
}

export interface CdpLiveRevalidationResult {
  firstStatus: number;
  secondStatus: number;
  firstCacheControl: string;
  secondCacheControl: string;
  firstEtag: string;
  secondEtag: string;
  servedFromCacheCount: number;
  networkResponsesObserved: number;
}

export async function verifyCdpNoMaxAgeRevalidation(
  session: CdpPageSession,
  countersPath = "/api/v1/counters",
  timeoutMs = 10_000,
): Promise<CdpLiveRevalidationResult> {
  await session.send("Network.enable", {}, timeoutMs);

  const trackedRequestIds = new Set<string>();
  const responses: Array<{
    status: number;
    cacheControl: string;
    etag: string;
    fromDiskCache: boolean;
    fromPrefetchCache: boolean;
  }> = [];
  let servedFromCacheCount = 0;

  const getHeaderCI = (headersObj: unknown, targetName: string): string => {
    if (!isRecord(headersObj)) {
      return "";
    }
    const lowerTarget = targetName.toLowerCase();
    for (const [k, v] of Object.entries(headersObj)) {
      if (k.toLowerCase() === lowerTarget && typeof v === "string") {
        return v;
      }
    }
    return "";
  };

  const offReq = session.onEvent("Network.requestWillBeSent", (params) => {
    const reqId = typeof params["requestId"] === "string" ? params["requestId"] : "";
    const request = isRecord(params["request"]) ? params["request"] : null;
    const url = request && typeof request["url"] === "string" ? request["url"] : "";
    if (reqId && url.includes(countersPath)) {
      trackedRequestIds.add(reqId);
    }
  });

  const offCached = session.onEvent("Network.requestServedFromCache", (params) => {
    const reqId = typeof params["requestId"] === "string" ? params["requestId"] : "";
    if (reqId && trackedRequestIds.has(reqId)) {
      servedFromCacheCount += 1;
    }
  });

  const offResp = session.onEvent("Network.responseReceived", (params) => {
    const reqId = typeof params["requestId"] === "string" ? params["requestId"] : "";
    const response = isRecord(params["response"]) ? params["response"] : null;
    if (!response) {
      return;
    }
    const url = typeof response["url"] === "string" ? response["url"] : "";
    if (!trackedRequestIds.has(reqId) && !url.includes(countersPath)) {
      return;
    }
    responses.push({
      status: typeof response["status"] === "number" ? response["status"] : 0,
      cacheControl: getHeaderCI(response["headers"], "cache-control"),
      etag: getHeaderCI(response["headers"], "etag"),
      fromDiskCache: response["fromDiskCache"] === true,
      fromPrefetchCache: response["fromPrefetchCache"] === true,
    });
  });

  try {
    const fetchResult = await session.evaluate<{
      firstFetchStatus: number;
      secondFetchStatus: number;
    }>(
      `(async () => {
        const first = await fetch(${JSON.stringify(countersPath)}, { credentials: 'same-origin' });
        await first.text();
        const second = await fetch(${JSON.stringify(countersPath)}, { credentials: 'same-origin' });
        await second.text();
        return { firstFetchStatus: first.status, secondFetchStatus: second.status };
      })()`,
      timeoutMs,
    );

    if (fetchResult.firstFetchStatus !== 200 || fetchResult.secondFetchStatus !== 200) {
      throw new Error(
        `Consecutive ${countersPath} fetch failed: ${JSON.stringify(fetchResult)}`,
      );
    }
  } finally {
    offReq();
    offCached();
    offResp();
  }

  if (servedFromCacheCount > 0) {
    throw new Error(
      `Expected consecutive ${countersPath} fetches to contact origin server, but ${servedFromCacheCount} request(s) were served from browser cache without revalidation`,
    );
  }
  if (responses.length < 2) {
    throw new Error(
      `Expected >= 2 Network.responseReceived events for consecutive ${countersPath} fetches, got ${responses.length}`,
    );
  }

  const first = responses[responses.length - 2];
  const second = responses[responses.length - 1];
  if (!first || !second) {
    throw new Error(`Missing CDP response metadata for ${countersPath}`);
  }
  if (first.fromDiskCache || second.fromDiskCache) {
    throw new Error(
      `Unexpected fromDiskCache hit on ${countersPath}: ${JSON.stringify({ first, second })}`,
    );
  }
  for (const item of [first, second]) {
    const lowerCc = item.cacheControl.toLowerCase();
    if (!lowerCc.includes("no-cache") || lowerCc.includes("max-age=15")) {
      throw new Error(
        `Invalid Cache-Control on ${countersPath} (expected no-cache without max-age=15): "${item.cacheControl}"`,
      );
    }
  }

  return {
    firstStatus: first.status,
    secondStatus: second.status,
    firstCacheControl: first.cacheControl,
    secondCacheControl: second.cacheControl,
    firstEtag: first.etag,
    secondEtag: second.etag,
    servedFromCacheCount,
    networkResponsesObserved: responses.length,
  };
}
