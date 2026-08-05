// VS Code'un isimli profilleri (Ayarlar > Profiles), varsayilan profilden AYRI
// kendi extensions.json kaydini tutuyor - "code --install-extension" yalnizca
// varsayilan profili guncelliyor. Bu script her profildeki
// saoudrizwan.claude-dev kaydini, az once kurulan surume yonlendirir.
//
// PowerShell'in kendi ConvertFrom-Json/ConvertTo-Json cifti bu dosyalarda
// sessiz bir parse hatasi veriyordu (canli calistirmada yakalandi) - Node'un
// JSON.parse/stringify'i guvenilir, bu yuzden bu adim Node'a tasindi.
//
// Kullanim: node sync-profile-extension.js <yeni-surum>

const fs = require("fs");
const path = require("path");
const os = require("os");

const newVersion = process.argv[2];
if (!newVersion) {
	console.error("Kullanim: node sync-profile-extension.js <version>");
	process.exit(1);
}

const extensionId = "saoudrizwan.claude-dev";
const folderName = `${extensionId}-${newVersion}`;
const extensionsDir = path.join(os.homedir(), ".vscode", "extensions").replace(/\\/g, "/");
const driveLetter = extensionsDir.slice(0, 1).toLowerCase();
const locationPath = `/${driveLetter}:${extensionsDir.slice(2)}/${folderName}`;

const profilesDir = path.join(os.homedir(), "AppData", "Roaming", "Code", "User", "profiles");
if (!fs.existsSync(profilesDir)) {
	console.log("Profil klasoru yok, atlaniyor.");
	process.exit(0);
}

for (const name of fs.readdirSync(profilesDir)) {
	const extJsonPath = path.join(profilesDir, name, "extensions.json");
	if (!fs.existsSync(extJsonPath)) continue;

	let entries;
	try {
		entries = JSON.parse(fs.readFileSync(extJsonPath, "utf8"));
	} catch (err) {
		console.log(`  atlandi (parse hatasi): ${extJsonPath}`);
		continue;
	}

	const idx = entries.findIndex((e) => e.identifier && e.identifier.id === extensionId);
	if (idx === -1) continue;

	entries[idx] = {
		identifier: { id: extensionId },
		version: newVersion,
		location: { $mid: 1, path: locationPath, scheme: "file" },
		relativeLocation: folderName,
		metadata: {
			isApplicationScoped: false,
			isMachineScoped: false,
			isBuiltin: false,
			installedTimestamp: Date.now(),
			pinned: true,
			source: "vsix",
		},
	};
	fs.writeFileSync(extJsonPath, JSON.stringify(entries));
	console.log(`  guncellendi: ${extJsonPath} -> ${folderName}`);
}
