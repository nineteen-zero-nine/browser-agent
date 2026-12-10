import "dotenv/config";
import { runAgent } from "./agent.js";
import { closeBrowser, launchBrowser } from "./browser.js";

const [, , mode, ...rest] = process.argv;

async function main() {
  if (mode === "agent") {
    const task = rest.join(" ").trim();
    if (!task) {
      console.error('Usage: npm run agent -- "<task>"');
      console.error('Example: npm run agent -- "Find the price of a 16-inch MacBook Pro on apple.com"');
      process.exit(1);
    }
    const session = await launchBrowser({
      // Persistent profile = returning-visitor cookies/history = more human.
      // Comment out for a fresh session each run:
      userDataDir: process.env.PROFILE_DIR ?? "./.profile",
    });
    try {
      const result = await runAgent(session.page, task);
      console.log("\n=== AGENT RESULT ===");
      console.log(`Success: ${result.success} (${result.steps} steps)`);
      console.log(result.result);
    } finally {
      await closeBrowser(session);
    }
  } else if (mode === "flow") {
    const name = rest[0] ?? "example";
    const flow = await import(`./flows/${name}.js`);
    const session = await launchBrowser({
      userDataDir: process.env.PROFILE_DIR ?? "./.profile",
    });
    try {
      await flow.run(session.page);
    } finally {
      await closeBrowser(session);
    }
  } else {
    console.log("browser-agent — Claude-driven browser with human-like input");
    console.log("");
    console.log("Modes:");
    console.log('  npm run agent -- "<natural language task>"   (autonomous)');
    console.log("  npm run flow -- <flow-name>                 (scripted, src/flows/)");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
