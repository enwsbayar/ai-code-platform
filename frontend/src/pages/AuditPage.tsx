import { FilterXIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { SkeletonTable } from "../components/Skeleton"
import { api, type AuditLogEntry, type Project, type UserItem } from "../lib/api"

const PAGE_SIZE = 50

export function AuditPage({ token }: { token: string }) {
	const [entries, setEntries] = useState<AuditLogEntry[]>([])
	const [users, setUsers] = useState<UserItem[]>([])
	const [projects, setProjects] = useState<Project[]>([])
	const [userId, setUserId] = useState<number | "">("")
	const [projectId, setProjectId] = useState<number | "">("")
	const [limit, setLimit] = useState(PAGE_SIZE)
	const [isLoading, setIsLoading] = useState(true)
	const [isLoadingMore, setIsLoadingMore] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)

	useEffect(() => {
		Promise.all([api.listUsers(token), api.listProjects(token)])
			.then(([u, p]) => {
				setUsers(u)
				setProjects(p)
			})
			.catch(() => {})
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token])

	// Filtre degisince sayfa boyutu sifirlanir - eski filtrenin "daha fazla
	// yukle" ile buyuttugu limit yeni filtreye tasinmasin.
	useEffect(() => {
		setLimit(PAGE_SIZE)
	}, [userId, projectId])

	useEffect(() => {
		const isFirstPage = limit === PAGE_SIZE
		if (isFirstPage) setIsLoading(true)
		else setIsLoadingMore(true)
		api
			.auditLog(token, {
				userId: userId === "" ? undefined : userId,
				projectId: projectId === "" ? undefined : projectId,
				limit,
			})
			.then(setEntries)
			.catch((err) => setError(err instanceof Error ? err.message : "Audit kayıtları alınamadı."))
			.finally(() => {
				setIsLoading(false)
				setIsLoadingMore(false)
			})
	}, [token, userId, projectId, limit])

	const hasFilters = userId !== "" || projectId !== ""
	// Backend toplam kayit sayisini dondurmuyor, "hala daha fazlasi olabilir mi"
	// icin tek isaret: donen kayit sayisi tam olarak istedigimiz limite esit mi.
	const mayHaveMore = entries.length === limit

	return (
		<div>
			<div className="flex flex-wrap items-end gap-3 mb-4">
				<div className="flex flex-col gap-1">
					<label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="audit-filter-user">
						Kullanıcı
					</label>
					<select
						className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
						id="audit-filter-user"
						onChange={(e) => setUserId(e.target.value ? Number(e.target.value) : "")}
						value={userId}>
						<option value="">Tüm kullanıcılar</option>
						{users.map((u) => (
							<option key={u.id} value={u.id}>
								{u.first_name} {u.last_name}
							</option>
						))}
					</select>
				</div>

				<div className="flex flex-col gap-1">
					<label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="audit-filter-project">
						Proje
					</label>
					<select
						className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
						id="audit-filter-project"
						onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : "")}
						value={projectId}>
						<option value="">Tüm projeler</option>
						{projects.map((p) => (
							<option key={p.id} value={p.id}>
								{p.name}
							</option>
						))}
					</select>
				</div>

				{hasFilters && (
					<button
						className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
						onClick={() => {
							setUserId("")
							setProjectId("")
						}}
						type="button">
						<FilterXIcon className="size-3.5" />
						Filtreleri temizle
					</button>
				)}
			</div>

			{isLoading ? (
				<SkeletonTable cols={5} rows={6} />
			) : error ? (
				<p className="text-sm text-red-600 dark:text-red-400">{error}</p>
			) : entries.length === 0 ? (
				<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500">
					{hasFilters ? "Bu filtrelerle eşleşen audit kaydı yok." : "Henüz audit kaydı yok."}
				</p>
			) : (
				<div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
					<table className="w-full text-left text-xs">
						<thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
							<tr>
								<th className="px-3 py-2 font-medium">Zaman</th>
								<th className="px-3 py-2 font-medium">Olay</th>
								<th className="px-3 py-2 font-medium">Araç</th>
								<th className="px-3 py-2 font-medium">Dosya / Sorgu</th>
								<th className="px-3 py-2 font-medium">Sonuç</th>
							</tr>
						</thead>
						<tbody>
							{entries.map((e) => (
								<tr className="border-b border-slate-100 last:border-0 dark:border-slate-700/60" key={e.id}>
									<td className="px-3 py-2 text-slate-500 dark:text-slate-400">
										{new Date(e.ts).toLocaleString("tr-TR")}
									</td>
									<td className="px-3 py-2 text-slate-700 dark:text-slate-200">{e.event_type}</td>
									<td className="px-3 py-2 text-slate-700 dark:text-slate-200">{e.tool_name ?? "—"}</td>
									<td
										className="max-w-xs truncate px-3 py-2 text-slate-700 dark:text-slate-200"
										title={e.file_path ?? e.query_text ?? ""}>
										{e.file_path ?? e.query_text ?? "—"}
									</td>
									<td className="px-3 py-2">
										<span
											className={
												e.result === "ok" || e.result === "allowed"
													? "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
													: "rounded-full bg-red-100 px-2 py-0.5 text-red-700 dark:bg-red-950 dark:text-red-300"
											}>
											{e.result ?? "—"}
										</span>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}

			{!isLoading && mayHaveMore && (
				<div className="flex justify-center mt-3">
					<button
						className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:border-slate-700"
						disabled={isLoadingMore}
						onClick={() => setLimit((l) => l + PAGE_SIZE)}
						type="button">
						{isLoadingMore ? "Yükleniyor..." : "Daha fazla yükle"}
					</button>
				</div>
			)}
		</div>
	)
}
