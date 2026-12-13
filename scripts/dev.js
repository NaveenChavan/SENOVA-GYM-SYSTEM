const { spawn } = require("node:child_process");
const { once } = require("node:events");

async function main() {
  const { createServer } = await import("vite");
  const server = await createServer({ server: { strictPort: false } });
  let sandboxError = false;
  try {
    // Wait for this process to own the Vite port before opening Electron.
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === "string") throw new Error("Vite did not bind a TCP port.");
    server.printUrls();

    console.log("[dev] Opening SENOVA Gym in Electron…");
    const desktop = spawn(require("electron"), [".", ...process.argv.slice(2)], {
      env: { ...process.env, SENOVA_DEV_PORT: String(address.port) },
      stdio: ["inherit", "inherit", "pipe"],
    });
    let errorTail = "";
    desktop.stderr.on("data", (chunk) => {
      process.stderr.write(chunk);
      if (process.platform !== "linux" || sandboxError) return;
      const output = errorTail + chunk.toString();
      sandboxError = /SUID sandbox helper binary|No usable sandbox/i.test(output);
      errorTail = output.slice(-120);
    });
    const stop = () => desktop.kill();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      const [code, signal] = await once(desktop, "close");
      process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
  } finally {
    await server.close();
    if (sandboxError && process.exitCode) {
      console.error("[dev] Electron could not initialize its Linux sandbox. See README.md → Linux sandbox setup.");
    }
  }
}

main().catch((error) => {
  console.error(`[dev] ${error.message}`);
  process.exitCode = 1;
});
