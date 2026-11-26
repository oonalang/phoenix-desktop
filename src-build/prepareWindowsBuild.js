import fs from "node:fs";
import path from "node:path";

const modes = {
    modern: {
        productName: "Phoenix Code Fork",
        identifier: "dev.oonalang.phoenix",
        webviewInstallMode: {type: "downloadBootstrapper"}
    },
    legacy: {
        productName: "Phoenix Code Fork Legacy",
        identifier: "dev.oonalang.phoenix.legacy",
        webviewInstallMode: {type: "embedBootstrapper"}
    },
    superlegacy: {
        productName: "Phoenix Code Fork Super Legacy",
        identifier: "dev.oonalang.phoenix.superlegacy",
        webviewInstallMode: {type: "embedBootstrapper"}
    }
};
const mode = process.argv[2] || "modern";
if (!Object.hasOwn(modes, mode)) {
    throw new Error("Expected modern, legacy, or superlegacy build mode.");
}
const selected = modes[mode];
if (process.platform !== "win32") {
    throw new Error("Windows desktop packaging requires a Windows build runner.");
}

const project = path.resolve(import.meta.dirname, "..");
const source = path.join(project, "src-tauri", "tauri.conf.json");
const output = path.join(project, "src-tauri", "tauri-custom.conf.json");
const dist = path.join(project, "phoenix", "dist", "index.html");

if (!fs.existsSync(dist)) {
    throw new Error("Phoenix distribution is missing. Run npm run _ci-release:dev before packaging.");
}

const config = JSON.parse(fs.readFileSync(source, "utf8"));
config.build.distDir = "../phoenix/dist/";
config.package.productName = selected.productName;
config.tauri.bundle.identifier = selected.identifier;
config.tauri.bundle.active = true;
config.tauri.bundle.targets = ["nsis"];
config.tauri.updater.active = false;
config.tauri.updater.endpoints = [];
config.tauri.bundle.windows.webviewInstallMode = selected.webviewInstallMode;
config.tauri.bundle.windows.certificateThumbprint = null;
config.tauri.bundle.windows.timestampUrl = null;
config.tauri.bundle.windows.digestAlgorithm = "sha256";

for (const windowConfig of config.tauri.windows) {
    if (windowConfig.url && windowConfig.url.startsWith("phtauri://localhost/")) {
        windowConfig.url = windowConfig.url.replace("phtauri://localhost/", "https://phtauri.localhost/");
    }
    if (windowConfig.title === "Phoenix Code Fork") {
        windowConfig.title = config.package.productName;
    }
}

fs.writeFileSync(output, JSON.stringify(config, null, 4) + "\n");
console.log("Prepared", mode, "Windows build configuration:", output);
