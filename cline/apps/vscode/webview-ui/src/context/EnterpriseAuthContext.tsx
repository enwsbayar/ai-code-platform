import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react"

interface EnterpriseAuthContextType {
	isAuthenticated: boolean
	isPasswordSet: boolean
	email: string
	isLoading: boolean
	error: string | undefined
	login: (username: string, password: string) => Promise<void>
	setPassword: (password: string) => Promise<void>
	logout: () => void
}

const EnterpriseAuthContext = createContext<EnterpriseAuthContextType | undefined>(undefined)

async function apiLogin(username: string, password: string): Promise<{ is_password_set: boolean }> {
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

	return await response.json()
}

async function apiSetPassword(email: string, password: string): Promise<void> {
	const response = await fetch("http://localhost:8000/auth/set-password", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ email, password }),
	})

	if (!response.ok) {
		const data = await response.json()
		throw new Error(data.detail || "Şifre belirlenemedi.")
	}
}

export function EnterpriseAuthProvider({ children }: { children: ReactNode }) {
	const [isAuthenticated, setIsAuthenticated] = useState(false)
	const [isPasswordSet, setIsPasswordSet] = useState(true)
	const [email, setEmail] = useState("")
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)

	const login = useCallback(async (username: string, password: string) => {
		setIsLoading(true)
		setError(undefined)
		try {
			const data = await apiLogin(username, password)
			setEmail(username)
			if (!data.is_password_set) {
				setIsPasswordSet(false)
				setIsAuthenticated(true)
			} else {
				setIsPasswordSet(true)
				setIsAuthenticated(true)
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : "Giriş başarısız oldu.")
			setIsAuthenticated(false)
		} finally {
			setIsLoading(false)
		}
	}, [])

	const setPassword = useCallback(async (password: string) => {
		setIsLoading(true)
		setError(undefined)
		try {
			await apiSetPassword(email, password)
			setIsPasswordSet(true)
		} catch (err) {
			setError(err instanceof Error ? err.message : "Şifre belirlenemedi.")
		} finally {
			setIsLoading(false)
		}
	}, [email])

	const logout = useCallback(() => {
		setIsAuthenticated(false)
		setIsPasswordSet(true)
		setEmail("")
		setError(undefined)
	}, [])

	const value = useMemo(
		() => ({ isAuthenticated, isPasswordSet, email, isLoading, error, login, setPassword, logout }),
		[isAuthenticated, isPasswordSet, email, isLoading, error, login, setPassword, logout],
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
