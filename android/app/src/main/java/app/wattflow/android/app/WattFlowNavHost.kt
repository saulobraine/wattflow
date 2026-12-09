package app.wattflow.android.app

import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import app.wattflow.android.ui.automations.AutomationsScreen
import app.wattflow.android.ui.dashboard.DashboardScreen
import app.wattflow.android.ui.login.LoginScreen
import app.wattflow.android.ui.push.PushViewModel
import app.wattflow.android.ui.register.RegisterScreen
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

    /** Padrao do destino de login com pre-preenchimento pos-cadastro (M7). */
    const val LOGIN_PATTERN = "login?prefillEmail={prefillEmail}&registered={registered}"
    const val DASHBOARD = "dashboard"
    const val AUTOMATIONS = "automations"
    const val STATISTICS = "statistics"
    const val SETTINGS = "settings"
    const val APPLIANCES = "appliances"
    const val PROFILE = "profile"
    const val REGISTER = "register"
}

@Composable
fun WattFlowNavHost() {
    val navController = rememberNavController()
    val pushViewModel: PushViewModel = hiltViewModel()
    val pendingRoute by pushViewModel.pendingRoute.collectAsStateWithLifecycle()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    // Toque na notificacao (M7): consome a rota pendente somente na area
    // autenticada (splash/login seguram o pendente ate o Dashboard nascer).
    LaunchedEffect(pendingRoute, currentRoute) {
        val route = pendingRoute ?: return@LaunchedEffect
        val authenticatedArea = setOf(
            WattFlowRoutes.DASHBOARD,
            WattFlowRoutes.AUTOMATIONS,
            WattFlowRoutes.STATISTICS,
            WattFlowRoutes.SETTINGS,
            WattFlowRoutes.APPLIANCES,
            WattFlowRoutes.PROFILE
        )
        if (currentRoute !in authenticatedArea) return@LaunchedEffect
        pushViewModel.consumePendingRoute()
        if (route != WattFlowRoutes.DASHBOARD && route != currentRoute) {
            navController.navigate(route) { launchSingleTop = true }
        }
    }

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
        composable(
            route = WattFlowRoutes.LOGIN_PATTERN,
            arguments = listOf(
                navArgument("prefillEmail") {
                    type = NavType.StringType
                    defaultValue = ""
                },
                navArgument("registered") {
                    type = NavType.BoolType
                    defaultValue = false
                }
            )
        ) { entry ->
            LoginScreen(
                onAuthenticated = {
                    navController.navigate(WattFlowRoutes.DASHBOARD) {
                        popUpTo(WattFlowRoutes.LOGIN_PATTERN) { inclusive = true }
                        launchSingleTop = true
                    }
                },
                onOpenRegister = {
                    navController.navigate(WattFlowRoutes.REGISTER) {
                        launchSingleTop = true
                    }
                },
                prefillEmail = entry.arguments?.getString("prefillEmail").orEmpty(),
                registeredNotice = entry.arguments?.getBoolean("registered") ?: false
            )
        }
        composable(WattFlowRoutes.REGISTER) {
            RegisterScreen(
                onBack = { navController.popBackStack() },
                onRegisteredToLogin = { email ->
                    navController.navigate(
                        "${WattFlowRoutes.LOGIN}?prefillEmail=${Uri.encode(email)}&registered=true"
                    ) {
                        popUpTo(WattFlowRoutes.LOGIN_PATTERN) { inclusive = false }
                        launchSingleTop = true
                    }
                },
                onSessionEstablished = {
                    navController.navigate(WattFlowRoutes.DASHBOARD) {
                        popUpTo(navController.graph.id) { inclusive = true }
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
