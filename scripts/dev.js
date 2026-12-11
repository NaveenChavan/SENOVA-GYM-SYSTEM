const { spawn } = require("node:child_process");
const { once } = require("node:events");

async function main() {
  const { createServer } = await import("vite");
  const server = await createServer();
  try {
    // Wait for this process to own the Vite port before opening Electron.
    await server.listen();
    server.printUrls();

    console.log("[dev] Opening SENOVA Gym in Electron…");
    const desktop = spawn(require("electron"), [".", ...process.argv.slice(2)], { stdio: "inherit" });
    const stop = () => desktop.kill();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      const [code, signal] = await once(desktop, "exit");
      process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
  } finally {
    await server.close();
  }
}

main().catch((error) => {
  console.error(`[dev] ${error.message}`);
  process.exitCode = 1;
});
