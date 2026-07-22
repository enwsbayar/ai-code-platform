import { LoaderCircleIcon, LockIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface LoginViewProps {
	isLoading: boolean
	error: string | undefined
	onLogin: (username: string, password: string) => void
	onGoToSetPassword: (prefillEmail: string, mode: "create" | "reset") => void
}

const LoginView = ({ isLoading, error, onLogin, onGoToSetPassword }: LoginViewProps) => {
	const [username, setUsername] = useState("")
	const [password, setPassword] = useState("")

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		onLogin(username, password)
	}

	return (
		<div className="fixed inset-0 p-0 flex flex-col w-full">
			<div className="h-full px-5 xs:mx-10 overflow-auto flex flex-col gap-4 items-center justify-center">
				<div className="flex size-16 items-center justify-center rounded-full bg-button-background/10">
					<LockIcon className="size-7 text-button-background" strokeWidth={1.5} />
				</div>
				<h2 className="text-lg font-semibold p-0 m-0">Kurumsal Giriş</h2>
				<p className="text-foreground/70 text-sm text-center m-0 max-w-sm">
					Devam etmek için kurum kullanıcı adınız ve şifrenizle giriş yapın.
				</p>

				<form className="flex w-full max-w-lg flex-col gap-4 mt-2" onSubmit={handleSubmit}>
					<div className="flex flex-col gap-1.5">
						<Label htmlFor="username">Kullanıcı adı</Label>
						<Input
							autoFocus
							disabled={isLoading}
							id="username"
							onChange={(e) => setUsername(e.target.value)}
							placeholder="ad.soyad"
							type="text"
							value={username}
						/>
					</div>

					<div className="flex flex-col gap-1.5">
						<Label htmlFor="password">Şifre</Label>
						<Input
							disabled={isLoading}
							id="password"
							onChange={(e) => setPassword(e.target.value)}
							placeholder="••••••••"
							type="password"
							value={password}
						/>
					</div>

					{error && <p className="text-error text-sm m-0">{error}</p>}

					<Button className="w-full rounded-xs mt-1" disabled={isLoading} type="submit">
						{isLoading && <LoaderCircleIcon className="mr-2 size-4 animate-spin" />}
						{isLoading ? "Giriş yapılıyor..." : "Giriş Yap"}
					</Button>

					<div className="flex w-full items-center justify-center gap-3 text-xs mt-1">
						<button
							className="text-button-background hover:underline disabled:opacity-50"
							disabled={isLoading}
							onClick={() => onGoToSetPassword(username, "create")}
							type="button">
							Hesap Oluştur
						</button>
						<span className="text-foreground/30">•</span>
						<button
							className="text-button-background hover:underline disabled:opacity-50"
							disabled={isLoading}
							onClick={() => onGoToSetPassword(username, "reset")}
							type="button">
							Şifremi Unuttum
						</button>
					</div>
				</form>
			</div>
		</div>
	)
}

export default LoginView
