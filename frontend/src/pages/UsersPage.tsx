import { LoaderCircleIcon, Trash2Icon, UserPlusIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { api, ApiError, type AssignableRole, type UserItem } from "../lib/api"

function AddUserModal({
	token,
	onClose,
	onCreated,
}: {
	token: string
	onClose: () => void
	onCreated: (u: UserItem) => void
}) {
	const [roles, setRoles] = useState<AssignableRole[]>([])
	const [email, setEmail] = useState("")
	const [firstName, setFirstName] = useState("")
	const [lastName, setLastName] = useState("")
	const [title, setTitle] = useState("")
	const [department, setDepartment] = useState("")
	const [roleName, setRoleName] = useState("")
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)

	useEffect(() => {
		api
			.allRoles(token)
			.then((r) => {
				setRoles(r)
				if (r.length > 0) {
					setRoleName(r[0].name)
				}
			})
			.catch(console.error)
	}, [token])

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
		if (!email.trim() || !firstName.trim() || !lastName.trim() || !roleName) {
			return
		}
		setIsSubmitting(true)
		setError(undefined)
		try {
			const created = await api.createUser(
				{
					email: email.trim(),
					first_name: firstName.trim(),
					last_name: lastName.trim(),
					role_name: roleName,
					title: title.trim() || undefined,
					department: department.trim() || undefined,
				},
				token,
			)
			onCreated(created)
		} catch (err) {
			setError(err instanceof Error ? err.message : "Kullanıcı oluşturulamadı.")
		} finally {
			setIsSubmitting(false)
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4">
			<div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
				<h2 className="text-base font-semibold text-slate-900 mb-1">Yeni Kullanıcı Ekle</h2>
				<p className="text-xs text-slate-500 mb-4">
					Kullanıcı, e-postasına gelecek kodla panelden kendi şifresini belirleyecek.
				</p>

				<form className="flex flex-col gap-3" onSubmit={handleSubmit}>
					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700" htmlFor="user-email">
							E-posta
						</label>
						<input
							autoFocus
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
							id="user-email"
							onChange={(e) => setEmail(e.target.value)}
							placeholder="ad.soyad@sirket.com"
							type="email"
							value={email}
						/>
					</div>

					<div className="grid grid-cols-2 gap-3">
						<div className="flex flex-col gap-1.5">
							<label className="text-sm font-medium text-slate-700" htmlFor="user-first-name">
								Ad
							</label>
							<input
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
								id="user-first-name"
								onChange={(e) => setFirstName(e.target.value)}
								type="text"
								value={firstName}
							/>
						</div>
						<div className="flex flex-col gap-1.5">
							<label className="text-sm font-medium text-slate-700" htmlFor="user-last-name">
								Soyad
							</label>
							<input
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
								id="user-last-name"
								onChange={(e) => setLastName(e.target.value)}
								type="text"
								value={lastName}
							/>
						</div>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700" htmlFor="user-role">
							Rol
						</label>
						<select
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
							id="user-role"
							onChange={(e) => setRoleName(e.target.value)}
							value={roleName}>
							{roles.map((r) => (
								<option key={r.id} value={r.name}>
									{r.name}
								</option>
							))}
						</select>
					</div>

					<div className="grid grid-cols-2 gap-3">
						<div className="flex flex-col gap-1.5">
							<label className="text-sm font-medium text-slate-700" htmlFor="user-title">
								Unvan (opsiyonel)
							</label>
							<input
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
								id="user-title"
								onChange={(e) => setTitle(e.target.value)}
								type="text"
								value={title}
							/>
						</div>
						<div className="flex flex-col gap-1.5">
							<label className="text-sm font-medium text-slate-700" htmlFor="user-department">
								Departman (opsiyonel)
							</label>
							<input
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
								id="user-department"
								onChange={(e) => setDepartment(e.target.value)}
								type="text"
								value={department}
							/>
						</div>
					</div>

					{error && <p className="text-sm text-red-600">{error}</p>}

					<div className="flex justify-end gap-2 mt-1">
						<button className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100" onClick={onClose} type="button">
							İptal
						</button>
						<button
							className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
							disabled={isSubmitting || !email.trim() || !firstName.trim() || !lastName.trim() || !roleName}
							type="submit">
							{isSubmitting ? "Oluşturuluyor..." : "Ekle"}
						</button>
					</div>
				</form>
			</div>
		</div>
	)
}

export function UsersPage({ token }: { token: string }) {
	const [users, setUsers] = useState<UserItem[]>([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | undefined>(undefined)
	const [showAddUser, setShowAddUser] = useState(false)
	const [deletingId, setDeletingId] = useState<number | null>(null)

	const handleDelete = async (u: UserItem) => {
		if (!confirm(`${u.first_name} ${u.last_name} (${u.email}) silinsin mi?`)) return
		setDeletingId(u.id)
		setError(undefined)
		try {
			await api.deleteUser(u.id, token)
			setUsers((prev) => prev.filter((x) => x.id !== u.id))
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Kullanıcı silinemedi.")
		} finally {
			setDeletingId(null)
		}
	}

	const loadUsers = () => {
		setIsLoading(true)
		api
			.listUsers(token)
			.then(setUsers)
			.catch((err) => setError(err instanceof Error ? err.message : "Kullanıcılar alınamadı."))
			.finally(() => setIsLoading(false))
	}

	useEffect(() => {
		loadUsers()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token])

	return (
		<div>
			<div className="flex items-center justify-between mb-4">
				<h2 className="text-sm font-semibold text-slate-700">Kullanıcılar</h2>
				<button
					className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
					onClick={() => setShowAddUser(true)}
					type="button">
					<UserPlusIcon className="size-4" />
					Kullanıcı Ekle
				</button>
			</div>

			{isLoading ? (
				<div className="flex justify-center py-12">
					<LoaderCircleIcon className="size-5 animate-spin text-slate-400" />
				</div>
			) : error ? (
				<p className="text-sm text-red-600">{error}</p>
			) : users.length === 0 ? (
				<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400">
					Henüz kullanıcı yok. "Kullanıcı Ekle" ile başlayın.
				</p>
			) : (
				<div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
					<table className="w-full text-left text-sm">
						<thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
							<tr>
								<th className="px-3 py-2 font-medium">Ad Soyad</th>
								<th className="px-3 py-2 font-medium">E-posta</th>
								<th className="px-3 py-2 font-medium">Rol</th>
								<th className="px-3 py-2 font-medium" />
							</tr>
						</thead>
						<tbody>
							{users.map((u) => (
								<tr className="border-b border-slate-100 last:border-0" key={u.id}>
									<td className="px-3 py-2 text-slate-800">
										{u.first_name} {u.last_name}
									</td>
									<td className="px-3 py-2 text-slate-600">{u.email}</td>
									<td className="px-3 py-2">
										<span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">{u.role_name}</span>
									</td>
									<td className="px-3 py-2 text-right">
										<button
											className="text-slate-400 hover:text-red-600 disabled:opacity-50"
											disabled={deletingId === u.id}
											onClick={() => handleDelete(u)}
											title="Kullanıcıyı sil"
											type="button">
											<Trash2Icon className="size-3.5" />
										</button>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}

			{showAddUser && (
				<AddUserModal
					onClose={() => setShowAddUser(false)}
					onCreated={() => {
						setShowAddUser(false)
						loadUsers()
					}}
					token={token}
				/>
			)}
		</div>
	)
}
