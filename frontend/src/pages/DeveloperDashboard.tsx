import { BellIcon, ExternalLinkIcon, FolderIcon, KeyIcon, LogOutIcon, XIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { useEscapeKey } from "../lib/useEscapeKey"
import { SkeletonRows } from "../components/Skeleton"
import { ThemeToggle } from "../components/ThemeToggle"
import { useAuth } from "../context/AuthContext"
import { useToast } from "../context/ToastContext"
import { api, type MyPermissionRequest, type Project } from "../lib/api"
import { openProjectInVSCode } from "../lib/vscode"

function formatDate(iso: string) {
	return new Date(iso).toLocaleDateString("tr-TR")
}

function StatusBadge({ request }: { request: MyPermissionRequest }) {
	if (request.status === "approved") {
		return (
			<span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
				✅ Onaylandı{request.expires_at ? ` · ${formatDate(request.expires_at)}'e kadar` : ""}
			</span>
		)
	}
	if (request.status === "rejected") {
		return (
			<span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
				❌ Reddedildi
			</span>
		)
	}
	return (
		<span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">
			⏳ Beklemede
		</span>
	)
}

function NewRequestModal({
	projects,
	onClose,
	onCreated,
}: {
	projects: Project[]
	onClose: () => void
	onCreated: () => void
}) {
	const { user } = useAuth()
	const { showToast } = useToast()
	const [projectId, setProjectId] = useState(projects[0]?.id ?? 0)
	const [filePath, setFilePath] = useState("")
	const [note, setNote] = useState("")
	useEscapeKey(onClose)
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		if (!user || !filePath.trim() || !note.trim()) {
			return
		}
		setIsSubmitting(true)
		setError(undefined)
		try {
			await api.createRequest(projectId, filePath.trim(), note.trim(), user.token)
			showToast("Erişim talebi gönderildi.", "success")
			onCreated()
		} catch (err) {
			setError(err instanceof Error ? err.message : "Talep gönderilemedi.")
		} finally {
			setIsSubmitting(false)
		}
	}

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
			onClick={(e) => e.target === e.currentTarget && onClose()}>
			<div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
				<h2 className="text-base font-semibold text-slate-900 mb-4 dark:text-slate-100">Erişim Talebi</h2>
				<form className="flex flex-col gap-4" onSubmit={handleSubmit}>
					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700 dark:text-slate-300" htmlFor="request-project">
							Proje
						</label>
						<select
							className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
							id="request-project"
							onChange={(e) => setProjectId(Number(e.target.value))}
							value={projectId}>
							{projects.map((p) => (
								<option key={p.id} value={p.id}>
									{p.name}
								</option>
							))}
						</select>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700 dark:text-slate-300" htmlFor="file-path">
							Dosya yolu
						</label>
						<input
							autoFocus
							className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
							id="file-path"
							onChange={(e) => setFilePath(e.target.value)}
							placeholder="BACKEND/api.ts"
							type="text"
							value={filePath}
						/>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700 dark:text-slate-300" htmlFor="note">
							Neden ihtiyacın var?
						</label>
						<textarea
							className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
							id="note"
							onChange={(e) => setNote(e.target.value)}
							placeholder="Kısaca açıklayın"
							rows={3}
							value={note}
						/>
					</div>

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
							disabled={isSubmitting || !filePath.trim() || !note.trim() || !projectId}
							type="submit">
							{isSubmitting ? "Gönderiliyor..." : "Gönder"}
						</button>
					</div>
				</form>
			</div>
		</div>
	)
}

function NotificationPanel({ requests, onClose }: { requests: MyPermissionRequest[]; onClose: () => void }) {
	return (
		<div className="absolute right-0 top-12 z-40 w-80 rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
			<div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-700">
				<h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Bildirimler</h3>
				<button
					className="text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
					onClick={onClose}
					type="button">
					<XIcon className="size-4" />
				</button>
			</div>

			<div className="max-h-96 overflow-auto">
				<div className="px-4 pt-3 pb-1 text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
					Erişim Taleplerim
				</div>
				{requests.length === 0 ? (
					<p className="px-4 pb-4 text-sm text-slate-400 dark:text-slate-500">Henüz talebiniz yok.</p>
				) : (
					requests.map((r) => (
						<div className="px-4 py-3 border-b border-slate-50 last:border-0 dark:border-slate-700/60" key={r.id}>
							<p className="text-xs font-mono text-slate-700 dark:text-slate-300">{r.file_path}</p>
							<p className="text-xs text-slate-400 mb-1 dark:text-slate-500">{r.project_name}</p>
							<StatusBadge request={r} />
						</div>
					))
				)}
			</div>
		</div>
	)
}

export function DeveloperDashboard() {
	const { user, logout } = useAuth()
	const [projects, setProjects] = useState<Project[]>([])
	const [myRequests, setMyRequests] = useState<MyPermissionRequest[]>([])
	const [isLoading, setIsLoading] = useState(true)
	const [showNotifications, setShowNotifications] = useState(false)
	const [showNewRequest, setShowNewRequest] = useState(false)

	// Ikili frontend/backend varsayimi rol sisteminin ozel roller (guest, qa, vb.)
	// destekledigi bu noktada gecerli degil - canli testte "guest" rolundeki bir
	// kullanicinin basliginda hala "Frontend" yaziyordu, cunku bu deger sadece
	// "backend" mi degil mi diye bakiyordu, gercek rol adini hic kullanmiyordu.
	const roleLabel = user?.roleName ? user.roleName.charAt(0).toUpperCase() + user.roleName.slice(1) : ""
	// f.can_write GET /projects tarafindan HER ZAMAN hesaplanip donuyor (bkz.
	// backend/main.py list_projects) - bu, yalnizca o hesaplama hic gelmezse
	// (beklenmeyen/eski bir API cevabinda) devreye giren bir yedek, artik
	// pratikte hicbir zaman tetiklenmiyor.
	const ownFolder = user?.roleName === "backend" ? "BACKEND" : user?.roleName === "frontend" ? "FRONTEND" : undefined

	const loadData = async () => {
		if (!user) {
			return
		}
		const [projectList, requestList] = await Promise.all([api.listProjects(user.token), api.myRequests(user.token)])
		setProjects(projectList)
		setMyRequests(requestList)
	}

	useEffect(() => {
		setIsLoading(true)
		loadData().finally(() => setIsLoading(false))
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [user])

	const pendingCount = myRequests.filter((r) => r.status === "pending").length

	if (!user) {
		return null
	}

	return (
		<div className="min-h-screen bg-slate-100 dark:bg-slate-900">
			<header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-700 dark:bg-slate-800">
				<div>
					<h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">Kurumsal AI Kod Platformu</h1>
					<p className="text-xs text-slate-500 dark:text-slate-400">
						{user?.firstName} {user?.lastName} · {roleLabel}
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
							{pendingCount > 0 && (
								<span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-medium text-white">
									{pendingCount}
								</span>
							)}
						</button>
						{showNotifications && <NotificationPanel onClose={() => setShowNotifications(false)} requests={myRequests} />}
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

			<main className="mx-auto max-w-3xl px-6 py-8">
				{!isLoading && (
					<div className="flex flex-wrap gap-3 mb-6">
						<div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 dark:border-slate-700 dark:bg-slate-800">
							<FolderIcon className="size-4 text-indigo-500 dark:text-indigo-400" />
							<span className="text-sm text-slate-600 dark:text-slate-300">
								<strong className="text-slate-900 dark:text-slate-100">{projects.length}</strong> proje
							</span>
						</div>
						<div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 dark:border-slate-700 dark:bg-slate-800">
							<KeyIcon className="size-4 text-amber-500 dark:text-amber-400" />
							<span className="text-sm text-slate-600 dark:text-slate-300">
								<strong className="text-slate-900 dark:text-slate-100">{pendingCount}</strong> bekleyen talep
							</span>
						</div>
					</div>
				)}

				<div className="flex items-center justify-between mb-4">
					<h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Projeler</h2>
					<button
						className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
						disabled={projects.length === 0}
						onClick={() => setShowNewRequest(true)}
						type="button">
						<KeyIcon className="size-4" />
						Erişim Talebi Gönder
					</button>
				</div>

				{isLoading ? (
					<SkeletonRows rows={3} />
				) : projects.length === 0 ? (
					<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500">
						Henüz proje yok.
					</p>
				) : (
					<div className="flex flex-col gap-2">
						{projects.map((p) => (
							<div
								className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800"
								key={p.id}>
								<div className="flex items-center justify-between gap-3 mb-2">
									<div className="flex items-center gap-3">
										<FolderIcon className="size-5 text-indigo-500 dark:text-indigo-400" />
										<p className="text-sm font-medium text-slate-800 dark:text-slate-100">{p.name}</p>
									</div>
									<button
										className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950"
										onClick={() => openProjectInVSCode(p.id, user.token)}
										type="button">
										<ExternalLinkIcon className="size-3.5" />
										VS Code'da Aç
									</button>
								</div>
								<div className="flex gap-2 pl-8">
									{p.folders.map((f) => {
										// Yetki artik backend'den geliyor (rol kurallari + onayli izin
										// talepleri birlikte degerlendirilir). Onceden burada yalnizca
										// role bakiliyordu, bu yuzden bir izin onaylandiktan sonra bile
										// etiket "sadece okuma" olarak kaliyordu.
										const canWrite = f.can_write ?? f.folder_name === ownFolder
										const label = canWrite
											? "· okuma/yazma"
											: f.has_exception
												? "· sadece okuma (dosya bazlı izin var)"
												: "· sadece okuma"
										return (
											<span
												className={
													canWrite
														? "rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
														: f.has_exception
															? "rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300"
															: "rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500 dark:bg-slate-700 dark:text-slate-400"
												}
												key={f.id}>
												{f.folder_name} {label}
											</span>
										)
									})}
								</div>
							</div>
						))}
					</div>
				)}
			</main>

			{showNewRequest && (
				<NewRequestModal
					onClose={() => setShowNewRequest(false)}
					onCreated={() => {
						setShowNewRequest(false)
						loadData()
					}}
					projects={projects}
				/>
			)}
		</div>
	)
}
