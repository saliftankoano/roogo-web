// Vercel's Ignored Build Step: 0 skips; 1 builds. Unknown history always builds.
const { execFileSync } = require("node:child_process");

function main() {
  const previous = process.env.VERCEL_GIT_PREVIOUS_SHA;
  if (!previous || !/^[a-f0-9]{40}$/i.test(previous)) return 1;
  try {
    // A same-SHA redeployment may intentionally change env/config; always build it.
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    if (head === previous) return 1;
    const changed = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", previous, "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).split("\0").filter(Boolean);
    // Only internal prose is excluded. Public assets, content, migrations, tests,
    // dependency files, and every unknown path still get a normal build.
    const proseOnly = (file) => /^(README|AGENTS|CLAUDE)\.md$/.test(file)
      || /^docs\/.*\.md$/.test(file);
    if (changed.length && changed.every(proseOnly)) {
      console.log("Skipping build: only internal documentation changed.");
      return 0;
    }
  } catch {
    console.log("Building: previous deployment history is unavailable.");
  }
  return 1;
}

process.exitCode = main();
