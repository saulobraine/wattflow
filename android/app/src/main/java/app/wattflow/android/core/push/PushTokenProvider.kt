package app.wattflow.android.core.push

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * Fonte do token FCM. Sem `google-services.json` (plugin nao aplicado) nao
 * existe FirebaseApp: [isFirebaseConfigured] e false e [fetchToken] devolve
 * null — push Indisponivel honesto, nunca crash por Firebase ausente.
 */
interface PushTokenProvider {
    val isFirebaseConfigured: Boolean

    /** Token atual; null quando indisponivel ou em falha — nunca lanca. */
    suspend fun fetchToken(): String?
}

@Singleton
class FirebasePushTokenProvider @Inject constructor(
    @ApplicationContext private val context: Context
) : PushTokenProvider {

    override val isFirebaseConfigured: Boolean
        get() = try {
            FirebaseApp.getApps(context).isNotEmpty()
        } catch (error: Exception) {
            false
        }

    override suspend fun fetchToken(): String? {
        if (!isFirebaseConfigured) return null
        return try {
            suspendCancellableCoroutine { continuation ->
                FirebaseMessaging.getInstance().token
                    .addOnSuccessListener { continuation.resume(it) }
                    .addOnFailureListener { continuation.resume(null) }
            }
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            null
        }
    }
}
