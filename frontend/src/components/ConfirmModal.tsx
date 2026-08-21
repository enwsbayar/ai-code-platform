import { TriangleAlertIcon } from "lucide-react"
import { useState } from "react"
import { useEscapeKey } from "../lib/useEscapeKey"

interface ConfirmModalProps {
	title: string
	message: string
	confirmLabel?: string
	danger?: boolean
	onClose: () => void
	onConfirm: () => Promise<void> | void
}

export function ConfirmModal({ title, message, confirmLabel = "Sil", danger = true, onClose, onConfirm }: ConfirmModalProps) {
	const [isSubmitting, setIsSubmitting] = useState(false)
	useEscapeKey(onClose)

	const handleConfirm = async () => {
		setIsSubmitting(true)
		try {
			await onConfirm()
		} finally {
			setIsSubmitting(false)
		}
	}

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
			onClick={(e) => e.target === e.currentTarget && !isSubmitting && onClose()}>
			<div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-800 dark:ring-1 dark:ring-slate-700">
				<div className="flex items-start gap-3 mb-4">
					<div
						className={
							danger
								? "flex size-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400"
								: "flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400"
						}>
						<TriangleAlertIcon className="size-4.5" />
					</div>
					<div className="min-w-0">
						<h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
						<p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{message}</p>
					</div>
				</div>

				<div className="flex justify-end gap-2">
					<button
						className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
						disabled={isSubmitting}
						onClick={onClose}
						type="button">
						İptal
					</button>
					<button
						className={
							danger
								? "rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
								: "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
						}
						disabled={isSubmitting}
						onClick={handleConfirm}
						type="button">
						{isSubmitting ? "..." : confirmLabel}
					</button>
				</div>
			</div>
		</div>
	)
}
