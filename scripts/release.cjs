// Publie une nouvelle version de Carnet :
//   npm run release            -> 1.0.0 -> 1.0.1
//   npm run release -- minor   -> 1.0.1 -> 1.1.0
//   npm run release -- 2.0.0   -> version précise
// Le PC et le téléphone verront ensuite le bouton « Mettre à jour ».
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const RELEASE = path.join(ROOT, "release");
const run = (cmd, opts = {}) => {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: "inherit", cwd: ROOT, ...opts });
};

// 0. Vérifications : on ne publie pas une version cassée
run("npx tsc --noEmit");
run("npx vitest run");

// 1. Nouveau numéro de version
const pkgFile = path.join(ROOT, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
const arg = process.argv[2] || "patch";
const [ma, mi, pa] = pkg.version.split(".").map(Number);
const version = /^\d+\.\d+\.\d+$/.test(arg)
  ? arg
  : arg === "major"
  ? `${ma + 1}.0.0`
  : arg === "minor"
  ? `${ma}.${mi + 1}.0`
  : `${ma}.${mi}.${pa + 1}`;
pkg.version = version;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
console.log(`Version ${version}`);

const gradleFile = path.join(ROOT, "android", "app", "build.gradle");
let gradle = fs.readFileSync(gradleFile, "utf8");
gradle = gradle
  .replace(/versionCode (\d+)/, (_, n) => `versionCode ${Number(n) + 1}`)
  .replace(/versionName "[^"]*"/, `versionName "${version}"`);
fs.writeFileSync(gradleFile, gradle);

// 2. Compilation
run("npx vite build");
run("npx cap sync android");

const env = { ...process.env };
const tools = path.join(require("os").homedir(), "android-dev");
if (!env.JAVA_HOME && fs.existsSync(path.join(tools, "jdk21"))) env.JAVA_HOME = path.join(tools, "jdk21");
if (!env.ANDROID_HOME && fs.existsSync(path.join(tools, "sdk"))) env.ANDROID_HOME = path.join(tools, "sdk");
const androidDir = path.join(ROOT, "android");
run(`"${path.join(androidDir, "gradlew.bat")}" assembleDebug --console=plain`, { cwd: androidDir, env });

run("npx electron-builder --win nsis portable");

// 3. Publication dans release/
const apkSrc = path.join(androidDir, "app", "build", "outputs", "apk", "debug", "app-debug.apk");
fs.copyFileSync(apkSrc, path.join(RELEASE, "Carnet.apk"));

// Copie stable de l'application pour la mise à jour du PC (copiée par electron/updater.ps1).
// L'installeur NSIS plante sur cette version de Windows quand il remplace une ancienne version.
const appDir = path.join(RELEASE, "app");
fs.rmSync(appDir, { recursive: true, force: true });
fs.cpSync(path.join(RELEASE, "win-unpacked"), appDir, { recursive: true });

const info = {
  version,
  app: "app",
  pc: `Carnet Setup ${version}.exe`,
  portable: `Carnet ${version}.exe`,
  apk: "Carnet.apk",
  date: new Date().toISOString(),
};
fs.writeFileSync(path.join(RELEASE, "version.json"), JSON.stringify(info, null, 2));

// Nettoyage des anciennes versions (≈ 230 Mo chacune)
for (const f of fs.readdirSync(RELEASE)) {
  const m = f.match(/^Carnet (?:Setup )?(\d+\.\d+\.\d+)\.exe(\.blockmap)?$/);
  if (m && m[1] !== version) fs.rmSync(path.join(RELEASE, f), { force: true });
}

console.log(`\n✓ Carnet ${version} publié dans ${RELEASE}`);
console.log("  Le PC et le téléphone proposeront la mise à jour au prochain lancement (ou dans 30 min).");
