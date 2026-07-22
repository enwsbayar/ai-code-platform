import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react"

interface EnterpriseAuthContextType {
	isAuthenticated: boolean
	isLoading: boolean
	error: string | undefined
	login: (username: string, password: string) => Promise<void>
	requestCode: (email: string) => Promise<{ success: boolean; currentRoleName?: string }>
	setPassword: (email: string, code: string, password: string, role?: "frontend" | "backend") => Promise<boolean>
	logout: () => void
}

const EnterpriseAuthContext = createContext<EnterpriseAuthContextType | undefined>(undefined)

async function apiLogin(username: string, password: string): Promise<void> {
	const response = await fetch("http://localhost:8000/auth/login", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ username, password }),
	})

	if (!response.ok) {
		const data = await response.json()
		throw new Error(data.detail || "Giriş başarısız oldu.")
	}
}

async function apiRequestCode(email: string): Promise<{ role_name: string }> {
	const response = await fetch("http://localhost:8000/auth/request-code", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email }),
	})

	if (!response.ok) {
		const data = await response.json()
		throw new Error(data.detail || "Kod gönderilemedi.")
	}

	return response.json()
}

async function apiSetPassword(
	email: string,
	code: string,
	password: string,
	role?: "frontend" | "backend",
): Promise<void> {
	const response = await fetch("http://localhost:8000/auth/set-password", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email, code, password, role: role ?? null }),
	})

	if (!response.ok) {
		const data = await response.json()
		throw new Error(data.detail || "Şifre belirlenemedi.")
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

	// E-postaya 6 haneli doğrulama kodu gönderir. Hesabın mevcut rolünü de döner
	// (örn. zaten manager olan bir hesaba rol seçtirmemek için).
	const requestCode = useCallback(async (email: string) => {
		setIsLoading(true)
		setError(undefined)
		try {
			const data = await apiRequestCode(email)
			return { success: true, currentRoleName: data.role_name }
		} catch (err) {
			setError(err instanceof Error ? err.message : "Kod gönderilemedi.")
			return { success: false }
		} finally {
			setIsLoading(false)
		}
	}, [])

	// Kimlik doğrulamadan bağımsız: login ekranındaki "Hesap Oluştur" / "Şifremi Unuttum"
	// akışından, e-postaya gönderilen kod doğrulandıktan sonra çağrılır.
	const setPassword = useCallback(
		async (email: string, code: string, password: string, role?: "frontend" | "backend") => {
			setIsLoading(true)
			setError(undefined)
			try {
				await apiSetPassword(email, code, password, role)
				return true
			} catch (err) {
				setError(err instanceof Error ? err.message : "Şifre belirlenemedi.")
				return false
			} finally {
				setIsLoading(false)
			}
		},
		[],
	)

	const logout = useCallback(() => {
		setIsAuthenticated(false)
		setError(undefined)
	}, [])

	const value = useMemo(
		() => ({ isAuthenticated, isLoading, error, login, requestCode, setPassword, logout }),
		[isAuthenticated, isLoading, error, login, requestCode, setPassword, logout],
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
