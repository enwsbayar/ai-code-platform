const API_BASE = "http://localhost:8000"

export class ApiError extends Error {}

async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
	const response = await fetch(`${API_BASE}${path}`, {
		...options,
		headers: {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			...options.headers,
		},
	})

	if (!response.ok) {
		const data = await response.json().catch(() => ({}))
		throw new ApiError(data.detail || "Bir hata oluştu.")
	}

	if (response.status === 204) {
		return undefined as T
	}

	return response.json()
}

export interface LoginResponse {
	access_token: string
	token_type: string
	role_id: number
	role_name: string
	first_name: string | null
	last_name: string | null
}

export interface ProjectFolder {
	id: number
	folder_name: string
	folder_path: string
}

export interface Project {
	id: number
	name: string
	created_by: number
	created_at: string
	folders: ProjectFolder[]
}

export interface PendingPermissionRequest {
	id: number
	project_id: number
	project_name: string
	file_path: string
	note: string | null
	created_at: string
	requested_by_id: number
	first_name: string
	last_name: string
	email: string
}

export interface MyPermissionRequest {
	id: number
	project_id: number
	project_name: string
	file_path: string
	note: string | null
	status: "pending" | "approved" | "rejected"
	reviewed_at: string | null
	expires_at: string | null
	created_at: string
}

export const api = {
	login: (username: string, password: string) =>
		request<LoginResponse>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),

	listProjects: (token: string) => request<Project[]>("/projects", {}, token),

	createProject: (name: string, token: string) =>
		request<Project>("/projects", { method: "POST", body: JSON.stringify({ name }) }, token),

	pendingRequests: (token: string) => request<PendingPermissionRequest[]>("/permission-requests/pending", {}, token),

	myRequests: (token: string) => request<MyPermissionRequest[]>("/permission-requests/mine", {}, token),

	createRequest: (projectId: number, filePath: string, note: string, token: string) =>
		request<{ id: number }>(
			"/permission-requests",
			{ method: "POST", body: JSON.stringify({ project_id: projectId, file_path: filePath, note }) },
			token,
		),

	approveRequest: (id: number, duration: string, customDate: string | undefined, token: string) =>
		request<{ message: string }>(
			`/permission-requests/${id}/approve`,
			{ method: "POST", body: JSON.stringify({ duration, custom_date: customDate ?? null }) },
			token,
		),

	rejectRequest: (id: number, token: string) =>
		request<{ message: string }>(`/permission-requests/${id}/reject`, { method: "POST" }, token),
}
