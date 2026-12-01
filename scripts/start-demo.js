const { spawn } = require("node:child_process");
const path = require("node:path");

if (process.env.VERCEL) {
  console.error("Demo authentication is disabled in hosted deployments.");
  process.exit(1);
}

const server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "development",
    DEMO_AUTH_ENABLED: "true"
  }
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.kill(signal));
}

server.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
