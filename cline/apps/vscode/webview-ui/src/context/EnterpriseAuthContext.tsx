import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react"

interface EnterpriseAuthContextType {
	isAuthenticated: boolean
	isLoading: boolean
	error: string | undefined
	login: (username: string, password: string) => Promise<void>
	logout: () => void
}

const EnterpriseAuthContext = createContext<EnterpriseAuthContextType | undefined>(undefined)

// TODO: replace with a real call to the RBAC/JWT backend service once it exists (Faz 1).
// Should become a grpc-client call, mirroring how AccountServiceClient talks to the extension host.
async function mockLogin(username: string, password: string): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 600))
	if (!username.trim() || !password.trim()) {
		throw new Error("Kullanıcı adı ve şifre boş bırakılamaz.")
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
			await mockLogin(username, password)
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
