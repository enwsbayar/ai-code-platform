import { useEffect, useState } from "react"

// Tarayicinin Fullscreen API'siyle bir eleman (orn. canvas) tam ekran yapildiginda,
// o elemanin DISINDA render edilen her sey (modallar, toast bildirimleri) tarayici
// tarafindan gizlenir - App/ManagerDashboard seviyesindeki modallar bu yuzden
// fullscreen'de hic gorunmuyordu. Bu hook, o anki fullscreen elemanini (yoksa null)
// dondurur - cagiran taraf modalini/toast'unu bu elemana portal'layarak (React
// createPortal) gorunur tutabilir.
export function useFullscreenElement(): Element | null {
	const [element, setElement] = useState<Element | null>(document.fullscreenElement)
	useEffect(() => {
		const handler = () => setElement(document.fullscreenElement)
		document.addEventListener("fullscreenchange", handler)
		return () => document.removeEventListener("fullscreenchange", handler)
	}, [])
	return element
}
