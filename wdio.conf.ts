import { resolve, join } from "path";
import { spawn, type ChildProcess } from "child_process";
import { tmpdir } from "os";

const isCI = !!process.env.CI;
let tauriDriver: ChildProcess | null = null;
let devServer: ChildProcess | null = null;

export const config: WebdriverIO.Config = {
  // ============
  // Specs
  // ============
  specs: ["./tests/e2e-desktop/**/*.spec.ts"],

  // ============
  // Capabilities
  // ============
  capabilities: [
    {
      // Tauri uses the native WebView2 webdriver endpoint
      "browserName": "wry",
      "tauri:options": {
        application: resolve(
          "./src-tauri/target/debug/shortcut-sage.exe"
        ),
      },
    } as WebdriverIO.Capabilities,
  ],

  // ============
  // Runner
  // ============
  runner: "local",
  maxInstances: 1,

  // ============
  // Framework
  // ============
  framework: "mocha",
  mochaOpts: {
    timeout: 30_000,
    ui: "bdd",
  },

  // ============
  // Reporter
  // ============
  reporters: ["spec"],

  // ============
  // Services
  // ============
  services: [],
  port: 4444,

  // ============
  // Hooks — onPrepare/onComplete run in the launcher process
  // ============
  onPrepare: async function () {
    // 1. Start Vite dev server (debug build connects to localhost:1420)
    devServer = spawn("npx", ["vite", "--port", "1420", "--strictPort"], {
      stdio: "pipe",
      shell: true,
    });

    // Wait for dev server to be ready
    for (let i = 0; i < 30; i++) {
      await new Promise<void>((r) => setTimeout(r, 1000));
      try {
        const res = await fetch("http://localhost:1420");
        if (res.ok) break;
      } catch {
        // not ready yet
      }
    }

    // 2. The edgedriver npm package downloads msedgedriver.exe to TEMP
    const nativeDriver = join(tmpdir(), "msedgedriver.exe");

    // 3. Start tauri-driver with explicit native driver path
    tauriDriver = spawn("tauri-driver", [
      "--native-driver", nativeDriver,
    ], {
      stdio: isCI ? "ignore" : ["pipe", "pipe", "pipe"],
    });

    tauriDriver.on("error", (err) => {
      console.error("[tauri-driver] spawn error:", err);
    });

    // Wait for the driver to bind to port 4444
    const maxAttempts = 20;
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise<void>((r) => setTimeout(r, 500));
      try {
        const res = await fetch("http://localhost:4444/status");
        if (res.ok) break;
      } catch {
        // not ready yet
      }
    }
  },

  onComplete: async function () {
    tauriDriver?.kill();
    tauriDriver = null;
    devServer?.kill();
    devServer = null;
  },

  // ============
  // Logging
  // ============
  logLevel: "warn",

  // ============
  // Timeouts
  // ============
  waitforTimeout: 10_000,
  connectionRetryTimeout: 30_000,
  connectionRetryCount: 5,
};
