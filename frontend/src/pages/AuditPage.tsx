import { LoaderCircleIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { api, type AuditLogEntry } from "../lib/api"

export function AuditPage({ token }: { token: string }) {
	const [entries, setEntries] = useState<AuditLogEntry[]>([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | undefined>(undefined)

	useEffect(() => {
		setIsLoading(true)
		api
			.auditLog(token)
			.then(setEntries)
			.catch((err) => setError(err instanceof Error ? err.message : "Audit kayıtları alınamadı."))
			.finally(() => setIsLoading(false))
	}, [token])

	if (isLoading) {
		return (
			<div className="flex justify-center py-12">
				<LoaderCircleIcon className="size-5 animate-spin text-slate-400" />
			</div>
		)
	}

	if (error) {
		return <p className="text-sm text-red-600">{error}</p>
	}

	if (entries.length === 0) {
		return (
			<p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400">
				Henüz audit kaydı yok.
			</p>
		)
	}

	return (
		<div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
			<table className="w-full text-left text-xs">
				<thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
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
						<tr className="border-b border-slate-100 last:border-0" key={e.id}>
							<td className="px-3 py-2 text-slate-500">{new Date(e.ts).toLocaleString("tr-TR")}</td>
							<td className="px-3 py-2 text-slate-700">{e.event_type}</td>
							<td className="px-3 py-2 text-slate-700">{e.tool_name ?? "—"}</td>
							<td className="max-w-xs truncate px-3 py-2 text-slate-700" title={e.file_path ?? e.query_text ?? ""}>
								{e.file_path ?? e.query_text ?? "—"}
							</td>
							<td className="px-3 py-2">
								<span
									className={
										e.result === "ok" || e.result === "allowed"
											? "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700"
											: "rounded-full bg-red-100 px-2 py-0.5 text-red-700"
									}>
									{e.result ?? "—"}
								</span>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	)
}
