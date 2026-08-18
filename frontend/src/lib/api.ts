const API_BASE = import.meta.env.VITE_API_BASE ?? "http://localhost:8000"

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
	// Backend'in hesapladigi GERCEK yetki (rol kurallari + onayli izin talepleri).
	// Manager listesinde bu alanlar gelmeyebilir, o yuzden opsiyonel.
	can_write?: boolean
	// Klasorun tamami degil, icindeki tek bir dosya icin onay verilmisse true.
	has_exception?: boolean
}

export interface PathIssue {
	id: number
	file_path: string
	description: string
	old_text: string
	new_text: string
}

export interface OrganizeResult {
	status: "already_organized" | "organized"
	moved: { name: string; to: "FRONTEND" | "BACKEND" }[]
	unclassified: string[]
	path_issues?: PathIssue[]
}

export interface PathFixResult {
	file_path: string
	old_text: string
	status: "applied" | "skipped"
	reason?: string
}

export interface ClassificationItem {
	name: string
	destination: "FRONTEND" | "BACKEND" | "belirsiz"
	reason: string
}

export interface ClassificationDecision {
	name: string
	destination: "FRONTEND" | "BACKEND" | "belirsiz"
}

export interface PlanImportResult {
	status: "already_organized" | "needs_review"
	items: ClassificationItem[]
}

export interface ReindexStatus {
	status: "not_started" | "running" | "done" | "error"
	current: number
	total: number
	current_file: string | null
	error?: string | null
	result?: {
		files_seen: number
		files_indexed: number
		files_unchanged: number
		chunks_written: number
		files_pruned: number
	} | null
}

export interface ProjectChunk {
	collection: string
	file_path: string | null
	chunk_type: string | null
	name: string | null
	source_type: string | null
	language: string | null
	snippet: string
}

export interface ReferenceProject {
	id: number
	name: string
}

export interface Project {
	id: number
	name: string
	created_by: number
	created_at: string
	folders: ProjectFolder[]
	organize_result?: OrganizeResult
	reference_projects: ReferenceProject[]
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

export interface LaunchResponse {
	vscode_uri: string
	ssh_host: string
	ssh_user: string
	remote_path: string
}

export interface AuditLogEntry {
	id: number
	ts: string
	user_id: number | null
	project_id: number | null
	event_type: string
	tool_name: string | null
	file_path: string | null
	query_text: string | null
	result: string | null
	detail: unknown
	latency_ms: number | null
}

export interface FilePattern {
	id: number
	role_id: number
	role_name: string
	folder_path: string
	can_read: boolean
	can_write: boolean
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

export interface AssignableRole {
	id: number
	name: string
}

export interface CreateUserPayload {
	email: string
	first_name: string
	last_name: string
	role_name: string
	title?: string
	department?: string
}

export interface UserItem {
	id: number
	email: string
	first_name: string
	last_name: string
	role_name: string
}

export const api = {
	login: (username: string, password: string) =>
		request<LoginResponse>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),

	logout: (token: string) => request<{ message: string }>("/auth/logout", { method: "POST" }, token),

	requestCode: (email: string) =>
		request<{ message: string; role_name: string }>("/auth/request-code", {
			method: "POST",
			body: JSON.stringify({ email }),
		}),

	setPassword: (email: string, code: string, password: string) =>
		request<{ message: string }>("/auth/set-password", {
			method: "POST",
			body: JSON.stringify({ email, code, password }),
		}),

	listUsers: (token: string) => request<UserItem[]>("/users", {}, token),

	allRoles: (token: string) => request<AssignableRole[]>("/roles", {}, token),

	createRole: (name: string, token: string) =>
		request<AssignableRole>("/roles", { method: "POST", body: JSON.stringify({ name }) }, token),

	deleteRole: (roleId: number, token: string) =>
		request<{ message: string }>(`/roles/${roleId}`, { method: "DELETE" }, token),

	createUser: (payload: CreateUserPayload, token: string) =>
		request<UserItem>("/users", { method: "POST", body: JSON.stringify(payload) }, token),

	deleteUser: (userId: number, token: string) =>
		request<{ message: string }>(`/users/${userId}`, { method: "DELETE" }, token),

	addMember: (projectId: number, userId: number, token: string) =>
		request<{ message?: string }>(
			`/projects/${projectId}/members`,
			{ method: "POST", body: JSON.stringify({ user_id: userId }) },
			token,
		),

	listProjects: (token: string) => request<Project[]>("/projects", {}, token),

	planImport: (sourcePath: string, token: string) =>
		request<PlanImportResult>(
			"/projects/plan-import",
			{ method: "POST", body: JSON.stringify({ source_path: sourcePath }) },
			token,
		),

	// request()'i KULLANMAZ - o Content-Type'i hep "application/json"a sabitliyor,
	// FormData ile multipart/form-data (kendi boundary'siyle) gonderebilmek icin
	// tarayicinin bu basligi KENDISI koymasi gerekiyor (elle set edilirse boundary
	// eksik kalir, backend govdeyi parse edemez).
	uploadImportFolder: async (
		folderName: string,
		files: File[],
		token: string,
		onProgress?: (uploaded: number, total: number) => void,
	): Promise<{ folder_name: string; files_written: number }> => {
		const formData = new FormData()
		formData.append("folder_name", folderName)
		for (const file of files) {
			// 3. arguman (dosyanin webkitRelativePath'i) onemli - backend bunu
			// klasor yapisini yeniden olusturmak icin kullanir (bkz. main.py
			// upload_project_folder).
			formData.append("files", file, (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
		}
		onProgress?.(0, files.length)
		const response = await fetch(`${API_BASE}/projects/import-upload`, {
			method: "POST",
			headers: { Authorization: `Bearer ${token}` },
			body: formData,
		})
		if (!response.ok) {
			const data = await response.json().catch(() => ({}))
			throw new ApiError(data.detail || "Yükleme başarısız.")
		}
		onProgress?.(files.length, files.length)
		return response.json()
	},

	createProject: (
		name: string,
		token: string,
		sourcePath?: string,
		classificationDecisions?: ClassificationDecision[],
		basedOnProjectIds?: number[],
	) =>
		request<Project>(
			"/projects",
			{
				method: "POST",
				body: JSON.stringify({
					name,
					source_path: sourcePath ?? null,
					classification_decisions: classificationDecisions ?? null,
					based_on_project_ids: basedOnProjectIds ?? null,
				}),
			},
			token,
		),

	deleteProject: (projectId: number, token: string) =>
		request<{ message: string }>(`/projects/${projectId}`, { method: "DELETE" }, token),

	addProjectReference: (projectId: number, referenceProjectId: number, token: string) =>
		request<ReferenceProject>(
			`/projects/${projectId}/references/${referenceProjectId}`,
			{ method: "POST" },
			token,
		),

	removeProjectReference: (projectId: number, referenceProjectId: number, token: string) =>
		request<{ message: string }>(
			`/projects/${projectId}/references/${referenceProjectId}`,
			{ method: "DELETE" },
			token,
		),

	reindexProject: (projectId: number, token: string) =>
		request<{ message: string }>(`/projects/${projectId}/reindex`, { method: "POST" }, token),

	reindexStatus: (projectId: number, token: string) =>
		request<ReindexStatus>(`/projects/${projectId}/reindex-status`, {}, token),

	projectChunks: (projectId: number, token: string) =>
		request<{ chunks: ProjectChunk[]; count: number }>(`/projects/${projectId}/chunks`, {}, token),

	listFilePatterns: (projectId: number, token: string) =>
		request<FilePattern[]>(`/projects/${projectId}/file-patterns`, {}, token),

	createFilePattern: (
		projectId: number,
		payload: { role_id: number; folder_path: string; can_read: boolean; can_write: boolean },
		token: string,
	) =>
		request<FilePattern>(
			`/projects/${projectId}/file-patterns`,
			{ method: "POST", body: JSON.stringify(payload) },
			token,
		),

	updateFilePattern: (
		projectId: number,
		patternId: number,
		payload: { can_read?: boolean; can_write?: boolean },
		token: string,
	) =>
		request<FilePattern>(
			`/projects/${projectId}/file-patterns/${patternId}`,
			{ method: "PATCH", body: JSON.stringify(payload) },
			token,
		),

	deleteFilePattern: (projectId: number, patternId: number, token: string) =>
		request<{ message: string }>(
			`/projects/${projectId}/file-patterns/${patternId}`,
			{ method: "DELETE" },
			token,
		),

	applyPathFixes: (projectId: number, fixes: Omit<PathIssue, "id" | "description">[], token: string) =>
		request<{ results: PathFixResult[] }>(
			`/projects/${projectId}/apply-path-fixes`,
			{ method: "POST", body: JSON.stringify({ fixes }) },
			token,
		),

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

	launchProject: (projectId: number, token: string) =>
		request<LaunchResponse>(`/projects/${projectId}/launch`, {}, token),

	auditLog: (token: string, filters?: { userId?: number; projectId?: number; limit?: number }) => {
		const params = new URLSearchParams()
		if (filters?.userId) params.set("user_id", String(filters.userId))
		if (filters?.projectId) params.set("project_id", String(filters.projectId))
		if (filters?.limit) params.set("limit", String(filters.limit))
		const query = params.toString()
		return request<AuditLogEntry[]>(`/audit${query ? `?${query}` : ""}`, {}, token)
	},
}
