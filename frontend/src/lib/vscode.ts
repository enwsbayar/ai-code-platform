const WORKSPACE_PATH = import.meta.env.VITE_WORKSPACE_PATH as string | undefined

export function openProjectInVSCode(projectName: string) {
	if (!WORKSPACE_PATH) {
		alert(
			"VITE_WORKSPACE_PATH ayarlanmamış. frontend/.env dosyasına kendi bilgisayarınızdaki workspace yolunu ekleyin (bkz. .env.example).",
		)
		return
	}
	const normalized = `${WORKSPACE_PATH}\\${projectName}`.replace(/\\/g, "/")
	window.location.href = `vscode://file/${normalized}`
}
