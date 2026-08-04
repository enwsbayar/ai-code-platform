import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"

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

const TOKEN_STORAGE_KEY = "cline_enterprise_token"
// Panel oturumu kapaninca (web panelinden cikis) Cline'in bu giris ekrani da
// otomatik geri donsun diye - saf bellek-ici bir bayrak oldugu icin (eskiden)
// panelden bagimsiz kaliyordu, hicbir zaman yeniden dogrulanmiyordu.
const SESSION_POLL_MS = 30_000

async function apiLogin(username: string, password: string): Promise<string> {
	const response = await fetch("http://localhost:8000/auth/login", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ username, password }),
	})

	if (!response.ok) {
		const data = await response.json()
		throw new Error(data.detail || "Giriş başarısız oldu.")
	}

	const data = await response.json()
	return data.access_token as string
}

async function apiCheckSession(token: string): Promise<boolean> {
	try {
		const response = await fetch("http://localhost:8000/auth/session", {
			headers: { Authorization: `Bearer ${token}` },
		})
		if (!response.ok) {
			return false
		}
		const data = await response.json()
		return Boolean(data.active)
	} catch {
		// Backend'e ulasilamiyorsa oturumu zorla kapatma - agdaki gecici bir
		// kesinti yuzunden kullaniciyi ortasindaki gorevden atmak istenmiyor.
		return true
	}
}

interface OsSessionResponse {
	access_token: string
}

// Parolasiz oto-giris: extension host bu makinenin gercek OS kullanicisini
// HTML'e gomdu (bkz. WebviewProvider.ts, window.__CLINE_OS_USERNAME__).
// Backend bunu yalnizca (a) o OS kullanicisiyla eslenmis bir hesap varsa VE
// (b) o hesabin panelde aktif bir oturumu varsa kabul ediyor (bkz.
// backend/main.py POST /auth/session-for-os-user) - eslenmemis ya da panel
// oturumu kapali oldugunda 401 doner, bu durumda normal giris ekranina dusuyoruz.
async function apiSessionForOsUser(): Promise<string | undefined> {
	const osUsername = (window as { __CLINE_OS_USERNAME__?: string }).__CLINE_OS_USERNAME__
	if (!osUsername) {
		return undefined
	}
	try {
		const response = await fetch("http://localhost:8000/auth/session-for-os-user", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ os_username: osUsername }),
		})
		if (!response.ok) {
			return undefined
		}
		const data: OsSessionResponse = await response.json()
		return data.access_token
	} catch {
		return undefined
	}
}

async function apiLogout(token: string): Promise<void> {
	try {
		await fetch("http://localhost:8000/auth/logout", {
			method: "POST",
			headers: { Authorization: `Bearer ${token}` },
		})
	} catch {
		// En-iyi-cabayla - client-side cikisi engellemez.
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
	const tokenRef = useRef<string | undefined>(undefined)

	// Acilista: daha once bu webview'da giris yapilmissa token localStorage'da
	// duruyor olabilir - hala gecerli mi (panelden cikis yapilmamis mi) diye
	// backend'e sorulur. Onceden bu adim hic yoktu, isAuthenticated her zaman
	// bellekte basliyordu (webview her yeniden acildiginda giris istiyordu ve
	// panel oturumu kapansa bile hicbir zaman kendiliginden fark etmiyordu).
	useEffect(() => {
		const stored = localStorage.getItem(TOKEN_STORAGE_KEY)
		if (!stored) {
			// Hic giris yapilmamis (bu webview'da token yok) - panelden zaten
			// giris yapilmis olabilir, OS kullanici adi uzerinden parolasiz
			// oto-giris dene. Basarisiz olursa (eslenmemis / panel oturumu
			// kapali) normal giris ekraninda kaliriz, sessizce.
			apiSessionForOsUser().then((token) => {
				if (token) {
					tokenRef.current = token
					localStorage.setItem(TOKEN_STORAGE_KEY, token)
					setIsAuthenticated(true)
				}
			})
			return
		}
		tokenRef.current = stored
		apiCheckSession(stored).then((active) => {
			if (active) {
				setIsAuthenticated(true)
			} else {
				localStorage.removeItem(TOKEN_STORAGE_KEY)
				tokenRef.current = undefined
			}
		})
	}, [])

	// Giris yapilmamisken: panelden az once giris yapilmis olabilir (biz acilista
	// bir kez denedik ama o an panel oturumu henuz yoktu) - periyodik olarak
	// tekrar oto-giris dene. Giris yapilmisken: panel oturumu kapanirsa (baska
	// bir yerden - web panelinden - cikis yapildiysa) bunu yakalayip Cline'in
	// kendi giris ekranina donmesini saglar. Iki yon de ayni 30sn'lik ritimde.
	useEffect(() => {
		if (!isAuthenticated) {
			const interval = setInterval(async () => {
				const token = await apiSessionForOsUser()
				if (token) {
					tokenRef.current = token
					localStorage.setItem(TOKEN_STORAGE_KEY, token)
					setIsAuthenticated(true)
				}
			}, SESSION_POLL_MS)
			return () => clearInterval(interval)
		}
		const interval = setInterval(async () => {
			const token = tokenRef.current
			if (!token) {
				return
			}
			const active = await apiCheckSession(token)
			if (!active) {
				localStorage.removeItem(TOKEN_STORAGE_KEY)
				tokenRef.current = undefined
				setIsAuthenticated(false)
				setError("Panel oturumu sonlandırıldı - tekrar giriş yapın.")
			}
		}, SESSION_POLL_MS)
		return () => clearInterval(interval)
	}, [isAuthenticated])

	const login = useCallback(async (username: string, password: string) => {
		setIsLoading(true)
		setError(undefined)
		try {
			const token = await apiLogin(username, password)
			tokenRef.current = token
			localStorage.setItem(TOKEN_STORAGE_KEY, token)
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
		// Iki yonlu: Cline tarafindan cikis yapmak paneldeki oturumu da kapatir
		// (ayni /auth/logout ucu), boylece hangi tariftan cikis yapilirsa
		// yapilsin ikisi de birlikte kilitlenir.
		if (tokenRef.current) {
			apiLogout(tokenRef.current)
		}
		localStorage.removeItem(TOKEN_STORAGE_KEY)
		tokenRef.current = undefined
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
