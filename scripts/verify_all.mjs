// Verifies both agentified sites end-to-end:
// 1. When AGENTIC_WEB_SKILL_DIR / --skill-dir is provided (or --require-toolkit is set):
//    checks runtime immutability via diff -qr and runs build_network.mjs --check on both sites
// 2. Runs node --test conformance, store, order, rate, cancel, and bridge suites (61 tests)
// 3. Audits tracked files for API key patterns, machine-local paths, TODOs, placeholders, and demo_mode
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  let skillDir = process.env.AGENTIC_WEB_SKILL_DIR || null;
  let requireToolkit = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--skill-dir") {
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) {
        throw new Error("--skill-dir requires a value.");
      }
      skillDir = val;
      i += 1;
    } else if (arg === "--require-toolkit") {
      requireToolkit = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { skillDir, requireToolkit };
}

function run(cmd, args, label) {
  console.log(`\n==> ${label}`);
  execFileSync(cmd, args, { cwd: ROOT, stdio: "inherit" });
}

function collectFiles(dir, skipRuntime = true) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    if (entry === ".git" || entry === ".vercel" || entry === "node_modules") continue;
    if (skipRuntime && entry === "runtime") continue;
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectFiles(full, skipRuntime));
    } else {
      results.push(full);
    }
  }
  return results;
}

function assertRuntimeUnchanged(siteDir, refRuntime) {
  const siteRuntime = path.join(ROOT, siteDir, "runtime");
  execFileSync("diff", ["-qr", refRuntime, siteRuntime], { stdio: "inherit" });
  console.log(`OK: ${siteDir}/runtime/ is verbatim unchanged vs toolkit runtime.`);
}

function auditSecretsAndPlaceholders() {
  const secretRegex = new RegExp(
    [
      "AIza[0-9A-Za-z_-]{30,}",
      "sk-ant-[A-Za-z0-9_-]{20,}",
      "sk-[A-Za-z0-9]{32,}",
      "otk_[A-Za-z0-9_-]{12,}",
      "[0-9]{9,10}:[A-Za-z0-9_-]{35}",
    ].join("|"),
  );
  const bannedCodeRegex = new RegExp(
    [
      "TO" + "DO",
      "<Site " + "name>",
      "<network" + "_name>",
      "<partner" + "_name>",
      "demo_" + "mode",
    ].join("|"),
  );
  const localPathRegex = new RegExp(["/Users/", "C:\\\\Users\\\\", "/home/"].join("|"));

  for (const file of collectFiles(ROOT, true)) {
    const rel = path.relative(ROOT, file);
    const text = readFileSync(file, "utf8");
    if (secretRegex.test(text)) {
      throw new Error(`Secret pattern detected in ${rel}`);
    }
    if (rel !== "scripts/verify_all.mjs" && localPathRegex.test(text)) {
      throw new Error(`Machine-local path detected in ${rel}`);
    }
    if (rel.endsWith(".md") || rel.endsWith(".test.mjs")) continue;
    if (rel === "scripts/verify_all.mjs") continue;
    if (bannedCodeRegex.test(text)) {
      throw new Error(`Placeholder/banned token detected in ${rel}`);
    }
  }
  console.log("OK: Zero secrets, machine paths, TODOs, placeholders, or demo_mode tokens found.");
}

function main() {
  const { skillDir, requireToolkit } = parseArgs(process.argv.slice(2));
  if (skillDir) {
    const buildScript = path.join(skillDir, "scripts", "build_network.mjs");
    const refRuntime = path.join(skillDir, "runtime");
    if (!existsSync(buildScript) || !existsSync(refRuntime)) {
      throw new Error(`Invalid AGENTIC_WEB_SKILL_DIR: missing build_network.mjs or runtime/ at ${skillDir}`);
    }
    for (const site of ["boutique", "courier"]) {
      assertRuntimeUnchanged(site, refRuntime);
    }
    run(
      process.execPath,
      [
        buildScript,
        path.join(ROOT, "boutique", "samarkand_boutique.hocon"),
        "--manifest",
        path.join(ROOT, "boutique", "agent-manifest.json"),
        "--check",
      ],
      "build_network.mjs --check (boutique)",
    );
    run(
      process.execPath,
      [
        buildScript,
        path.join(ROOT, "courier", "samarkand_courier.hocon"),
        "--manifest",
        path.join(ROOT, "courier", "agent-manifest.json"),
        "--check",
      ],
      "build_network.mjs --check (courier)",
    );
  } else if (requireToolkit) {
    throw new Error(
      "AGENTIC_WEB_SKILL_DIR (or --skill-dir) is required when --require-toolkit is set.",
    );
  } else {
    console.log(
      "Note: AGENTIC_WEB_SKILL_DIR not set; skipping upstream runtime diff and build_network.mjs --check.",
    );
  }

  for (const site of ["boutique", "courier"]) {
    const testFiles = readdirSync(path.join(ROOT, site, "tests"))
      .filter((f) => f.endsWith(".test.mjs"))
      .sort()
      .map((f) => path.join(ROOT, site, "tests", f));
    run(process.execPath, ["--test", ...testFiles], `node --test (${site})`);
  }

  auditSecretsAndPlaceholders();
  console.log("\nALL VERIFICATION CHECKS PASSED.");
}

main();
