import { api } from "./api"

export async function openProjectInVSCode(projectId: number, token: string) {
	try {
		const { vscode_uri } = await api.launchProject(projectId, token)
		window.location.href = vscode_uri
	} catch (err) {
		alert(err instanceof Error ? err.message : "Proje açılamadı.")
	}
}
