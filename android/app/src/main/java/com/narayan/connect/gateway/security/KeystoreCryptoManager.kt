package com.narayan.connect.gateway.security

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.spec.ECGenParameterSpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

interface CryptoEngine {
    fun encrypt(plaintext: ByteArray): ByteArray
    fun decrypt(ciphertextWithIv: ByteArray): ByteArray
    fun getOrCreateDevicePublicKeyBase64(): String?
}

/**
 * Android Keystore backed AES-256-GCM encryption engine and EC P-256 device identity keypair.
 * Hardware-backed on modern Android devices (including OnePlus CPH2467 / Android 16).
 */
class AndroidKeystoreCryptoEngine(
    private val aesKeyAlias: String = "narayan_gateway_aes_master_key",
    private val ecKeyAlias: String = "narayan_gateway_ec_identity_key"
) : CryptoEngine {

    private val keyStore: KeyStore
        get() = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

    private fun getOrCreateSecretKey(): SecretKey {
        val ks = keyStore
        val existing = ks.getEntry(aesKeyAlias, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            aesKeyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    override fun encrypt(plaintext: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext)
        // Format: [1 byte IV length][IV bytes][ciphertext + 16-byte GCM tag]
        return ByteArray(1 + iv.size + ciphertext.size).apply {
            this[0] = iv.size.toByte()
            System.arraycopy(iv, 0, this, 1, iv.size)
            System.arraycopy(ciphertext, 0, this, 1 + iv.size, ciphertext.size)
        }
    }

    override fun decrypt(ciphertextWithIv: ByteArray): ByteArray {
        require(ciphertextWithIv.size > 1 + 12) { "Corrupted encrypted payload" }
        val ivLength = ciphertextWithIv[0].toInt() and 0xFF
        require(ivLength in 12..16 && ciphertextWithIv.size > 1 + ivLength) { "Invalid IV header" }
        val iv = ciphertextWithIv.copyOfRange(1, 1 + ivLength)
        val encrypted = ciphertextWithIv.copyOfRange(1 + ivLength, ciphertextWithIv.size)
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateSecretKey(), GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv))
        return cipher.doFinal(encrypted)
    }

    override fun getOrCreateDevicePublicKeyBase64(): String? {
        return runCatching {
            val ks = keyStore
            val entry = ks.getEntry(ecKeyAlias, null) as? KeyStore.PrivateKeyEntry
            val publicKeyBytes = if (entry != null) {
                entry.certificate.publicKey.encoded
            } else {
                val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE)
                val spec = KeyGenParameterSpec.Builder(
                    ecKeyAlias,
                    KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY
                )
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .build()
                generator.initialize(spec)
                generator.generateKeyPair().public.encoded
            }
            Base64.encodeToString(publicKeyBytes, Base64.NO_WRAP)
        }.getOrNull()
    }

    fun encryptString(value: String): String {
        val bytes = encrypt(value.toByteArray(StandardCharsets.UTF_8))
        return Base64.encodeToString(bytes, Base64.NO_WRAP)
    }

    fun decryptString(encoded: String): String {
        val raw = Base64.decode(encoded, Base64.NO_WRAP)
        return String(decrypt(raw), StandardCharsets.UTF_8)
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_LENGTH_BITS = 128
    }
}
