import { ArrowLeftIcon, KeyRoundIcon, LoaderCircleIcon, LockIcon, UserPlusIcon } from "lucide-react"
import { useState } from "react"
import { ThemeToggle } from "../components/ThemeToggle"
import { useAuth } from "../context/AuthContext"
import { api, ApiError } from "../lib/api"

const INPUT_CLASS =
	"rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
const LABEL_CLASS = "text-sm font-medium text-slate-700 dark:text-slate-300"
const ERROR_CLASS = "text-sm text-red-600 dark:text-red-400"
const SUBMIT_CLASS =
	"mt-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"

type View = "login" | "forgot" | "first-login"

function LoginView({ onForgot, onFirstLogin }: { onForgot: () => void; onFirstLogin: () => void }) {
	const { login, isLoading, error } = useAuth()
	const [username, setUsername] = useState("")
	const [password, setPassword] = useState("")

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		login(username, password)
	}

	return (
		<>
			<form className="flex flex-col gap-4" onSubmit={handleSubmit}>
				<div className="flex flex-col gap-1.5">
					<label className={LABEL_CLASS} htmlFor="username">
						Kullanıcı adı
					</label>
					<input
						autoFocus
						className={INPUT_CLASS}
						disabled={isLoading}
						id="username"
						onChange={(e) => setUsername(e.target.value)}
						placeholder="name@company.com"
						type="text"
						value={username}
					/>
				</div>

				<div className="flex flex-col gap-1.5">
					<label className={LABEL_CLASS} htmlFor="password">
						Şifre
					</label>
					<input
						className={INPUT_CLASS}
						disabled={isLoading}
						id="password"
						onChange={(e) => setPassword(e.target.value)}
						placeholder="••••••••"
						type="password"
						value={password}
					/>
				</div>

				{error && <p className={ERROR_CLASS}>{error}</p>}

				<button className={SUBMIT_CLASS} disabled={isLoading} type="submit">
					{isLoading ? (
						<span className="inline-flex items-center gap-2 justify-center w-full">
							<LoaderCircleIcon className="size-4 animate-spin" />
							Giriş yapılıyor...
						</span>
					) : (
						"Giriş Yap"
					)}
				</button>
			</form>

			<div className="mt-5 flex flex-col items-center gap-2 text-sm">
				<button className="text-indigo-600 hover:underline dark:text-indigo-400" onClick={onForgot} type="button">
					Şifremi Unuttum
				</button>
				<button
					className="text-slate-500 hover:underline dark:text-slate-400"
					onClick={onFirstLogin}
					type="button">
					İlk kez mi giriş yapıyorsunuz?
				</button>
			</div>
		</>
	)
}

function ForgotPasswordView({ onBack }: { onBack: () => void }) {
	const [step, setStep] = useState<"email" | "reset">("email")
	const [email, setEmail] = useState("")
	const [code, setCode] = useState("")
	const [password, setPassword] = useState("")
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)
	const [success, setSuccess] = useState(false)

	const handleRequestCode = async (e: React.FormEvent) => {
		e.preventDefault()
		setIsSubmitting(true)
		setError(undefined)
		try {
			await api.requestCode(email.trim())
			setStep("reset")
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Kod gönderilemedi.")
		} finally {
			setIsSubmitting(false)
		}
	}

	const handleSetPassword = async (e: React.FormEvent) => {
		e.preventDefault()
		setIsSubmitting(true)
		setError(undefined)
		try {
			await api.setPassword(email.trim(), code.trim(), password)
			setSuccess(true)
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Şifre güncellenemedi.")
		} finally {
			setIsSubmitting(false)
		}
	}

	if (success) {
		return (
			<div className="flex flex-col items-center gap-4 text-center">
				<p className="text-sm text-slate-700 dark:text-slate-300">Şifreniz güncellendi. Şimdi giriş yapabilirsiniz.</p>
				<button
					className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
					onClick={onBack}
					type="button">
					Giriş ekranına dön
				</button>
			</div>
		)
	}

	return (
		<>
			<button
				className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
				onClick={onBack}
				type="button">
				<ArrowLeftIcon className="size-4" />
				Giriş ekranına dön
			</button>

			{step === "email" ? (
				<form className="flex flex-col gap-4" onSubmit={handleRequestCode}>
					<div className="flex flex-col gap-1.5">
						<label className={LABEL_CLASS} htmlFor="forgot-email">
							E-posta
						</label>
						<input
							autoFocus
							className={INPUT_CLASS}
							disabled={isSubmitting}
							id="forgot-email"
							onChange={(e) => setEmail(e.target.value)}
							placeholder="name@company.com"
							type="email"
							value={email}
						/>
					</div>

					{error && <p className={ERROR_CLASS}>{error}</p>}

					<button className={SUBMIT_CLASS} disabled={isSubmitting || !email.trim()} type="submit">
						{isSubmitting ? "Gönderiliyor..." : "Doğrulama Kodu Gönder"}
					</button>
				</form>
			) : (
				<form className="flex flex-col gap-4" onSubmit={handleSetPassword}>
					<p className="text-sm text-slate-500 dark:text-slate-400">
						<strong className="text-slate-700 dark:text-slate-200">{email}</strong> adresine gönderilen kodu ve
						yeni şifrenizi girin.
					</p>

					<div className="flex flex-col gap-1.5">
						<label className={LABEL_CLASS} htmlFor="forgot-code">
							Doğrulama kodu
						</label>
						<input
							autoFocus
							className={INPUT_CLASS}
							disabled={isSubmitting}
							id="forgot-code"
							onChange={(e) => setCode(e.target.value)}
							placeholder="123456"
							type="text"
							value={code}
						/>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className={LABEL_CLASS} htmlFor="forgot-password">
							Yeni şifre
						</label>
						<input
							className={INPUT_CLASS}
							disabled={isSubmitting}
							id="forgot-password"
							onChange={(e) => setPassword(e.target.value)}
							placeholder="••••••••"
							type="password"
							value={password}
						/>
					</div>

					{error && <p className={ERROR_CLASS}>{error}</p>}

					<button className={SUBMIT_CLASS} disabled={isSubmitting || !code.trim() || !password} type="submit">
						{isSubmitting ? "Kaydediliyor..." : "Şifreyi Güncelle"}
					</button>
				</form>
			)}
		</>
	)
}

function FirstLoginView({ onBack }: { onBack: () => void }) {
	const [step, setStep] = useState<"email" | "setup">("email")
	const [email, setEmail] = useState("")
	const [code, setCode] = useState("")
	const [password, setPassword] = useState("")
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [error, setError] = useState<string | undefined>(undefined)
	const [success, setSuccess] = useState(false)

	const handleRequestCode = async (e: React.FormEvent) => {
		e.preventDefault()
		setIsSubmitting(true)
		setError(undefined)
		try {
			await api.requestCode(email.trim())
			setStep("setup")
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Kod gönderilemedi.")
		} finally {
			setIsSubmitting(false)
		}
	}

	const handleSetup = async (e: React.FormEvent) => {
		e.preventDefault()
		setIsSubmitting(true)
		setError(undefined)
		try {
			await api.setPassword(email.trim(), code.trim(), password)
			setSuccess(true)
		} catch (err) {
			setError(err instanceof ApiError ? err.message : "Hesap kurulamadı.")
		} finally {
			setIsSubmitting(false)
		}
	}

	if (success) {
		return (
			<div className="flex flex-col items-center gap-4 text-center">
				<p className="text-sm text-slate-700 dark:text-slate-300">Hesabınız hazır. Şimdi giriş yapabilirsiniz.</p>
				<button
					className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
					onClick={onBack}
					type="button">
					Giriş ekranına dön
				</button>
			</div>
		)
	}

	return (
		<>
			<button
				className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
				onClick={onBack}
				type="button">
				<ArrowLeftIcon className="size-4" />
				Giriş ekranına dön
			</button>

			{step === "email" ? (
				<form className="flex flex-col gap-4" onSubmit={handleRequestCode}>
					<div className="flex flex-col gap-1.5">
						<label className={LABEL_CLASS} htmlFor="first-email">
							E-posta
						</label>
						<input
							autoFocus
							className={INPUT_CLASS}
							disabled={isSubmitting}
							id="first-email"
							onChange={(e) => setEmail(e.target.value)}
							placeholder="name@company.com"
							type="email"
							value={email}
						/>
					</div>

					{error && <p className={ERROR_CLASS}>{error}</p>}

					<button className={SUBMIT_CLASS} disabled={isSubmitting || !email.trim()} type="submit">
						{isSubmitting ? "Gönderiliyor..." : "Doğrulama Kodu Gönder"}
					</button>
				</form>
			) : (
				<form className="flex flex-col gap-4" onSubmit={handleSetup}>
					<p className="text-sm text-slate-500 dark:text-slate-400">
						<strong className="text-slate-700 dark:text-slate-200">{email}</strong> adresine gönderilen kodu
						girin ve şifrenizi belirleyin. Rolünüz yöneticiniz tarafından zaten atandı.
					</p>

					<div className="flex flex-col gap-1.5">
						<label className={LABEL_CLASS} htmlFor="first-code">
							Doğrulama kodu
						</label>
						<input
							autoFocus
							className={INPUT_CLASS}
							disabled={isSubmitting}
							id="first-code"
							onChange={(e) => setCode(e.target.value)}
							placeholder="123456"
							type="text"
							value={code}
						/>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className={LABEL_CLASS} htmlFor="first-password">
							Şifre belirleyin
						</label>
						<input
							className={INPUT_CLASS}
							disabled={isSubmitting}
							id="first-password"
							onChange={(e) => setPassword(e.target.value)}
							placeholder="••••••••"
							type="password"
							value={password}
						/>
					</div>

					{error && <p className={ERROR_CLASS}>{error}</p>}

					<button
						className={SUBMIT_CLASS}
						disabled={isSubmitting || !code.trim() || !password}
						type="submit">
						{isSubmitting ? "Kaydediliyor..." : "Hesabı Oluştur"}
					</button>
				</form>
			)}
		</>
	)
}

const VIEW_META: Record<View, { icon: typeof LockIcon; title: string; subtitle: string }> = {
	login: { icon: LockIcon, title: "Kurumsal Giriş", subtitle: "Yönetim paneline erişmek için giriş yapın." },
	forgot: { icon: KeyRoundIcon, title: "Şifremi Unuttum", subtitle: "E-postanıza gönderilecek kodla şifrenizi sıfırlayın." },
	"first-login": { icon: UserPlusIcon, title: "Hesap Kurulumu", subtitle: "İlk kez giriş yapıyorsanız hesabınızı burada kurun." },
}

export function LoginPage() {
	const [view, setView] = useState<View>("login")
	const meta = VIEW_META[view]
	const Icon = meta.icon

	return (
		<div className="min-h-screen w-full flex items-center justify-center bg-slate-100 px-4 dark:bg-slate-900">
			<div className="absolute right-4 top-4">
				<ThemeToggle />
			</div>
			<div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-700 dark:bg-slate-800">
				<div className="flex flex-col items-center gap-1 mb-6">
					<div className="flex size-14 items-center justify-center rounded-full bg-indigo-50 mb-2 dark:bg-indigo-950">
						<Icon className="size-6 text-indigo-600 dark:text-indigo-400" strokeWidth={1.5} />
					</div>
					<h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{meta.title}</h1>
					<p className="text-sm text-slate-500 text-center dark:text-slate-400">{meta.subtitle}</p>
				</div>

				{view === "login" && (
					<LoginView onFirstLogin={() => setView("first-login")} onForgot={() => setView("forgot")} />
				)}
				{view === "forgot" && <ForgotPasswordView onBack={() => setView("login")} />}
				{view === "first-login" && <FirstLoginView onBack={() => setView("login")} />}
			</div>
		</div>
	)
}
