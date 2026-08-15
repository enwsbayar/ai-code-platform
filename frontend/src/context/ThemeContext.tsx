import { createContext, type ReactNode, useContext, useEffect, useState } from "react"

type Theme = "light" | "dark"

interface ThemeContextType {
	theme: Theme
	toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)

const STORAGE_KEY = "cline_panel_theme"

function loadStoredTheme(): Theme {
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		if (raw === "light" || raw === "dark") {
			return raw
		}
	} catch {
		// localStorage erisilemez olabilir - varsayilana dus
	}
	return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

export function ThemeProvider({ children }: { children: ReactNode }) {
	const [theme, setTheme] = useState<Theme>(loadStoredTheme)

	useEffect(() => {
		document.documentElement.classList.toggle("dark", theme === "dark")
		try {
			localStorage.setItem(STORAGE_KEY, theme)
		} catch {
			// yazilamiyorsa sessizce gec - sadece bu oturumda tema hatirlanmaz
		}
	}, [theme])

	const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"))

	return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextType {
	const context = useContext(ThemeContext)
	if (!context) {
		throw new Error("useTheme must be used within a ThemeProvider")
	}
	return context
}
