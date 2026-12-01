// Switches both Boutique and Courier origin bindings between `local` and `production`
// profiles (or explicit --boutique / --courier URLs) and rebuilds both agent networks.
// Usage:
//   AGENTIC_WEB_SKILL_DIR=/path/to/agentic-web/skills/agentify-website node scripts/set_origins.mjs local
//   node scripts/set_origins.mjs production --boutique https://... --courier https://... --skill-dir /path/to/agentic-web/skills/agentify-website
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG_PATH = path.join(ROOT, "origins.config.json");

function nextArg(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} requires a value.`);
  }
  return value;
}

function parseArgs(argv) {
  let profile = null;
  let boutiqueOverride = null;
  let courierOverride = null;
  let skillDir = process.env.AGENTIC_WEB_SKILL_DIR || null;
  let buildScript = process.env.AGENTIC_WEB_BUILD_SCRIPT || null;
  let skipBuild = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--boutique") {
      boutiqueOverride = nextArg(argv, i, "--boutique");
      i += 1;
    } else if (arg === "--courier") {
      courierOverride = nextArg(argv, i, "--courier");
      i += 1;
    } else if (arg === "--skill-dir") {
      skillDir = nextArg(argv, i, "--skill-dir");
      i += 1;
    } else if (arg === "--no-build") {
      skipBuild = true;
    } else if (arg === "local" || arg === "production") {
      profile = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!buildScript && skillDir) {
    buildScript = path.join(skillDir, "scripts", "build_network.mjs");
  }
  return { profile, boutiqueOverride, courierOverride, buildScript, skipBuild };
}

function normalizeOrigin(raw, label) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid ${label} origin URL: ${raw}`);
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error(`${label} must be a bare origin without path/query/hash: ${raw}`);
  }
  return url.origin;
}

function replacePartnerOriginInCsp(csp, newPartnerOrigin) {
  let updated = csp.replace(
    /(connect-src\s+[^;]*?)\s+(?:https?:\/\/[^\s;]+)(\s*;)/,
    `$1 ${newPartnerOrigin}$2`,
  );
  updated = updated.replace(
    /(frame-src\s+[^;]*?)\s+(?:https?:\/\/[^\s;]+)(?=\s*(?:;|$))/,
    `$1 ${newPartnerOrigin}`,
  );
  return updated;
}

function updateSiteConfig(siteDir, hoconName, partnerNetName, partnerOrigin, htmlAttrRegex) {
  const manifestPath = path.join(ROOT, siteDir, "agent-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.allowed_peers = [partnerOrigin];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  const vercelPath = path.join(ROOT, siteDir, "vercel.json");
  const vercel = JSON.parse(readFileSync(vercelPath, "utf8"));
  for (const rule of vercel.headers || []) {
    for (const h of rule.headers || []) {
      if (h.key === "Content-Security-Policy" && h.value.includes("frame-ancestors")) {
        h.value = replacePartnerOriginInCsp(h.value, partnerOrigin);
      }
    }
  }
  writeFileSync(vercelPath, `${JSON.stringify(vercel, null, 2)}\n`);

  const hoconPath = path.join(ROOT, siteDir, `${hoconName}.hocon`);
  let hocon = readFileSync(hoconPath, "utf8");
  const partnerNetUrl = `${partnerOrigin}/${partnerNetName}`;
  const urlPattern = new RegExp(`https?:\\/\\/[^"\\s]+\\/${partnerNetName}`, "g");
  hocon = hocon.replace(urlPattern, partnerNetUrl);
  writeFileSync(hoconPath, hocon);

  const htmlPath = path.join(ROOT, siteDir, "index.html");
  let html = readFileSync(htmlPath, "utf8");
  html = html.replace(htmlAttrRegex, `$1${partnerOrigin}/"`);
  writeFileSync(htmlPath, html);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.skipBuild && (!args.buildScript || !existsSync(args.buildScript))) {
    throw new Error(
      "Missing toolkit build_network.mjs path. Set AGENTIC_WEB_SKILL_DIR=/path/to/agentic-web/skills/agentify-website, pass --skill-dir <path>, or pass --no-build.",
    );
  }

  const cfg = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
  const targetProfile = args.profile || cfg.active || "local";
  if (args.boutiqueOverride) {
    cfg[targetProfile].boutiqueOrigin = normalizeOrigin(args.boutiqueOverride, "boutique");
  }
  if (args.courierOverride) {
    cfg[targetProfile].courierOrigin = normalizeOrigin(args.courierOverride, "courier");
  }
  const boutiqueOrigin = normalizeOrigin(cfg[targetProfile].boutiqueOrigin, "boutique");
  const courierOrigin = normalizeOrigin(cfg[targetProfile].courierOrigin, "courier");
  cfg[targetProfile] = { boutiqueOrigin, courierOrigin };
  cfg.active = targetProfile;
  writeFileSync(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`);

  updateSiteConfig(
    "boutique",
    "samarkand_boutique",
    "samarkand_courier",
    courierOrigin,
    /(<a\s+id="courier-partner-link"\s+href=")[^"]+"/,
  );

  updateSiteConfig(
    "courier",
    "samarkand_courier",
    "samarkand_boutique",
    boutiqueOrigin,
    /(<a\s+id="boutique-partner-link"\s+href=")[^"]+"/,
  );

  const scheduleWinPath = path.join(ROOT, "courier", "bridge", "schedule-window.js");
  let sw = readFileSync(scheduleWinPath, "utf8");
  sw = sw.replace(
    /static CALLERS = \[[\s\S]*?\];/,
    `static CALLERS = [\n    "${boutiqueOrigin}",\n  ];`,
  );
  writeFileSync(scheduleWinPath, sw);

  if (!args.skipBuild) {
    for (const [siteDir, hoconName] of [
      ["boutique", "samarkand_boutique"],
      ["courier", "samarkand_courier"],
    ]) {
      const hocon = path.join(ROOT, siteDir, `${hoconName}.hocon`);
      const manifest = path.join(ROOT, siteDir, "agent-manifest.json");
      execFileSync(process.execPath, [args.buildScript, hocon, "--manifest", manifest], {
        stdio: "inherit",
      });
    }
  }

  console.log(`Updated origin profile "${targetProfile}": boutique=${boutiqueOrigin}, courier=${courierOrigin}`);
}

main();
