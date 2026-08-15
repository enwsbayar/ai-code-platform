import { MoonIcon, SunIcon } from "lucide-react"
import { useTheme } from "../context/ThemeContext"

export function ThemeToggle() {
	const { theme, toggleTheme } = useTheme()

	return (
		<button
			aria-label={theme === "dark" ? "Açık temaya geç" : "Koyu temaya geç"}
			className="flex size-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
			onClick={toggleTheme}
			title={theme === "dark" ? "Açık temaya geç" : "Koyu temaya geç"}
			type="button">
			{theme === "dark" ? <SunIcon className="size-4.5" /> : <MoonIcon className="size-4.5" />}
		</button>
	)
}
