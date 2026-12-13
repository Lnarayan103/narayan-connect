package com.narayan.connect.gateway.backend

import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.security.SecureTokenStore
import com.squareup.moshi.Moshi
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import java.util.concurrent.TimeUnit
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import retrofit2.Retrofit
import retrofit2.converter.moshi.MoshiConverterFactory

/**
 * Builds OkHttp and Retrofit clients with strict system/user CA TLS validation.
 * Never disables certificate validation or hostname verification.
 * Never logs Authorization headers, pairing tokens, or request/response bodies.
 */
class BackendClientFactory(
    private val tokenStore: SecureTokenStore,
    private val logger: GatewayLogger
) {
    private val moshi: Moshi = Moshi.Builder()
        .addLast(KotlinJsonAdapterFactory())
        .build()

    fun createOkHttpClient(includeBearerAuth: Boolean = true): OkHttpClient {
        val builder = OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)

        if (includeBearerAuth) {
            builder.addInterceptor(BearerAuthInterceptor(tokenStore))
        }
        builder.addInterceptor(SanitizedHttpSummaryInterceptor(logger))
        return builder.build()
    }

    fun createApiService(apiBaseUrl: String, includeBearerAuth: Boolean = true): NarayanApiService {
        val normalized = if (apiBaseUrl.endsWith("/")) apiBaseUrl else "$apiBaseUrl/"
        return Retrofit.Builder()
            .baseUrl(normalized)
            .client(createOkHttpClient(includeBearerAuth))
            .addConverterFactory(MoshiConverterFactory.create(moshi))
            .build()
            .create(NarayanApiService::class.java)
    }
}

private class BearerAuthInterceptor(
    private val tokenStore: SecureTokenStore
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val path = original.url.encodedPath
        if (path.endsWith("/pairing/complete") || path.endsWith("/auth/login") || path.endsWith("/auth/refresh")) {
            return chain.proceed(original)
        }
        val token = tokenStore.currentSession?.accessToken
        if (token.isNullOrBlank()) {
            return chain.proceed(original)
        }
        val authorized = original.newBuilder()
            .header("Authorization", "Bearer $token")
            .build()
        return chain.proceed(authorized)
    }
}

private class SanitizedHttpSummaryInterceptor(
    private val logger: GatewayLogger
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val startMs = System.currentTimeMillis()
        return try {
            val response = chain.proceed(request)
            val elapsedMs = System.currentTimeMillis() - startMs
            logger.d("HTTP", "${request.method} ${request.url.encodedPath} -> ${response.code} (${elapsedMs}ms)")
            response
        } catch (t: Throwable) {
            val elapsedMs = System.currentTimeMillis() - startMs
            logger.w("HTTP", "${request.method} ${request.url.encodedPath} failed after ${elapsedMs}ms: ${t.javaClass.simpleName}")
            throw t
        }
    }
}
