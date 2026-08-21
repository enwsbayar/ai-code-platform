import { LoaderCircleIcon, PlusIcon, XIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { ConfirmModal } from "../components/ConfirmModal"
import { SkeletonCards } from "../components/Skeleton"
import { useToast } from "../context/ToastContext"
import { api, ApiError, type AssignableRole } from "../lib/api"

export function RolesPage({ token }: { token: string }) {
	const { showToast } = useToast()
	const [roles, setRoles] = useState<AssignableRole[]>([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | undefined>(undefined)
	const [newRoleName, setNewRoleName] = useState("")
	const [isAdding, setIsAdding] = useState(false)
	const [deletingRole, setDeletingRole] = useState<AssignableRole | null>(null)
	const [isDeleting, setIsDeleting] = useState(false)

	const loadRoles = () => {
		setIsLoading(true)
		api
			.allRoles(token)
			.then(setRoles)
			.catch((err) => setError(err instanceof Error ? err.message : "Roller alınamadı."))
			.finally(() => setIsLoading(false))
	}

	useEffect(() => {
		loadRoles()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token])

	const handleAdd = async (e: React.FormEvent) => {
		e.preventDefault()
		if (!newRoleName.trim()) return
		setIsAdding(true)
		setError(undefined)
		try {
			const created = await api.createRole(newRoleName.trim(), token)
			setRoles((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)))
			setNewRoleName("")
			showToast(`"${created.name}" rolü eklendi.`, "success")
		} catch (err) {
			setError(err instanceof Error ? err.message : "Rol eklenemedi.")
		} finally {
			setIsAdding(false)
		}
	}

	const handleDelete = async () => {
		if (!deletingRole) return
		setIsDeleting(true)
		try {
			await api.deleteRole(deletingRole.id, token)
			setRoles((prev) => prev.filter((r) => r.id !== deletingRole.id))
			showToast(`"${deletingRole.name}" rolü silindi.`, "success")
			setDeletingRole(null)
		} catch (err) {
			showToast(err instanceof ApiError ? err.message : "Rol silinemedi.", "error")
		} finally {
			setIsDeleting(false)
		}
	}

	return (
		<div>
			<div className="flex items-center justify-between mb-4">
				<h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Roller</h2>
			</div>

			<form className="flex items-end gap-2 mb-4" onSubmit={handleAdd}>
				<div className="flex flex-col gap-1 flex-1 max-w-xs">
					<label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="new-role-name">
						Yeni rol adı
					</label>
					<input
						className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
						id="new-role-name"
						onChange={(e) => setNewRoleName(e.target.value)}
						placeholder="ör. qa, devops"
						type="text"
						value={newRoleName}
					/>
				</div>
				<button
					className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
					disabled={isAdding || !newRoleName.trim()}
					type="submit">
					<PlusIcon className="size-4" />
					{isAdding ? "Ekleniyor..." : "Ekle"}
				</button>
			</form>

			{error && <p className="text-sm text-red-600 mb-3 dark:text-red-400">{error}</p>}

			{isLoading ? (
				<div className="py-2">
					<SkeletonCards count={4} />
				</div>
			) : (
				<div className="flex flex-wrap gap-2">
					{roles.map((r) => (
						<span
							className="flex items-center gap-1.5 rounded-full bg-indigo-50 pl-3 pr-1.5 py-1 text-sm text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
							key={r.id}>
							{r.name}
							<button
								className="flex size-4 items-center justify-center rounded-full text-indigo-400 hover:bg-indigo-100 hover:text-indigo-700 disabled:opacity-50 dark:text-indigo-500 dark:hover:bg-indigo-900 dark:hover:text-indigo-200"
								disabled={isDeleting && deletingRole?.id === r.id}
								onClick={() => setDeletingRole(r)}
								title="Rolü sil"
								type="button">
								{isDeleting && deletingRole?.id === r.id ? (
									<LoaderCircleIcon className="size-3 animate-spin" />
								) : (
									<XIcon className="size-3" />
								)}
							</button>
						</span>
					))}
				</div>
			)}

			<p className="text-xs text-slate-400 mt-4 dark:text-slate-500">
				Yeni bir rol eklemek, mevcut projelere otomatik bir erişim kuralı eklemez — o rolün her proje için
				hangi klasörlere erişebileceğini "Erişimler" panelinden elle tanımlamanız gerekir.
			</p>

			{deletingRole && (
				<ConfirmModal
					message={`"${deletingRole.name}" rolü kalıcı olarak silinecek. Bu role sahip kullanıcı ya da tanımlı erişim kuralı varsa işlem reddedilir.`}
					onClose={() => !isDeleting && setDeletingRole(null)}
					onConfirm={handleDelete}
					title="Rolü Sil"
				/>
			)}
		</div>
	)
}
