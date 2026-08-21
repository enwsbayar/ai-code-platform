import { CheckCircle2Icon, InfoIcon, XCircleIcon, XIcon } from "lucide-react"
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useFullscreenElement } from "../lib/useFullscreenElement"

type ToastKind = "success" | "error" | "info"

interface ToastItem {
	id: number
	kind: ToastKind
	message: string
}

interface ToastContextType {
	showToast: (message: string, kind?: ToastKind) => void
}

const ToastContext = createContext<ToastContextType | undefined>(undefined)

const AUTO_DISMISS_MS = 4000

const KIND_STYLES: Record<ToastKind, { icon: typeof CheckCircle2Icon; className: string }> = {
	success: {
		icon: CheckCircle2Icon,
		className: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
	},
	error: {
		icon: XCircleIcon,
		className: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
	},
	info: {
		icon: InfoIcon,
		className: "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",
	},
}

export function ToastProvider({ children }: { children: ReactNode }) {
	const [toasts, setToasts] = useState<ToastItem[]>([])
	const nextId = useRef(1)
	// Bir eleman (orn. canvas) tam ekrandaysa, toast'lar bu elemanin DISINDA
	// render edildigi icin tarayici tarafindan gizleniyordu (kullanicinin
	// bildirdigi sorun) - fullscreen aktifken toast container'i dogrudan o
	// elemana portal'liyoruz, degilse normal sekilde body'ye (document.body
	// yerine burada zaten normal DOM konumunda kaliyor).
	const fullscreenElement = useFullscreenElement()

	const dismiss = useCallback((id: number) => {
		setToasts((prev) => prev.filter((t) => t.id !== id))
	}, [])

	const showToast = useCallback(
		(message: string, kind: ToastKind = "info") => {
			const id = nextId.current++
			setToasts((prev) => [...prev, { id, kind, message }])
			setTimeout(() => dismiss(id), AUTO_DISMISS_MS)
		},
		[dismiss],
	)

	const toastContainer = (
		<div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col gap-2">
			{toasts.map((t) => {
				const { icon: Icon, className } = KIND_STYLES[t.kind]
				return (
					<div
						className={`toast-enter pointer-events-auto flex w-80 items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm shadow-lg ${className}`}
						key={t.id}>
						<Icon className="size-4.5 mt-0.5 shrink-0" />
						<p className="min-w-0 flex-1">{t.message}</p>
						<button
							className="shrink-0 opacity-60 hover:opacity-100"
							onClick={() => dismiss(t.id)}
							type="button">
							<XIcon className="size-3.5" />
						</button>
					</div>
				)
			})}
		</div>
	)

	return (
		<ToastContext.Provider value={{ showToast }}>
			{children}
			{fullscreenElement ? createPortal(toastContainer, fullscreenElement) : toastContainer}
		</ToastContext.Provider>
	)
}

export function useToast(): ToastContextType {
	const context = useContext(ToastContext)
	if (!context) {
		throw new Error("useToast must be used within a ToastProvider")
	}
	return context
}
