package app.wattflow.android.core.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Armazenamento de credenciais mobile (plano §2.5):
 * access token somente em memória; refresh token somente cifrado via Android Keystore.
 */
interface TokenStore {
    var accessToken: String?
    fun loadRefreshToken(): String?
    fun saveRefreshToken(token: String)
    fun clear()
}

class KeystoreTokenStore(context: Context) : TokenStore {

    private val appContext: Context = context.applicationContext
    private val lock = Any()

    @Volatile
    override var accessToken: String? = null

    private val refreshFile: File
        get() = File(appContext.filesDir, REFRESH_FILE_NAME)

    override fun loadRefreshToken(): String? = synchronized(lock) {
        val file = refreshFile
        if (!file.exists()) {
            return null
        }
        return try {
            val stored = file.readBytes()
            if (stored.isEmpty()) {
                return null
            }
            val ivLength = stored[0].toInt() and 0xFF
            val iv = stored.copyOfRange(1, 1 + ivLength)
            val ciphertext = stored.copyOfRange(1 + ivLength, stored.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (error: Exception) {
            // Chave invalidada/rotação do Keystore: tratar como sessão expirada (novo login).
            runCatching { file.delete() }
            null
        }
    }

    override fun saveRefreshToken(token: String) {
        synchronized(lock) {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val ciphertext = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
            val iv = cipher.iv
            val stored = ByteArray(1 + iv.size + ciphertext.size)
            stored[0] = iv.size.toByte()
            iv.copyInto(stored, destinationOffset = 1)
            ciphertext.copyInto(stored, destinationOffset = 1 + iv.size)
            val tempFile = File(appContext.filesDir, "$REFRESH_FILE_NAME.tmp")
            tempFile.writeBytes(stored)
            if (!tempFile.renameTo(refreshFile)) {
                refreshFile.writeBytes(stored)
                tempFile.delete()
            }
        }
    }

    override fun clear() {
        accessToken = null
        synchronized(lock) {
            runCatching { refreshFile.delete() }
        }
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEY_STORE_TYPE)
        keyStore.load(null)
        val existing = keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        existing?.let { entry ->
            return entry.secretKey
        }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEY_STORE_TYPE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(KEY_SIZE_BITS)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private companion object {
        const val KEY_STORE_TYPE = "AndroidKeyStore"
        const val KEY_ALIAS = "wattflow_refresh_v1"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val GCM_TAG_BITS = 128
        const val KEY_SIZE_BITS = 256
        const val REFRESH_FILE_NAME = "refresh.enc"
    }
}
