import {
	ActivityIcon,
	BellIcon,
	CheckIcon,
	ChevronRightIcon,
	ClockIcon,
	ExternalLinkIcon,
	FolderClosedIcon,
	FolderIcon,
	FolderOutputIcon,
	HomeIcon,
	KeyRoundIcon,
	LocateFixedIcon,
	LayoutDashboardIcon,
	Link2Icon,
	LoaderCircleIcon,
	LogInIcon,
	LogOutIcon,
	PaletteIcon,
	PencilIcon,
	PlusIcon,
	SearchIcon,
	StickyNoteIcon,
	Trash2Icon,
	UserPlusIcon,
	UsersIcon,
	XIcon,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ConfirmModal } from "../components/ConfirmModal"
import { useEscapeKey } from "../lib/useEscapeKey"
import { SkeletonRows } from "../components/Skeleton"
import { ThemeToggle } from "../components/ThemeToggle"
import { useAuth } from "../context/AuthContext"
import { useTheme } from "../context/ThemeContext"
import { useToast } from "../context/ToastContext"
import {
	api,
	type AssignableRole,
	type AuditLogEntry,
	type ClassificationDecision,
	type ClassificationItem,
	type FilePattern,
	type PathFixResult,
	type PendingPermissionRequest,
	type Project,
	type ProjectChunk,
	type ReindexStatus,
	type UserItem,
} from "../lib/api"
import { openProjectInVSCode } from "../lib/vscode"
import { AuditPage } from "./AuditPage"
import { RolesPage } from "./RolesPage"
import { UsersPage } from "./UsersPage"

type Tab = "overview" | "projects" | "users" | "roles" | "audit"

const TABS: { id: Tab; label: string }[] = [
	{ id: "overview", label: "Özet" },
	{ id: "projects", label: "Projeler" },
	{ id: "users", label: "Kullanıcılar" },
	{ id: "roles", label: "Roller" },
	{ id: "audit", label: "Audit" },
]

type Duration = "1_day" | "1_week" | "1_month" | "custom"

const DURATION_LABELS: Record<Duration, string> = {
	"1_day": "1 gün",
	"1_week": "1 hafta",
	"1_month": "1 ay",
	custom: "Özel tarih seç",
}

type ProjectMode = "new" | "import"

function NewProjectModal({
	existingProjects,
	onClose,
	onCreated,
}: {
	existingProjects: Project[]
	onClose: () => void
	onCreated: (p: Project) => void
}) {
	const { user } = useAuth()
	const [mode, setMode] = useState<ProjectMode>("new")
	const [name, setName] = useState("")
	const [sourcePath, setSourcePath] = useState("")
	const [basedOnProjectIds, setBasedOnProjectIds] = useState<Set<number>>(new Set())
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)
	const [createdProject, setCreatedProject] = useState<Project | null>(null)
	const [selectedIssueIds, setSelectedIssueIds] = useState<Set<number>>(new Set())
	const [isApplyingFixes, setIsApplyingFixes] = useState(false)
	const [applyResults, setApplyResults] = useState<PathFixResult[] | null>(null)
	// LLM'in siniflandirma onerisi (import akisi) - manager onaylayana/duzenleyene
	// kadar HICBIR dosya tasinmaz (bkz. backend/llm_organizer.py).
	const [classificationItems, setClassificationItems] = useState<ClassificationItem[] | null>(null)
	const [decisions, setDecisions] = useState<Record<string, "FRONTEND" | "BACKEND" | "belirsiz">>({})
	const [isPlanning, setIsPlanning] = useState(false)
	const [alreadyOrganizedNotice, setAlreadyOrganizedNotice] = useState(false)
	useEscapeKey(onClose)

	const toggleIssue = (id: number) => {
		setSelectedIssueIds((prev) => {
			const next = new Set(prev)
			if (next.has(id)) {
				next.delete(id)
			} else {
				next.add(id)
			}
			return next
		})
	}

	const handleApplyFixes = async () => {
		if (!user || !createdProject) return
		const issues = createdProject.organize_result?.path_issues ?? []
		const selected = issues.filter((i) => selectedIssueIds.has(i.id))
		if (selected.length === 0) return
		setIsApplyingFixes(true)
		try {
			const { results } = await api.applyPathFixes(
				createdProject.id,
				selected.map((i) => ({ file_path: i.file_path, old_text: i.old_text, new_text: i.new_text })),
				user.token,
			)
			setApplyResults(results)
			setSelectedIssueIds(new Set())
		} catch (err) {
			setError(err instanceof Error ? err.message : "Düzeltmeler uygulanamadı.")
		} finally {
			setIsApplyingFixes(false)
		}
	}

	const createProjectNow = async (classificationDecisions?: ClassificationDecision[]) => {
		if (!user) return
		setIsSubmitting(true)
		setError(undefined)
		try {
			const project = await api.createProject(
				name.trim(),
				user.token,
				mode === "import" ? sourcePath.trim() : undefined,
				classificationDecisions,
				mode === "new" && basedOnProjectIds.size > 0 ? [...basedOnProjectIds] : undefined,
			)
			if (project.organize_result && project.organize_result.status === "organized") {
				setCreatedProject(project)
			} else {
				onCreated(project)
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : "Proje oluşturulamadı.")
		} finally {
			setIsSubmitting(false)
		}
	}

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		if (!name.trim() || !user || (mode === "import" && !sourcePath.trim())) {
			return
		}

		if (mode === "new") {
			await createProjectNow()
			return
		}

		// import: once LLM'den plan iste - hicbir dosya bu asamada tasinmiyor.
		setIsPlanning(true)
		setError(undefined)
		try {
			const plan = await api.planImport(sourcePath.trim(), user.token)
			if (plan.status === "already_organized") {
				// Hicbir sey siniflandirilmiyor (FRONTEND/BACKEND zaten var) ama
				// yine de manager'a acikca sorup onay istiyoruz - sessizce devam
				// etmiyoruz.
				setAlreadyOrganizedNotice(true)
				return
			}
			setClassificationItems(plan.items)
			setDecisions(Object.fromEntries(plan.items.map((i) => [i.name, i.destination])))
		} catch (err) {
			setError(err instanceof Error ? err.message : "Sınıflandırma planı alınamadı.")
		} finally {
			setIsPlanning(false)
		}
	}

	const handleConfirmClassification = async () => {
		if (!classificationItems) return
		const classificationDecisions = classificationItems.map((i) => ({
			name: i.name,
			destination: decisions[i.name] ?? i.destination,
		}))
		await createProjectNow(classificationDecisions)
	}

	if (alreadyOrganizedNotice && !createdProject) {
		return (
			<div
				className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
				onClick={(e) => e.target === e.currentTarget && onClose()}>
				<div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
					<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-2">Klasör Zaten Organize Edilmiş</h2>
					<p className="text-sm text-slate-600 mb-4">
						"{sourcePath.trim()}" klasöründe hem FRONTEND/ hem BACKEND/ zaten var, LLM'e sınıflandırma
						sorulmadı. Devam edilsin mi?
					</p>
					{error && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}
					<div className="flex justify-end gap-2">
						<button
							className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
							onClick={onClose}
							type="button">
							İptal
						</button>
						<button
							className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
							disabled={isSubmitting}
							onClick={() => createProjectNow()}
							type="button">
							{isSubmitting ? "Oluşturuluyor..." : "Devam Et"}
						</button>
					</div>
				</div>
			</div>
		)
	}

	if (classificationItems && !createdProject) {
		return (
			<div
				className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
				onClick={(e) => e.target === e.currentTarget && onClose()}>
				<div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
					<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">Sınıflandırma Önerisi (LLM)</h2>
					<p className="text-xs text-slate-500 mb-4 dark:text-slate-400">
						Her giriş için hedefi kontrol edin, gerekirse değiştirin. Onaylamadığınız/"Belirsiz" bırakılan
						girişler workspace kökünde olduğu gibi kalır.
					</p>

					<div className="flex flex-col gap-2 max-h-80 overflow-y-auto mb-4">
						{classificationItems.map((item) => (
							<div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-700" key={item.name}>
								<div className="flex items-center justify-between gap-2">
									<p className="font-mono text-slate-700 truncate">{item.name}</p>
									<select
										className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
										onChange={(e) =>
											setDecisions((prev) => ({
												...prev,
												[item.name]: e.target.value as "FRONTEND" | "BACKEND" | "belirsiz",
											}))
										}
										value={decisions[item.name] ?? item.destination}>
										<option value="FRONTEND">FRONTEND</option>
										<option value="BACKEND">BACKEND</option>
										<option value="belirsiz">Taşıma (belirsiz)</option>
									</select>
								</div>
								{item.reason && <p className="text-slate-500 mt-1">{item.reason}</p>}
							</div>
						))}
					</div>

					{error && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}

					<div className="flex justify-end gap-2">
						<button
							className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
							onClick={onClose}
							type="button">
							İptal
						</button>
						<button
							className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
							disabled={isSubmitting}
							onClick={handleConfirmClassification}
							type="button">
							{isSubmitting ? "Oluşturuluyor..." : "Onayla ve Oluştur"}
						</button>
					</div>
				</div>
			</div>
		)
	}

	if (createdProject) {
		const result = createdProject.organize_result!
		const issues = result.path_issues ?? []
		const allSelected = issues.length > 0 && selectedIssueIds.size === issues.length

		return (
			<div
				className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
				onClick={(e) => e.target === e.currentTarget && onClose()}>
				<div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
					<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">Klasör Organize Edildi</h2>
					<div className="flex flex-col gap-2 text-sm text-slate-600 mb-4 max-h-48 overflow-y-auto">
						{result.moved.length > 0 && (
							<div>
								<p className="font-medium text-slate-700">Taşınanlar:</p>
								<ul className="list-disc list-inside">
									{result.moved.map((m) => (
										<li key={m.name}>
											{m.name} → {m.to}
										</li>
									))}
								</ul>
							</div>
						)}
						{result.unclassified.length > 0 && (
							<div>
								<p className="font-medium text-amber-700">Sınıflandırılamadı (elle taşınmalı):</p>
								<ul className="list-disc list-inside text-amber-700">
									{result.unclassified.map((name) => (
										<li key={name}>{name}</li>
									))}
								</ul>
							</div>
						)}
						{result.moved.length === 0 && result.unclassified.length === 0 && (
							<p>Klasörde ayrıştırılacak bir içerik bulunamadı.</p>
						)}
					</div>

					{issues.length > 0 && (
						<div className="mb-4 border-t border-slate-100 pt-3">
							<div className="flex items-center justify-between mb-2">
								<p className="text-sm font-medium text-slate-700 dark:text-slate-300">
									Taşıma nedeniyle bozulmuş olabilecek path'ler (LLM analizi)
								</p>
								<button
									className="text-xs text-indigo-600 hover:underline"
									onClick={() =>
										setSelectedIssueIds(allSelected ? new Set() : new Set(issues.map((i) => i.id)))
									}
									type="button">
									{allSelected ? "Hiçbirini seçme" : "Hepsini seç"}
								</button>
							</div>
							<div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
								{issues.map((issue) => {
									const applied = applyResults?.find(
										(r) => r.file_path === issue.file_path && r.old_text === issue.old_text,
									)
									return (
										<label
											className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-xs"
											key={issue.id}>
											<input
												checked={selectedIssueIds.has(issue.id)}
												className="mt-0.5 accent-indigo-600"
												disabled={Boolean(applied)}
												onChange={() => toggleIssue(issue.id)}
												type="checkbox"
											/>
											<div className="min-w-0">
												<p className="font-mono text-slate-500 truncate">{issue.file_path}</p>
												<p className="text-slate-700">{issue.description}</p>
												<p className="text-red-600 line-through truncate">{issue.old_text}</p>
												<p className="text-emerald-700 truncate">{issue.new_text}</p>
												{applied && (
													<p
														className={
															applied.status === "applied"
																? "text-emerald-600 font-medium mt-0.5"
																: "text-amber-600 font-medium mt-0.5"
														}>
														{applied.status === "applied" ? "✓ Uygulandı" : `Atlandı: ${applied.reason}`}
													</p>
												)}
											</div>
										</label>
									)
								})}
							</div>
						</div>
					)}

					{error && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}

					<div className="flex justify-end gap-2">
						{issues.length > 0 && (
							<button
								className="rounded-lg px-3 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 disabled:opacity-50"
								disabled={isApplyingFixes || selectedIssueIds.size === 0}
								onClick={handleApplyFixes}
								type="button">
								{isApplyingFixes ? "Uygulanıyor..." : `Seçilenleri Uygula (${selectedIssueIds.size})`}
							</button>
						)}
						<button
							className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
							onClick={() => onCreated(createdProject)}
							type="button">
							Tamam
						</button>
					</div>
				</div>
			</div>
		)
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
			<div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
				<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">Yeni Proje Oluştur</h2>

				<div className="mb-4 flex rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-900/60">
					<button
						className={`flex-1 rounded-md py-1.5 font-medium transition-colors ${mode === "new" ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100" : "text-slate-500 dark:text-slate-400"}`}
						onClick={() => setMode("new")}
						type="button">
						Yeni Proje
					</button>
					<button
						className={`flex-1 rounded-md py-1.5 font-medium transition-colors ${mode === "import" ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100" : "text-slate-500 dark:text-slate-400"}`}
						onClick={() => setMode("import")}
						type="button">
						Mevcut Klasörü İçe Aktar
					</button>
				</div>

				<form className="flex flex-col gap-4" onSubmit={handleSubmit}>
					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700 dark:text-slate-300" htmlFor="project-name">
							Proje adı
						</label>
						<input
							autoFocus
							className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
							id="project-name"
							onChange={(e) => setName(e.target.value)}
							placeholder="ör. ERP Projesi"
							type="text"
							value={name}
						/>
					</div>

					{mode === "new" ? (
						<>
							<p className="text-xs text-slate-400">FRONTEND/ ve BACKEND/ klasörleri otomatik oluşturulacak.</p>
							{existingProjects.length > 0 && (
								<div className="flex flex-col gap-1.5">
									<span className="text-sm font-medium text-slate-700 dark:text-slate-300">
										Referans projeler (opsiyonel, birden fazla seçilebilir)
									</span>
									<div className="flex flex-col gap-1 rounded-lg border border-slate-300 bg-white p-2 max-h-32 overflow-y-auto dark:border-slate-600 dark:bg-slate-700">
										{existingProjects.map((p) => (
											<label
												className="flex items-center gap-2 rounded px-1.5 py-1 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-600"
												key={p.id}>
												<input
													checked={basedOnProjectIds.has(p.id)}
													className="rounded border-slate-300"
													onChange={(e) =>
														setBasedOnProjectIds((prev) => {
															const next = new Set(prev)
															if (e.target.checked) next.add(p.id)
															else next.delete(p.id)
															return next
														})
													}
													type="checkbox"
												/>
												{p.name}
											</label>
										))}
									</div>
									<p className="text-xs text-slate-400">
										Seçilirse Cline bu projede çalışırken referans projelerin (analiz edilmiş/RAG'e
										indexlenmiş) koduna da bakabilir — ama onlara hiçbir zaman yazamaz, sadece bu yeni
										projeyi inşa eder.
									</p>
								</div>
							)}
						</>
					) : (
						<div className="flex flex-col gap-1.5">
							<label className="text-sm font-medium text-slate-700 dark:text-slate-300" htmlFor="source-path">
								Workspace içindeki klasör adı
							</label>
							<input
								className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
								id="source-path"
								onChange={(e) => setSourcePath(e.target.value)}
								placeholder="ör. eski-proje"
								type="text"
								value={sourcePath}
							/>
							<p className="text-xs text-slate-400">
								Sunucudaki workspace kökünde zaten var olan bir klasörün adı — mutlak yol değil. Klasör henüz
								FRONTEND/BACKEND şeklinde düzenlenmemişse otomatik organizasyon devreye girer.
							</p>
						</div>
					)}

					{error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

					<div className="flex justify-end gap-2 mt-1">
						<button
							className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
							onClick={onClose}
							type="button">
							İptal
						</button>
						<button
							className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
							disabled={isSubmitting || isPlanning || !name.trim() || (mode === "import" && !sourcePath.trim())}
							type="submit">
							{isSubmitting
								? "Oluşturuluyor..."
								: isPlanning
									? "Analiz ediliyor (LLM)..."
									: mode === "import"
										? "İçe Aktar"
										: "Oluştur"}
						</button>
					</div>
				</form>
			</div>
		</div>
	)
}

function AddMemberModal({
	project,
	onClose,
	onAdded,
}: {
	project: Project
	onClose: () => void
	onAdded: () => void
}) {
	const { user } = useAuth()
	const { showToast } = useToast()
	const [users, setUsers] = useState<UserItem[]>([])
	const [selectedUserId, setSelectedUserId] = useState<number | "">("")
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)
	const [successMsg, setSuccessMsg] = useState<string | undefined>(undefined)
	useEscapeKey(onClose)

	useEffect(() => {
		if (user) {
			api.listUsers(user.token).then(setUsers).catch(console.error)
		}
	}, [user])

	const handleAdd = async (e: React.FormEvent) => {
		e.preventDefault()
		if (!user || !selectedUserId) return
		setIsSubmitting(true)
		setError(undefined)
		try {
			await api.addMember(project.id, Number(selectedUserId), user.token)
			setSuccessMsg("Geliştirici projeye eklendi!")
			showToast("Geliştirici projeye eklendi.", "success")
			setTimeout(() => {
				onAdded()
			}, 800)
		} catch (err) {
			setError(err instanceof Error ? err.message : "Üye eklenemedi.")
		} finally {
			setIsSubmitting(false)
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
			<div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
				<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">Projeye Üye Ekle</h2>
				<p className="text-xs text-slate-500 mb-4 dark:text-slate-400">{project.name}</p>

				<form className="flex flex-col gap-4" onSubmit={handleAdd}>
					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700 dark:text-slate-300">Geliştirici Seçin</label>
						<select
							className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
							onChange={(e) => setSelectedUserId(e.target.value ? Number(e.target.value) : "")}
							value={selectedUserId}>
							<option value="">-- Kullanıcı Seçin --</option>
							{users.map((u) => (
								<option key={u.id} value={u.id}>
									{u.first_name} {u.last_name} ({u.email}) - {u.role_name}
								</option>
							))}
						</select>
					</div>

					{error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
					{successMsg && <p className="text-sm text-emerald-600">{successMsg}</p>}

					<div className="flex justify-end gap-2">
						<button className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700" onClick={onClose} type="button">
							İptal
						</button>
						<button
							className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
							disabled={isSubmitting || !selectedUserId}
							type="submit">
							{isSubmitting ? "Ekleniyor..." : "Ekle"}
						</button>
					</div>
				</form>
			</div>
		</div>
	)
}

function FileAccessModal({ project, onClose }: { project: Project; onClose: () => void }) {
	const { user } = useAuth()
	const { showToast } = useToast()
	const [patterns, setPatterns] = useState<FilePattern[]>([])
	const [roles, setRoles] = useState<AssignableRole[]>([])
	const [selectedRoleId, setSelectedRoleId] = useState<number | "">("")
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | undefined>(undefined)

	const [newFolderPath, setNewFolderPath] = useState("")
	const [newCanRead, setNewCanRead] = useState(true)
	const [newCanWrite, setNewCanWrite] = useState(false)
	useEscapeKey(onClose)
	const [isAdding, setIsAdding] = useState(false)
	const [deletingPattern, setDeletingPattern] = useState<FilePattern | null>(null)
	const [isDeletingPattern, setIsDeletingPattern] = useState(false)

	const load = () => {
		if (!user) return
		setIsLoading(true)
		Promise.all([api.listFilePatterns(project.id, user.token), api.allRoles(user.token)])
			.then(([p, r]) => {
				setPatterns(p)
				setRoles(r)
			})
			.catch((err) => setError(err instanceof Error ? err.message : "Erişimler alınamadı."))
			.finally(() => setIsLoading(false))
	}

	useEffect(load, [user, project.id])

	// Rol listesi geldikten sonra ilk secimi yap - roller cok sayida olabilecegi
	// icin oncelikle bir rol secilmeden hicbir kural gosterilmiyor/eklenemiyor.
	useEffect(() => {
		if (roles.length > 0 && selectedRoleId === "") {
			setSelectedRoleId(roles[0].id)
		}
	}, [roles, selectedRoleId])

	const toggleField = async (pattern: FilePattern, field: "can_read" | "can_write") => {
		if (!user) return
		const nextValue = !pattern[field]
		try {
			const updated = await api.updateFilePattern(project.id, pattern.id, { [field]: nextValue }, user.token)
			setPatterns((prev) => prev.map((p) => (p.id === pattern.id ? { ...p, ...updated } : p)))
		} catch (err) {
			setError(err instanceof Error ? err.message : "Güncellenemedi.")
		}
	}

	const handleDelete = async () => {
		if (!user || !deletingPattern) return
		setIsDeletingPattern(true)
		try {
			await api.deleteFilePattern(project.id, deletingPattern.id, user.token)
			setPatterns((prev) => prev.filter((p) => p.id !== deletingPattern.id))
			showToast("Kural silindi.", "success")
			setDeletingPattern(null)
		} catch (err) {
			setError(err instanceof Error ? err.message : "Silinemedi.")
		} finally {
			setIsDeletingPattern(false)
		}
	}

	const handleAdd = async (e: React.FormEvent) => {
		e.preventDefault()
		if (!user || !newFolderPath.trim() || selectedRoleId === "") return
		setIsAdding(true)
		setError(undefined)
		try {
			const created = await api.createFilePattern(
				project.id,
				{
					role_id: Number(selectedRoleId),
					folder_path: newFolderPath.trim(),
					can_read: newCanRead,
					can_write: newCanWrite,
				},
				user.token,
			)
			setPatterns((prev) => [...prev, created])
			showToast("Erişim kuralı eklendi.", "success")
			setNewFolderPath("")
			setNewCanRead(true)
			setNewCanWrite(false)
		} catch (err) {
			setError(err instanceof Error ? err.message : "Eklenemedi.")
		} finally {
			setIsAdding(false)
		}
	}

	const rolePatterns = patterns.filter((p) => p.role_id === selectedRoleId)

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
			<div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
				<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">Dosya Erişimleri</h2>
				<p className="text-xs text-slate-500 mb-4 dark:text-slate-400">{project.name}</p>

				<div className="flex flex-col gap-1 mb-4">
					<label className="text-xs font-medium text-slate-700" htmlFor="access-role-select">
						Önce rol seçin
					</label>
					<select
						className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
						id="access-role-select"
						onChange={(e) => setSelectedRoleId(Number(e.target.value))}
						value={selectedRoleId}>
						{roles.map((r) => (
							<option key={r.id} value={r.id}>
								{r.name}
							</option>
						))}
					</select>
				</div>

				{isLoading ? (
					<div className="flex justify-center py-8">
						<LoaderCircleIcon className="size-5 animate-spin text-slate-400" />
					</div>
				) : (
					<div className="flex flex-col gap-2 max-h-56 overflow-y-auto mb-4">
						{rolePatterns.length === 0 ? (
							<p className="text-sm text-slate-400">Bu rol için henüz bir kural yok.</p>
						) : (
							rolePatterns.map((p) => (
								<div
									className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
									key={p.id}>
									<span className="font-mono text-xs text-slate-600 truncate">{p.folder_path}</span>
									<div className="flex items-center gap-3 shrink-0">
										<label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400">
											<input
												checked={p.can_read}
												className="accent-indigo-600"
												onChange={() => toggleField(p, "can_read")}
												type="checkbox"
											/>
											Okuma
										</label>
										<label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400">
											<input
												checked={p.can_write}
												className="accent-indigo-600"
												onChange={() => toggleField(p, "can_write")}
												type="checkbox"
											/>
											Yazma
										</label>
										<button
											className="text-slate-400 hover:text-red-600 dark:text-slate-500 dark:hover:text-red-400"
											onClick={() => setDeletingPattern(p)}
											type="button">
											<Trash2Icon className="size-3.5" />
										</button>
									</div>
								</div>
							))
						)}
					</div>
				)}

				<form className="flex items-end gap-2 border-t border-slate-100 pt-3" onSubmit={handleAdd}>
					<div className="flex flex-col gap-1 flex-1 min-w-0">
						<label className="text-xs font-medium text-slate-700">Klasör yolu</label>
						<input
							className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
							onChange={(e) => setNewFolderPath(e.target.value)}
							placeholder="ör. BACKEND/config/"
							type="text"
							value={newFolderPath}
						/>
					</div>
					<label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 pb-1.5">
						<input
							checked={newCanRead}
							className="accent-indigo-600"
							onChange={(e) => setNewCanRead(e.target.checked)}
							type="checkbox"
						/>
						Okuma
					</label>
					<label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 pb-1.5">
						<input
							checked={newCanWrite}
							className="accent-indigo-600"
							onChange={(e) => setNewCanWrite(e.target.checked)}
							type="checkbox"
						/>
						Yazma
					</label>
					<button
						className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
						disabled={isAdding || !newFolderPath.trim() || selectedRoleId === ""}
						type="submit">
						{isAdding ? "..." : "Ekle"}
					</button>
				</form>

				{error && <p className="text-sm text-red-600 dark:text-red-400 mt-2">{error}</p>}

				<div className="flex justify-end mt-4">
					<button className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700" onClick={onClose} type="button">
						Kapat
					</button>
				</div>
			</div>

			{deletingPattern && (
				<ConfirmModal
					message={`"${deletingPattern.folder_path}" için tanımlı erişim kuralı silinecek.`}
					onClose={() => !isDeletingPattern && setDeletingPattern(null)}
					onConfirm={handleDelete}
					title="Kuralı Sil"
				/>
			)}
		</div>
	)
}

const CHUNK_TYPE_LABELS: Record<string, string> = {
	function: "fonksiyon",
	class: "sınıf",
	import: "import",
	config: "config",
	text: "metin",
}

function AnalyzeControl({
	project,
	token,
	onViewChunks,
}: {
	project: Project
	token: string
	onViewChunks: () => void
}) {
	const [status, setStatus] = useState<ReindexStatus | null>(null)
	// rag-platform surecinin bellek-ici ilerleme sayaci (status.result.chunks_written)
	// o surec yeniden baslatilinca sifirlaniyor - ama Qdrant'taki gercek chunk'lar
	// yerinde kaliyor. "0 chunk" gibi yanlis gorunumler olmasin diye gercek sayiyi
	// ayrica /chunks'tan cekip onu gosteriyoruz.
	const [chunkCount, setChunkCount] = useState<number | null>(null)
	const [isStarting, setIsStarting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)
	const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

	useEffect(() => {
		// İlk açılışta zaten daha önce analiz edilmiş mi diye bir kereliğine bak -
		// her sayfa yenilemesinde "Analizle" butonuna geri dönmesin.
		api
			.reindexStatus(project.id, token)
			.then((s) => {
				if (s.status !== "not_started") setStatus(s)
			})
			.catch(() => {})
		return () => {
			if (pollRef.current) clearInterval(pollRef.current)
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [project.id])

	useEffect(() => {
		if (status?.status !== "done") return
		api
			.projectChunks(project.id, token)
			.then((r) => setChunkCount(r.count))
			.catch(() => {})
	}, [status?.status, project.id, token])

	const startPolling = () => {
		if (pollRef.current) clearInterval(pollRef.current)
		pollRef.current = setInterval(async () => {
			try {
				const s = await api.reindexStatus(project.id, token)
				setStatus(s)
				if (s.status === "done" || s.status === "error") {
					if (pollRef.current) clearInterval(pollRef.current)
				}
			} catch {
				if (pollRef.current) clearInterval(pollRef.current)
			}
		}, 1200)
	}

	const handleAnalyze = async () => {
		setIsStarting(true)
		setError(undefined)
		try {
			await api.reindexProject(project.id, token)
			setStatus({ status: "running", current: 0, total: 0, current_file: null })
			startPolling()
		} catch (err) {
			setError(err instanceof Error ? err.message : "Başlatılamadı.")
		} finally {
			setIsStarting(false)
		}
	}

	if (status?.status === "running") {
		const pct = status.total > 0 ? Math.round((status.current / status.total) * 100) : 0
		return (
			<div className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-slate-500 border border-slate-200 dark:text-slate-400 dark:border-slate-600">
				<LoaderCircleIcon className="size-3.5 animate-spin text-indigo-500" />
				<span>
					%{pct} ({status.current}/{status.total})
				</span>
			</div>
		)
	}

	if (status?.status === "done") {
		return (
			<div className="flex items-center gap-1">
				<span className="text-xs text-emerald-600 px-1 dark:text-emerald-400">
					✓ {chunkCount ?? status.result?.chunks_written ?? 0} chunk
				</span>
				<button
					className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200 dark:text-slate-300 dark:hover:bg-slate-700 dark:border-slate-600"
					onClick={onViewChunks}
					type="button">
					Analizi Gör
				</button>
				<button
					className="text-slate-400 hover:text-indigo-600 px-1 dark:text-slate-500 dark:hover:text-indigo-400"
					disabled={isStarting}
					onClick={handleAnalyze}
					title="Yeniden analiz et"
					type="button">
					<SearchIcon className="size-3.5" />
				</button>
			</div>
		)
	}

	return (
		<button
			className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700 dark:border-slate-600"
			disabled={isStarting}
			onClick={handleAnalyze}
			type="button">
			<SearchIcon className="size-3.5" />
			{error ? "Tekrar Dene" : isStarting ? "Başlatılıyor..." : "Analizle"}
		</button>
	)
}

function ChunksModal({
	project,
	token,
	onClose,
}: {
	project: Project
	token: string
	onClose: () => void
}) {
	const [chunks, setChunks] = useState<ProjectChunk[]>([])
	useEscapeKey(onClose)
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | undefined>(undefined)

	useEffect(() => {
		api
			.projectChunks(project.id, token)
			.then((r) => setChunks(r.chunks))
			.catch((err) => setError(err instanceof Error ? err.message : "Chunk'lar alınamadı."))
			.finally(() => setIsLoading(false))
	}, [project.id, token])

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
			<div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
				<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">Analiz Edilen İçerik</h2>
				<p className="text-xs text-slate-500 mb-4 dark:text-slate-400">{project.name} — RAG'e indekslenmiş chunk'lar</p>

				{isLoading ? (
					<div className="flex justify-center py-12">
						<LoaderCircleIcon className="size-5 animate-spin text-slate-400" />
					</div>
				) : error ? (
					<p className="text-sm text-red-600 dark:text-red-400">{error}</p>
				) : chunks.length === 0 ? (
					<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500">
						Henüz hiçbir chunk indekslenmemiş.
					</p>
				) : (
					<div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
						{chunks.map((c, i) => (
							<div className="rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-700" key={`${c.file_path}-${i}`}>
								<div className="flex items-center gap-2 mb-1">
									<span className="font-mono text-slate-700 truncate dark:text-slate-300">{c.file_path}</span>
									{c.chunk_type && (
										<span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
											{CHUNK_TYPE_LABELS[c.chunk_type] ?? c.chunk_type}
											{c.name ? `: ${c.name}` : ""}
										</span>
									)}
								</div>
								<pre className="whitespace-pre-wrap font-mono text-slate-500 bg-slate-50 rounded p-2 dark:bg-slate-900/40 dark:text-slate-400 max-h-24 overflow-y-auto">
									{c.snippet}
								</pre>
							</div>
						))}
					</div>
				)}

				<div className="flex justify-end mt-4">
					<button className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700" onClick={onClose} type="button">
						Kapat
					</button>
				</div>
			</div>
		</div>
	)
}

const NODE_WIDTH = 224
const CANVAS_POSITIONS_KEY = "cline_project_canvas_positions"
const CANVAS_STATE_KEY = "cline_canvas_prototype"
// Baglanti tutamacinin (mavi nokta) dikey merkezi: "top-6" (24px) + "size-4"
// yuksekliginin yarisi (8px) = 32px. Onceden 24 kullaniliyordu - ok bu yuzden
// noktanin biraz USTUNDEN cikiyordu, noktanin merkezinden degil.
const CONNECTOR_DOT_Y = 32

// Canvas "dosya sistemi" prototipi - projeler VE dosyalar ayni canvas uzerinde
// tek bir dugum-anahtari (node key) uzayinda yasar, boylece surukleme/baglanti
// kodu ikisini de aynı sekilde ele alabilir. "p<id>" gercek (backend) projeler,
// "f<id>" prototip dosyalari, __entry__/__exit__ ise bir dosyanin icine
// girildiginde goruntulenen sabit giris/cikis dugumleri icin.
const projectKey = (id: number) => `p${id}`
const fileKeyOf = (id: string) => `f${id}`
const commentKeyOf = (id: string) => `c${id}`
const externalKeyOf = (projectId: number) => `ext:${projectKey(projectId)}`
const ENTRY_KEY = "__entry__"
const EXIT_KEY = "__exit__"
const ROOT_SPACE = "root"
const NODE_APPROX_HEIGHT = 90
const DEFAULT_COMMENT_WIDTH = 320
const DEFAULT_COMMENT_HEIGHT = 200
const COMMENT_TITLE_HEIGHT = 36

// Dosya/yorum kutusu renkleri - Tailwind'in JIT taramasi calisma-zamaninda
// olusturulan `bg-${renk}-500` gibi dinamik sinif adlarini YAKALAYAMADIGI icin
// (statik string analiziyle calisir) burada dogrudan hex degerlerle tanimliyoruz
// ve inline style ile uyguluyoruz.
const COLOR_PRESETS = {
	amber: { light: "#fef3c7", border: "#fcd34d", text: "#b45309", dark: "rgba(120,53,15,0.35)", darkBorder: "#92400e", darkText: "#fbbf24" },
	sky: { light: "#e0f2fe", border: "#7dd3fc", text: "#0369a1", dark: "rgba(12,74,110,0.35)", darkBorder: "#075985", darkText: "#38bdf8" },
	emerald: { light: "#d1fae5", border: "#6ee7b7", text: "#047857", dark: "rgba(6,78,59,0.35)", darkBorder: "#065f46", darkText: "#34d399" },
	rose: { light: "#ffe4e6", border: "#fda4af", text: "#be123c", dark: "rgba(80,7,36,0.35)", darkBorder: "#9f1239", darkText: "#fb7185" },
	violet: { light: "#ede9fe", border: "#c4b5fd", text: "#6d28d9", dark: "rgba(46,16,101,0.35)", darkBorder: "#5b21b6", darkText: "#a78bfa" },
	slate: { light: "#f1f5f9", border: "#cbd5e1", text: "#334155", dark: "rgba(30,41,59,0.5)", darkBorder: "#475569", darkText: "#cbd5e1" },
} as const
type ColorName = keyof typeof COLOR_PRESETS
const DEFAULT_FILE_COLOR: ColorName = "amber"
const DEFAULT_COMMENT_COLOR: ColorName = "sky"

function themedColor(name: ColorName, isDark: boolean) {
	const preset = COLOR_PRESETS[name]
	return isDark
		? { bg: preset.dark, border: preset.darkBorder, text: preset.darkText }
		: { bg: preset.light, border: preset.border, text: preset.text }
}

interface CanvasFile {
	id: string
	name: string
	color: ColorName
}

interface CanvasComment {
	id: string
	text: string
	color: ColorName
	width: number
	height: number
}

interface CanvasLink {
	id: string
	space: string
	from: string
	// "to" normal bir dugum-anahtari OLABILIR (ayni uzayda) ya da "ext:p<id>"
	// olabilir - dosyanin/giris-cikis modulunun DISARIDAKI (baska bir uzaydaki)
	// bir gercek projeye referans verdigini temsil eder. Disaridaki proje bu
	// uzayda hic render edilmedigi icin cizgi yerine kucuk bir "rozet" olarak
	// gosterilir (bkz. PortNode/FileNode externalRefs).
	to: string
}

interface CanvasPrototypeState {
	files: CanvasFile[]
	comments: CanvasComment[]
	// nodeKey -> onu barindiran "uzay" (ROOT_SPACE ya da fileKeyOf(parentFileId))
	membership: Record<string, string>
	links: CanvasLink[]
	// uzay -> (nodeKey -> konum). Her uzayin kendi bagimsiz yerlesimi var.
	positions: Record<string, Record<string, { x: number; y: number }>>
}

function ProjectNode({
	project,
	position,
	token,
	selected,
	onStartMove,
	onStartConnect,
	onViewChunks,
	onAddMember,
	onFileAccess,
	onDelete,
	onDisconnect,
	onTakeOut,
	hasConnections,
	onDisconnectAll,
}: {
	project: Project
	position: { x: number; y: number }
	token: string
	selected: boolean
	onStartMove: (e: React.MouseEvent, key: string) => void
	onStartConnect: (e: React.MouseEvent, key: string) => void
	onViewChunks: () => void
	onAddMember: () => void
	onFileAccess: () => void
	onDelete: () => void
	onDisconnect: (referenceProjectId: number) => void
	// Bu proje su an bir Dosya'nin icindeyse gecilir - tiklayinca bir ust
	// uzaya (Ana Canvas ya da ust dosya) tasir. Root'ta iken hic gecilmez,
	// buton gorunmez.
	onTakeOut?: () => void
	hasConnections: boolean
	onDisconnectAll: () => void
}) {
	return (
		<div
			className={`absolute rounded-xl border bg-white shadow-sm select-none cursor-grab active:cursor-grabbing dark:bg-slate-800 ${
				selected
					? "border-indigo-400 ring-2 ring-indigo-400 dark:border-indigo-500 dark:ring-indigo-500"
					: "border-slate-200 dark:border-slate-700"
			}`}
			data-canvas-node-key={projectKey(project.id)}
			onMouseDown={(e) => onStartMove(e, projectKey(project.id))}
			style={{ left: position.x, top: position.y, width: NODE_WIDTH }}>
			<div className="flex items-center gap-2 rounded-t-xl bg-slate-50 px-3 py-2 border-b border-slate-100 dark:bg-slate-900/40 dark:border-slate-700">
				<FolderIcon className="size-4 text-indigo-500 shrink-0" />
				<p className="text-sm font-medium text-slate-800 truncate dark:text-slate-100">{project.name}</p>
			</div>
			{project.reference_projects.length > 0 && (
				<div className="flex flex-col gap-0.5 px-3 pt-1.5">
					{project.reference_projects.map((ref) => (
						<div className="flex items-center gap-1" key={ref.id}>
							<p className="text-[11px] text-indigo-500 truncate flex-1 min-w-0">Referans: {ref.name}</p>
							<button
								className="shrink-0 text-slate-400 hover:text-red-600"
								onClick={() => onDisconnect(ref.id)}
								title="Bağlantıyı kaldır"
								type="button">
								<XIcon className="size-3" />
							</button>
						</div>
					))}
				</div>
			)}
			<div className="flex flex-wrap gap-1 p-2">
				<button
					className="flex size-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 border border-slate-200 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-600"
					onClick={onAddMember}
					title="Üye Ekle"
					type="button">
					<UserPlusIcon className="size-3.5" />
				</button>
				<button
					className="flex size-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 border border-slate-200 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-600"
					onClick={onFileAccess}
					title="Erişimler"
					type="button">
					<KeyRoundIcon className="size-3.5" />
				</button>
				<button
					className="flex size-7 items-center justify-center rounded-lg text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950"
					onClick={() => openProjectInVSCode(project.id, token)}
					title="VS Code'da Aç"
					type="button">
					<ExternalLinkIcon className="size-3.5" />
				</button>
				<button
					className="flex size-7 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
					onClick={onDelete}
					title="Sil"
					type="button">
					<Trash2Icon className="size-3.5" />
				</button>
				{onTakeOut && (
					<button
						className="flex size-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 border border-slate-200 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-600"
						onClick={onTakeOut}
						title="Dosyadan dışarı çıkar"
						type="button">
						<FolderOutputIcon className="size-3.5" />
					</button>
				)}
				<div className="basis-full">
					<AnalyzeControl onViewChunks={onViewChunks} project={project} token={token} />
				</div>
			</div>

			{/* Baglanti tutamaci - buradan baska bir karta surukleyerek "referans proje" iliskisi kurulur. */}
			<div
				className="absolute -right-2.5 top-6 flex size-5 cursor-crosshair items-center justify-center rounded-full border-2 border-white bg-indigo-500 hover:scale-125 transition-transform"
				onMouseDown={(e) => {
					e.stopPropagation()
					onStartConnect(e, projectKey(project.id))
				}}
				title="Başka bir projeye referans vermek için buradan sürükleyin"
			/>
			{hasConnections && (
				<button
					className="absolute -right-3.5 top-1.5 flex size-3.5 items-center justify-center rounded-full border border-white bg-red-500 text-white hover:scale-125 transition-transform dark:border-slate-800"
					onClick={(e) => {
						e.stopPropagation()
						onDisconnectAll()
					}}
					onMouseDown={(e) => e.stopPropagation()}
					title="Bu düğümün tüm bağlantılarını kaldır"
					type="button">
					<XIcon className="size-2.5" />
				</button>
			)}
		</div>
	)
}

// Dosya/yorum kutusu icin ortak renk secici - Tailwind dinamik sinif
// uretemedigi icin (bkz. COLOR_PRESETS basligi) her ornek dogrudan hex
// degerleriyle boyaniyor.
function ColorSwatchPicker({ current, onPick, onClose }: { current: ColorName; onPick: (c: ColorName) => void; onClose: () => void }) {
	return (
		<div
			className="absolute z-40 flex gap-1 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-800"
			onMouseDown={(e) => e.stopPropagation()}
			style={{ top: "-2.25rem", left: 0 }}>
			{(Object.keys(COLOR_PRESETS) as ColorName[]).map((c) => (
				<button
					className={`size-5 rounded-full transition-transform hover:scale-110 ${c === current ? "ring-2 ring-offset-1 ring-slate-400 dark:ring-offset-slate-800" : ""}`}
					key={c}
					onClick={() => {
						onPick(c)
						onClose()
					}}
					style={{ backgroundColor: COLOR_PRESETS[c].border }}
					type="button"
				/>
			))}
		</div>
	)
}

function FileNode({
	file,
	position,
	selected,
	isRenaming,
	onStartMove,
	onStartConnect,
	onEnter,
	onDelete,
	onStartRename,
	onCommitRename,
	onSetColor,
	onTakeOut,
	hasConnections,
	onDisconnectAll,
}: {
	file: CanvasFile
	position: { x: number; y: number }
	selected: boolean
	isRenaming: boolean
	onStartMove: (e: React.MouseEvent, key: string) => void
	onStartConnect: (e: React.MouseEvent, key: string) => void
	onEnter: () => void
	onDelete: () => void
	onStartRename: () => void
	onCommitRename: (name: string) => void
	onSetColor: (color: ColorName) => void
	onTakeOut?: () => void
	hasConnections: boolean
	onDisconnectAll: () => void
}) {
	const key = fileKeyOf(file.id)
	const [draft, setDraft] = useState(file.name)
	const [pickingColor, setPickingColor] = useState(false)
	const { theme } = useTheme()
	const c = themedColor(file.color, theme === "dark")
	return (
		<div
			className={`toast-enter absolute rounded-xl border bg-white shadow-sm select-none cursor-grab active:cursor-grabbing dark:bg-slate-800 ${
				selected
					? "border-indigo-400 ring-2 ring-indigo-400 dark:border-indigo-500 dark:ring-indigo-500"
					: "border-slate-200 dark:border-slate-700"
			}`}
			data-canvas-node-key={key}
			onDoubleClick={onEnter}
			onMouseDown={(e) => onStartMove(e, key)}
			style={{ left: position.x, top: position.y, width: NODE_WIDTH }}>
			<div
				className="flex items-center gap-2 rounded-t-xl px-3 py-2 border-b"
				style={{ backgroundColor: c.bg, borderColor: c.border }}>
				<FolderClosedIcon className="size-4 shrink-0" style={{ color: c.text }} />
				{isRenaming ? (
					<input
						autoFocus
						className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1 py-0.5 text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
						onBlur={() => onCommitRename(draft)}
						onChange={(e) => setDraft(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") onCommitRename(draft)
							if (e.key === "Escape") {
								setDraft(file.name)
								onCommitRename(file.name)
							}
						}}
						onMouseDown={(e) => e.stopPropagation()}
						value={draft}
					/>
				) : (
					<p
						className="text-sm font-medium text-slate-800 truncate dark:text-slate-100"
						onDoubleClick={(e) => {
							e.stopPropagation()
							setDraft(file.name)
							onStartRename()
						}}
						title="Adı değiştirmek için çift tıkla">
						{file.name}
					</p>
				)}
			</div>
			<div className="flex flex-wrap gap-1 p-2">
				<button
					className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 border dark:hover:bg-slate-700/40"
					onClick={onEnter}
					style={{ color: c.text, borderColor: c.border }}
					title="Dosyayı aç"
					type="button">
					<FolderClosedIcon className="size-3.5" />
					Aç
				</button>
				{!isRenaming && (
					<button
						className="flex size-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 border border-slate-200 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-600"
						onClick={() => {
							setDraft(file.name)
							onStartRename()
						}}
						title="Başlığı düzenle"
						type="button">
						<PencilIcon className="size-3.5" />
					</button>
				)}
				<div className="relative">
					<button
						className="flex size-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 border border-slate-200 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-600"
						onClick={() => setPickingColor((v) => !v)}
						title="Rengi değiştir"
						type="button">
						<PaletteIcon className="size-3.5" />
					</button>
					{pickingColor && (
						<ColorSwatchPicker current={file.color} onClose={() => setPickingColor(false)} onPick={onSetColor} />
					)}
				</div>
				<button
					className="flex size-7 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
					onClick={onDelete}
					title="Sil"
					type="button">
					<Trash2Icon className="size-3.5" />
				</button>
				{onTakeOut && (
					<button
						className="flex size-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 border border-slate-200 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-600"
						onClick={onTakeOut}
						title="Dosyadan dışarı çıkar"
						type="button">
						<FolderOutputIcon className="size-3.5" />
					</button>
				)}
			</div>

			<div
				className="absolute -right-2.5 top-6 flex size-5 cursor-crosshair items-center justify-center rounded-full border-2 border-white hover:scale-125 transition-transform"
				onMouseDown={(e) => {
					e.stopPropagation()
					onStartConnect(e, key)
				}}
				style={{ backgroundColor: c.border }}
				title="Başka bir şeye bağlamak için buradan sürükleyin"
			/>
			{hasConnections && (
				<button
					className="absolute -right-3.5 top-1.5 flex size-3.5 items-center justify-center rounded-full border border-white bg-red-500 text-white hover:scale-125 transition-transform dark:border-slate-800"
					onClick={(e) => {
						e.stopPropagation()
						onDisconnectAll()
					}}
					onMouseDown={(e) => e.stopPropagation()}
					title="Bu düğümün tüm bağlantılarını kaldır"
					type="button">
					<XIcon className="size-2.5" />
				</button>
			)}
		</div>
	)
}

function CommentBox({
	comment,
	position,
	selected,
	isRenaming,
	onStartMove,
	onStartResize,
	onDelete,
	onStartRename,
	onCommitRename,
	onSetColor,
}: {
	comment: CanvasComment
	position: { x: number; y: number }
	selected: boolean
	isRenaming: boolean
	onStartMove: (e: React.MouseEvent, key: string) => void
	onStartResize: (e: React.MouseEvent, key: string) => void
	onDelete: () => void
	onStartRename: () => void
	onCommitRename: (name: string) => void
	onSetColor: (color: ColorName) => void
}) {
	const key = commentKeyOf(comment.id)
	const [draft, setDraft] = useState(comment.text)
	const [pickingColor, setPickingColor] = useState(false)
	const { theme } = useTheme()
	const c = themedColor(comment.color, theme === "dark")
	return (
		<div
			className={`toast-enter absolute rounded-xl border-2 select-none ${selected ? "ring-2 ring-indigo-400 dark:ring-indigo-500" : ""}`}
			data-canvas-node-key={key}
			style={{
				left: position.x,
				top: position.y,
				width: comment.width,
				height: comment.height,
				borderColor: c.border,
				backgroundColor: c.bg,
			}}>
			<div
				className="flex cursor-grab items-center gap-1.5 rounded-t-lg px-2.5 py-1.5 active:cursor-grabbing"
				onMouseDown={(e) => onStartMove(e, key)}
				style={{ backgroundColor: c.border }}>
				<StickyNoteIcon className="size-3.5 shrink-0" style={{ color: c.text }} />
				{isRenaming ? (
					<input
						autoFocus
						className="min-w-0 flex-1 rounded border border-white/60 bg-white/90 px-1 py-0.5 text-xs text-slate-900 focus:outline-none"
						onBlur={() => onCommitRename(draft)}
						onChange={(e) => setDraft(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") onCommitRename(draft)
							if (e.key === "Escape") {
								setDraft(comment.text)
								onCommitRename(comment.text)
							}
						}}
						onMouseDown={(e) => e.stopPropagation()}
						value={draft}
					/>
				) : (
					<p
						className="min-w-0 flex-1 truncate text-xs font-medium"
						onDoubleClick={(e) => {
							e.stopPropagation()
							setDraft(comment.text)
							onStartRename()
						}}
						style={{ color: c.text }}
						title="Yazıyı değiştirmek için çift tıkla">
						{comment.text}
					</p>
				)}
				{!isRenaming && (
					<button
						className="flex size-5 shrink-0 items-center justify-center rounded hover:bg-white/40"
						onClick={() => {
							setDraft(comment.text)
							onStartRename()
						}}
						onMouseDown={(e) => e.stopPropagation()}
						title="Başlığı düzenle"
						type="button">
						<PencilIcon className="size-3" style={{ color: c.text }} />
					</button>
				)}
				<div className="relative shrink-0">
					<button
						className="flex size-5 items-center justify-center rounded hover:bg-white/40"
						onClick={() => setPickingColor((v) => !v)}
						onMouseDown={(e) => e.stopPropagation()}
						title="Rengi değiştir"
						type="button">
						<PaletteIcon className="size-3" style={{ color: c.text }} />
					</button>
					{pickingColor && (
						<ColorSwatchPicker current={comment.color} onClose={() => setPickingColor(false)} onPick={onSetColor} />
					)}
				</div>
				<button
					className="flex size-5 shrink-0 items-center justify-center rounded hover:bg-white/40"
					onClick={onDelete}
					onMouseDown={(e) => e.stopPropagation()}
					title="Sil"
					type="button">
					<XIcon className="size-3" style={{ color: c.text }} />
				</button>
			</div>

			{/* Yeniden boyutlandirma tutamaci - saga/asagiya suruklenerek genislik/yukseklik ayarlanir. */}
			<div
				className="absolute bottom-0 right-0 size-4 cursor-nwse-resize"
				onMouseDown={(e) => {
					e.stopPropagation()
					onStartResize(e, key)
				}}
				title="Boyutlandırmak için sürükleyin">
				<div
					className="absolute bottom-1 right-1 size-2 rounded-sm border-b-2 border-r-2"
					style={{ borderColor: c.border }}
				/>
			</div>
		</div>
	)
}

function PortNode({
	kind,
	position,
	selected,
	externalRefs,
	pickableProjects,
	onStartMove,
	onStartConnect,
	onAddExternalRef,
	onRemoveExternalRef,
	hasConnections,
	onDisconnectAll,
}: {
	kind: "entry" | "exit"
	position: { x: number; y: number }
	selected: boolean
	// Bu uzayda GORUNMEYEN (baska bir uzaydaki) gercek projelere verilen
	// referanslar - kullanicinin istegi uzerine: "dosyanin icine disaridan
	// referans proje atabilelim". Cizgi yerine kucuk rozetler olarak gosterilir.
	externalRefs: Project[]
	pickableProjects: Project[]
	onStartMove: (e: React.MouseEvent, key: string) => void
	onStartConnect: (e: React.MouseEvent, key: string) => void
	onAddExternalRef: (projectId: number) => void
	onRemoveExternalRef: (projectId: number) => void
	hasConnections: boolean
	onDisconnectAll: () => void
}) {
	const key = kind === "entry" ? ENTRY_KEY : EXIT_KEY
	const Icon = kind === "entry" ? LogInIcon : LogOutIcon
	const [picking, setPicking] = useState(false)
	return (
		<div
			className={`absolute rounded-xl border-2 border-dashed bg-slate-50 select-none cursor-grab active:cursor-grabbing dark:bg-slate-900/60 ${
				selected
					? "border-indigo-400 ring-2 ring-indigo-400 dark:border-indigo-500 dark:ring-indigo-500"
					: "border-slate-300 dark:border-slate-600"
			}`}
			data-canvas-node-key={key}
			onMouseDown={(e) => onStartMove(e, key)}
			style={{ left: position.x, top: position.y, width: NODE_WIDTH }}>
			<div className="flex items-center gap-2 px-3 py-2">
				<Icon className="size-4 text-slate-500 shrink-0 dark:text-slate-400" />
				<p className="text-sm font-medium text-slate-700 dark:text-slate-200">
					{kind === "entry" ? "Giriş" : "Çıkış"}
				</p>
			</div>
			<p className="px-3 pb-1 text-[11px] text-slate-400 dark:text-slate-500">
				{kind === "entry"
					? "Dışarıdan gelen bağlantılar buraya bağlanır."
					: "Dışarıya çıkan bağlantı buradan gider."}
			</p>

			{externalRefs.length > 0 && (
				<div className="flex flex-col gap-1 px-3 pb-1.5">
					{externalRefs.map((p) => (
						<div
							className="toast-enter flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
							key={p.id}>
							<Link2Icon className="size-3 shrink-0" />
							<span className="min-w-0 flex-1 truncate">{p.name}</span>
							<button
								className="shrink-0 hover:text-red-600"
								onClick={() => onRemoveExternalRef(p.id)}
								onMouseDown={(e) => e.stopPropagation()}
								title="Kaldır"
								type="button">
								<XIcon className="size-3" />
							</button>
						</div>
					))}
				</div>
			)}

			<div className="px-3 pb-2">
				<div className="relative inline-block">
					<button
						className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 border border-slate-200 dark:text-slate-400 dark:hover:bg-slate-800 dark:border-slate-600"
						onClick={() => setPicking((v) => !v)}
						onMouseDown={(e) => e.stopPropagation()}
						title="Dışarıdan referans proje ekle"
						type="button">
						<PlusIcon className="size-3" />
						Referans Proje
					</button>
					{picking && (
						<div
							className="absolute z-40 mt-1 max-h-40 w-44 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800"
							onMouseDown={(e) => e.stopPropagation()}>
							{pickableProjects.length === 0 ? (
								<p className="px-3 py-1.5 text-[11px] text-slate-400 dark:text-slate-500">Eklenecek proje yok.</p>
							) : (
								pickableProjects.map((p) => (
									<button
										className="block w-full truncate px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
										key={p.id}
										onClick={() => {
											onAddExternalRef(p.id)
											setPicking(false)
										}}
										type="button">
										{p.name}
									</button>
								))
							)}
						</div>
					)}
				</div>
			</div>

			<div
				className="absolute -right-2.5 top-6 flex size-5 cursor-crosshair items-center justify-center rounded-full border-2 border-white bg-slate-400 hover:scale-125 transition-transform dark:bg-slate-500"
				onMouseDown={(e) => {
					e.stopPropagation()
					onStartConnect(e, key)
				}}
				title="Bağlamak için buradan sürükleyin"
			/>
			{hasConnections && (
				<button
					className="absolute -right-3.5 top-1.5 flex size-3.5 items-center justify-center rounded-full border border-white bg-red-500 text-white hover:scale-125 transition-transform dark:border-slate-800"
					onClick={(e) => {
						e.stopPropagation()
						onDisconnectAll()
					}}
					onMouseDown={(e) => e.stopPropagation()}
					title="Bu düğümün tüm bağlantılarını kaldır"
					type="button">
					<XIcon className="size-2.5" />
				</button>
			)}
		</div>
	)
}

const CANVAS_GRID_SIZE = 24

function ProjectCanvas({
	projects,
	existingProjects,
	token,
	onAddMember,
	onFileAccess,
	onViewChunks,
	onDelete,
	onRefresh,
}: {
	projects: Project[]
	existingProjects: Project[]
	token: string
	onAddMember: (p: Project) => void
	onFileAccess: (p: Project) => void
	onViewChunks: (p: Project) => void
	onDelete: (p: Project) => void
	onRefresh: () => void
}) {
	const containerRef = useRef<HTMLDivElement>(null)

	// "Dosya sistemi" prototipi (kullanicinin istegiyle) - şimdilik tamamen
	// yerel/tarayici state'i, backend'e hic kaydedilmiyor. files/membership/
	// links/positions hepsi tek bir localStorage blob'unda birlikte tutuluyor
	// ki dosya olusturma gibi birden fazla alani ayni anda degistiren islemler
	// atomik kalsin (ayri ayri useState'ler arasinda yarim-guncelleme riski olmasin).
	const [canvasState, setCanvasState] = useState<CanvasPrototypeState>(() => {
		try {
			const raw = localStorage.getItem(CANVAS_STATE_KEY)
			if (raw) {
				const parsed = JSON.parse(raw)
				// Eski (yorum/renk ozellikleri oncesi) kaydedilmis prototip state'i
				// icin geriye-donuk uyumluluk - eksik alanlari tamamla, dosyalara
				// varsayilan renk ata.
				return {
					files: (parsed.files ?? []).map((f: CanvasFile) => ({ ...f, color: f.color ?? DEFAULT_FILE_COLOR })),
					comments: parsed.comments ?? [],
					membership: parsed.membership ?? {},
					links: parsed.links ?? [],
					positions: parsed.positions ?? {},
				}
			}
		} catch {
			// devam - asagida bos/migrasyonlu bir baslangic durumuna dusulecek
		}
		// Eski (dosya sistemi oncesi) duz proje-konum haritasini bir kereye
		// mahsus root uzaya tasi - kullanicinin mevcut yerlesimi kaybolmasin.
		let rootPositions: Record<string, { x: number; y: number }> = {}
		try {
			const raw = localStorage.getItem(CANVAS_POSITIONS_KEY)
			if (raw) {
				const old = JSON.parse(raw) as Record<string, { x: number; y: number }>
				rootPositions = Object.fromEntries(Object.entries(old).map(([id, pos]) => [projectKey(Number(id)), pos]))
			}
		} catch {
			// eski veri okunamadi - bos baslar
		}
		return { files: [], comments: [], membership: {}, links: [], positions: { [ROOT_SPACE]: rootPositions } }
	})
	useEffect(() => {
		try {
			localStorage.setItem(CANVAS_STATE_KEY, JSON.stringify(canvasState))
		} catch {
			// localStorage dolu/kapali olabilir - sessizce vazgec
		}
	}, [canvasState])
	const { files, comments, membership, links, positions } = canvasState

	// Navigasyon: [] = ana canvas (root). Her eleman bir dosya id'si - o dosyanin
	// icine "girilmis" demek. Sonsuz ic-ice gecis buradan cikiyor: her dosya
	// kendi bagimsiz "uzayina" (positions[fileKeyOf(id)]) sahip.
	const [spaceStack, setSpaceStack] = useState<string[]>([])
	const currentSpace = spaceStack.length === 0 ? ROOT_SPACE : fileKeyOf(spaceStack[spaceStack.length - 1])
	const currentSpaceRef = useRef(currentSpace)
	useEffect(() => {
		currentSpaceRef.current = currentSpace
	}, [currentSpace])
	const spacePositions = positions[currentSpace] ?? {}

	const dragState = useRef<
		| { mode: "move" | "connect"; key: string; offsetX: number; offsetY: number }
		| { mode: "pan"; startClientX: number; startClientY: number; startOffsetX: number; startOffsetY: number }
		| { mode: "marquee"; startX: number; startY: number }
		| { mode: "resize"; key: string; startWidth: number; startHeight: number; startClientX: number; startClientY: number }
		| null
	>(null)
	const [connectPreview, setConnectPreview] = useState<{ fromKey: string; x: number; y: number } | null>(null)
	const [isPanning, setIsPanning] = useState(false)
	const [contextMenu, setContextMenu] = useState<{ x: number; y: number; clientX: number; clientY: number } | null>(
		null,
	)
	const [newProjectAt, setNewProjectAt] = useState<{ x: number; y: number } | null>(null)
	const [error, setError] = useState<string | undefined>(undefined)
	// Sol-tik-tut-surukle ile secim dikdortgeni ("marquee") - birden fazla
	// proje/dosya secip bir Dosya'ya gruplamak icin (kullanicinin istegi).
	const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
	const marqueeRef = useRef(marquee)
	useEffect(() => {
		marqueeRef.current = marquee
	}, [marquee])
	const [selection, setSelection] = useState<Set<string>>(new Set())
	// Marquee-secim bitince (kullanicinin istegi uzerine) dogrudan bir "Dosya
	// Olustur" kutusu yerine, masaustunde sag-tik menusune benzer bir sekme
	// aciliyor - o sekmede "Dosya Oluştur" ve "Yorum Ekle" secenekleri var.
	const [selectionMenu, setSelectionMenu] = useState<{ x: number; y: number } | null>(null)
	const [deletingFile, setDeletingFile] = useState<CanvasFile | null>(null)
	// Az once olusturulan dosya/yorumun adi dogrudan kartin/kutunun UZERINDE
	// duzenlenebilsin diye (kullanicinin istegi) - ayri bir isim kutusu yok.
	const [renamingKey, setRenamingKey] = useState<string | null>(null)

	// Native overflow-scroll kartlarin gercek boyutu kadar (kucuk) alanla sinirliydi
	// - "sonsuz canvas" hissi icin bunun yerine icerigi transform: translate ile
	// kaydiriyoruz, container'in kendisi hep ayni boyutta kaliyor.
	const [viewOffset, setViewOffset] = useState({ x: 0, y: 0 })
	const viewOffsetRef = useRef(viewOffset)
	useEffect(() => {
		viewOffsetRef.current = viewOffset
	}, [viewOffset])
	const [zoom, setZoom] = useState(1)
	const zoomRef = useRef(zoom)
	useEffect(() => {
		zoomRef.current = zoom
	}, [zoom])

	// Farkli bir uzaya gecince (dosyaya girmek/cikmak) o uzayin kendi
	// yerlesimini gormek icin gorunumu ve secimi sifirla - onceki uzayin
	// pan/zoom'u burada anlamsiz.
	useEffect(() => {
		setViewOffset({ x: 0, y: 0 })
		setZoom(1)
		setSelection(new Set())
		setSelectionMenu(null)
		setRenamingKey(null)
	}, [currentSpace])

	const visibleProjects = projects.filter((p) => (membership[projectKey(p.id)] ?? ROOT_SPACE) === currentSpace)
	const visibleFiles = files.filter((f) => (membership[fileKeyOf(f.id)] ?? ROOT_SPACE) === currentSpace)
	const visibleComments = comments.filter((c) => (membership[commentKeyOf(c.id)] ?? ROOT_SPACE) === currentSpace)
	// Bir dugumun (yerel/prototip) baglantisi var mi - "tum baglantilari kaldir"
	// rozetini gostermek icin.
	const hasLocalConnections = (key: string) => links.some((l) => l.space === currentSpace && (l.from === key || l.to === key))

	// Ilk yerlesim: mevcut uzayda henuz konumu olmayan proje/dosyalar icin bos
	// bir grid hucresi bul. Sadece "sirada bir sonraki hucre" degil, GERCEKTEN
	// bos olani ariyoruz - kullanici kartlari elle tasidiktan sonra bile yeni
	// eklenen bir kart eski bir kartin tam ustune dusmesin diye.
	useEffect(() => {
		setCanvasState((prev) => {
			const spacePos = { ...(prev.positions[currentSpace] ?? {}) }
			let changed = false
			const isFree = (x: number, y: number) =>
				!Object.values(spacePos).some((pos) => Math.abs(pos.x - x) < NODE_WIDTH && Math.abs(pos.y - y) < 140)
			// Giris/cikis dugumleri visibleProjects/visibleFiles'ta yer almadigindan
			// buradan sabit varsayilan konumlarla ayrica tohumlaniyor - aksi halde
			// state'te hic konumlari olmaz (JSX'teki "?? {x,y}" yalnizca GORSEL bir
			// yedek, state'e yazilmaz) ve onlara cizilen baglanti cizgileri
			// "konum bulunamadi" diye hic render edilmez.
			if (currentSpace !== ROOT_SPACE) {
				if (!spacePos[ENTRY_KEY]) {
					spacePos[ENTRY_KEY] = { x: 20, y: 200 }
					changed = true
				}
				if (!spacePos[EXIT_KEY]) {
					spacePos[EXIT_KEY] = { x: 20, y: 360 }
					changed = true
				}
			}
			const missingKeys = [
				...visibleProjects.map((p) => projectKey(p.id)),
				...visibleFiles.map((f) => fileKeyOf(f.id)),
			].filter((key) => !spacePos[key])
			if (missingKeys.length > 0) changed = true
			if (!changed) return prev
			for (const key of missingKeys) {
				let placed = false
				for (let row = 0; row < 100 && !placed; row++) {
					for (let col = 0; col < 4; col++) {
						const x = 40 + col * (NODE_WIDTH + 40)
						const y = 40 + row * 180
						if (isFree(x, y)) {
							spacePos[key] = { x, y }
							placed = true
							break
						}
					}
				}
			}
			return { ...prev, positions: { ...prev.positions, [currentSpace]: spacePos } }
		})
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [projects, files, membership, currentSpace])

	const getContainerPoint = (e: { clientX: number; clientY: number }) => {
		const rect = containerRef.current?.getBoundingClientRect()
		const offset = viewOffsetRef.current
		const z = zoomRef.current
		return {
			x: (e.clientX - (rect?.left ?? 0) - offset.x) / z,
			y: (e.clientY - (rect?.top ?? 0) - offset.y) / z,
		}
	}

	const handleStartMove = (e: React.MouseEvent, key: string) => {
		e.preventDefault()
		e.stopPropagation()
		const pos = spacePositions[key] ?? { x: 0, y: 0 }
		const point = getContainerPoint(e)
		dragState.current = { mode: "move", key, offsetX: point.x - pos.x, offsetY: point.y - pos.y }
	}

	const handleStartConnect = (e: React.MouseEvent, key: string) => {
		e.preventDefault()
		e.stopPropagation()
		dragState.current = { mode: "connect", key, offsetX: 0, offsetY: 0 }
		const point = getContainerPoint(e)
		setConnectPreview({ fromKey: key, x: point.x, y: point.y })
	}

	const handleStartResize = (e: React.MouseEvent, key: string) => {
		e.preventDefault()
		e.stopPropagation()
		const comment = comments.find((c) => commentKeyOf(c.id) === key)
		if (!comment) return
		dragState.current = {
			mode: "resize",
			key,
			startWidth: comment.width,
			startHeight: comment.height,
			startClientX: e.clientX,
			startClientY: e.clientY,
		}
	}

	// Bos alana basip suruklenince (kart/baglanti noktasi degil - onlar kendi
	// mousedown'larinda stopPropagation ile buraya ulasmiyor): orta tikla
	// canvas'in kendisini kaydiriyoruz (Figma/Miro tarzi "tut ve gezin"), sol
	// tikla ise bir secim dikdortgeni ("marquee") baslatiyoruz - birden fazla
	// proje/dosyayi secip bir Dosya'ya gruplamak icin. Sag tik zaten sag-tik
	// menusu icin kullaniliyor.
	const handleContainerMouseDown = (e: React.MouseEvent) => {
		if (e.button === 1) {
			// Tarayicinin orta-tik varsayilan davranisini (autoscroll ikonu)
			// engellemek icin preventDefault sart.
			e.preventDefault()
			setContextMenu(null)
			dragState.current = {
				mode: "pan",
				startClientX: e.clientX,
				startClientY: e.clientY,
				startOffsetX: viewOffsetRef.current.x,
				startOffsetY: viewOffsetRef.current.y,
			}
			return
		}
		if (e.button === 0) {
			setContextMenu(null)
			const point = getContainerPoint(e)
			dragState.current = { mode: "marquee", startX: point.x, startY: point.y }
			setMarquee({ x1: point.x, y1: point.y, x2: point.x, y2: point.y })
		}
	}

	const handleContainerContextMenu = (e: React.MouseEvent) => {
		e.preventDefault()
		const point = getContainerPoint(e)
		setContextMenu({ x: point.x, y: point.y, clientX: e.clientX, clientY: e.clientY })
	}

	const handleResetView = () => {
		setViewOffset({ x: 0, y: 0 })
		setZoom(1)
	}

	const handleDisconnect = (projectId: number, referenceProjectId: number) => {
		setError(undefined)
		api
			.removeProjectReference(projectId, referenceProjectId, token)
			.then(onRefresh)
			.catch((err) => setError(err instanceof Error ? err.message : "Bağlantı kaldırılamadı."))
	}

	// Secili ogeleri (proje ve/veya dosya) yeni bir Dosya'nin icine tasir -
	// dosyanin kendisi mevcut uzaya, icindekiler ise dosyanin YENI (bos) kendi
	// uzayina yerlesir. Isim sonradan kartin UZERINDE duzenlenir (bkz.
	// renamingKey) - burada sabit bir varsayilanla olusturuluyor.
	const handleCreateFile = () => {
		const keys = [...selection]
		if (keys.length === 0) return
		const fileId = crypto.randomUUID()
		const newFileKey = fileKeyOf(fileId)
		const xs = keys.map((k) => spacePositions[k]?.x ?? 0)
		const ys = keys.map((k) => spacePositions[k]?.y ?? 0)
		const centroid = {
			x: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length / CANVAS_GRID_SIZE) * CANVAS_GRID_SIZE,
			y: Math.round(ys.reduce((a, b) => a + b, 0) / ys.length / CANVAS_GRID_SIZE) * CANVAS_GRID_SIZE,
		}
		setCanvasState((prev) => {
			const nextMembership = { ...prev.membership, [newFileKey]: currentSpace }
			for (const key of keys) nextMembership[key] = newFileKey
			return {
				...prev,
				files: [...prev.files, { id: fileId, name: "Yeni Dosya", color: DEFAULT_FILE_COLOR }],
				membership: nextMembership,
				positions: {
					...prev.positions,
					[currentSpace]: { ...(prev.positions[currentSpace] ?? {}), [newFileKey]: centroid },
					[newFileKey]: Object.fromEntries(
						keys.map((k, i) => [
							k,
							{ x: 40 + (i % 3) * (NODE_WIDTH + 40), y: 40 + Math.floor(i / 3) * 180 },
						]),
					),
				},
			}
		})
		setSelection(new Set())
		setSelectionMenu(null)
		setRenamingKey(newFileKey)
	}

	// Secili ogelerin etrafini saran, boyutlandirilabilir/renklendirilebilir bir
	// yorum kutusu olusturur (Unreal Engine Blueprint'teki "Create Comment from
	// Selection" gibi) - salt gorsel/organizasyonel, hicbir bagi/uyeligi degistirmez.
	const handleCreateComment = () => {
		const keys = [...selection]
		if (keys.length === 0) return
		const commentId = crypto.randomUUID()
		const newKey = commentKeyOf(commentId)
		const pad = 32
		const xs = keys.map((k) => spacePositions[k]?.x ?? 0)
		const ys = keys.map((k) => spacePositions[k]?.y ?? 0)
		const left = Math.min(...xs) - pad
		const top = Math.min(...ys) - pad - COMMENT_TITLE_HEIGHT
		const right = Math.max(...xs) + NODE_WIDTH + pad
		const bottom = Math.max(...ys) + NODE_APPROX_HEIGHT + pad
		setCanvasState((prev) => ({
			...prev,
			comments: [
				...prev.comments,
				{
					id: commentId,
					text: "Yorum",
					color: DEFAULT_COMMENT_COLOR,
					width: Math.max(DEFAULT_COMMENT_WIDTH, right - left),
					height: Math.max(DEFAULT_COMMENT_HEIGHT, bottom - top),
				},
			],
			membership: { ...prev.membership, [newKey]: currentSpace },
			positions: {
				...prev.positions,
				[currentSpace]: { ...(prev.positions[currentSpace] ?? {}), [newKey]: { x: left, y: top } },
			},
		}))
		setSelection(new Set())
		setSelectionMenu(null)
		setRenamingKey(newKey)
	}

	const handleDeleteComment = (commentId: string) => {
		const key = commentKeyOf(commentId)
		setCanvasState((prev) => {
			const nextPositions = { ...prev.positions }
			if (nextPositions[currentSpace]) {
				const spacePos = { ...nextPositions[currentSpace] }
				delete spacePos[key]
				nextPositions[currentSpace] = spacePos
			}
			const { [key]: _removed, ...nextMembership } = prev.membership
			return {
				...prev,
				comments: prev.comments.filter((c) => c.id !== commentId),
				membership: nextMembership,
				positions: nextPositions,
			}
		})
	}

	// Dosya/yorum ortak: ad degistirme (kartin/kutunun uzerinde duzenlenir) ve
	// renk degistirme.
	const handleCommitRename = (key: string, name: string) => {
		const trimmed = name.trim()
		setCanvasState((prev) => {
			if (key.startsWith("f")) {
				const id = key.slice(1)
				return { ...prev, files: prev.files.map((f) => (f.id === id ? { ...f, name: trimmed || f.name } : f)) }
			}
			if (key.startsWith("c")) {
				const id = key.slice(1)
				return { ...prev, comments: prev.comments.map((c) => (c.id === id ? { ...c, text: trimmed || c.text } : c)) }
			}
			return prev
		})
		setRenamingKey(null)
	}

	const handleSetColor = (key: string, color: ColorName) => {
		setCanvasState((prev) => {
			if (key.startsWith("f")) {
				const id = key.slice(1)
				return { ...prev, files: prev.files.map((f) => (f.id === id ? { ...f, color } : f)) }
			}
			if (key.startsWith("c")) {
				const id = key.slice(1)
				return { ...prev, comments: prev.comments.map((c) => (c.id === id ? { ...c, color } : c)) }
			}
			return prev
		})
	}

	// Giris/cikis modulune, bu uzayda hic gorunmeyen (baska bir uzaydaki)
	// gercek bir projeyi "disaridan referans" olarak ekler/kaldirir - kullanicinin
	// istegi: "dosyanin icine disaridan referans proje atabilelim".
	const handleAddExternalRef = (portKey: string, projectId: number) => {
		setCanvasState((prev) => {
			const to = externalKeyOf(projectId)
			const exists = prev.links.some((l) => l.space === currentSpace && l.from === portKey && l.to === to)
			if (exists) return prev
			return { ...prev, links: [...prev.links, { id: crypto.randomUUID(), space: currentSpace, from: portKey, to }] }
		})
	}

	const handleRemoveExternalRef = (portKey: string, projectId: number) => {
		const to = externalKeyOf(projectId)
		setCanvasState((prev) => ({
			...prev,
			links: prev.links.filter((l) => !(l.space === currentSpace && l.from === portKey && l.to === to)),
		}))
	}

	// Bir dugumu, icinde bulundugu Dosya'nin disina, bir UST uzaya tasir
	// (kullanicinin istegi: "dosya icerisindeki projeyi disari cikarma").
	// Root'tayken hic cagrilmaz (butonun kendisi o zaman gorunmuyor).
	const handleTakeOut = (key: string) => {
		if (currentSpace === ROOT_SPACE) return
		const parentSpace = spaceStack.length <= 1 ? ROOT_SPACE : fileKeyOf(spaceStack[spaceStack.length - 2])
		setCanvasState((prev) => {
			const filePos = prev.positions[parentSpace]?.[currentSpace] ?? { x: 40, y: 40 }
			return {
				...prev,
				membership: { ...prev.membership, [key]: parentSpace },
				positions: {
					...prev.positions,
					[parentSpace]: {
						...(prev.positions[parentSpace] ?? {}),
						[key]: { x: filePos.x + NODE_WIDTH + 40, y: filePos.y },
					},
				},
			}
		})
	}

	// Tek bir baglantiyi (kablonun ustune tiklayinca) kaldirir.
	const handleDeleteRealReference = (fromId: number, toId: number) => {
		setError(undefined)
		api
			.removeProjectReference(fromId, toId, token)
			.then(onRefresh)
			.catch((err) => setError(err instanceof Error ? err.message : "Bağlantı kaldırılamadı."))
	}

	const handleDeleteLocalLink = (linkId: string) => {
		setCanvasState((prev) => ({ ...prev, links: prev.links.filter((l) => l.id !== linkId) }))
	}

	// Bir dugumun (bagli oldugu daireye/tutamaca basinca cikan kirmizi X) TUM
	// baglantilarini birden kaldirir - "kablonun ustune tiklayinca sadece o
	// baglanti silinsin, X'e basinca hepsi silinsin" (kullanicinin istegi).
	// Gercek (backend) referanslar icin sadece bu dugumun kendi CIKAN
	// referanslari kapsaniyor (owned-side semantigi mevcut tekil kaldirmayla
	// ayni); yerel/prototip baglantilar icin hem giris hem cikis yonu.
	const handleDisconnectAllFrom = (key: string) => {
		if (key.startsWith("p")) {
			const id = Number(key.slice(1))
			const proj = projects.find((p) => p.id === id)
			if (proj && proj.reference_projects.length > 0) {
				setError(undefined)
				Promise.all(proj.reference_projects.map((ref) => api.removeProjectReference(id, ref.id, token)))
					.then(onRefresh)
					.catch((err) => setError(err instanceof Error ? err.message : "Bağlantılar kaldırılamadı."))
			}
		}
		setCanvasState((prev) => ({
			...prev,
			links: prev.links.filter((l) => !(l.space === currentSpace && (l.from === key || l.to === key))),
		}))
	}

	// Dosyayi (ve icindeki alt-dosyalari/yorumlarini) siler. Gercek projeler asla
	// silinmez - silinen dosyanin bulundugu uste tasinirlar (prototip verisi
	// kaybolur, gercek backend verisi hicbir zaman yok edilmez).
	const handleDeleteFile = (fileId: string) => {
		const deletedKey = fileKeyOf(fileId)
		setCanvasState((prev) => {
			const parentSpace = prev.membership[deletedKey] ?? ROOT_SPACE
			const toDeleteSpaces = new Set<string>([deletedKey])
			let changed = true
			while (changed) {
				changed = false
				for (const [key, parent] of Object.entries(prev.membership)) {
					if (key.startsWith("f") && toDeleteSpaces.has(parent) && !toDeleteSpaces.has(key)) {
						toDeleteSpaces.add(key)
						changed = true
					}
				}
			}
			// toDeleteSpaces: silinen dosya + tum alt-dosyalari (birer "uzay" olarak).
			// toDeleteNodes: bunlarin KENDI dugum-anahtarlari + icindeki yorumlar
			// (yorumlar prototip-yerel oldugundan projeler gibi yukari tasinmiyor,
			// dogrudan siliniyor).
			const toDeleteNodes = new Set(toDeleteSpaces)
			for (const c of prev.comments) {
				const commentKey = commentKeyOf(c.id)
				if (toDeleteSpaces.has(prev.membership[commentKey] ?? ROOT_SPACE)) toDeleteNodes.add(commentKey)
			}
			const nextMembership: Record<string, string> = {}
			for (const [key, parent] of Object.entries(prev.membership)) {
				if (toDeleteNodes.has(key)) continue
				nextMembership[key] = toDeleteSpaces.has(parent) ? parentSpace : parent
			}
			const nextPositions = { ...prev.positions }
			for (const key of toDeleteSpaces) delete nextPositions[key]
			if (nextPositions[parentSpace]) {
				const spacePos = { ...nextPositions[parentSpace] }
				delete spacePos[deletedKey]
				nextPositions[parentSpace] = spacePos
			}
			return {
				files: prev.files.filter((f) => !toDeleteSpaces.has(fileKeyOf(f.id))),
				comments: prev.comments.filter((c) => !toDeleteNodes.has(commentKeyOf(c.id))),
				membership: nextMembership,
				links: prev.links.filter(
					(l) => !toDeleteSpaces.has(l.space) && !toDeleteNodes.has(l.from) && !toDeleteNodes.has(l.to),
				),
				positions: nextPositions,
			}
		})
		setSpaceStack((prev) => {
			const idx = prev.findIndex((id) => fileKeyOf(id) === deletedKey || `f${id}` === deletedKey)
			return idx === -1 ? prev : prev.slice(0, idx)
		})
	}

	useEffect(() => {
		const handleMouseMove = (e: MouseEvent) => {
			const drag = dragState.current
			if (!drag) return
			if (drag.mode === "pan") {
				if (!isPanning) setIsPanning(true)
				setViewOffset({
					x: drag.startOffsetX + (e.clientX - drag.startClientX),
					y: drag.startOffsetY + (e.clientY - drag.startClientY),
				})
				return
			}
			const point = getContainerPoint(e)
			if (drag.mode === "marquee") {
				setMarquee((prev) => (prev ? { ...prev, x2: point.x, y2: point.y } : prev))
				return
			}
			if (drag.mode === "resize") {
				const z = zoomRef.current
				const id = drag.key.slice(1)
				const width = Math.max(180, drag.startWidth + (e.clientX - drag.startClientX) / z)
				const height = Math.max(100, drag.startHeight + (e.clientY - drag.startClientY) / z)
				setCanvasState((prev) => ({
					...prev,
					comments: prev.comments.map((c) => (c.id === id ? { ...c, width, height } : c)),
				}))
				return
			}
			if (drag.mode === "move") {
				const { key, offsetX, offsetY } = drag
				const space = currentSpaceRef.current
				setCanvasState((prev) => ({
					...prev,
					positions: {
						...prev.positions,
						[space]: { ...(prev.positions[space] ?? {}), [key]: { x: point.x - offsetX, y: point.y - offsetY } },
					},
				}))
			} else {
				setConnectPreview({ fromKey: drag.key, x: point.x, y: point.y })
			}
		}

		const handleMouseUp = (e: MouseEvent) => {
			const drag = dragState.current
			if (drag?.mode === "connect") {
				const fromKey = drag.key
				const el = document.elementFromPoint(e.clientX, e.clientY)
				const targetEl = el?.closest("[data-canvas-node-key]") as HTMLElement | null
				const targetKey = targetEl?.dataset.canvasNodeKey ?? null
				if (targetKey && targetKey !== fromKey) {
					if (fromKey.startsWith("p") && targetKey.startsWith("p")) {
						const fromId = Number(fromKey.slice(1))
						const targetId = Number(targetKey.slice(1))
						setError(undefined)
						api
							.addProjectReference(fromId, targetId, token)
							.then(onRefresh)
							.catch((err) => setError(err instanceof Error ? err.message : "Bağlanamadı."))
					} else {
						// Dosya/giris/cikis dugumlerini iceren baglantilar henuz salt
						// gorsel - gercek bir RAG referansi olusturmuyor (bkz. kullanicinin
						// "simdilik sadece gorsel" karari).
						const space = currentSpaceRef.current
						setCanvasState((prev) => {
							const exists = prev.links.some(
								(l) =>
									l.space === space &&
									((l.from === fromKey && l.to === targetKey) || (l.from === targetKey && l.to === fromKey)),
							)
							if (exists) return prev
							return { ...prev, links: [...prev.links, { id: crypto.randomUUID(), space, from: fromKey, to: targetKey }] }
						})
					}
				}
			}
			if (drag?.mode === "marquee") {
				const rect = marqueeRef.current
				const container = containerRef.current
				// Gercek bir surukleme olmadan (duz bir tiklama - orn. bir yorum
				// kutusunun bos alanina tiklamak) marquee'yi bir "secim" SAYMIYORUZ -
				// aksi halde tek tikla, altinda hicbir surukleme olmadan, buyuk bir
				// yorum kutusunun ustune tiklamak bile onu "sectim" sanip sekmeyi
				// acardi (kullanicinin bildirdigi sorun). Boyle bir "tiklama"
				// durumunda da normal "bos yere tikla, secimi temizle" davranisi
				// korunuyor - sadece hit-test/sekme acma atlaniyor.
				const dragDistance = rect ? Math.max(Math.abs(rect.x2 - rect.x1), Math.abs(rect.y2 - rect.y1)) : 0
				if (rect && container && dragDistance >= 4) {
					const x1 = Math.min(rect.x1, rect.x2)
					const x2 = Math.max(rect.x1, rect.x2)
					const y1 = Math.min(rect.y1, rect.y2)
					const y2 = Math.max(rect.y1, rect.y2)
					const z = zoomRef.current
					const hits = new Set<string>()
					// Kartlarin GERCEK ekrandaki boyutunu olcuyoruz (sabit bir yukseklik
					// TAHMINI degil) - referansli projeler, yeniden boyutlandirilmis
					// yorum kutulari vb. cok farkli yukseklikte olabiliyor; sabit bir
					// tahminle bazi kartlar "bazen" secime girmiyordu (kullanicinin
					// bildirdigi sorun) - simdi her dugumun kendi data-canvas-node-key
					// elementinden getBoundingClientRect ile GERCEK kutusu aliniyor.
					container.querySelectorAll<HTMLElement>("[data-canvas-node-key]").forEach((el) => {
						const key = el.dataset.canvasNodeKey
						if (!key || key === ENTRY_KEY || key === EXIT_KEY) return
						const domRect = el.getBoundingClientRect()
						const topLeft = getContainerPoint({ clientX: domRect.left, clientY: domRect.top })
						const w = domRect.width / z
						const h = domRect.height / z
						if (topLeft.x < x2 && topLeft.x + w > x1 && topLeft.y < y2 && topLeft.y + h > y1) hits.add(key)
					})
					setSelection(hits)
					// Kullanicinin istegi: secim bitince dogrudan bir "Dosya Oluştur"
					// kutusu degil, masaustu sag-tik menusune benzer bir sekme cikiyor.
					const point = getContainerPoint(e)
					setSelectionMenu(hits.size > 0 ? { x: point.x, y: point.y } : null)
				} else {
					setSelection(new Set())
					setSelectionMenu(null)
				}
			}
			dragState.current = null
			setIsPanning(false)
			setConnectPreview(null)
			setMarquee(null)
		}

		window.addEventListener("mousemove", handleMouseMove)
		window.addEventListener("mouseup", handleMouseUp)
		return () => {
			window.removeEventListener("mousemove", handleMouseMove)
			window.removeEventListener("mouseup", handleMouseUp)
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token, onRefresh, isPanning])

	// Baska bir yere tiklayinca sag-tik menusunu/secim sekmesini kapat.
	useEffect(() => {
		if (!contextMenu && !selectionMenu) return
		const close = () => {
			setContextMenu(null)
			setSelectionMenu(null)
		}
		window.addEventListener("mousedown", close)
		return () => window.removeEventListener("mousedown", close)
	}, [contextMenu, selectionMenu])

	// Tekerlek/trackpad ile yakinlastirma - imlecin altindaki icerik noktasi
	// zoom degisirken ekranda sabit kalsin diye (Figma/Miro tarzi) once o noktanin
	// icerik-uzayindaki konumunu buluyoruz, zoom'u degistiriyoruz, sonra ayni
	// noktayi yine imlecin altina getirecek offset'i hesapliyoruz. React'in
	// onWheel'i passive oldugundan preventDefault calismiyor, native listener sart.
	useEffect(() => {
		const container = containerRef.current
		if (!container) return
		const handleWheel = (e: WheelEvent) => {
			e.preventDefault()
			const rect = container.getBoundingClientRect()
			const prevZoom = zoomRef.current
			const prevOffset = viewOffsetRef.current
			const pointerX = e.clientX - rect.left
			const pointerY = e.clientY - rect.top
			const contentX = (pointerX - prevOffset.x) / prevZoom
			const contentY = (pointerY - prevOffset.y) / prevZoom
			const nextZoom = Math.min(2.5, Math.max(0.4, prevZoom * Math.exp(-e.deltaY * 0.001)))
			setZoom(nextZoom)
			setViewOffset({ x: pointerX - contentX * nextZoom, y: pointerY - contentY * nextZoom })
		}
		container.addEventListener("wheel", handleWheel, { passive: false })
		return () => container.removeEventListener("wheel", handleWheel)
	}, [])

	return (
		<div>
			{error && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}

			<div className="flex flex-wrap items-center justify-between gap-2 mb-2">
				<div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
					<button
						className={`flex items-center gap-1 rounded px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 ${
							spaceStack.length === 0 ? "font-medium text-slate-700 dark:text-slate-200" : ""
						}`}
						onClick={() => setSpaceStack([])}
						type="button">
						<HomeIcon className="size-3.5" />
						Ana Canvas
					</button>
					{spaceStack.map((fid, i) => {
						const f = files.find((x) => x.id === fid)
						return (
							<span className="flex items-center gap-1" key={fid}>
								<ChevronRightIcon className="size-3" />
								<button
									className={`rounded px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 ${
										i === spaceStack.length - 1 ? "font-medium text-slate-700 dark:text-slate-200" : ""
									}`}
									onClick={() => setSpaceStack(spaceStack.slice(0, i + 1))}
									type="button">
									{f?.name ?? "?"}
								</button>
							</span>
						)
					})}
				</div>
				<button
					className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200 dark:text-slate-300 dark:hover:bg-slate-700 dark:border-slate-600"
					onClick={handleResetView}
					title="Görünümü sıfırla"
					type="button">
					<LocateFixedIcon className="size-3.5" />
					Başa Dön
				</button>
			</div>

			<div
				className={`scrollbar-hidden relative h-[600px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/40 ${
					isPanning ? "cursor-grabbing" : ""
				}`}
				onContextMenu={handleContainerContextMenu}
				onMouseDown={handleContainerMouseDown}
				ref={containerRef}
				style={{
					backgroundImage: "radial-gradient(circle, var(--color-canvas-grid-dot) 1px, transparent 1px)",
					backgroundSize: `${CANVAS_GRID_SIZE * zoom}px ${CANVAS_GRID_SIZE * zoom}px`,
					backgroundPosition: `${viewOffset.x}px ${viewOffset.y}px`,
				}}>
				<div
					className="absolute inset-0 origin-top-left"
					style={{ transform: `translate(${viewOffset.x}px, ${viewOffset.y}px) scale(${zoom})` }}>
					<svg className="absolute inset-0 overflow-visible pointer-events-none" style={{ width: 1, height: 1 }}>
						<defs>
							<marker id="canvas-arrow" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
								<path d="M0,0 L8,4 L0,8 z" fill="#6366f1" />
							</marker>
							<marker id="canvas-arrow-muted" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
								<path d="M0,0 L8,4 L0,8 z" fill="#94a3b8" />
							</marker>
						</defs>
						{/* Gercek (backend'e kayitli) referans-proje baglantilari - sadece
						    iki uc da bu uzayda gorunurse cizilir. Kablonun UZERINE
						    tiklayinca (kullanicinin istegi) sadece o baglanti kaldirilir -
						    bunun icin gorunmez, kalin bir "hit-area" cizgisi de ekliyoruz,
						    ince gorsel cizgi tek basina tiklamak icin cok dar. */}
						{visibleProjects.flatMap((p) => {
							const from = spacePositions[projectKey(p.id)]
							if (!from) return []
							return p.reference_projects
								.filter((ref) => visibleProjects.some((vp) => vp.id === ref.id))
								.map((ref) => {
									const to = spacePositions[projectKey(ref.id)]
									if (!to) return null
									const coords = {
										x1: from.x + NODE_WIDTH,
										x2: to.x,
										y1: from.y + CONNECTOR_DOT_Y,
										y2: to.y + CONNECTOR_DOT_Y,
									}
									return (
										<g className="group" key={`ref-${p.id}-${ref.id}`}>
											<line
												className="pointer-events-auto cursor-pointer"
												onClick={() => handleDeleteRealReference(p.id, ref.id)}
												stroke="transparent"
												strokeWidth={14}
												{...coords}
											/>
											<line
												className="pointer-events-none transition-colors group-hover:stroke-red-500"
												markerEnd="url(#canvas-arrow)"
												stroke="#6366f1"
												strokeWidth={2}
												{...coords}
											/>
										</g>
									)
								})
						})}
						{/* Dosya/giris/cikis dugumlerini iceren, henuz salt gorsel
						    (prototip) baglantilar - gri kesikli cizgiyle ayirt ediliyor.
						    Ayni "kabloya tikla, sil" davranisi burada da geciyor. */}
						{links
							.filter((l) => l.space === currentSpace)
							.map((l) => {
								const from = spacePositions[l.from]
								const to = spacePositions[l.to]
								if (!from || !to) return null
								const coords = {
									x1: from.x + NODE_WIDTH,
									x2: to.x,
									y1: from.y + CONNECTOR_DOT_Y,
									y2: to.y + CONNECTOR_DOT_Y,
								}
								return (
									<g className="group" key={l.id}>
										<line
											className="pointer-events-auto cursor-pointer"
											onClick={() => handleDeleteLocalLink(l.id)}
											stroke="transparent"
											strokeWidth={14}
											{...coords}
										/>
										<line
											className="pointer-events-none transition-colors group-hover:stroke-red-500"
											markerEnd="url(#canvas-arrow-muted)"
											stroke="#94a3b8"
											strokeDasharray="5 3"
											strokeWidth={2}
											{...coords}
										/>
									</g>
								)
							})}
						{connectPreview &&
							(() => {
								const from = spacePositions[connectPreview.fromKey]
								if (!from) return null
								return (
									<line
										stroke="#6366f1"
										strokeDasharray="4 4"
										strokeWidth={2}
										x1={from.x + NODE_WIDTH}
										x2={connectPreview.x}
										y1={from.y + CONNECTOR_DOT_Y}
										y2={connectPreview.y}
									/>
								)
							})()}
					</svg>

					{visibleComments.map((c) => (
						<CommentBox
							comment={c}
							isRenaming={renamingKey === commentKeyOf(c.id)}
							key={c.id}
							onCommitRename={(name) => handleCommitRename(commentKeyOf(c.id), name)}
							onDelete={() => handleDeleteComment(c.id)}
							onSetColor={(color) => handleSetColor(commentKeyOf(c.id), color)}
							onStartMove={handleStartMove}
							onStartRename={() => setRenamingKey(commentKeyOf(c.id))}
							onStartResize={handleStartResize}
							position={spacePositions[commentKeyOf(c.id)] ?? { x: 20, y: 20 }}
							selected={selection.has(commentKeyOf(c.id))}
						/>
					))}

					{currentSpace !== ROOT_SPACE &&
						(["entry", "exit"] as const).map((kind) => {
							const portKey = kind === "entry" ? ENTRY_KEY : EXIT_KEY
							const externalIds = links
								.filter((l) => l.space === currentSpace && l.from === portKey && l.to.startsWith("ext:p"))
								.map((l) => Number(l.to.slice(5)))
							const externalRefs = projects.filter((p) => externalIds.includes(p.id))
							// Zaten bu uzayin DOGRUDAN uyesi olan (visibleProjects) bir
							// proje "disaridan referans" olarak ayrica eklenemez - anlamsiz.
							const visibleIds = new Set(visibleProjects.map((p) => p.id))
							const pickableProjects = projects.filter((p) => !externalIds.includes(p.id) && !visibleIds.has(p.id))
							return (
								<PortNode
									externalRefs={externalRefs}
									hasConnections={hasLocalConnections(portKey)}
									key={kind}
									kind={kind}
									onAddExternalRef={(projectId) => handleAddExternalRef(portKey, projectId)}
									onDisconnectAll={() => handleDisconnectAllFrom(portKey)}
									onRemoveExternalRef={(projectId) => handleRemoveExternalRef(portKey, projectId)}
									onStartConnect={handleStartConnect}
									onStartMove={handleStartMove}
									pickableProjects={pickableProjects}
									position={spacePositions[portKey] ?? { x: 20, y: kind === "entry" ? 200 : 360 }}
									selected={selection.has(portKey)}
								/>
							)
						})}

					{visibleFiles.map((f) => (
						<FileNode
							file={f}
							hasConnections={hasLocalConnections(fileKeyOf(f.id))}
							isRenaming={renamingKey === fileKeyOf(f.id)}
							key={f.id}
							onCommitRename={(name) => handleCommitRename(fileKeyOf(f.id), name)}
							onDelete={() => setDeletingFile(f)}
							onDisconnectAll={() => handleDisconnectAllFrom(fileKeyOf(f.id))}
							onEnter={() => setSpaceStack((prev) => [...prev, f.id])}
							onSetColor={(color) => handleSetColor(fileKeyOf(f.id), color)}
							onStartConnect={handleStartConnect}
							onStartMove={handleStartMove}
							onStartRename={() => setRenamingKey(fileKeyOf(f.id))}
							onTakeOut={currentSpace !== ROOT_SPACE ? () => handleTakeOut(fileKeyOf(f.id)) : undefined}
							position={spacePositions[fileKeyOf(f.id)] ?? { x: 20, y: 20 }}
							selected={selection.has(fileKeyOf(f.id))}
						/>
					))}

					{visibleProjects.map((p) => (
						<ProjectNode
							hasConnections={p.reference_projects.length > 0 || hasLocalConnections(projectKey(p.id))}
							key={p.id}
							onAddMember={() => onAddMember(p)}
							onDelete={() => onDelete(p)}
							onDisconnect={(refId) => handleDisconnect(p.id, refId)}
							onDisconnectAll={() => handleDisconnectAllFrom(projectKey(p.id))}
							onFileAccess={() => onFileAccess(p)}
							onStartConnect={handleStartConnect}
							onStartMove={handleStartMove}
							onTakeOut={currentSpace !== ROOT_SPACE ? () => handleTakeOut(projectKey(p.id)) : undefined}
							onViewChunks={() => onViewChunks(p)}
							position={spacePositions[projectKey(p.id)] ?? { x: 20, y: 20 }}
							project={p}
							selected={selection.has(projectKey(p.id))}
							token={token}
						/>
					))}

					{marquee && (
						<div
							className="absolute z-20 border border-indigo-500 bg-indigo-500/10"
							style={{
								left: Math.min(marquee.x1, marquee.x2),
								top: Math.min(marquee.y1, marquee.y2),
								width: Math.abs(marquee.x2 - marquee.x1),
								height: Math.abs(marquee.y2 - marquee.y1),
							}}
						/>
					)}

					{contextMenu && (
						<div
							className="absolute z-30 w-48 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800 dark:ring-1 dark:ring-slate-700"
							onMouseDown={(e) => e.stopPropagation()}
							style={{ left: contextMenu.x, top: contextMenu.y }}>
							<button
								className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
								onClick={() => {
									setNewProjectAt({ x: contextMenu.x, y: contextMenu.y })
									setContextMenu(null)
								}}
								type="button">
								<PlusIcon className="size-3.5" />
								Yeni Proje Oluştur
							</button>
						</div>
					)}

					{/* Kullanicinin istegi: marquee-secim bitince masaustu sag-tik menusune
					    benzer bir sekme aciliyor, dogrudan "Dosya Oluştur" kutusu degil. */}
					{selectionMenu && (
						<div
							className="absolute z-30 w-48 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800 dark:ring-1 dark:ring-slate-700"
							onMouseDown={(e) => e.stopPropagation()}
							style={{ left: selectionMenu.x, top: selectionMenu.y }}>
							<p className="px-3 py-1 text-[11px] text-slate-400 dark:text-slate-500">{selection.size} öğe seçili</p>
							<button
								className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
								onClick={handleCreateFile}
								type="button">
								<FolderClosedIcon className="size-3.5" />
								Dosya Oluştur
							</button>
							<button
								className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
								onClick={handleCreateComment}
								type="button">
								<StickyNoteIcon className="size-3.5" />
								Yorum Ekle
							</button>
						</div>
					)}
				</div>
			</div>
			<p className="text-xs text-slate-400 mt-2 dark:text-slate-500">
				Bos bir alani sol tikla tutup surukleyerek birden fazla ogeyi secin, cikan sekmeden Dosya ya da Yorum
				olusturun (adini/rengini kartin uzerinden degistirebilirsiniz). Orta tikla tutup surukleyerek gezinin,
				tekerlekle yakinlastirip uzaklastirin. Bir kartin sag kenarindaki noktadan baska bir karta surukleyerek
				baglanti kurun; bir dosyanin icindeyken Giris/Cikis modullerinden disaridaki bir projeyi de referans
				olarak ekleyebilirsiniz. Bos alana sag tiklayarak o noktada yeni proje olusturabilirsiniz.
			</p>

			{newProjectAt && (
				<NewProjectModal
					existingProjects={existingProjects}
					onClose={() => setNewProjectAt(null)}
					onCreated={(p) => {
						const key = projectKey(p.id)
						setCanvasState((prev) => ({
							...prev,
							membership: { ...prev.membership, [key]: currentSpace },
							positions: {
								...prev.positions,
								[currentSpace]: { ...(prev.positions[currentSpace] ?? {}), [key]: newProjectAt },
							},
						}))
						setNewProjectAt(null)
						onRefresh()
					}}
				/>
			)}

			{deletingFile && (
				<ConfirmModal
					message={`"${deletingFile.name}" dosyası silinecek. İçindeki alt dosyalar da silinir; içindeki gerçek projeler bir üst seviyeye taşınır (kendileri silinmez).`}
					onClose={() => setDeletingFile(null)}
					onConfirm={() => {
						handleDeleteFile(deletingFile.id)
						setDeletingFile(null)
					}}
					title="Dosyayı Sil"
				/>
			)}
		</div>
	)
}

function ApproveModal({
	request,
	onClose,
	onApproved,
}: {
	request: PendingPermissionRequest
	onClose: () => void
	onApproved: () => void
}) {
	const { user } = useAuth()
	const [duration, setDuration] = useState<Duration>("1_week")
	const [customDate, setCustomDate] = useState("")
	useEscapeKey(onClose)
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)

	const handleApprove = async () => {
		if (!user) {
			return
		}
		if (duration === "custom" && !customDate) {
			setError("Lütfen bir tarih seçin.")
			return
		}
		setIsSubmitting(true)
		setError(undefined)
		try {
			await api.approveRequest(request.id, duration, duration === "custom" ? customDate : undefined, user.token)
			onApproved()
		} catch (err) {
			setError(err instanceof Error ? err.message : "İşlem başarısız oldu.")
		} finally {
			setIsSubmitting(false)
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
			<div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
				<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">Erişim İzni Ver</h2>
				<p className="text-sm text-slate-500 mb-4">
					<span className="font-medium text-slate-700">
						{request.first_name} {request.last_name}
					</span>{" "}
					— <span className="font-mono text-xs">{request.file_path}</span>
				</p>

				<div className="flex flex-col gap-2 mb-4">
					<span className="text-sm font-medium text-slate-700 dark:text-slate-300">Süre</span>
					{(Object.keys(DURATION_LABELS) as Duration[]).map((key) => (
						<label className="flex items-center gap-2 text-sm text-slate-700" key={key}>
							<input
								checked={duration === key}
								className="accent-indigo-600"
								name="duration"
								onChange={() => setDuration(key)}
								type="radio"
								value={key}
							/>
							{DURATION_LABELS[key]}
						</label>
					))}
					{duration === "custom" && (
						<input
							className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
							onChange={(e) => setCustomDate(e.target.value)}
							type="date"
							value={customDate}
						/>
					)}
				</div>

				{error && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}

				<div className="flex justify-end gap-2">
					<button className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700" onClick={onClose} type="button">
						İptal
					</button>
					<button
						className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
						disabled={isSubmitting}
						onClick={handleApprove}
						type="button">
						{isSubmitting ? "Onaylanıyor..." : "Onayla"}
					</button>
				</div>
			</div>
		</div>
	)
}

function NotificationPanel({
	requests,
	onApprove,
	onReject,
	onClose,
}: {
	requests: PendingPermissionRequest[]
	onApprove: (r: PendingPermissionRequest) => void
	onReject: (r: PendingPermissionRequest) => void
	onClose: () => void
}) {
	return (
		<div className="absolute right-0 top-12 z-40 w-80 rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
			<div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-700">
				<h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Bildirimler</h3>
				<button className="text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300" onClick={onClose} type="button">
					<XIcon className="size-4" />
				</button>
			</div>

			<div className="max-h-96 overflow-auto">
				<div className="px-4 pt-3 pb-1 text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
					Erişim Talepleri
				</div>
				{requests.length === 0 ? (
					<p className="px-4 pb-4 text-sm text-slate-400 dark:text-slate-500">Bekleyen talep yok.</p>
				) : (
					requests.map((r) => (
						<div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-50 last:border-0 dark:border-slate-700/60" key={r.id}>
							<div className="min-w-0">
								<p className="text-sm font-medium text-slate-800 truncate dark:text-slate-100">
									{r.first_name} {r.last_name}
								</p>
								<p className="text-xs font-mono text-slate-500 truncate dark:text-slate-400">{r.file_path}</p>
								{r.note && <p className="text-xs text-slate-400 italic truncate dark:text-slate-500">"{r.note}"</p>}
							</div>
							<div className="flex gap-1 shrink-0">
								<button
									className="flex size-7 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
									onClick={() => onApprove(r)}
									type="button">
									<CheckIcon className="size-4" />
								</button>
								<button
									className="flex size-7 items-center justify-center rounded-full bg-red-50 text-red-600 hover:bg-red-100"
									onClick={() => onReject(r)}
									type="button">
									<XIcon className="size-4" />
								</button>
							</div>
						</div>
					))
				)}
			</div>
		</div>
	)
}

function StatCard({
	icon: Icon,
	label,
	value,
	accent,
}: {
	icon: typeof FolderIcon
	label: string
	value: number
	accent: "indigo" | "amber" | "emerald"
}) {
	const accentClass = {
		indigo: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400",
		amber: "bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-400",
		emerald: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400",
	}[accent]

	return (
		<div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-slate-700 dark:bg-slate-800">
			<div className={`flex size-10 shrink-0 items-center justify-center rounded-full ${accentClass}`}>
				<Icon className="size-5" />
			</div>
			<div className="min-w-0">
				<p className="text-xl font-semibold text-slate-900 dark:text-slate-100 leading-tight">{value}</p>
				<p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
			</div>
		</div>
	)
}

function OverviewTab({
	token,
	projects,
	pendingRequests,
	isLoading,
	onGoToTab,
}: {
	token: string
	projects: Project[]
	pendingRequests: PendingPermissionRequest[]
	isLoading: boolean
	onGoToTab: (tab: Tab) => void
}) {
	const [userCount, setUserCount] = useState<number | null>(null)
	const [recentAudit, setRecentAudit] = useState<AuditLogEntry[]>([])
	const [isLoadingExtra, setIsLoadingExtra] = useState(true)

	useEffect(() => {
		Promise.all([api.listUsers(token), api.auditLog(token)])
			.then(([users, audit]) => {
				setUserCount(users.length)
				setRecentAudit(audit.slice(0, 5))
			})
			.catch(() => {})
			.finally(() => setIsLoadingExtra(false))
	}, [token])

	if (isLoading || isLoadingExtra) {
		return <SkeletonRows rows={4} />
	}

	return (
		<div className="flex flex-col gap-6">
			<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
				<button className="text-left" onClick={() => onGoToTab("projects")} type="button">
					<StatCard accent="indigo" icon={FolderIcon} label="Proje" value={projects.length} />
				</button>
				<button className="text-left" onClick={() => onGoToTab("users")} type="button">
					<StatCard accent="indigo" icon={UsersIcon} label="Kullanıcı" value={userCount ?? 0} />
				</button>
				<button className="text-left" onClick={() => onGoToTab("projects")} type="button">
					<StatCard accent="amber" icon={ClockIcon} label="Bekleyen erişim talebi" value={pendingRequests.length} />
				</button>
			</div>

			<div>
				<div className="flex items-center justify-between mb-3">
					<h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-300">
						<ActivityIcon className="size-4" />
						Son aktivite
					</h3>
					<button
						className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
						onClick={() => onGoToTab("audit")}
						type="button">
						Tümünü gör
					</button>
				</div>
				{recentAudit.length === 0 ? (
					<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center text-sm text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500">
						Henüz audit kaydı yok.
					</p>
				) : (
					<div className="flex flex-col gap-1.5">
						{recentAudit.map((e) => (
							<div
								className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
								key={e.id}>
								<div className="flex min-w-0 flex-1 items-center gap-2">
									<span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-300">
										{e.event_type}
									</span>
									<span
										className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-400"
										title={e.file_path ?? e.query_text ?? ""}>
										{e.file_path ?? e.query_text ?? "—"}
									</span>
								</div>
								<span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">
									{new Date(e.ts).toLocaleString("tr-TR")}
								</span>
							</div>
						))}
					</div>
				)}
			</div>
		</div>
	)
}

const TAB_ICONS: Record<Tab, typeof FolderIcon> = {
	overview: LayoutDashboardIcon,
	projects: FolderIcon,
	users: UsersIcon,
	roles: KeyRoundIcon,
	audit: ActivityIcon,
}

export function ManagerDashboard() {
	const { user, logout } = useAuth()
	const { showToast } = useToast()
	const [projects, setProjects] = useState<Project[]>([])
	const [pendingRequests, setPendingRequests] = useState<PendingPermissionRequest[]>([])
	const [isLoading, setIsLoading] = useState(true)
	const [showNewProject, setShowNewProject] = useState(false)
	const [showNotifications, setShowNotifications] = useState(false)
	const [approvingRequest, setApprovingRequest] = useState<PendingPermissionRequest | null>(null)
	const [addMemberProject, setAddMemberProject] = useState<Project | null>(null)
	const [deletingProject, setDeletingProject] = useState<Project | null>(null)
	const [isDeletingProject, setIsDeletingProject] = useState(false)
	const [fileAccessProject, setFileAccessProject] = useState<Project | null>(null)
	const [chunksProject, setChunksProject] = useState<Project | null>(null)
	const [activeTab, setActiveTab] = useState<Tab>("overview")
	const [projectView, setProjectView] = useState<"list" | "canvas">("list")
	const [projectSearch, setProjectSearch] = useState("")

	const filteredProjects = projects.filter((p) => {
		const q = projectSearch.trim().toLowerCase()
		return !q || p.name.toLowerCase().includes(q)
	})

	const loadData = async () => {
		if (!user) {
			return
		}
		const [projectList, requestList] = await Promise.all([
			api.listProjects(user.token),
			api.pendingRequests(user.token),
		])
		setProjects(projectList)
		setPendingRequests(requestList)
	}

	useEffect(() => {
		setIsLoading(true)
		loadData().finally(() => setIsLoading(false))
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [user])

	const handleDisconnectProject = async (p: Project, referenceProjectId: number) => {
		if (!user) return
		try {
			await api.removeProjectReference(p.id, referenceProjectId, user.token)
			showToast(`"${p.name}" referans bağlantısı kaldırıldı.`, "success")
			loadData()
		} catch (err) {
			showToast(err instanceof Error ? err.message : "Bağlantı kaldırılamadı.", "error")
		}
	}

	const handleConnectProject = async (p: Project, basedOnProjectId: number) => {
		if (!user) return
		try {
			await api.addProjectReference(p.id, basedOnProjectId, user.token)
			showToast(`"${p.name}" referans projeye bağlandı.`, "success")
			loadData()
		} catch (err) {
			showToast(err instanceof Error ? err.message : "Bağlanamadı.", "error")
		}
	}

	const handleReject = async (r: PendingPermissionRequest) => {
		if (!user) {
			return
		}
		try {
			await api.rejectRequest(r.id, user.token)
			showToast("Talep reddedildi.", "info")
			loadData()
		} catch (err) {
			showToast(err instanceof Error ? err.message : "İşlem başarısız oldu.", "error")
		}
	}

	const handleDeleteProject = async () => {
		if (!user || !deletingProject) return
		setIsDeletingProject(true)
		try {
			await api.deleteProject(deletingProject.id, user.token)
			setProjects((prev) => prev.filter((p) => p.id !== deletingProject.id))
			showToast(`"${deletingProject.name}" silindi.`, "success")
			setDeletingProject(null)
		} catch (err) {
			showToast(err instanceof Error ? err.message : "Proje silinemedi.", "error")
		} finally {
			setIsDeletingProject(false)
		}
	}

	if (!user) {
		return null
	}

	return (
		<div className="min-h-screen bg-slate-100 dark:bg-slate-900">
			<header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-700 dark:bg-slate-800">
				<div>
					<h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">Kurumsal AI Kod Platformu</h1>
					<p className="text-xs text-slate-500 dark:text-slate-400">
						{user?.firstName} {user?.lastName} · Manager
					</p>
				</div>
				<div className="flex items-center gap-1">
					<ThemeToggle />
					<div className="relative">
						<button
							className="relative flex size-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-700"
							onClick={() => setShowNotifications((s) => !s)}
							type="button">
							<BellIcon className="size-5 text-slate-600 dark:text-slate-300" />
							{pendingRequests.length > 0 && (
								<span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-medium text-white">
									{pendingRequests.length}
								</span>
							)}
						</button>
						{showNotifications && (
							<NotificationPanel
								onApprove={(r) => {
									setApprovingRequest(r)
									setShowNotifications(false)
								}}
								onClose={() => setShowNotifications(false)}
								onReject={handleReject}
								requests={pendingRequests}
							/>
						)}
					</div>
					<button
						className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
						onClick={logout}
						type="button">
						<LogOutIcon className="size-4" />
						Çıkış
					</button>
				</div>
			</header>

			<main className="mx-auto max-w-6xl px-6 py-8">
				<div className="mb-6 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-700">
					{TABS.map((t) => {
						const TabIcon = TAB_ICONS[t.id]
						return (
							<button
								className={`flex shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-medium border-b-2 -mb-px ${
									activeTab === t.id
										? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
										: "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
								}`}
								key={t.id}
								onClick={() => setActiveTab(t.id)}
								type="button">
								<TabIcon className="size-3.5" />
								{t.label}
							</button>
						)
					})}
				</div>

				{activeTab === "overview" && (
					<OverviewTab
						isLoading={isLoading}
						onGoToTab={setActiveTab}
						pendingRequests={pendingRequests}
						projects={projects}
						token={user.token}
					/>
				)}
				{activeTab === "users" && <UsersPage token={user.token} />}
				{activeTab === "roles" && <RolesPage token={user.token} />}
				{activeTab === "audit" && <AuditPage token={user.token} />}

				{activeTab === "projects" && (
					<>
						<div className="flex items-center justify-between mb-4">
							<div className="flex items-center gap-3">
								<h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Projeler</h2>
								<div className="flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
									<button
										className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
											projectView === "list"
												? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100"
												: "text-slate-500 dark:text-slate-400"
										}`}
										onClick={() => setProjectView("list")}
										type="button">
										Liste
									</button>
									<button
										className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
											projectView === "canvas"
												? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100"
												: "text-slate-500 dark:text-slate-400"
										}`}
										onClick={() => setProjectView("canvas")}
										type="button">
										Canvas
									</button>
								</div>
							</div>
							<div className="flex items-center gap-2">
								{projects.length > 0 && projectView === "list" && (
									<div className="relative">
										<SearchIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
										<input
											className="rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
											onChange={(e) => setProjectSearch(e.target.value)}
											placeholder="Proje ara..."
											type="text"
											value={projectSearch}
										/>
									</div>
								)}
								<button
									className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
									onClick={() => setShowNewProject(true)}
									type="button">
									<PlusIcon className="size-4" />
									Yeni Proje Oluştur
								</button>
							</div>
						</div>

						{isLoading ? (
							<SkeletonRows rows={4} />
						) : projects.length === 0 ? (
							<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500">
								Henüz proje yok. "Yeni Proje Oluştur" ile başlayın.
							</p>
						) : projectView === "canvas" ? (
							<ProjectCanvas
								existingProjects={projects}
								onAddMember={setAddMemberProject}
								onDelete={setDeletingProject}
								onFileAccess={setFileAccessProject}
								onRefresh={loadData}
								onViewChunks={setChunksProject}
								projects={projects}
								token={user.token}
							/>
						) : filteredProjects.length === 0 ? (
							<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500">
								"{projectSearch}" ile eşleşen proje yok.
							</p>
						) : (
							<div className="flex flex-col gap-2">
								{filteredProjects.map((p) => (
									<div
										className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-indigo-300 transition-colors dark:border-slate-700 dark:bg-slate-800 dark:hover:border-indigo-500"
										key={p.id}>
										<div className="flex items-center gap-3">
											<FolderIcon className="size-5 text-indigo-500 dark:text-indigo-400" />
											<div>
												<p className="text-sm font-medium text-slate-800 dark:text-slate-100">{p.name}</p>
												<p className="text-xs text-slate-400 dark:text-slate-500">
													{p.folders.map((f) => f.folder_name).join(" · ")}
												</p>
												{p.reference_projects.map((ref) => (
													<p
														className="flex items-center gap-1 text-xs text-indigo-500 mt-0.5 dark:text-indigo-400"
														key={ref.id}>
														Referans: {ref.name}
														<button
															className="text-slate-400 hover:text-red-600 dark:text-slate-500 dark:hover:text-red-400"
															onClick={() => handleDisconnectProject(p, ref.id)}
															title="Bağlantıyı kaldır"
															type="button">
															<XIcon className="size-3" />
														</button>
													</p>
												))}
												{(() => {
													const linkedIds = new Set(p.reference_projects.map((ref) => ref.id))
													const options = projects.filter(
														(other) => other.id !== p.id && !linkedIds.has(other.id),
													)
													return (
														options.length > 0 && (
															<select
																className="mt-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-400"
																onChange={(e) => {
																	if (e.target.value) handleConnectProject(p, Number(e.target.value))
																}}
																value="">
																<option value="">+ Referans proje seç</option>
																{options.map((other) => (
																	<option key={other.id} value={other.id}>
																		{other.name}
																	</option>
																))}
															</select>
														)
													)
												})()}
											</div>
										</div>
										<div className="flex flex-wrap items-center gap-2">
											<button
												className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200 dark:text-slate-300 dark:hover:bg-slate-700 dark:border-slate-600"
												onClick={() => setAddMemberProject(p)}
												type="button">
												<UserPlusIcon className="size-3.5" />
												Üye Ekle
											</button>
											<button
												className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200 dark:text-slate-300 dark:hover:bg-slate-700 dark:border-slate-600"
												onClick={() => setFileAccessProject(p)}
												type="button">
												<KeyRoundIcon className="size-3.5" />
												Erişimler
											</button>
											<AnalyzeControl
												onViewChunks={() => setChunksProject(p)}
												project={p}
												token={user.token}
											/>
											<button
												className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950"
												onClick={() => openProjectInVSCode(p.id, user.token)}
												type="button">
												<ExternalLinkIcon className="size-3.5" />
												VS Code'da Aç
											</button>
											<button
												className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 border border-transparent dark:text-red-400 dark:hover:bg-red-950"
												onClick={() => setDeletingProject(p)}
												type="button">
												<Trash2Icon className="size-3.5" />
											</button>
										</div>
									</div>
								))}
							</div>
						)}
					</>
				)}
			</main>

			{showNewProject && (
				<NewProjectModal
					existingProjects={projects}
					onClose={() => setShowNewProject(false)}
					onCreated={(p) => {
						setProjects((prev) => [p, ...prev])
						setShowNewProject(false)
						showToast(`"${p.name}" oluşturuldu.`, "success")
					}}
				/>
			)}

			{addMemberProject && (
				<AddMemberModal
					onAdded={() => {
						setAddMemberProject(null)
						loadData()
					}}
					onClose={() => setAddMemberProject(null)}
					project={addMemberProject}
				/>
			)}

			{fileAccessProject && (
				<FileAccessModal onClose={() => setFileAccessProject(null)} project={fileAccessProject} />
			)}

			{chunksProject && user && (
				<ChunksModal onClose={() => setChunksProject(null)} project={chunksProject} token={user.token} />
			)}

			{deletingProject && (
				<ConfirmModal
					message={`"${deletingProject.name}" silinecek. Üyelik, izin ve dosya izin kayıtları kaldırılır — ama workspace'teki fiziksel klasör silinmez. Bu işlem geri alınamaz.`}
					onClose={() => !isDeletingProject && setDeletingProject(null)}
					onConfirm={handleDeleteProject}
					title="Projeyi Sil"
				/>
			)}

			{approvingRequest && (
				<ApproveModal
					onApproved={() => {
						setApprovingRequest(null)
						showToast("Erişim izni verildi.", "success")
						loadData()
					}}
					onClose={() => setApprovingRequest(null)}
					request={approvingRequest}
				/>
			)}
		</div>
	)
}
