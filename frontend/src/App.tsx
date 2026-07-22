import { AuthProvider, useAuth } from "./context/AuthContext"
import { DeveloperDashboard } from "./pages/DeveloperDashboard"
import { LoginPage } from "./pages/LoginPage"
import { ManagerDashboard } from "./pages/ManagerDashboard"

function AppContent() {
	const { user } = useAuth()

	if (!user) {
		return <LoginPage />
	}

	if (user.roleName === "manager") {
		return <ManagerDashboard />
	}

	return <DeveloperDashboard />
}

function App() {
	return (
		<AuthProvider>
			<AppContent />
		</AuthProvider>
	)
}

export default App
