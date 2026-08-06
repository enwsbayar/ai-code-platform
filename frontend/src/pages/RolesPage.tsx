import { LoaderCircleIcon, PlusIcon, XIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { api, ApiError, type AssignableRole } from "../lib/api"

export function RolesPage({ token }: { token: string }) {
	const [roles, setRoles] = useState<AssignableRole[]>([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | undefined>(undefined)
	const [newRoleName, setNewRoleName] = useState("")
	const [isAdding, setIsAdding] = useState(false)
	const [deletingId, setDeletingId] = useState<number | null>(null)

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
		} catch (err) {
			setError(err instanceof Error ? err.message : "Rol eklenemedi.")
		} finally {
			setIsAdding(false)
		}
	}

	const handleDelete = async (role: AssignableRole) => {
		setDeletingId(role.id)
		setError(undefined)
		try {
			await api.deleteRole(role.id, token)
			setRoles((prev) => prev.filter((r) => r.id !== role.id))
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Rol silinemedi.")
		} finally {
			setDeletingId(null)
		}
	}

	return (
		<div>
			<div className="flex items-center justify-between mb-4">
				<h2 className="text-sm font-semibold text-slate-700">Roller</h2>
			</div>

			<form className="flex items-end gap-2 mb-4" onSubmit={handleAdd}>
				<div className="flex flex-col gap-1 flex-1 max-w-xs">
					<label className="text-xs font-medium text-slate-700" htmlFor="new-role-name">
						Yeni rol adı
					</label>
					<input
						className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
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

			{error && <p className="text-sm text-red-600 mb-3">{error}</p>}

			{isLoading ? (
				<div className="flex justify-center py-12">
					<LoaderCircleIcon className="size-5 animate-spin text-slate-400" />
				</div>
			) : (
				<div className="flex flex-wrap gap-2">
					{roles.map((r) => (
						<span
							className="flex items-center gap-1.5 rounded-full bg-indigo-50 pl-3 pr-1.5 py-1 text-sm text-indigo-700"
							key={r.id}>
							{r.name}
							<button
								className="flex size-4 items-center justify-center rounded-full text-indigo-400 hover:bg-indigo-100 hover:text-indigo-700 disabled:opacity-50"
								disabled={deletingId === r.id}
								onClick={() => handleDelete(r)}
								title="Rolü sil"
								type="button">
								<XIcon className="size-3" />
							</button>
						</span>
					))}
				</div>
			)}

			<p className="text-xs text-slate-400 mt-4">
				Yeni bir rol eklemek, mevcut projelere otomatik bir erişim kuralı eklemez — o rolün her proje için
				hangi klasörlere erişebileceğini "Erişimler" panelinden elle tanımlamanız gerekir.
			</p>
		</div>
	)
}
