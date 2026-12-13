package com.narayan.connect.gateway.backend

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path

typealias JsonMap = Map<String, @JvmSuppressWildcards Any?>

/**
 * Retrofit contract matching narayan-connect-backend v1.0.0 under /api/v1/.
 * All paths are sourced from BackendApiContract.Paths without inventing routes.
 * Uses @JvmSuppressWildcards so Moshi parses dynamic JSON maps cleanly on JVM & Android.
 */
interface NarayanApiService {

    // --- 5.1 Device Pairing ---
    @POST(BackendApiContract.Paths.PAIRING_COMPLETE)
    suspend fun completePairing(
        @Body request: PairingCompleteRequest
    ): Response<JsonMap>

    // --- 5.2 Authentication ---
    // UNVERIFIED_BACKEND_ASSUMPTION: Request/response body for POST /auth/refresh must be verified against backend source.
    @POST(BackendApiContract.Paths.AUTH_LOGIN)
    suspend fun login(@Body request: LoginRequest): Response<JsonMap>

    @POST(BackendApiContract.Paths.AUTH_REFRESH)
    suspend fun refreshToken(
        @Body request: RefreshTokenRequest
    ): Response<JsonMap>

    @POST(BackendApiContract.Paths.AUTH_LOGOUT)
    suspend fun logout(): Response<JsonMap>

    // --- 5.3 Device Inventory ---
    @GET(BackendApiContract.Paths.DEVICES)
    suspend fun getDevices(): Response<JsonMap>

    @GET(BackendApiContract.Paths.DEVICE_BY_ID)
    suspend fun getDevice(@Path("id") deviceId: String): Response<JsonMap>

    @GET(BackendApiContract.Paths.DEVICE_PERMISSIONS)
    suspend fun getDevicePermissions(@Path("id") deviceId: String): Response<JsonMap>

    @POST(BackendApiContract.Paths.DEVICE_HEARTBEAT)
    suspend fun sendHeartbeat(
        @Path("id") deviceId: String,
        @Body request: HeartbeatRequest
    ): Response<JsonMap>

    // --- 5.4 Network Endpoints ---
    @GET(BackendApiContract.Paths.NETWORK_STATUS)
    suspend fun getNetworkStatus(): Response<JsonMap>

    @GET(BackendApiContract.Paths.NETWORK_INTERFACES)
    suspend fun getNetworkInterfaces(): Response<JsonMap>

    @POST(BackendApiContract.Paths.NETWORK_REPORT)
    suspend fun reportNetwork(
        @Body request: NetworkReportRequest
    ): Response<JsonMap>

    // UNVERIFIED_BACKEND_ASSUMPTION: Request body schema for POST /network/usage must be verified against backend source.
    @POST(BackendApiContract.Paths.NETWORK_USAGE)
    suspend fun reportNetworkUsage(
        @Body request: NetworkUsageRequest
    ): Response<JsonMap>

    // --- 5.5 Calling Endpoints ---
    @GET(BackendApiContract.Paths.CALLING_STATUS)
    suspend fun getCallingStatus(): Response<JsonMap>

    @POST(BackendApiContract.Paths.CALLING_DIAL)
    suspend fun requestRemoteDial(
        @Body request: DialRequest
    ): Response<JsonMap>

    @GET(BackendApiContract.Paths.CALLING_HISTORY)
    suspend fun getCallingHistory(): Response<JsonMap>

    @POST(BackendApiContract.Paths.CALLING_ANSWER)
    suspend fun requestRemoteAnswer(@Path("id") callId: String): Response<JsonMap>

    @POST(BackendApiContract.Paths.CALLING_REJECT)
    suspend fun requestRemoteReject(@Path("id") callId: String): Response<JsonMap>

    @POST(BackendApiContract.Paths.CALLING_HANGUP)
    suspend fun requestRemoteHangup(@Path("id") callId: String): Response<JsonMap>

    @POST(BackendApiContract.Paths.CALLING_GATEWAY_STATUS)
    suspend fun reportGatewayStatus(@Body request: GatewayStatusRequest): Response<JsonMap>

    @GET(BackendApiContract.Paths.CALLING_COMMANDS_PENDING)
    suspend fun getPendingGatewayCommands(): Response<JsonMap>

    @POST(BackendApiContract.Paths.CALLING_COMMAND_ACK)
    suspend fun acknowledgeGatewayCommand(@Path("id") commandId: String, @Body request: GatewayCommandAckRequest): Response<JsonMap>
    // --- 5.6 Gateway Call Events ---
    @POST(BackendApiContract.Paths.CALLING_GATEWAY_EVENTS)
    suspend fun reportGatewayCallEvent(
        @Body request: GatewayCallEventRequest
    ): Response<JsonMap>
}

