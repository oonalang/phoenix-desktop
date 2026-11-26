import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const variant = process.argv[2];
const productNames = {
    modern: "Phoenix Code Fork",
    legacy: "Phoenix Code Fork Legacy",
    superlegacy: "Phoenix Code Fork Super Legacy"
};
if (!Object.hasOwn(productNames, variant)) {
    throw new Error("Expected portable variant: modern, legacy, or superlegacy.");
}

const releaseDir = path.join(root, "src-tauri", "target", "release");
const tauriDir = path.join(root, "src-tauri");
const executableNames = [productNames[variant] + ".exe", "phoenix-code-ide.exe"];
const appBinary = executableNames.map(name => path.join(releaseDir, name))
    .find(candidate => fs.existsSync(candidate));
if (!appBinary) {
    throw new Error("Tauri application executable not found. Checked: " + executableNames.join(", "));
}
const sourceNode = path.join(tauriDir, "src-node");
const sidecars = [
    path.join(tauriDir, "phnode-x86_64-pc-windows-msvc.exe"),
    path.join(releaseDir, "phnode.exe")
];
const sidecar = sidecars.find(item => fs.existsSync(item));
const destination = path.join(root, "dist", "portable", "phoenix-windows-" + variant);

function copyTree(from, to) {
    fs.mkdirSync(to, {recursive: true});
    console.log("Copying", from, "to", to);
    const result = spawnSync("robocopy", [
        from, to, "/E", "/R:1", "/W:1", "/MT:16", "/XJ", "/NFL", "/NDL", "/NJH", "/NJS"
    ], {stdio: "inherit"});
    if (result.error) {
        throw result.error;
    }
    if (result.status === null || result.status >= 8) {
        throw new Error("Robocopy failed with exit code " + result.status);
    }
    console.log("Copied:", to);
}

function requireFile(file, label) {
    if (!fs.statSync(file, {throwIfNoEntry: false})?.isFile()) {
        throw new Error(label + " is missing: " + file);
    }
}

requireFile(appBinary, "Windows application");
if (!sidecar) {
    throw new Error("Windows phnode sidecar is missing.");
}
requireFile(path.join(sourceNode, "package.json"), "Node backend");
if (!fs.existsSync(path.join(sourceNode, "node_modules"))) {
    throw new Error("Node backend dependencies are missing.");
}

fs.rmSync(destination, {recursive: true, force: true});
fs.mkdirSync(destination, {recursive: true});
fs.copyFileSync(appBinary, path.join(destination, "phoenix-code-ide.exe"));
fs.copyFileSync(sidecar, path.join(destination, "phnode.exe"));
copyTree(sourceNode, path.join(destination, "src-node"));

for (const item of fs.readdirSync(releaseDir, {withFileTypes: true})) {
    if (item.isFile() && item.name.toLowerCase().endsWith(".dll")) {
        fs.copyFileSync(path.join(releaseDir, item.name), path.join(destination, item.name));
    }
}

let fixedRuntimeIncluded = false;
const runtimeSource = path.join(tauriDir, "WebView2Runtime109");
if (variant !== "modern" && fs.existsSync(path.join(runtimeSource, "msedgewebview2.exe"))) {
    copyTree(runtimeSource, path.join(destination, "WebView2Runtime109"));
    fixedRuntimeIncluded = true;
}

const osChecks = variant === "superlegacy"
    ? [
        'if "%PHOENIX_OS:~0,3%"=="6.2" echo WARNING: Windows 8.0 (NT 6.2) is untested and may fail to start. See README-PORTABLE.txt.',
        'if "%PHOENIX_OS:~0,3%"=="6.3" echo WARNING: Windows 8.1 (NT 6.3) is untested. See README-PORTABLE.txt.'
    ]
    : [
        'if "%PHOENIX_OS:~0,3%"=="6.2" (',
        "    echo.",
        "    echo Phoenix Code requires Windows 10 or Windows 11.",
        "    echo This computer reports Windows 8.0 ^(NT 6.2^). No WebView2 runtime is",
        "    echo supported there, so the editor cannot start. The launcher stops instead",
        "    echo of showing the startup crash dialog.",
        "    echo Use the Super Legacy build if you want to try it anyway.",
        "    echo See README-PORTABLE.txt for details.",
        "    echo.",
        "    pause",
        "    exit /b 1",
        ")",
        'if "%PHOENIX_OS:~0,3%"=="6.3" echo WARNING: Windows 8.1 support is EXPERIMENTAL and untested.'
    ];

const launch = [
    "@echo off",
    "setlocal",
    'set "PHOENIX_PORTABLE_ROOT=%~dp0"',
    'set "PHOENIX_OS="',
    "for /f \"tokens=4 delims=[] \" %%a in ('ver') do set \"PHOENIX_OS=%%a\"",
    ...osChecks,
    'if not exist "%PHOENIX_PORTABLE_ROOT%Data\\WebView2" mkdir "%PHOENIX_PORTABLE_ROOT%Data\\WebView2"',
    'set "WEBVIEW2_USER_DATA_FOLDER=%PHOENIX_PORTABLE_ROOT%Data\\WebView2"',
    'if exist "%PHOENIX_PORTABLE_ROOT%WebView2Runtime109\\msedgewebview2.exe" set "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER=%PHOENIX_PORTABLE_ROOT%WebView2Runtime109"',
    'start "" "%PHOENIX_PORTABLE_ROOT%phoenix-code-ide.exe" %*',
    "endlocal",
    ""
].join("\r\n");
fs.writeFileSync(path.join(destination, "Run Phoenix Portable.cmd"), launch);

const runtimeLines = fixedRuntimeIncluded
    ? "An optional WebView2Runtime109 folder is included. The launcher selects it."
    : "No WebView2Runtime109 folder is bundled. Place the extracted x64 WebView2 109 fixed runtime in WebView2Runtime109 beside the exe; the launcher selects it.";
const guidance = {
    modern: [
        "Intended for Windows 10 and Windows 11. The launcher detects Windows 8.0 (NT 6.2) and stops before starting the editor.",
        "Requires a functioning system WebView2 runtime, normally provided on modern Windows.",
        "If WebView2 is missing, install the supported Microsoft WebView2 runtime."
    ],
    legacy: [
        "Windows 8.1 (NT 6.3) compatibility is EXPERIMENTAL and untested. Windows 8.0 (NT 6.2) is not supported: the launcher detects it and stops before starting the editor.",
        "Requires a compatible WebView2 runtime (version 109 is the last version for Windows 8.1).",
        runtimeLines
    ],
    superlegacy: [
        "SUPER LEGACY build for Windows 8.0 (NT 6.2) as well as Windows 8.1 (NT 6.3). Best effort only: it is untested and may not start.",
        "Requires WebView2 Runtime 109, the last release for Windows 8.x. Version 109 also remained supported on Windows Server 2012, which shares the NT 6.2 kernel with Windows 8.0.",
        runtimeLines,
        "The bundled Node backend is Node.js 24, which does not support Windows 8.x, so the terminal and other backend features may fail even if the editor window opens."
    ]
};
const tail = variant === "superlegacy"
    ? "The native Rust/Tauri shell, Node sidecar, and terminal are unverified on Windows 8.0 and Windows 8.1."
    : "The native Rust/Tauri shell, Node sidecar, and terminal remain unverified on Windows 8.1.";

const readme = [
    "PHOENIX CODE FORK - PORTABLE " + variant.toUpperCase(),
    "",
    "Extract the entire archive to a writable folder, then run:",
    "  Run Phoenix Portable.cmd",
    "",
    "No Phoenix installer is needed. Keep the exe, phnode.exe, and src-node folder together.",
    "The launcher stores WebView2 browser data under Data/WebView2 beside the exe.",
    "Editor preferences and other application data may still use your Windows user profile.",
    "",
    ...guidance[variant],
    "",
    "Legacy operating systems and WebView2 109 no longer receive security updates.",
    tail,
    "Do not run the application exe by itself without the accompanying folders.",
    "AI inline completion stays off until enabled and configured by the user.",
    ""
].join("\r\n");
fs.writeFileSync(path.join(destination, "README-PORTABLE.txt"), readme);
requireFile(path.join(destination, "phoenix-code-ide.exe"), "Packaged application");
requireFile(path.join(destination, "phnode.exe"), "Packaged Node sidecar");
requireFile(path.join(destination, "src-node", "package.json"), "Packaged Node backend");
console.log("Portable package staged:", destination);
console.log("Fixed WebView2 runtime included:", fixedRuntimeIncluded);
