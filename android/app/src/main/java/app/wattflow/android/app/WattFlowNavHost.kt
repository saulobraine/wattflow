package app.wattflow.android.app

import androidx.compose.runtime.Composable
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import app.wattflow.android.ui.automations.AutomationsScreen
import app.wattflow.android.ui.dashboard.DashboardScreen
import app.wattflow.android.ui.login.LoginScreen
import app.wattflow.android.ui.splash.SplashScreen
import app.wattflow.android.ui.appliances.AppliancesScreen
import app.wattflow.android.ui.profile.ProfileScreen
import app.wattflow.android.ui.settings.SettingsScreen
import app.wattflow.android.ui.statistics.StatisticsScreen

/**
 * Navegacao do M1: splash decide pela sessao (restauracao Keystore pura),
 * login/TOTP e o glance somente-leitura. Sem rotas de escrita nem abas sem
 * destino (shell de 5 abas entra quando os destinos existirem - nada de
 * botao morto). 401 derruba a sessao no repositorio e volta ao login aqui.
 */
object WattFlowRoutes {
    const val SPLASH = "splash"
    const val LOGIN = "login"
    const val DASHBOARD = "dashboard"
    const val AUTOMATIONS = "automations"
    const val STATISTICS = "statistics"
    const val SETTINGS = "settings"
    const val APPLIANCES = "appliances"
    const val PROFILE = "profile"
}

@Composable
fun WattFlowNavHost() {
    val navController = rememberNavController()
    NavHost(
        navController = navController,
        startDestination = WattFlowRoutes.SPLASH
    ) {
        composable(WattFlowRoutes.SPLASH) {
            SplashScreen(
                onAuthenticated = {
                    navController.navigate(WattFlowRoutes.DASHBOARD) {
                        popUpTo(WattFlowRoutes.SPLASH) { inclusive = true }
                        launchSingleTop = true
                    }
                },
                onUnauthenticated = {
                    navController.navigate(WattFlowRoutes.LOGIN) {
                        popUpTo(WattFlowRoutes.SPLASH) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            )
        }
        composable(WattFlowRoutes.LOGIN) {
            LoginScreen(
                onAuthenticated = {
                    navController.navigate(WattFlowRoutes.DASHBOARD) {
                        popUpTo(WattFlowRoutes.LOGIN) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            )
        }
        composable(WattFlowRoutes.DASHBOARD) {
            DashboardScreen(
                onSessionExpired = {
                    navController.navigate(WattFlowRoutes.LOGIN) {
                        popUpTo(WattFlowRoutes.DASHBOARD) { inclusive = true }
                        launchSingleTop = true
                    }
                },
                onOpenAutomations = {
                    navController.navigate(WattFlowRoutes.AUTOMATIONS) {
                        launchSingleTop = true
                    }
                },
                onOpenStatistics = {
                    navController.navigate(WattFlowRoutes.STATISTICS) {
                        launchSingleTop = true
                    }
                },
                onOpenSettings = {
                    navController.navigate(WattFlowRoutes.SETTINGS) {
                        launchSingleTop = true
                    }
                },
                onOpenProfile = {
                    navController.navigate(WattFlowRoutes.PROFILE) {
                        launchSingleTop = true
                    }
                }
            )
        }
        composable(WattFlowRoutes.PROFILE) {
            ProfileScreen(
                onBack = { navController.popBackStack() },
                onSessionExpired = {
                    navController.navigate(WattFlowRoutes.LOGIN) {
                        popUpTo(navController.graph.id) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            )
        }
        composable(WattFlowRoutes.SETTINGS) {
            SettingsScreen(
                onBack = { navController.popBackStack() },
                onSessionExpired = {
                    navController.navigate(WattFlowRoutes.LOGIN) {
                        popUpTo(navController.graph.id) { inclusive = true }
                        launchSingleTop = true
                    }
                },
                onOpenAppliances = {
                    navController.navigate(WattFlowRoutes.APPLIANCES) {
                        launchSingleTop = true
                    }
                }
            )
        }
        composable(WattFlowRoutes.APPLIANCES) {
            AppliancesScreen(
                onBack = { navController.popBackStack() },
                onSessionExpired = {
                    navController.navigate(WattFlowRoutes.LOGIN) {
                        popUpTo(navController.graph.id) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            )
        }
        composable(WattFlowRoutes.STATISTICS) {
            StatisticsScreen(
                onBack = { navController.popBackStack() },
                onSessionExpired = {
                    navController.navigate(WattFlowRoutes.LOGIN) {
                        popUpTo(navController.graph.id) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            )
        }
        composable(WattFlowRoutes.AUTOMATIONS) {
            AutomationsScreen(
                onBack = { navController.popBackStack() },
                onSessionExpired = {
                    navController.navigate(WattFlowRoutes.LOGIN) {
                        popUpTo(navController.graph.id) { inclusive = true }
                        launchSingleTop = true
                    }
                }
            )
        }
    }
}
