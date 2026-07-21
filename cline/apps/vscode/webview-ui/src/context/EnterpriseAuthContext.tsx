import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react"

interface EnterpriseAuthContextType {
	isAuthenticated: boolean
	isLoading: boolean
	error: string | undefined
	login: (username: string, password: string) => Promise<void>
	logout: () => void
}

const EnterpriseAuthContext = createContext<EnterpriseAuthContextType | undefined>(undefined)

async function apiLogin(username: string, password: string): Promise<void> {
	const response = await fetch("http://localhost:8000/auth/login", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ username, password }),
	})

	if (!response.ok) {
		const data = await response.json()
		throw new Error(data.detail || "Giriş başarısız oldu.")
	}
}

export function EnterpriseAuthProvider({ children }: { children: ReactNode }) {
	const [isAuthenticated, setIsAuthenticated] = useState(false)
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)

	const login = useCallback(async (username: string, password: string) => {
		setIsLoading(true)
		setError(undefined)
		try {
			await apiLogin(username, password)
			setIsAuthenticated(true)
		} catch (err) {
			setError(err instanceof Error ? err.message : "Giriş başarısız oldu.")
			setIsAuthenticated(false)
		} finally {
			setIsLoading(false)
		}
	}, [])

	const logout = useCallback(() => {
		setIsAuthenticated(false)
		setError(undefined)
	}, [])

	const value = useMemo(
		() => ({ isAuthenticated, isLoading, error, login, logout }),
		[isAuthenticated, isLoading, error, login, logout],
	)

	return <EnterpriseAuthContext.Provider value={value}>{children}</EnterpriseAuthContext.Provider>
}

export function useEnterpriseAuth(): EnterpriseAuthContextType {
	const context = useContext(EnterpriseAuthContext)
	if (!context) {
		throw new Error("useEnterpriseAuth must be used within an EnterpriseAuthProvider")
	}
	return context
}
