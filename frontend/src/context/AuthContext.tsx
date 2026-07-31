import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react"
import { api, ApiError } from "../lib/api"

interface CurrentUser {
	token: string
	roleId: number
	roleName: string
	firstName: string | null
	lastName: string | null
}

interface AuthContextType {
	user: CurrentUser | null
	isLoading: boolean
	error: string | undefined
	login: (username: string, password: string) => Promise<void>
	logout: () => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

const STORAGE_KEY = "cline_panel_user"

function loadStoredUser(): CurrentUser | null {
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		return raw ? JSON.parse(raw) : null
	} catch {
		return null
	}
}

export function AuthProvider({ children }: { children: ReactNode }) {
	const [user, setUser] = useState<CurrentUser | null>(loadStoredUser)
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)

	const login = useCallback(async (username: string, password: string) => {
		setIsLoading(true)
		setError(undefined)
		try {
			const res = await api.login(username, password)
			const nextUser: CurrentUser = {
				token: res.access_token,
				roleId: res.role_id,
				roleName: res.role_name,
				firstName: res.first_name,
				lastName: res.last_name,
			}
			localStorage.setItem(STORAGE_KEY, JSON.stringify(nextUser))
			setUser(nextUser)
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Giriş başarısız oldu.")
		} finally {
			setIsLoading(false)
		}
	}, [])

	const logout = useCallback(() => {
		// En-iyi-cabayla: backend'e ulasilamasa bile client-side cikis engellenmez.
		// Backend cagrisi panel_session_active'i false yapar - Cline'in workspace'e
		// gomulu .auth_token'i gecerliligini korur ama check_permission artik bu
		// kullaniciya ait tum yazma denemelerini reddeder (bkz. backend/main.py).
		if (user) {
			api.logout(user.token).catch(() => {})
		}
		localStorage.removeItem(STORAGE_KEY)
		setUser(null)
	}, [user])

	const value = useMemo(() => ({ user, isLoading, error, login, logout }), [user, isLoading, error, login, logout])

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextType {
	const context = useContext(AuthContext)
	if (!context) {
		throw new Error("useAuth must be used within an AuthProvider")
	}
	return context
}
