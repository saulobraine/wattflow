package app.wattflow.android.core.di

import app.wattflow.android.BuildConfig
import app.wattflow.android.core.network.AuthHeaderInterceptor
import app.wattflow.android.core.network.IdempotencyKeyInterceptor
import app.wattflow.android.core.network.OkHttpTelemetrySseClient
import app.wattflow.android.core.network.TelemetrySseClient
import app.wattflow.android.core.network.TokenAuthenticator
import app.wattflow.android.core.security.KeystoreTokenStore
import app.wattflow.android.core.security.TokenStore
import app.wattflow.android.core.time.SystemWattFlowClock
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.api.AppliancesApi
import app.wattflow.android.data.remote.api.ProfileApi
import app.wattflow.android.core.push.DataStorePushInstallStore
import app.wattflow.android.core.push.FirebasePushTokenProvider
import app.wattflow.android.core.push.PushInstallStore
import app.wattflow.android.core.push.PushTokenProvider
import app.wattflow.android.data.remote.api.PushApi
import app.wattflow.android.data.remote.api.SyncApi
import app.wattflow.android.data.remote.api.AutomationsApi
import app.wattflow.android.data.remote.api.ControlApi
import app.wattflow.android.data.remote.api.SettingsApi
import app.wattflow.android.data.remote.api.StatisticsApi
import app.wattflow.android.data.remote.api.TelemetryApi
import app.wattflow.android.data.repository.SessionRepository
import android.content.Context
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.inject.Named
import javax.inject.Provider
import javax.inject.Singleton
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    private val json: Json = Json {
        ignoreUnknownKeys = true
        // Nulos omitidos no envio: `expectedUpdatedAt: null` seria rejeitado
        // pelo zod do servidor (string opcional nao aceita null no M3).
        explicitNulls = false
    }

    private fun normalizeBaseUrl(rawBaseUrl: String): String {
        return if (rawBaseUrl.endsWith("/")) rawBaseUrl else "$rawBaseUrl/"
    }

    private fun buildRetrofit(baseUrl: String, client: OkHttpClient): Retrofit {
        return Retrofit.Builder()
            .baseUrl(normalizeBaseUrl(baseUrl))
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
    }

    private fun plainClientBuilder(): OkHttpClient.Builder {
        return OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
    }

    @Provides
    @Singleton
    fun provideTokenStore(@ApplicationContext context: Context): TokenStore {
        return KeystoreTokenStore(context)
    }

    @Provides
    @Singleton
    fun provideAuthHeaderInterceptor(tokenStore: TokenStore): AuthHeaderInterceptor {
        return AuthHeaderInterceptor(tokenStore)
    }

    @Provides
    @Singleton
    fun provideIdempotencyKeyInterceptor(): IdempotencyKeyInterceptor {
        return IdempotencyKeyInterceptor()
    }

    @Provides
    @Singleton
    fun provideWattFlowClock(): WattFlowClock {
        return SystemWattFlowClock()
    }

    @Provides
    @Singleton
    fun provideRandom(): Random {
        return Random.Default
    }

    /**
     * Escopo de app dos repositorios singleton (SSE/polling): vida propria,
     * cancelado somente por stop explicito do repositorio, nunca pela tela.
     */
    @Provides
    @Singleton
    @Named("appScope")
    fun provideAppScope(): CoroutineScope {
        return CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }

    @Provides
    @Singleton
    @Named("telemetryStreamUrl")
    fun provideTelemetryStreamUrl(): String {
        return normalizeBaseUrl(BuildConfig.BASE_URL) + "api/telemetry/stream"
    }

    /**
     * API usada pelo login/refresh: cliente OkHttp limpo (sem interceptors nem
     * authenticator) para login e `/refresh` nunca ganharem Bearer velho nem recursarem.
     */
    @Provides
    @Singleton
    @Named("refresh")
    fun provideRefreshApi(): AuthApi {
        return buildRetrofit(BuildConfig.BASE_URL, plainClientBuilder().build())
            .create(AuthApi::class.java)
    }

    @Provides
    @Singleton
    fun provideTokenAuthenticator(
        tokenStore: TokenStore,
        @Named("refresh") refreshApi: AuthApi,
        sessionRepositoryProvider: Provider<SessionRepository>
    ): TokenAuthenticator {
        // N5: callback ligado a limpeza terminal central. Provider quebra o
        // ciclo (SessionRepository depende da API autenticada, que depende
        // deste authenticator); o get() so acontece no evento, com o grafo pronto.
        return TokenAuthenticator(tokenStore, refreshApi) {
            sessionRepositoryProvider.get().clearSession()
        }
    }

    @Provides
    @Singleton
    fun provideOkHttpClient(
        authHeaderInterceptor: AuthHeaderInterceptor,
        idempotencyKeyInterceptor: IdempotencyKeyInterceptor,
        tokenAuthenticator: TokenAuthenticator
    ): OkHttpClient {
        return plainClientBuilder()
            .addInterceptor(authHeaderInterceptor)
            .addInterceptor(idempotencyKeyInterceptor)
            .authenticator(tokenAuthenticator)
            .build()
    }

    @Provides
    @Singleton
    fun provideAuthApi(client: OkHttpClient): AuthApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(AuthApi::class.java)
    }

    @Provides
    @Singleton
    fun provideTelemetryApi(client: OkHttpClient): TelemetryApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(TelemetryApi::class.java)
    }

    @Provides
    @Singleton
    fun provideAutomationsApi(client: OkHttpClient): AutomationsApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(AutomationsApi::class.java)
    }

    @Provides
    @Singleton
    fun provideControlApi(client: OkHttpClient): ControlApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(ControlApi::class.java)
    }

    @Provides
    @Singleton
    fun provideStatisticsApi(client: OkHttpClient): StatisticsApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(StatisticsApi::class.java)
    }

    @Provides
    @Singleton
    fun provideSettingsApi(client: OkHttpClient): SettingsApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(SettingsApi::class.java)
    }

    @Provides
    @Singleton
    fun provideAppliancesApi(client: OkHttpClient): AppliancesApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(AppliancesApi::class.java)
    }

    @Provides
    @Singleton
    fun provideProfileApi(client: OkHttpClient): ProfileApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(ProfileApi::class.java)
    }

    @Provides
    @Singleton
    fun provideSyncApi(client: OkHttpClient): SyncApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(SyncApi::class.java)
    }

    @Provides
    @Singleton
    fun providePushApi(client: OkHttpClient): PushApi {
        return buildRetrofit(BuildConfig.BASE_URL, client).create(PushApi::class.java)
    }

    @Provides
    @Singleton
    fun providePushInstallStore(@ApplicationContext context: Context): PushInstallStore {
        return DataStorePushInstallStore(context)
    }

    @Provides
    @Singleton
    fun providePushTokenProvider(@ApplicationContext context: Context): PushTokenProvider {
        return FirebasePushTokenProvider(context)
    }

    @Provides
    @Singleton
    fun provideAppVersion(): String {
        return BuildConfig.VERSION_NAME
    }

    /**
     * Gerador de chave de idempotencia por intencao (M2/SEN-06): o ViewModel
     * chama uma vez por intencao nova; em testes, um contador deterministico.
     */
    @Provides
    @Singleton
    fun provideIntentIdGenerator(): () -> String {
        return { UUID.randomUUID().toString() }
    }

    @Provides
    @Singleton
    fun provideTelemetrySseClient(tokenStore: TokenStore): TelemetrySseClient {
        // N1: leitura com timeout de 45s (heartbeat do servidor a cada 15s):
        // conexao meio-morta sem RST falha e dispara reconexao com backoff.
        val sseClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
        return OkHttpTelemetrySseClient(tokenStore, sseClient)
    }
}
