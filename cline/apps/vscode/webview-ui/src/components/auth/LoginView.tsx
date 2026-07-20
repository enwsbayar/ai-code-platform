import { LoaderCircleIcon, LockIcon, ShieldCheckIcon, UserIcon } from "lucide-react"
import { useState } from "react"

interface LoginViewProps {
	isLoading: boolean
	error: string | undefined
	onLogin: (username: string, password: string) => void
}

const LoginView = ({ isLoading, error, onLogin }: LoginViewProps) => {
	const [username, setUsername] = useState("")
	const [password, setPassword] = useState("")
	const [rememberMe, setRememberMe] = useState(true)

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		onLogin(username, password)
	}

	return (
		<div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-[#0b0c0e] p-6">
			{/* ambient background blobs */}
			<div className="pointer-events-none absolute -left-20 -top-20 size-64 rounded-full bg-white/[0.04] blur-3xl" />
			<div className="pointer-events-none absolute -bottom-24 -right-16 size-72 rounded-full bg-white/[0.03] blur-3xl" />

			<form
				className="relative flex w-full max-w-[280px] flex-col items-center rounded-[20px] border border-white/10 bg-gradient-to-br from-white/[0.055] to-white/[0.015] px-6 py-8 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl"
				onSubmit={handleSubmit}>
				{/* edge light streaks */}
				<div className="pointer-events-none absolute left-[-1px] top-[18%] h-[34%] w-[2px] rounded bg-gradient-to-b from-transparent via-white/55 to-transparent blur-[1px]" />
				<div className="pointer-events-none absolute right-[-1px] top-[18%] h-[34%] w-[2px] rounded bg-gradient-to-b from-transparent via-white/55 to-transparent blur-[1px]" />

				<div className="mb-6 flex size-16 items-center justify-center rounded-full border border-white/35 shadow-[0_0_22px_rgba(255,255,255,0.12),inset_0_0_14px_rgba(255,255,255,0.06)]">
					<ShieldCheckIcon className="size-7 text-white/90" strokeWidth={1.5} />
				</div>

				<h2 className="m-0 mb-1 text-center text-[15px] font-semibold text-white/90">Kurumsal Giriş</h2>
				<p className="m-0 mb-6 text-center text-xs text-white/50">Devam etmek için giriş yapın</p>

				<div className="mb-3 flex w-full items-center gap-2.5 rounded-[10px] border border-white/10 bg-black/35 px-3.5 py-2.5">
					<UserIcon className="size-4 shrink-0 text-white/55" strokeWidth={1.6} />
					<input
						autoFocus
						className="w-full bg-transparent text-[13px] text-white/90 placeholder:text-white/40 focus:outline-none"
						disabled={isLoading}
						onChange={(e) => setUsername(e.target.value)}
						placeholder="Kullanıcı adı"
						type="text"
						value={username}
					/>
				</div>

				<div className="mb-3 flex w-full items-center gap-2.5 rounded-[10px] border border-white/10 bg-black/35 px-3.5 py-2.5">
					<LockIcon className="size-4 shrink-0 text-white/55" strokeWidth={1.6} />
					<input
						className="w-full bg-transparent text-[13px] text-white/90 placeholder:text-white/40 focus:outline-none"
						disabled={isLoading}
						onChange={(e) => setPassword(e.target.value)}
						placeholder="••••••••"
						type="password"
						value={password}
					/>
				</div>

				<div className="mb-5 flex w-full items-center justify-between text-[11px] text-white/60">
					<label className="flex cursor-pointer items-center gap-1.5">
						<input
							checked={rememberMe}
							className="size-3 accent-white/70"
							onChange={(e) => setRememberMe(e.target.checked)}
							type="checkbox"
						/>
						Beni hatırla
					</label>
					<span className="italic text-white/45">Şifremi unuttum?</span>
				</div>

				{error && <p className="mb-3 w-full text-center text-xs text-error">{error}</p>}

				<button
					className="w-full rounded-[10px] border border-white/15 bg-gradient-to-b from-[#2c2d31] to-[#17181a] py-3 text-center font-mono text-[11px] tracking-[0.18em] text-white/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_20px_-8px_rgba(0,0,0,0.6)] disabled:opacity-50"
					disabled={isLoading}
					type="submit">
					{isLoading ? (
						<span className="inline-flex items-center gap-2">
							<LoaderCircleIcon className="size-3.5 animate-spin" />
							GİRİŞ YAPILIYOR
						</span>
					) : (
						"GİRİŞ YAP"
					)}
				</button>
			</form>
		</div>
	)
}

export default LoginView
