import { KeyIcon, LoaderCircleIcon, MailIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface SetPasswordViewProps {
	mode: "create" | "reset"
	prefillEmail: string
	isLoading: boolean
	error: string | undefined
	onRequestCode: (email: string) => Promise<{ success: boolean; currentRoleName?: string }>
	onSetPassword: (email: string, code: string, password: string) => void
	onBack: () => void
}

const SetPasswordView = ({
	mode,
	prefillEmail,
	isLoading,
	error,
	onRequestCode,
	onSetPassword,
	onBack,
}: SetPasswordViewProps) => {
	const [step, setStep] = useState<"email" | "verify">("email")
	const [email, setEmail] = useState(prefillEmail)
	const [code, setCode] = useState("")
	const [password, setPassword] = useState("")
	const [confirmPassword, setConfirmPassword] = useState("")
	const [validationError, setValidationError] = useState<string | undefined>(undefined)

	const isCreate = mode === "create"

	const handleRequestCode = async (e: React.FormEvent) => {
		e.preventDefault()
		if (!email.trim()) {
			setValidationError("Kullanıcı adı boş bırakılamaz.")
			return
		}
		setValidationError(undefined)
		const result = await onRequestCode(email)
		if (result.success) {
			setStep("verify")
		}
	}

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		if (!code.trim()) {
			setValidationError("Doğrulama kodunu girin.")
			return
		}
		if (password.length < 6) {
			setValidationError("Şifre en az 6 karakter olmalıdır.")
			return
		}
		if (password !== confirmPassword) {
			setValidationError("Şifreler eşleşmiyor.")
			return
		}
		setValidationError(undefined)
		onSetPassword(email, code, password)
	}

	return (
		<div className="fixed inset-0 p-0 flex flex-col w-full">
			<div className="h-full px-5 xs:mx-10 overflow-auto flex flex-col gap-4 items-center justify-center">
				<div className="flex size-16 items-center justify-center rounded-full bg-link/10">
					{step === "email" ? (
						<MailIcon className="size-7 text-link" strokeWidth={1.5} />
					) : (
						<KeyIcon className="size-7 text-link" strokeWidth={1.5} />
					)}
				</div>
				<h2 className="text-lg font-semibold p-0 m-0">{isCreate ? "Hesap Oluştur" : "Şifremi Unuttum"}</h2>

				{step === "email" ? (
					<>
						<p className="text-foreground/70 text-sm text-center m-0 max-w-sm">
							Kurum kullanıcı adınızı girin, e-postanıza bir doğrulama kodu gönderelim.
						</p>
						<form className="flex w-full max-w-lg flex-col gap-4 mt-2" onSubmit={handleRequestCode}>
							<div className="flex flex-col gap-1.5">
								<Label htmlFor="email">Kullanıcı adı</Label>
								<Input
									autoFocus
									disabled={isLoading}
									id="email"
									onChange={(e) => setEmail(e.target.value)}
									placeholder="ad.soyad"
									type="text"
									value={email}
								/>
							</div>

							{(validationError || error) && <p className="text-error text-sm m-0">{validationError || error}</p>}

							<Button className="w-full rounded-xs mt-1" disabled={isLoading} type="submit">
								{isLoading && <LoaderCircleIcon className="mr-2 size-4 animate-spin" />}
								{isLoading ? "Gönderiliyor..." : "Kod Gönder"}
							</Button>

							<button
								className="text-link hover:text-link-hover hover:underline text-xs text-center disabled:opacity-50"
								disabled={isLoading}
								onClick={onBack}
								type="button">
								Girişe geri dön
							</button>
						</form>
					</>
				) : (
					<>
						<p className="text-foreground/70 text-sm text-center m-0 max-w-sm">
							<span className="font-medium">{email}</span> adresine gönderilen kodu girin.
						</p>
						<form className="flex w-full max-w-lg flex-col gap-4 mt-2" onSubmit={handleSubmit}>
							<div className="flex flex-col gap-1.5">
								<Label htmlFor="code">Doğrulama Kodu</Label>
								<Input
									autoFocus
									disabled={isLoading}
									id="code"
									maxLength={6}
									onChange={(e) => setCode(e.target.value)}
									placeholder="000000"
									type="text"
									value={code}
								/>
							</div>

							<div className="flex flex-col gap-1.5">
								<Label htmlFor="password">Yeni Şifre</Label>
								<Input
									disabled={isLoading}
									id="password"
									onChange={(e) => setPassword(e.target.value)}
									placeholder="••••••••"
									type="password"
									value={password}
								/>
							</div>

							<div className="flex flex-col gap-1.5">
								<Label htmlFor="confirmPassword">Şifre Tekrar</Label>
								<Input
									disabled={isLoading}
									id="confirmPassword"
									onChange={(e) => setConfirmPassword(e.target.value)}
									placeholder="••••••••"
									type="password"
									value={confirmPassword}
								/>
							</div>

							{(validationError || error) && <p className="text-error text-sm m-0">{validationError || error}</p>}

							<Button className="w-full rounded-xs mt-1" disabled={isLoading} type="submit">
								{isLoading && <LoaderCircleIcon className="mr-2 size-4 animate-spin" />}
								{isLoading ? "Kaydediliyor..." : isCreate ? "Hesabı Oluştur" : "Şifremi Belirle"}
							</Button>

							<button
								className="text-link hover:text-link-hover hover:underline text-xs text-center disabled:opacity-50"
								disabled={isLoading}
								onClick={() => setStep("email")}
								type="button">
								Geri
							</button>
						</form>
					</>
				)}
			</div>
		</div>
	)
}

export default SetPasswordView
