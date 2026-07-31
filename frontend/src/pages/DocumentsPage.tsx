import { FileTextIcon, LoaderCircleIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { api, type RagCollectionStatus } from "../lib/api"

const SOURCE_TYPE_LABELS: Record<string, string> = {
	codebase: "Kod tabanı",
	coding_standard: "Kodlama standartları",
	adr: "Mimari karar kayıtları (ADR)",
	security_rule: "Güvenlik kuralları",
	api_standard: "API standartları",
	naming_rule: "Adlandırma kuralları",
	project_document: "Diğer proje dokümanları",
}

export function DocumentsPage({ token }: { token: string }) {
	const [collections, setCollections] = useState<RagCollectionStatus[]>([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | undefined>(undefined)

	useEffect(() => {
		setIsLoading(true)
		api
			.ragStatus(token)
			.then((res) => setCollections(res.collections))
			.catch((err) => setError(err instanceof Error ? err.message : "RAG durumu alınamadı."))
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

	return (
		<div className="flex flex-col gap-2">
			{collections.map((c) => (
				<div
					className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3"
					key={c.source_type}>
					<div className="flex items-center gap-3">
						<FileTextIcon className="size-5 text-indigo-500" />
						<div>
							<p className="text-sm font-medium text-slate-800">
								{SOURCE_TYPE_LABELS[c.source_type] ?? c.source_type}
							</p>
							<p className="text-xs text-slate-400">{c.source_type}</p>
						</div>
					</div>
					<p className="text-sm font-medium text-slate-600">{c.chunk_count} chunk</p>
				</div>
			))}
		</div>
	)
}
