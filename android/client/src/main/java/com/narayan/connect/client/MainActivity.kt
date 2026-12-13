package com.narayan.connect.client

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.provider.ContactsContract
import android.os.BatteryManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.layout.ContentScale
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val AppBg = Color(0xFF211813)
private val CardBg = Color(0xFF30231D)
private val CardAlt = Color(0xFF49362D)
private val Accent = Color(0xFFE8B49B)
private val MainText = Color(0xFFF7EEE9)
private val SubText = Color(0xFFBDAEA5)
private val CallGreen = Color(0xFF16845D)

class MainActivity : ComponentActivity() {
    private lateinit var store: ClientSessionStore
    private val api = ClientApi()
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = ClientSessionStore(this)
        setContent { ClientPhoneApp(store, api, android.os.Build.MODEL) }
    }
}

private data class PhoneContact(val name: String, val number: String)
private data class PhoneRecent(val id: String, val name: String, val number: String, val direction: String, val status: String)

@Composable
private fun ClientPhoneApp(store: ClientSessionStore, api: ClientApi, model: String) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var session by remember { mutableStateOf(store.load()) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var dialNumber by remember { mutableStateOf("") }
    var gateway by remember { mutableStateOf<MasterState?>(null) }
    var isBusy by remember { mutableStateOf(false) }
    var statusMessage by remember { mutableStateOf("Ready") }
    var page by remember { mutableStateOf("Home") }
    var settingsOpen by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf("All") }
    var search by remember { mutableStateOf("") }
    var contacts by remember { mutableStateOf(emptyList<PhoneContact>()) }
    var contactsAllowed by remember { mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) }
    var recordingPreference by remember { mutableStateOf(context.getSharedPreferences("client_call_preferences", 0).getBoolean("recording_opt_in", false)) }
    var callState by remember { mutableStateOf<ClientCallState?>(null) }
    var incoming by remember { mutableStateOf<IncomingCall?>(null) }
    var recentCalls by remember { mutableStateOf(emptyList<PhoneRecent>()) }
    val scope = rememberCoroutineScope()

    fun readContacts() {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            contactsAllowed = false
            return
        }
        contactsAllowed = true
        val result = mutableListOf<PhoneContact>()
        runCatching {
            val cols = arrayOf(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER)
            context.contentResolver.query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, cols, null, null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " COLLATE NOCASE ASC")?.use { cursor ->
                val ni = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val pi = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                while (cursor.moveToNext()) {
                    val name = if (ni >= 0) cursor.getString(ni).orEmpty() else ""
                    val number = if (pi >= 0) cursor.getString(pi).orEmpty() else ""
                    if (number.isNotBlank()) result.add(PhoneContact(name.ifBlank { number }, number))
                }
            }
        }
        contacts = result.distinctBy { it.name.lowercase() + "|" + it.number.filter(Char::isDigit) }
    }

    val contactPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        contactsAllowed = allowed
        if (allowed) readContacts() else statusMessage = "Contacts permission denied"
    }

    LaunchedEffect(Unit) { if (contactsAllowed) readContacts() }
    LaunchedEffect(session) {
        var lastHeartbeatAt = 0L
        var lastNetworkReportAt = 0L
        while (session != null) {
            try {
                val active = api.currentCall(session!!)
                callState = active
                if (active != null) {
                    recentCalls = recentCalls.map { recent ->
                        if (recent.id == active.id) recent.copy(status = active.status) else recent
                    }
                }
                if (incoming == null && active?.direction == "incoming" && active.status == "ringing") {
                    incoming = IncomingCall(active.id, active.status, active.direction)
                }
            } catch (_: Exception) { }

            val now = System.currentTimeMillis()
            if (now - lastHeartbeatAt >= 30_000L) {
                val battery = runCatching {
                    context.getSystemService(BatteryManager::class.java)
                        ?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                        ?.takeIf { it in 0..100 } ?: 0
                }.getOrDefault(0)
                val network = runCatching {
                    val manager = context.getSystemService(ConnectivityManager::class.java)
                    val active = manager.activeNetwork
                    val caps = active?.let { manager.getNetworkCapabilities(it) }
                    val properties = active?.let { manager.getLinkProperties(it) }
                    val kind = when {
                        caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true -> "wifi"
                        caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true -> "ethernet"
                        caps?.hasTransport(NetworkCapabilities.TRANSPORT_USB) == true -> "usb"
                        else -> "unknown"
                    }
                    val address = properties?.linkAddresses
                        ?.firstOrNull { it.address is java.net.Inet4Address }
                        ?.address?.hostAddress
                    Triple(properties?.interfaceName, kind, address) to (caps != null)
                }.getOrDefault((Triple(null, "unknown", null) to false))
                val connection = network.first.second.takeIf { network.second } ?: "unknown"
                runCatching { api.heartbeat(session!!, battery, connection) }
                if (now - lastNetworkReportAt >= 60_000L) {
                    runCatching { api.reportNetwork(session!!, network.first.first, network.first.second, network.first.third, network.second) }
                    lastNetworkReportAt = now
                }
                lastHeartbeatAt = now
            }
            delay(3000)
        }
    }

    fun refreshGateway() {
        val s = session ?: return
        scope.launch {
            isBusy = true
            try {
                gateway = api.masterState(s)
                statusMessage = gateway?.reason ?: "Gateway status updated"
            } catch (e: Exception) { statusMessage = e.message ?: "Gateway unavailable" }
            finally { isBusy = false }
        }
    }

    fun placeCall(raw: String = dialNumber) {
        val s = session ?: return
        val g = gateway?.id
        val clean = raw.trim()
        if (g.isNullOrBlank() || gateway?.ready != true) { statusMessage = "OnePlus gateway is offline or not ready"; return }
        if (!clean.matches(Regex("^\\+?[0-9]{7,15}$"))) { statusMessage = "Enter a valid phone number"; return }
        scope.launch {
            isBusy = true
            try {
                val response = api.dial(s, g, clean)
                val contactName = contacts.firstOrNull { it.number.filter(Char::isDigit).takeLast(10) == clean.filter(Char::isDigit).takeLast(10) }?.name ?: clean
                callState = ClientCallState(response.callId, response.status, "outgoing")
                recentCalls = listOf(PhoneRecent(response.callId, contactName, clean, "outgoing", response.status)) + recentCalls
                statusMessage = "Call request queued. Waiting for OnePlus SIM result."
                page = "Home"
                settingsOpen = false
            } catch (e: Exception) { statusMessage = e.message ?: "Call request failed" }
            finally { isBusy = false }
        }
    }

    MaterialTheme {
        Surface(Modifier.fillMaxSize(), color = AppBg) {
            if (session == null) {
                Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                    Image(painterResource(R.drawable.ic_narayan_logo), contentDescription = "Narayan Connect logo",
                        modifier = Modifier.size(132.dp), contentScale = ContentScale.Fit)
                    Spacer(Modifier.height(18.dp))
                    Text("NARAYAN CONNECT", color = Accent, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                    Spacer(Modifier.height(10.dp))
                    Text("Your phone, connected.", color = MainText, fontSize = 29.sp, fontWeight = FontWeight.Bold)
                    Text("Sign in with your Client account.", color = SubText)
                    Spacer(Modifier.height(24.dp))
                    OutlinedTextField(username, { username = it }, label = { Text("Client username") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(password, { password = it }, label = { Text("Password") }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
                    Spacer(Modifier.height(14.dp))
                    Button(enabled = !isBusy && username.trim().length >= 3 && password.length >= 10, onClick = {
                        scope.launch {
                            isBusy = true
                            try {
                                val loggedIn = api.login(username, password, "Narayan Client", model)
                                store.save(loggedIn)
                                session = loggedIn
                                password = ""
                                gateway = api.masterState(loggedIn)
                            } catch (e: Exception) { statusMessage = e.message ?: "Login failed" }
                            finally { isBusy = false }
                        }
                    }, modifier = Modifier.fillMaxWidth().height(52.dp), colors = ButtonDefaults.buttonColors(containerColor = CallGreen)) {
                        Text(if (isBusy) "Signing in..." else "Sign in")
                    }
                    Text(statusMessage, color = SubText, modifier = Modifier.padding(top = 12.dp))
                }
            } else {
                Column(Modifier.fillMaxSize()) {
                    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 14.dp, top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                            Image(painterResource(R.drawable.ic_narayan_logo), contentDescription = "Narayan Connect logo",
                                modifier = Modifier.size(46.dp), contentScale = ContentScale.Fit)
                            Spacer(Modifier.width(10.dp))
                            Column {
                                Text("NARAYAN CONNECT", color = Accent, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.4.sp)
                                Text(if (settingsOpen) "Settings" else page, color = MainText, fontSize = 28.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                        Text(if (gateway?.ready == true) "● Online" else "● Offline",
                            color = if (gateway?.ready == true) Color(0xFF7ED6A8) else Accent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        Text("⚙", color = MainText, fontSize = 24.sp, modifier = Modifier.clickable { settingsOpen = !settingsOpen }.padding(start = 16.dp))
                    }

                    if (!settingsOpen && callState != null) {
                        CallStatusCard(callState!!)
                    }

                    if (settingsOpen) {
                        LazyColumn(Modifier.weight(1f).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(11.dp), contentPadding = PaddingValues(bottom = 16.dp)) {
                            item { InfoCard("SIM Gateway", gateway?.name ?: "OnePlus SIM Gateway", gateway?.reason ?: "Not connected", "Refresh") { refreshGateway() } }
                            item {
                                Surface(color = CardBg, shape = RoundedCornerShape(16.dp)) {
                                    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Column(Modifier.weight(1f)) {
                                            Text("Recording preference", color = MainText, fontWeight = FontWeight.SemiBold)
                                            Text("Preference only; cellular call audio recording is not implemented.", color = SubText, fontSize = 11.sp)
                                        }
                                        Switch(recordingPreference, onCheckedChange = {
                                            recordingPreference = it
                                            context.getSharedPreferences("client_call_preferences", Context.MODE_PRIVATE).edit().putBoolean("recording_opt_in", it).apply()
                                        })
                                    }
                                }
                            }
                            item { InfoCard("Phone contacts", if (contactsAllowed) contacts.size.toString() + " contacts loaded" else "Permission not granted", "Contacts stay on this phone unless a future sync feature is explicitly enabled.", if (contactsAllowed) "Reload" else "Allow") { if (contactsAllowed) readContacts() else contactPermission.launch(Manifest.permission.READ_CONTACTS) } }
                            item { InfoCard("This device", model, "Android Client device", "Info") { } }
                            item { InfoCard("Unpair device", "Remove saved encrypted session", "You can pair again later.", "Unpair") { store.clear(); session = null; gateway = null } }
                            item { Text("Remote two-way voice, background push notifications and cellular recording are not available yet. Do not use this app for emergency calls.", color = SubText, fontSize = 11.sp) }
                        }
                    } else if (page == "Keypad") {
                        Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Spacer(Modifier.height(16.dp))
                            Surface(color = CardBg, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth()) {
                                BasicTextField(dialNumber, { dialNumber = it.filter { c -> c.isDigit() || c == '+' || c == '*' || c == '#' }.take(18) },
                                    Modifier.fillMaxWidth().padding(18.dp), textStyle = TextStyle(color = MainText, fontSize = 27.sp, textAlign = TextAlign.Center), singleLine = true,
                                    decorationBox = { inner -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { if (dialNumber.isEmpty()) Text("Enter number", color = SubText, fontSize = 20.sp); inner() } })
                            }
                            Spacer(Modifier.height(12.dp))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.Center) {
                                listOf("1","2","3","4","5","6","7","8","9","*","0","#").chunked(3).forEach { row ->
                                    Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                                        row.forEach { key ->
                                            Surface(Modifier.padding(vertical = 5.dp).size(82.dp).clickable { dialNumber += key }, color = CardAlt, shape = CircleShape) {
                                                Box(contentAlignment = Alignment.Center) { Text(key, color = MainText, fontSize = 28.sp) }
                                            }
                                        }
                                    }
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
                                Surface(Modifier.size(66.dp).clickable { placeCall() }, color = CallGreen, shape = CircleShape) {
                                    Box(contentAlignment = Alignment.Center) { Text("☎", color = Color.White, fontSize = 28.sp) }
                                }
                                Spacer(Modifier.width(28.dp))
                                Text("⌫", color = SubText, fontSize = 26.sp, modifier = Modifier.clickable { if (dialNumber.isNotEmpty()) dialNumber = dialNumber.dropLast(1) }.padding(12.dp))
                            }
                            Text(if (isBusy) "Please wait..." else statusMessage, color = SubText, fontSize = 10.sp, modifier = Modifier.padding(8.dp))
                        }
                    } else if (page == "Contacts") {
                        Column(Modifier.weight(1f).padding(horizontal = 16.dp)) {
                            SearchField(search, { search = it }, "Search contacts")
                            if (!contactsAllowed) {
                                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        Text("Contacts permission needed", color = MainText)
                                        Button(onClick = { contactPermission.launch(Manifest.permission.READ_CONTACTS) }) { Text("Allow contacts") }
                                    }
                                }
                            } else {
                                val filtered = contacts.filter { it.name.contains(search, true) || it.number.contains(search, true) }
                                Text(filtered.size.toString() + " contacts", color = SubText, fontSize = 12.sp, modifier = Modifier.padding(8.dp))
                                LazyColumn {
                                    items(filtered, key = { it.name + it.number }) { contact ->
                                        ContactRow(contact.name, contact.number) {
                                            dialNumber = contact.number.filter { c -> c.isDigit() || c == '+' }
                                            page = "Keypad"
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        Column(Modifier.weight(1f)) {
                            SearchField(search, { search = it }, "Search contacts")
                            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf("All", "Missed", "Contacts", "Non-spam").forEach { item ->
                                    Surface(color = if (filter == item) Color(0xFF65483A) else AppBg, shape = RoundedCornerShape(12.dp),
                                        modifier = Modifier.clickable { filter = item }) {
                                        Text(item, color = MainText, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 17.dp, vertical = 9.dp))
                                    }
                                }
                            }
                            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("Favourites  ⌃", color = Accent, fontWeight = FontWeight.SemiBold)
                                Spacer(Modifier.weight(1f))
                                Text("View contacts", color = Accent, fontSize = 12.sp, modifier = Modifier.clickable {
                                    page = "Contacts"
                                    if (!contactsAllowed) contactPermission.launch(Manifest.permission.READ_CONTACTS)
                                })
                            }
                            if (!contactsAllowed) {
                                Text("Allow contacts access to show your saved contacts.", color = SubText, fontSize = 12.sp,
                                    modifier = Modifier.clickable { contactPermission.launch(Manifest.permission.READ_CONTACTS) }.padding(horizontal = 20.dp))
                            } else {
                                val favourites = contacts.filter { it.name.contains(search, true) || it.number.contains(search, true) }.take(12)
                                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                    favourites.forEach { contact ->
                                        Column(Modifier.width(74.dp).clickable {
                                            dialNumber = contact.number.filter { c -> c.isDigit() || c == '+' }
                                            page = "Keypad"
                                        }, horizontalAlignment = Alignment.CenterHorizontally) {
                                            Surface(Modifier.size(56.dp), color = CardAlt, shape = CircleShape) {
                                                Box(contentAlignment = Alignment.Center) { Text(contact.name.firstOrNull()?.uppercase() ?: "?", color = Accent, fontSize = 23.sp, fontWeight = FontWeight.SemiBold) }
                                            }
                                            Text(contact.name, color = MainText, fontSize = 11.sp, maxLines = 2, textAlign = TextAlign.Center)
                                        }
                                    }
                                }
                            }
                            Text("Recent calls", color = Accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 20.dp, top = 20.dp, bottom = 8.dp))
                            val filteredCalls = recentCalls.filter { filter == "All" || (filter == "Missed" && it.status.contains("missed", true)) || filter == "Contacts" }
                            if (filteredCalls.isEmpty()) {
                                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                                    Text("No recent calls from this app yet", color = SubText, fontSize = 13.sp)
                                }
                            } else {
                                LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)) {
                                    items(filteredCalls) { call ->
                                        Surface(color = CardBg, shape = RoundedCornerShape(15.dp), modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                                            Row(Modifier.fillMaxWidth().clickable { dialNumber = call.number; page = "Keypad" }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                                Surface(Modifier.size(44.dp), color = CardAlt, shape = CircleShape) {
                                                    Box(contentAlignment = Alignment.Center) { Text(call.name.firstOrNull()?.uppercase() ?: "?", color = Accent, fontSize = 18.sp) }
                                                }
                                                Spacer(Modifier.width(12.dp))
                                                Column(Modifier.weight(1f)) {
                                                    Text(call.name, color = MainText, fontWeight = FontWeight.SemiBold)
                                                    Text(call.direction + " · " + call.number + " · " + call.status, color = SubText, fontSize = 11.sp)
                                                }
                                                Text("☎", color = MainText, fontSize = 20.sp, modifier = Modifier.clickable { dialNumber = call.number; page = "Keypad" }.padding(8.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    Row(Modifier.fillMaxWidth().background(CardBg).padding(vertical = 8.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
                        BottomTab("⌂", "Home", page == "Home" && !settingsOpen) { page = "Home"; settingsOpen = false }
                        BottomTab("⠿", "Keypad", page == "Keypad" && !settingsOpen) { page = "Keypad"; settingsOpen = false }
                    }
                }
            }

            val ringing = incoming
            val activeSession = session
            if (ringing != null && activeSession != null) {
                AlertDialog(
                    onDismissRequest = { incoming = null },
                    title = { Text("Incoming call") },
                    text = { Text("The call is on your OnePlus SIM gateway. Remote voice audio is not connected.") },
                    confirmButton = { TextButton(onClick = { scope.launch { runCatching { api.answer(activeSession, ringing.id) }; incoming = null } }) { Text("Answer") } },
                    dismissButton = { TextButton(onClick = { scope.launch { runCatching { api.reject(activeSession, ringing.id) }; incoming = null } }) { Text("Reject") } }
                )
            }
        }
    }
}

@Composable
private fun CallStatusCard(call: ClientCallState) {
    val status = call.status.lowercase()
    val label = when (status) {
        "queued" -> "Request sent"
        "gateway_accepted" -> "OnePlus received request"
        "dialing" -> "Dialling from OnePlus SIM"
        "ringing" -> "Ringing"
        "answered" -> "Call connected"
        "ended" -> "Call ended"
        "failed" -> "Call failed"
        "rejected" -> "Call rejected"
        "missed" -> "Missed call"
        "expired" -> "Request expired"
        "control_queued" -> "Call control queued"
        "control_executing" -> "Updating call"
        else -> status.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }
    val detail = when (status) {
        "queued" -> "Backend accepted the request. Waiting for the OnePlus phone."
        "gateway_accepted" -> "OnePlus gateway has acknowledged the request."
        "dialing" -> "The SIM call is being started. Waiting for network call state."
        "ringing" -> "The remote phone is ringing."
        "answered" -> "The other side answered."
        "ended" -> "The call has finished."
        "failed" -> "The OnePlus phone or mobile network could not complete the call."
        "rejected" -> "The call was rejected."
        "missed" -> "The call was not answered."
        "expired" -> "The gateway did not receive the command in time."
        else -> "Live status is refreshed automatically."
    }
    val tone = when (status) {
        "answered" -> Color(0xFF7ED6A8)
        "failed", "rejected", "missed", "expired" -> Color(0xFFFF8C83)
        "ringing", "dialing", "gateway_accepted", "queued", "control_queued", "control_executing" -> Accent
        else -> SubText
    }
    Surface(
        color = CardBg,
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)
    ) {
        Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(Modifier.size(10.dp), color = tone, shape = CircleShape) {}
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(label, color = tone, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                Text(detail, color = SubText, fontSize = 11.sp)
            }
            Text(call.direction.uppercase(), color = SubText, fontSize = 9.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun SearchField(value: String, onChange: (String) -> Unit, hint: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).background(CardBg, RoundedCornerShape(28.dp)).padding(horizontal = 16.dp, vertical = 15.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text("☰", color = SubText, fontSize = 18.sp)
        Spacer(Modifier.width(12.dp))
        BasicTextField(value, onChange, Modifier.weight(1f), textStyle = TextStyle(color = MainText, fontSize = 16.sp), singleLine = true,
            decorationBox = { inner -> Box { if (value.isEmpty()) Text(hint, color = SubText, fontSize = 16.sp); inner() } })
        Text("⌕", color = SubText, fontSize = 22.sp)
    }
}

@Composable
private fun ContactRow(name: String, number: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { onClick() }.padding(horizontal = 12.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
        Surface(Modifier.size(44.dp), color = CardAlt, shape = CircleShape) {
            Box(contentAlignment = Alignment.Center) { Text(name.firstOrNull()?.uppercase() ?: "?", color = Accent, fontSize = 18.sp) }
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(name, color = MainText, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            Text(number, color = SubText, fontSize = 12.sp)
        }
        Text("Call", color = Accent, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun BottomTab(icon: String, label: String, selected: Boolean, onClick: () -> Unit) {
    Column(Modifier.clickable { onClick() }.padding(horizontal = 34.dp, vertical = 3.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(icon, color = if (selected) Accent else SubText, fontSize = 23.sp)
        Text(label, color = if (selected) Accent else SubText, fontSize = 12.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
    }
}

@Composable
private fun InfoCard(title: String, value: String, detail: String, actionLabel: String, action: () -> Unit) {
    Surface(color = CardBg, shape = RoundedCornerShape(16.dp)) {
        Row(Modifier.fillMaxWidth().padding(15.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, color = MainText, fontWeight = FontWeight.SemiBold)
                Text(value, color = MainText, fontSize = 13.sp)
                Text(detail, color = SubText, fontSize = 11.sp)
            }
            Text(actionLabel, color = Accent, fontWeight = FontWeight.SemiBold, modifier = Modifier.clickable { action() }.padding(8.dp))
        }
    }
}
