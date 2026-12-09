// Copy the built `iris-daemon` binary where Tauri bundles sidecar binaries.
//
// Tauri reads `bundle.externalBin` and expects `<name>-<target-triple><exe>`.
// Run this before `tauri build`, so the installer always contains a daemon.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const profile = process.env.IRIS_SIDECAR_PROFILE === "debug" ? "debug" : "release";
const exe = process.platform === "win32" ? ".exe" : "";

const host = execFileSync("rustc", ["-vV"], { encoding: "utf8" })
  .split(/\r?\n/)
  .find((line) => line.startsWith("host:"));
if (!host) {
  console.error("prepare-sidecar: rustc did not report a host triple");
  process.exit(1);
}
const triple = host.replace("host:", "").trim();

const args = ["build", "-p", "iris-daemon"];
if (profile === "release") {
  args.push("--release");
}
console.log(`prepare-sidecar: cargo ${args.join(" ")}`);
try {
  execFileSync("cargo", args, { cwd: root, stdio: "inherit" });
} catch (error) {
  console.error(
    "prepare-sidecar: the daemon build failed. A running Iris locks " +
      `target/${profile}/iris-daemon, so close Iris and iris-daemon, then run this again.`,
  );
  process.exit(typeof error.status === "number" ? error.status : 1);
}

const targetDir = process.env.CARGO_TARGET_DIR
  ? join(root, process.env.CARGO_TARGET_DIR)
  : join(root, "target");
const source = join(targetDir, profile, `iris-daemon${exe}`);
const destination = join(
  root,
  "src-tauri",
  "binaries",
  `iris-daemon-${triple}${exe}`,
);
mkdirSync(dirname(destination), { recursive: true });
copyFileSync(source, destination);
console.log(`prepare-sidecar: ${source} -> ${destination}`);
