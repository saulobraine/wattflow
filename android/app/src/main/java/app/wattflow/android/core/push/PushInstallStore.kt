package app.wattflow.android.core.push

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.first

/**
 * Estado de instalacao do push: deviceId estavel (gerado uma vez) e a marca
 * do priming de permissao (pedir uma vez por instalacao, nunca repetir sozinho).
 */
interface PushInstallStore {
    suspend fun deviceId(): String
    suspend fun primingShown(): Boolean
    suspend fun setPrimingShown()
}

private val Context.installDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "wattflow-install"
)

@Singleton
class DataStorePushInstallStore @Inject constructor(
    @ApplicationContext private val context: Context
) : PushInstallStore {

    private val deviceIdKey = stringPreferencesKey("device_id")
    private val primingKey = booleanPreferencesKey("priming_shown")

    override suspend fun deviceId(): String {
        val existing = context.installDataStore.data.first()[deviceIdKey]
        if (!existing.isNullOrBlank()) return existing
        val generated = UUID.randomUUID().toString()
        context.installDataStore.edit { it[deviceIdKey] = generated }
        return generated
    }

    override suspend fun primingShown(): Boolean =
        context.installDataStore.data.first()[primingKey] ?: false

    override suspend fun setPrimingShown() {
        context.installDataStore.edit { it[primingKey] = true }
    }
}
