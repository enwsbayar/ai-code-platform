import {
	ActivityIcon,
	BellIcon,
	CheckIcon,
	ClockIcon,
	ExternalLinkIcon,
	FolderIcon,
	KeyRoundIcon,
	LocateFixedIcon,
	LayoutDashboardIcon,
	LoaderCircleIcon,
	LogOutIcon,
	PlusIcon,
	SearchIcon,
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
// Baglanti tutamacinin (mavi nokta) dikey merkezi: "top-6" (24px) + "size-4"
// yuksekliginin yarisi (8px) = 32px. Onceden 24 kullaniliyordu - ok bu yuzden
// noktanin biraz USTUNDEN cikiyordu, noktanin merkezinden degil.
const CONNECTOR_DOT_Y = 32

function ProjectNode({
	project,
	position,
	token,
	onStartMove,
	onStartConnect,
	onViewChunks,
	onAddMember,
	onFileAccess,
	onDelete,
	onDisconnect,
}: {
	project: Project
	position: { x: number; y: number }
	token: string
	onStartMove: (e: React.MouseEvent, projectId: number) => void
	onStartConnect: (e: React.MouseEvent, projectId: number) => void
	onViewChunks: () => void
	onAddMember: () => void
	onFileAccess: () => void
	onDelete: () => void
	onDisconnect: (referenceProjectId: number) => void
}) {
	return (
		<div
			className="absolute rounded-xl border border-slate-200 bg-white shadow-sm select-none cursor-grab active:cursor-grabbing dark:border-slate-700 dark:bg-slate-800"
			data-project-node-id={project.id}
			onMouseDown={(e) => onStartMove(e, project.id)}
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
				<div className="basis-full">
					<AnalyzeControl onViewChunks={onViewChunks} project={project} token={token} />
				</div>
			</div>

			{/* Baglanti tutamaci - buradan baska bir karta surukleyerek "referans proje" iliskisi kurulur. */}
			<div
				className="absolute -right-2.5 top-6 flex size-5 cursor-crosshair items-center justify-center rounded-full border-2 border-white bg-indigo-500 hover:scale-125 transition-transform"
				onMouseDown={(e) => {
					e.stopPropagation()
					onStartConnect(e, project.id)
				}}
				title="Başka bir projeye referans vermek için buradan sürükleyin"
			/>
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
	const [positions, setPositions] = useState<Record<number, { x: number; y: number }>>(() => {
		// F5'te grid'e sifirlanmasin diye kart konumlari tarayicida saklaniyor -
		// sadece bu bilgisayarda/tarayicida kalici, sunucuya yazilmiyor (yalnizca
		// reference_projects gercek/paylasilan veri, konumlar salt UI rahatligi).
		try {
			const raw = localStorage.getItem(CANVAS_POSITIONS_KEY)
			return raw ? JSON.parse(raw) : {}
		} catch {
			return {}
		}
	})
	const dragState = useRef<
		| { mode: "move" | "connect"; projectId: number; offsetX: number; offsetY: number }
		| { mode: "pan"; startClientX: number; startClientY: number; startOffsetX: number; startOffsetY: number }
		| null
	>(null)
	const [connectPreview, setConnectPreview] = useState<{ fromId: number; x: number; y: number } | null>(null)
	const [isPanning, setIsPanning] = useState(false)
	const [contextMenu, setContextMenu] = useState<{ x: number; y: number; clientX: number; clientY: number } | null>(
		null,
	)
	const [newProjectAt, setNewProjectAt] = useState<{ x: number; y: number } | null>(null)
	const [error, setError] = useState<string | undefined>(undefined)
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

	useEffect(() => {
		try {
			localStorage.setItem(CANVAS_POSITIONS_KEY, JSON.stringify(positions))
		} catch {
			// localStorage dolu/kapali olabilir - konum hatirlama sadece bir kolaylik, sessizce vazgec
		}
	}, [positions])

	// Ilk yerlesim: yeni (henuz konumu olmayan) projeler icin bos bir grid
	// hucresi bul. Sadece "sirada bir sonraki hucre" degil, GERCEKTEN bos olani
	// ariyoruz - kullanici kartlari elle tasidiktan sonra bile yeni eklenen bir
	// proje eski bir kartin tam ustune dusmesin diye.
	useEffect(() => {
		setPositions((prev) => {
			const next = { ...prev }
			const isFree = (x: number, y: number) =>
				!Object.values(next).some((pos) => Math.abs(pos.x - x) < NODE_WIDTH && Math.abs(pos.y - y) < 140)

			for (const p of projects) {
				if (next[p.id]) continue
				let placed = false
				for (let row = 0; row < 100 && !placed; row++) {
					for (let col = 0; col < 4; col++) {
						const x = 40 + col * (NODE_WIDTH + 40)
						const y = 40 + row * 180
						if (isFree(x, y)) {
							next[p.id] = { x, y }
							placed = true
							break
						}
					}
				}
			}
			return next
		})
	}, [projects])

	const getContainerPoint = (e: { clientX: number; clientY: number }) => {
		const rect = containerRef.current?.getBoundingClientRect()
		const offset = viewOffsetRef.current
		const z = zoomRef.current
		return {
			x: (e.clientX - (rect?.left ?? 0) - offset.x) / z,
			y: (e.clientY - (rect?.top ?? 0) - offset.y) / z,
		}
	}

	const handleStartMove = (e: React.MouseEvent, projectId: number) => {
		e.preventDefault()
		e.stopPropagation()
		const pos = positions[projectId] ?? { x: 0, y: 0 }
		const point = getContainerPoint(e)
		dragState.current = { mode: "move", projectId, offsetX: point.x - pos.x, offsetY: point.y - pos.y }
	}

	const handleStartConnect = (e: React.MouseEvent, projectId: number) => {
		e.preventDefault()
		e.stopPropagation()
		dragState.current = { mode: "connect", projectId, offsetX: 0, offsetY: 0 }
		const point = getContainerPoint(e)
		setConnectPreview({ fromId: projectId, x: point.x, y: point.y })
	}

	// Bos alana basip suruklenince (kart/baglanti noktasi degil - onlar kendi
	// mousedown'larinda stopPropagation ile buraya ulasmiyor) canvas'in kendisini
	// kaydiriyoruz - Figma/Miro tarzi "tut ve gezin". Sag tik (context menu) ile
	// karistirmamak icin sadece sol tik (button 0) tetikler.
	const handleContainerMouseDown = (e: React.MouseEvent) => {
		// Orta tik (button === 1) - sol tik baska bir amaca ayrilacak (bkz.
		// kullanicidan gelecek sonraki not), sag tik zaten sag-tik menusu icin
		// kullaniliyor. Tarayicinin orta-tik varsayilan davranisini (autoscroll
		// ikonu) engellemek icin preventDefault sart.
		if (e.button !== 1) return
		e.preventDefault()
		setContextMenu(null)
		dragState.current = {
			mode: "pan",
			startClientX: e.clientX,
			startClientY: e.clientY,
			startOffsetX: viewOffsetRef.current.x,
			startOffsetY: viewOffsetRef.current.y,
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
			if (drag.mode === "move") {
				const { projectId, offsetX, offsetY } = drag
				setPositions((prev) => ({ ...prev, [projectId]: { x: point.x - offsetX, y: point.y - offsetY } }))
			} else {
				setConnectPreview({ fromId: drag.projectId, x: point.x, y: point.y })
			}
		}

		const handleMouseUp = (e: MouseEvent) => {
			if (dragState.current?.mode === "connect") {
				const fromId = dragState.current.projectId
				const el = document.elementFromPoint(e.clientX, e.clientY)
				const targetEl = el?.closest("[data-project-node-id]") as HTMLElement | null
				const targetId = targetEl ? Number(targetEl.dataset.projectNodeId) : null
				if (targetId && targetId !== fromId) {
					setError(undefined)
					api
						.addProjectReference(fromId, targetId, token)
						.then(onRefresh)
						.catch((err) => setError(err instanceof Error ? err.message : "Bağlanamadı."))
				}
			}
			dragState.current = null
			setIsPanning(false)
			setConnectPreview(null)
		}

		window.addEventListener("mousemove", handleMouseMove)
		window.addEventListener("mouseup", handleMouseUp)
		return () => {
			window.removeEventListener("mousemove", handleMouseMove)
			window.removeEventListener("mouseup", handleMouseUp)
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token, onRefresh, isPanning])

	// Baska bir yere tiklayinca sag-tik menusunu kapat.
	useEffect(() => {
		if (!contextMenu) return
		const close = () => setContextMenu(null)
		window.addEventListener("mousedown", close)
		return () => window.removeEventListener("mousedown", close)
	}, [contextMenu])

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
			<div className="flex justify-end mb-2">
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
					isPanning ? "cursor-grabbing" : "cursor-grab"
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
						</defs>
						{projects.flatMap((p) => {
							const from = positions[p.id]
							if (!from) return []
							return p.reference_projects.map((ref) => {
								const to = positions[ref.id]
								if (!to) return null
								return (
									<line
										key={`${p.id}-${ref.id}`}
										markerEnd="url(#canvas-arrow)"
										stroke="#6366f1"
										strokeWidth={2}
										x1={from.x + NODE_WIDTH}
										x2={to.x}
										y1={from.y + CONNECTOR_DOT_Y}
										y2={to.y + CONNECTOR_DOT_Y}
									/>
								)
							})
						})}
						{connectPreview &&
							(() => {
								const from = positions[connectPreview.fromId]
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

					{projects.map((p) => (
						<ProjectNode
							key={p.id}
							onAddMember={() => onAddMember(p)}
							onDelete={() => onDelete(p)}
							onDisconnect={(refId) => handleDisconnect(p.id, refId)}
							onFileAccess={() => onFileAccess(p)}
							onStartConnect={handleStartConnect}
							onStartMove={handleStartMove}
							onViewChunks={() => onViewChunks(p)}
							position={positions[p.id] ?? { x: 20, y: 20 }}
							project={p}
							token={token}
						/>
					))}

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
				</div>
			</div>
			<p className="text-xs text-slate-400 mt-2 dark:text-slate-500">
				Bos bir alani tutup surukleyerek gezinin, tekerlekle yakinlastirip uzaklastirin. Bir kartin sag kenarindaki mavi
				noktadan baska bir karta surukleyerek referans iliskisi kurun. Bos alana sag tiklayarak o noktada
				yeni proje olusturabilirsiniz.
			</p>

			{newProjectAt && (
				<NewProjectModal
					existingProjects={existingProjects}
					onClose={() => setNewProjectAt(null)}
					onCreated={(p) => {
						setPositions((prev) => ({ ...prev, [p.id]: newProjectAt }))
						setNewProjectAt(null)
						onRefresh()
					}}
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
