import { LoaderCircleIcon, KeyIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface SetPasswordViewProps {
	email: string
	isLoading: boolean
	error: string | undefined
	onSetPassword: (password: string) => void
}

const SetPasswordView = ({ email, isLoading, error, onSetPassword }: SetPasswordViewProps) => {
	const [password, setPassword] = useState("")
	const [confirmPassword, setConfirmPassword] = useState("")
	const [validationError, setValidationError] = useState<string | undefined>(undefined)

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		if (password.length < 6) {
			setValidationError("Şifre en az 6 karakter olmalıdır.")
			return
		}
		if (password !== confirmPassword) {
			setValidationError("Şifreler eşleşmiyor.")
			return
		}
		setValidationError(undefined)
		onSetPassword(password)
	}

	return (
		<div className="fixed inset-0 p-0 flex flex-col w-full">
			<div className="h-full px-5 xs:mx-10 overflow-auto flex flex-col gap-4 items-center justify-center">
				<div className="flex size-16 items-center justify-center rounded-full bg-button-background/10">
					<KeyIcon className="size-7 text-button-background" strokeWidth={1.5} />
				</div>
				<h2 className="text-lg font-semibold p-0 m-0">Şifre Belirle</h2>
				<p className="text-foreground/70 text-sm text-center m-0 max-w-sm">
					Hoşgeldiniz! Sisteme ilk girişiniz. Lütfen şifrenizi belirleyin.
				</p>
				<p className="text-foreground/50 text-xs text-center m-0">{email}</p>

				<form className="flex w-full max-w-lg flex-col gap-4 mt-2" onSubmit={handleSubmit}>
					<div className="flex flex-col gap-1.5">
						<Label htmlFor="password">Yeni Şifre</Label>
						<Input
							autoFocus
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

					{(validationError || error) && (
						<p className="text-error text-sm m-0">{validationError || error}</p>
					)}

					<Button className="w-full rounded-xs mt-1" disabled={isLoading} type="submit">
						{isLoading && <LoaderCircleIcon className="mr-2 size-4 animate-spin" />}
						{isLoading ? "Kaydediliyor..." : "Şifremi Belirle"}
					</Button>
				</form>
			</div>
		</div>
	)
}

export default SetPasswordView
