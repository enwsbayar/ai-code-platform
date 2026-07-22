import { LoaderCircleIcon, LockIcon } from "lucide-react"
import { useState } from "react"
import { useAuth } from "../context/AuthContext"

export function LoginPage() {
	const { login, isLoading, error } = useAuth()
	const [username, setUsername] = useState("")
	const [password, setPassword] = useState("")

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		login(username, password)
	}

	return (
		<div className="min-h-screen w-full flex items-center justify-center bg-slate-100 px-4">
			<div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
				<div className="flex flex-col items-center gap-1 mb-6">
					<div className="flex size-14 items-center justify-center rounded-full bg-indigo-50 mb-2">
						<LockIcon className="size-6 text-indigo-600" strokeWidth={1.5} />
					</div>
					<h1 className="text-lg font-semibold text-slate-900">Kurumsal Giriş</h1>
					<p className="text-sm text-slate-500 text-center">Yönetim paneline erişmek için giriş yapın.</p>
				</div>

				<form className="flex flex-col gap-4" onSubmit={handleSubmit}>
					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700" htmlFor="username">
							Kullanıcı adı
						</label>
						<input
							autoFocus
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
							disabled={isLoading}
							id="username"
							onChange={(e) => setUsername(e.target.value)}
							placeholder="name@company.com"
							type="text"
							value={username}
						/>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className="text-sm font-medium text-slate-700" htmlFor="password">
							Şifre
						</label>
						<input
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
							disabled={isLoading}
							id="password"
							onChange={(e) => setPassword(e.target.value)}
							placeholder="••••••••"
							type="password"
							value={password}
						/>
					</div>

					{error && <p className="text-sm text-red-600">{error}</p>}

					<button
						className="mt-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
						disabled={isLoading}
						type="submit">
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
			</div>
		</div>
	)
}
