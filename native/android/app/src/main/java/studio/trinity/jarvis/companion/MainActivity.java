package studio.trinity.jarvis.companion;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import android.content.pm.PackageManager;
import android.os.Build;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.content.res.ColorStateList;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

public final class MainActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private LinearLayout root, requests, accepted, devicePanel, pairingPanel;
    private ScrollView screenScroll;
    private Button deviceTab, chatTab, briefTab;
    private CompanionNavigation.Tab selectedTab = CompanionNavigation.Tab.DEVICE;
    private int pendingRequestCount;
    private static final int EMBER = Color.rgb(255, 106, 0);
    private static final int IVORY = Color.rgb(244, 243, 239);
    private static final int GRAPHITE = Color.rgb(31, 31, 31);
    private EditText originField, code;
    private Button pairButton, pollButton, disconnectButton, trustButton, unlockButton, lockButton, forgetButton;
    private CredentialVault vault;
    private boolean validating;
    private int generation;
    private TextView status;
    private CheckBox nativeChatConsent, nativeBriefConsent;
    private LinearLayout briefPanel;
    private Button loadBriefButton;
    private TextView briefText;
    private boolean briefEnabled;
    private LinearLayout chatPanel, chatList, chatTurns;
    private EditText prompt;
    private Button chatsButton, newChatButton, refreshChatButton, sendChatButton;
    private boolean chatEnabled;
    private boolean pushAvailable, pushRegistered;
    private Button enablePushButton, disablePushButton;
    private static final int NOTIFICATION_REQUEST = 402;
    private String conversationId;
    private Uri pendingDocument;
    private String documentText = "";
    private TextView documentStatus;
    private Button chooseDocumentButton, reviewDocumentButton, removeDocumentButton;
    private static final int DOCUMENT_REQUEST = 403;
    private Button dictateButton, stopVoiceButton;
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private boolean ttsReady, listening;
    private int voiceGeneration;
    private static final int MICROPHONE_REQUEST = 401;
    private String origin, credential;
    private boolean visible, busy, destroyed;
    private final Runnable tick = new Runnable() {
        public void run() {
            if (!visible || destroyed) return;
            if (credential != null && !busy) poll();
            handler.postDelayed(this, 15000);
        }
    };
    interface Done { void result(JSONObject response) throws Exception; }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        vault = new CredentialVault(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        screenScroll = new ScrollView(this);
        screenScroll.setFillViewport(true);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(24), dp(36), dp(24), dp(24));
        root.setBackgroundColor(Color.rgb(14, 14, 14));
        screenScroll.addView(root);
        setContentView(screenScroll);
        TextView title = label("JARVIS", 36);
        title.setTextColor(EMBER);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        root.addView(title);
        root.addView(label("Your personal intelligence", 20));
        status = label(vault.has() ? "Trusted device locked" : "Not paired", 14);
        status.setPadding(dp(14), dp(12), dp(14), dp(12));
        status.setBackground(surface(GRAPHITE, 16));
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        root.addView(status);

        LinearLayout tabs = new LinearLayout(this);
        tabs.setOrientation(LinearLayout.HORIZONTAL);
        deviceTab = tab("Device", CompanionNavigation.Tab.DEVICE);
        chatTab = tab("Chat", CompanionNavigation.Tab.CHAT);
        briefTab = tab("Briefing", CompanionNavigation.Tab.BRIEF);
        tabs.addView(deviceTab, new LinearLayout.LayoutParams(0, dp(54), 1));
        tabs.addView(chatTab, new LinearLayout.LayoutParams(0, dp(54), 1));
        tabs.addView(briefTab, new LinearLayout.LayoutParams(0, dp(54), 1));
        root.addView(tabs);

        devicePanel = new LinearLayout(this);
        devicePanel.setOrientation(LinearLayout.VERTICAL);
        root.addView(devicePanel);
        pairingPanel = new LinearLayout(this);
        pairingPanel.setOrientation(LinearLayout.VERTICAL);
        pairingPanel.addView(label("Connect your workspace", 22));
        pairingPanel.addView(label("Pair with your own trusted HTTPS workspace. Each request requires local approval.", 14));
        devicePanel.addView(pairingPanel);
        originField = new EditText(this);
        originField.setHint("https://your-workspace.example");
        originField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        originField.setSaveEnabled(false); styleInput(originField);
        pairingPanel.addView(originField);
        code = new EditText(this);
        code.setHint("One-time pairing code");
        code.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        code.setSaveEnabled(false); styleInput(code);
        pairingPanel.addView(code);
        nativeChatConsent = new CheckBox(this);
        nativeChatConsent.setText("Allow this phone to read and send personal AI chats if the workspace owner also approved it");
        nativeChatConsent.setTextColor(Color.WHITE); nativeChatConsent.setSaveEnabled(false);
        pairingPanel.addView(nativeChatConsent);
        nativeBriefConsent = new CheckBox(this);
        nativeBriefConsent.setText("Allow this phone to read personal tasks and pending approvals if the workspace owner also approved it");
        nativeBriefConsent.setTextColor(Color.WHITE); nativeBriefConsent.setSaveEnabled(false);
        pairingPanel.addView(nativeBriefConsent);
        pairButton = button("Review and pair", () -> confirm("Pair device",
            "Allow this device to receive note and link requests from the workspace you enter?",
            this::pair));
        pairingPanel.addView(pairButton);
        pollButton = button("Check requests", this::poll);
        devicePanel.addView(pollButton);
        disconnectButton = button("Disconnect and revoke", this::disconnect);
        devicePanel.addView(disconnectButton);
        enablePushButton = button("Enable or refresh private request notifications", () -> confirm("Enable notifications?",
            "Google Firebase will register this app for generic device-request alerts. No private request text is sent. Pairing expiry and workspace permissions still apply.", this::registerPush));
        devicePanel.addView(enablePushButton);
        disablePushButton = button("Disable request notifications", this::unregisterPush);
        devicePanel.addView(disablePushButton);
        trustButton = button("Trust this device with biometrics", () -> confirm("Save encrypted pairing?",
            "Use strong biometrics to unlock this pairing until it expires or is revoked. JARVIS will lock it when this app goes to the background.", this::trust));
        devicePanel.addView(trustButton);
        unlockButton = button("Unlock trusted device", this::unlock);
        devicePanel.addView(unlockButton);
        lockButton = button("Lock trusted device", this::lockDevice);
        devicePanel.addView(lockButton);
        forgetButton = button("Forget local trust", () -> confirm("Forget saved pairing?",
            "This removes the encrypted copy on this phone. To revoke a locked pairing remotely, use the workspace device list.", () -> {
                clearDevice(); status.setText("Local pairing removed. Revoke remotely if needed."); updateControls();
            }));
        devicePanel.addView(forgetButton);
        devicePanel.addView(label("Local approvals", 22));
        requests = new LinearLayout(this);
        requests.setOrientation(LinearLayout.VERTICAL);
        devicePanel.addView(requests);
        // Polling rebuilds the pending list only. The server erases accepted content, so this
        // is the one remaining copy and must survive until the next acceptance or disconnect.
        accepted = new LinearLayout(this);
        accepted.setOrientation(LinearLayout.VERTICAL);
        devicePanel.addView(accepted);
        briefPanel = new LinearLayout(this);
        briefPanel.setOrientation(LinearLayout.VERTICAL);
        briefPanel.addView(label("Personal briefing", 22));
        loadBriefButton = button("Load personal briefing", this::loadBrief);
        briefPanel.addView(loadBriefButton);
        briefText = label("", 16); briefText.setSaveEnabled(false);
        briefPanel.addView(briefText);
        root.addView(briefPanel);
        chatPanel = new LinearLayout(this);
        chatPanel.setOrientation(LinearLayout.VERTICAL);
        chatPanel.addView(label("Personal AI conversations", 22));
        chatPanel.addView(label("Recent conversations sync with your workspace. Only send text you approve; AI requests may use your configured budget.", 14));
        chatsButton = button("Load recent conversations", this::listChats);
        chatPanel.addView(chatsButton);
        newChatButton = button("New conversation", () -> {
            stopVoice(); documentText = "";
            conversationId = java.util.UUID.randomUUID().toString();
            chatTurns.removeAllViews(); prompt.setText(""); status.setText("New personal conversation");
            updateControls();
        });
        chatPanel.addView(newChatButton);
        chatList = new LinearLayout(this); chatList.setOrientation(LinearLayout.VERTICAL);
        chatPanel.addView(chatList);
        chatTurns = new LinearLayout(this); chatTurns.setOrientation(LinearLayout.VERTICAL);
        chatPanel.addView(chatTurns);
        refreshChatButton = button("Refresh current conversation", () -> openChat(conversationId));
        chatPanel.addView(refreshChatButton);
        prompt = new EditText(this); prompt.setHint("Message JARVIS");
        prompt.setSaveEnabled(false); styleInput(prompt); prompt.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        prompt.setFilters(new android.text.InputFilter[] { new android.text.InputFilter.LengthFilter(6000) });
        chatPanel.addView(prompt);
        chooseDocumentButton = button("Choose a text file", this::chooseDocument);
        reviewDocumentButton = button("Review selected text", this::reviewDocument);
        removeDocumentButton = button("Remove selected text", () -> { clearDocument(); updateControls(); });
        documentStatus = label("No document attached", 12);
        chatPanel.addView(chooseDocumentButton); chatPanel.addView(reviewDocumentButton);
        chatPanel.addView(removeDocumentButton); chatPanel.addView(documentStatus);
        dictateButton = button("Dictate on this device", () -> confirm("Use on-device speech recognition?",
            "The microphone is used only during this dictation. Review the resulting text before sending it to JARVIS.", this::dictate));
        chatPanel.addView(dictateButton);
        // Not built with button(): stopping must work while a request is in flight.
        stopVoiceButton = new Button(this); stopVoiceButton.setText("Stop voice"); styleButton(stopVoiceButton);
        stopVoiceButton.setOnClickListener(v -> { stopVoice(); status.setText("Voice stopped"); updateControls(); });
        chatPanel.addView(stopVoiceButton);
        chatPanel.addView(label("Dictation requires an installed on-device speech service. You can always type.", 12));
        sendChatButton = button("Review and send message", this::reviewChat);
        chatPanel.addView(sendChatButton);
        root.addView(chatPanel);
        updateControls();
    }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private GradientDrawable surface(int color, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color); d.setCornerRadius(dp(radius)); return d;
    }
    private void styleInput(EditText input) {
        input.setTextColor(IVORY); input.setHintTextColor(Color.rgb(179,179,179));
        input.setBackground(surface(GRAPHITE, 12));
        input.setPadding(dp(14), dp(12), dp(14), dp(12));
        input.setMinHeight(dp(52));
    }
    private void styleButton(Button b) {
        b.setAllCaps(false); b.setMinHeight(dp(48));
        b.setTextColor(new ColorStateList(
            new int[][] { new int[] { android.R.attr.state_enabled }, new int[] {} },
            new int[] { IVORY, Color.rgb(125,125,125) }));
        b.setBackgroundTintList(new ColorStateList(
            new int[][] { new int[] { android.R.attr.state_enabled }, new int[] {} },
            new int[] { GRAPHITE, Color.rgb(18,18,18) }));
    }
    private TextView label(String text, float size) {
        TextView v = new TextView(this);
        v.setText(text); v.setTextSize(size); v.setTextColor(IVORY);
        v.setPadding(0, dp(8), 0, dp(8)); return v;
    }
    private TextView chatBubble(String text, boolean owner) {
        TextView v = label(text, 16);
        v.setPadding(dp(14), dp(12), dp(14), dp(12));
        v.setBackground(surface(owner ? Color.rgb(63,36,20) : GRAPHITE, 16));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(owner ? dp(24) : 0, dp(4), owner ? 0 : dp(24), dp(4));
        v.setLayoutParams(lp);
        return v;
    }
    private Button button(String text, Runnable action) {
        Button b = new Button(this); b.setText(text); styleButton(b);
        b.setOnClickListener(v -> { if (!busy && visible) action.run(); }); return b;
    }
    private Button tab(String text, CompanionNavigation.Tab destination) {
        return button(text, () -> {
            CompanionNavigation.Tab next = CompanionNavigation.resolve(destination, chatReady(), briefReady());
            if (next != selectedTab) {
                if (selectedTab == CompanionNavigation.Tab.CHAT) stopVoice();
                selectedTab = next;
                updateControls();
                screenScroll.smoothScrollTo(0, 0);
            }
        });
    }
    private void styleTab(Button b, CompanionNavigation.Tab tab) {
        boolean selected = selectedTab == tab;
        b.setSelected(selected);
        b.setBackgroundTintList(ColorStateList.valueOf(selected ? EMBER : GRAPHITE));
        b.setTextColor(selected ? Color.BLACK : IVORY);
    }
    private void confirm(String title, String text, Runnable action) {
        new AlertDialog.Builder(this).setTitle(title).setMessage(text)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Confirm", (d, w) -> { if (visible && !busy) action.run(); }).show();
    }
    private static URI https(String value, boolean originOnly) throws Exception {
        URI uri = new URI(value.trim());
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null ||
            uri.getRawUserInfo() != null || value.length() > 2000 ||
            (originOnly && (uri.getRawQuery() != null || uri.getRawFragment() != null ||
             !(uri.getRawPath().isEmpty() || "/".equals(uri.getRawPath())))))
            throw new IllegalArgumentException("invalid_https");
        return uri;
    }
    private static String origin(String value) throws Exception {
        URI uri = https(value, true);
        return new URI("https", null, uri.getHost().toLowerCase(java.util.Locale.ROOT),
            uri.getPort() == 443 ? -1 : uri.getPort(), null, null, null).toASCIIString();
    }
    private static JSONObject request(String base, String operation, JSONObject body) throws Exception {
        HttpsURLConnection c = (HttpsURLConnection) new URI(base + "/v1/companion/client/" + operation)
            .toURL().openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000); c.setReadTimeout(operation.equals("chat/send") ? 65000 : 15000);
            c.setRequestMethod("POST"); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Origin", base);
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(bytes.length);
            try (java.io.OutputStream out = c.getOutputStream()) { out.write(bytes); }
            int http = c.getResponseCode();
            if (http < 200 || http >= 300) throw new ApiError(http);
            try (InputStream input = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096]; int n;
                while ((n = input.read(buffer)) != -1) {
                    if (out.size() + n > (operation.startsWith("chat/") ? 1048576 : 65536)) throw new IllegalArgumentException("response_limit");
                    out.write(buffer, 0, n);
                }
                return new JSONObject(out.toString("UTF-8"));
            }
        } finally { c.disconnect(); }
    }
    private static final class ApiError extends Exception {
        final int http;
        ApiError(int http) { this.http = http; }
    }
    private JSONObject body(String value) {
        try { return new JSONObject().put("credential", value); }
        catch (Exception impossible) { throw new IllegalStateException(); }
    }
    private void call(String base, String operation, JSONObject data, Done done, Runnable after) {
        if (busy || destroyed) return;
        busy = true; updateControls();
        final int started = generation;
        network.execute(() -> {
            JSONObject result = null; Exception failure = null;
            try { result = request(base, operation, data); } catch (Exception e) { failure = e; }
            final JSONObject answer = result; final Exception error = failure;
            handler.post(() -> {
                if (destroyed) return;
                if (started != generation) { busy = false; updateControls(); return; }
                try {
                    if (error != null) {
                        // Optional features (chat, briefing, notifications) can be refused while the pairing
                        // is still good (blocked model, lower plan), so only an invalid credential erases it.
                        // The next poll enforces revocation.
                        boolean chat = operation.startsWith("chat/");
                        boolean feature = chat || operation.startsWith("push/") || operation.equals("brief");
                        int http = error instanceof ApiError ? ((ApiError)error).http : 0;
                        if (!feature) { requests.removeAllViews(); briefText.setText(""); }
                        if (http == 401 || (http == 403 && !feature)) clearDevice();
                        if (validating) lockDevice();
                        status.setText(chat ? "Chat request unavailable. Refresh history before trying again."
                            : feature ? "That feature is unavailable. Your pairing is unchanged."
                            : "Request unavailable. Verify pairing, server and permissions.");
                    } else done.result(answer);
                } catch (Exception e) { requests.removeAllViews(); if (validating) lockDevice(); status.setText("Invalid server response."); }
                finally { busy = false; if (after != null) after.run(); updateControls(); }
            });
        });
    }
    private void pair() {
        try {
            String base = origin(originField.getText().toString());
            String token = code.getText().toString().trim();
            if (token.length() > 180 || token.isEmpty()) throw new IllegalArgumentException();
            code.setText("");
            JSONObject data = body(token).put("platform", "android-native").put("consent", true)
                .put("nativeChatConsent", nativeChatConsent.isChecked())
                .put("nativeBriefConsent", nativeBriefConsent.isChecked());
            call(base, "pair", data, result -> {
                String next = result.getString("credential");
                if (next.isEmpty() || next.length() > 180) throw new IllegalArgumentException();
                credential = next; origin = base; pendingRequestCount = 0;
                chatEnabled = result.optBoolean("chatEnabled", false); nativeChatConsent.setChecked(false);
                briefEnabled = result.optBoolean("briefEnabled", false); nativeBriefConsent.setChecked(false);
                status.setText("Paired. Credentials remain in memory only.");
            }, null);
        } catch (Exception e) { status.setText("Enter the exact trusted HTTPS origin and pairing code."); }
    }
    private void poll() {
        if (credential == null) return;
        call(origin, "poll", body(credential), result -> {
            requests.removeAllViews();
            JSONArray items = result.getJSONArray("requests");
            validating = false;
            chatEnabled = result.optBoolean("chatEnabled", false);
            briefEnabled = result.optBoolean("briefEnabled", false);
            if (!briefEnabled) briefText.setText("");
            pushAvailable = result.optBoolean("pushAvailable", false);
            pushRegistered = result.optBoolean("pushRegistered", false);
            if (!chatEnabled) clearChat();
            accepted.setVisibility(View.VISIBLE);
            for (int i = 0; i < Math.min(items.length(), 10); i++) {
                JSONObject item = items.getJSONObject(i);
                String id = item.getString("id"), kind = item.getString("kind"), text = item.getString("payload");
                if (!id.matches("[a-fA-F0-9-]{36}") || text.length() > 2000 ||
                    !(kind.equals("note") || kind.equals("link"))) continue;
                requests.addView(label(kind.equals("note") ? "Note" : "HTTPS link", 20));
                requests.addView(label(text, 16));
                requests.addView(button("Accept locally", () -> confirm("Approve request", text,
                    () -> decide(id, kind, text, true))));
                requests.addView(button("Decline", () -> decide(id, kind, text, false)));
            }
            pendingRequestCount = Math.min(items.length(), 10);
            if (selectedTab == CompanionNavigation.Tab.DEVICE)
                status.setText(items.length() == 0 ? "No pending requests" : "Review requests below");
        }, null);
    }
    private boolean briefReady() { return visible && credential != null && briefEnabled && !validating; }
    private void loadBrief() {
        if (!briefReady()) return;
        briefText.setText("");
        call(origin, "brief", body(credential), result -> {
            if (!briefReady()) return;
            String summary = result.getString("summary");
            if (summary.length() > 16000) throw new IllegalArgumentException("brief_limit");
            briefText.setText(summary);
        }, null);
    }
    private void decide(String id, String kind, String reviewed, boolean accept) {
        if (credential == null || validating) return;
        try {
            JSONObject data = body(credential).put("id", id).put("accept", accept);
            call(origin, "decide", data, result -> {
                requests.removeAllViews(); pendingRequestCount = 0;
                if (!accept) { status.setText("Declined"); return; }
                JSONObject item = result.getJSONObject("request");
                if (!id.equals(item.getString("id")) || !kind.equals(item.getString("kind")) ||
                    !reviewed.equals(item.getString("payload"))) throw new IllegalArgumentException();
                accepted.removeAllViews();
                status.setText("Accepted locally. Choose whether to use this content.");
                accepted.addView(label("Last accepted", 20));
                accepted.addView(label(reviewed, 16));
                if (kind.equals("link")) {
                    URI link = https(reviewed, false);
                    accepted.addView(button("Open reviewed HTTPS link", () -> {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(link.toASCIIString()))); }
                        catch (Exception e) { status.setText("No browser available."); }
                    }));
                } else accepted.addView(button("Share reviewed note", () -> {
                    Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, reviewed);
                    startActivity(Intent.createChooser(send, "Share note"));
                }));
            }, null);
        } catch (Exception e) { status.setText("Invalid request."); }
    }
    private void clearChat() {
        stopVoice();
        clearDocument();
        conversationId = null;
        if (chatList != null) chatList.removeAllViews();
        if (chatTurns != null) chatTurns.removeAllViews();
        if (prompt != null) prompt.setText("");
    }
    private void stopVoice() {
        voiceGeneration++;
        listening = false;
        if (recognizer != null) {
            SpeechRecognizer old = recognizer; recognizer = null;
            old.cancel(); old.destroy();
        }
        if (tts != null) tts.stop();
    }
    private boolean offlineSpeechAvailable() {
        return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this);
    }
    private void dictate() {
        if (!chatReady() || !chatId(conversationId) || listening || !offlineSpeechAvailable()) {
            status.setText("On-device speech recognition unavailable. Type your message instead."); return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MICROPHONE_REQUEST);
            return;
        }
        stopVoice();
        if (Build.VERSION.SDK_INT < 31) return;
        try {
            final SpeechRecognizer local = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            recognizer = local;
            listening = true; updateControls();
            local.setRecognitionListener(new RecognitionListener() {
                public void onReadyForSpeech(Bundle params) { if (recognizer == local) status.setText("Listening on device..."); }
                public void onBeginningOfSpeech() {}
                public void onRmsChanged(float rms) {}
                public void onBufferReceived(byte[] buffer) {}
                public void onEndOfSpeech() {}
                public void onError(int error) {
                    if (recognizer != local) return;
                    stopVoice(); status.setText("Dictation unavailable. Nothing sent."); updateControls();
                }
                public void onResults(Bundle results) {
                    if (recognizer != local) return;
                    java.util.ArrayList<String> words = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    stopVoice();
                    if (visible && chatReady() && words != null && !words.isEmpty()) {
                        String text = words.get(0);
                        if (text != null) prompt.setText(text.substring(0, Math.min(6000, text.length())));
                        status.setText("Review the dictated text before sending.");
                    }
                    updateControls();
                }
                public void onPartialResults(Bundle partialResults) {}
                public void onEvent(int eventType, Bundle params) {}
            });
            Intent speechIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            local.startListening(speechIntent);
        } catch (Exception e) { stopVoice(); status.setText("On-device dictation unavailable."); updateControls(); }
    }
    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == NOTIFICATION_REQUEST)
            status.setText(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED
                ? "Notifications allowed. Tap Enable to register." : "Notifications denied.");
        if (requestCode == MICROPHONE_REQUEST)
            status.setText(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED
                ? "Microphone granted. Tap Dictate to begin." : "Microphone denied. You can still type.");
    }
    private void speak(String answer) {
        if (!chatReady() || !visible || listening || answer.isEmpty()) return;
        final int started = voiceGeneration;
        if (tts != null && ttsReady) { sayOffline(answer); return; }
        if (tts != null) return;
        tts = new TextToSpeech(this, result -> {
            if (destroyed || tts == null) return;
            ttsReady = result == TextToSpeech.SUCCESS;
            if (!ttsReady) { tts.shutdown(); tts = null; status.setText("Offline reading unavailable."); return; }
            if (visible && chatReady() && started == voiceGeneration) sayOffline(answer);
        });
    }
    private void sayOffline(String answer) {
        if (tts == null || !ttsReady || !visible || !chatReady()) return;
        java.util.Set<Voice> voices = tts.getVoices();
        Voice chosen = null;
        if (voices != null) for (Voice voice : voices) {
            if (!voice.isNetworkConnectionRequired() &&
                voice.getLocale().getLanguage().equals(java.util.Locale.getDefault().getLanguage()) &&
                !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
                chosen = voice; break;
            }
        }
        if (chosen == null || tts.setVoice(chosen) != TextToSpeech.SUCCESS) {
            status.setText("No installed offline voice for your device language."); return;
        }
        tts.stop();
        int limit = Math.min(3000, TextToSpeech.getMaxSpeechInputLength());
        for (int offset = 0; offset < answer.length();) {
            int end = Math.min(offset + limit, answer.length());
            if (end < answer.length() && Character.isHighSurrogate(answer.charAt(end - 1))) end--;
            int result = tts.speak(answer.substring(offset, end), offset == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD,
                null, java.util.UUID.randomUUID().toString());
            if (result != TextToSpeech.SUCCESS) { tts.stop(); status.setText("Offline reading failed."); return; }
            offset = end;
        }
        status.setText("Reading with the installed offline voice.");
    }
    private boolean chatReady() { return credential != null && chatEnabled && !validating; }
    private static boolean chatId(String value) {
        return value != null && value.matches("[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}");
    }
    private void listChats() {
        if (!chatReady()) return;
        call(origin, "chat/list", body(credential), result -> {
            chatList.removeAllViews();
            JSONArray rows = result.getJSONArray("conversations");
            for (int i = 0; i < Math.min(20, rows.length()); i++) {
                JSONObject row = rows.getJSONObject(i);
                String id = row.getString("id");
                if (!chatId(id) || !"personal".equals(row.getString("scope"))) continue;
                chatList.addView(button(row.getString("title"), () -> openChat(id)));
            }
            status.setText(rows.length() == 0 ? "Start a new conversation" : "Select a recent personal conversation");
        }, null);
    }
    private void openChat(String id) {
        if (!chatReady() || !chatId(id)) return;
        stopVoice(); documentText = "";
        try {
            call(origin, "chat/detail", body(credential).put("conversationId", id), result -> {
                showConversation(id, result);
                prompt.setText("");
            }, null);
        } catch (Exception e) { status.setText("Conversation unavailable."); }
    }
    private void showConversation(String id, JSONObject result) throws Exception {
        JSONObject conversation = result.getJSONObject("conversation");
        if (!id.equals(conversation.getString("id")) || !"personal".equals(conversation.getString("scope")))
            throw new IllegalArgumentException();
        JSONArray turns = conversation.getJSONArray("turns");
        if (turns.length() > 5) throw new IllegalArgumentException();
        chatTurns.removeAllViews();
        chatTurns.addView(label(conversation.getString("title"), 18));
        chatTurns.addView(label("Up to five most recent turns", 12));
        for (int i = 0; i < turns.length(); i++) {
            JSONObject turn = turns.getJSONObject(i);
            chatTurns.addView(chatBubble("You: " + turn.getString("question"), true));
            if (turn.isNull("answer")) chatTurns.addView(label("No completed reply", 16));
            else {
                String answer = turn.getString("answer");
                chatTurns.addView(chatBubble("JARVIS: " + answer, false));
                chatTurns.addView(button("Read answer aloud (offline voice)", () -> speak(answer)));
            }
        }
        conversationId = id;
        status.setText("Conversation synchronized");
    }
    private void clearDocument() {
        pendingDocument = null; documentText = "";
        if (documentStatus != null) documentStatus.setText("No document attached");
    }
    private void chooseDocument() {
        if (!chatReady()) return;
        clearDocument(); stopVoice();
        try {
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*")
                .addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "text/plain", "text/markdown", "text/csv", "application/json" })
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(picker, DOCUMENT_REQUEST);
        } catch (Exception e) { status.setText("File picker unavailable."); }
    }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != DOCUMENT_REQUEST || resultCode != RESULT_OK || data == null) return;
        Uri selected = data.getData();
        if (selected == null || !"content".equals(selected.getScheme())) return;
        pendingDocument = selected; documentText = "";
        status.setText("File selected. Unlock if needed, then review the selected text.");
        updateControls();
    }
    private void reviewDocument() {
        if (!chatReady() || pendingDocument == null) return;
        final Uri selected = pendingDocument;
        final int started = generation;
        busy = true; updateControls();
        network.execute(() -> {
            String decoded = null;
            try (InputStream stream = getContentResolver().openInputStream(selected);
                 ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                if (stream == null) throw new IllegalArgumentException();
                byte[] buffer = new byte[4096]; int n;
                while ((n = stream.read(buffer)) != -1) {
                    if (bytes.size() + n > 24000) throw new IllegalArgumentException();
                    bytes.write(buffer, 0, n);
                }
                String text = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                    .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
                    .decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString();
                if (text.isEmpty() || text.length() > 8000) throw new IllegalArgumentException();
                for (int i = 0; i < text.length(); i++) {
                    char ch = text.charAt(i);
                    if ((ch < 32 && ch != '\t' && ch != '\n' && ch != '\r') ||
                        (ch >= 127 && ch <= 159) || (ch >= 0x202a && ch <= 0x202e) ||
                        (ch >= 0x2066 && ch <= 0x2069)) throw new IllegalArgumentException();
                }
                decoded = text;
            } catch (Exception ignored) { }
            final String reviewed = decoded;
            handler.post(() -> {
                if (destroyed) return;
                busy = false; updateControls();
                if (!visible || started != generation || !chatReady() || !selected.equals(pendingDocument)) return;
                if (reviewed == null) {
                    clearDocument(); status.setText("Select valid UTF-8 text up to 8,000 characters / 24 KB."); updateControls(); return;
                }
                confirm("Attach this exact text?", reviewed + "\n\nOnly sent when you approve your next message. The AI provider may process it, and its answer may quote it.", () -> {
                    if (!chatReady() || started != generation || !selected.equals(pendingDocument)) return;
                    documentText = reviewed; pendingDocument = null; updateControls();
                });
            });
        });
    }
    private void reviewChat() {
        if (!chatReady() || !chatId(conversationId)) return;
        String text = prompt.getText().toString().trim();
        if (text.isEmpty() || text.length() > 6000) return;
        final String reviewedDocument = documentText;
        String attachment = reviewedDocument.isEmpty() ? "" : "\n\nAttached reviewed text: " + reviewedDocument.length() + " characters.";
        confirm("Send to your AI workspace?", text + attachment + "\n\nThis may use your configured AI budget.", () -> sendChat(text, reviewedDocument));
    }
    private void sendChat(String text, String reviewedDocument) {
        if (!chatReady() || !chatId(conversationId) || !reviewedDocument.equals(documentText)) return;
        String id = conversationId;
        try {
            JSONObject data = body(credential).put("conversationId", id)
                .put("requestId", java.util.UUID.randomUUID().toString()).put("prompt", text);
            if (!reviewedDocument.isEmpty()) data.put("documentText", reviewedDocument).put("documentConsent", true);
            status.setText("Sending once. If interrupted, refresh history before trying again.");
            // The draft stays until the server confirms, so a failed send loses no typing.
            call(origin, "chat/send", data, result -> { showConversation(id, result); prompt.setText(""); clearDocument(); }, null);
        } catch (Exception e) { status.setText("Message unavailable. Refresh before retrying."); }
    }
    private boolean firebaseConfigured() {
        return getResources().getIdentifier("google_app_id", "string", getPackageName()) != 0;
    }
    private boolean notificationAllowed() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        return manager != null && manager.areNotificationsEnabled() &&
            (Build.VERSION.SDK_INT < 33 || checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
    }
    private void registerPush() {
        if (credential == null || validating || !pushAvailable || !firebaseConfigured()) {
            status.setText("Native notifications are not configured for this build or workspace."); return;
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATION_REQUEST);
            return;
        }
        if (!notificationAllowed()) { status.setText("Enable notifications in Android settings first."); return; }
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            NotificationChannel channel = new NotificationChannel("jarvis_requests", "JARVIS device requests", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(channel);
            if (FirebaseApp.initializeApp(this) == null) throw new IllegalStateException();
            FirebaseMessaging messaging = FirebaseMessaging.getInstance();
            messaging.setAutoInitEnabled(false);
            final int started = generation;
            busy = true; updateControls();
            messaging.getToken().addOnCompleteListener(command -> handler.post(command), task -> {
                busy = false;
                if (destroyed || !visible || started != generation || credential == null || !notificationAllowed()) {
                    updateControls(); return;
                }
                if (!task.isSuccessful() || task.getResult() == null) {
                    status.setText("Notification registration unavailable.");
                    updateControls(); return;
                }
                try {
                    JSONObject data = body(credential).put("token", task.getResult()).put("consent", true);
                    call(origin, "push/register", data, response -> {
                        pushRegistered = true; status.setText("Notifications registered. Delivery is not yet tested.");
                    }, null);
                } catch (Exception e) { status.setText("Notification registration unavailable."); updateControls(); }
            });
        } catch (Exception e) { busy = false; status.setText("Notification registration unavailable."); updateControls(); }
    }
    private void unregisterPush() {
        if (credential == null || validating) return;
        call(origin, "push/unregister", body(credential), response -> {
            pushRegistered = false; status.setText("Server notifications disabled.");
        }, null);
    }
    private void disconnect() {
        if (credential == null) return;
        call(origin, "disconnect", body(credential),
            result -> status.setText("Device credential revoked."), this::clearDevice);
    }
    private void lockDevice() {
        generation++;
        validating = false;
        credential = null; origin = null; code.setText(""); requests.removeAllViews();
        chatEnabled = false; clearChat();
        briefEnabled = false; briefText.setText("");
        pushAvailable = false; pushRegistered = false;
        // The server has erased accepted content, so a lock hides it instead of discarding it.
        accepted.setVisibility(View.GONE);
        status.setText(vault.has() ? "Trusted device locked" : "Not paired");
        updateControls();
    }
    private void clearDevice() {
        vault.clear();
        accepted.removeAllViews();
        lockDevice();
    }
    private void trust() {
        if (credential == null || validating || vault.has() || !vault.available()) return;
        final String savedOrigin = origin, savedCredential = credential;
        busy = true; updateControls();
        vault.save(savedOrigin, savedCredential, (ok, value) -> {
            if (destroyed) return;
            busy = false;
            if (ok) {
                lockDevice();
                status.setText("Encrypted pairing saved. Unlock with biometrics.");
            } else status.setText("Pairing not saved. Strong biometric authentication is required.");
            updateControls();
        });
    }
    private void unlock() {
        if (!vault.has() || !vault.available()) return;
        busy = true; updateControls();
        vault.open((ok, value) -> {
            if (destroyed) return;
            busy = false;
            if (!ok || !visible) {
                status.setText("Unlock cancelled or unavailable. Forget local trust if biometrics changed.");
                updateControls(); return;
            }
            try {
                origin = origin(value.getString("origin"));
                credential = value.getString("credential");
                if (!credential.matches("[a-fA-F0-9-]{36}[.][a-fA-F0-9-]{36}[.][a-fA-F0-9-]{36}[.][a-f0-9]{64}")) throw new IllegalArgumentException();
                validating = true;
                status.setText("Verifying pairing with workspace...");
                poll();
            } catch (Exception e) { clearDevice(); status.setText("Saved pairing invalid. Pair again."); }
            updateControls();
        });
    }
    private void updateControls() {
        boolean saved = vault.has();
        pairButton.setEnabled(!busy && credential == null && !saved);
        nativeChatConsent.setEnabled(!busy && credential == null && !saved);
        nativeBriefConsent.setEnabled(!busy && credential == null && !saved);
        selectedTab = CompanionNavigation.resolve(selectedTab, chatReady(), briefReady());
        pairingPanel.setVisibility(credential == null && !saved ? View.VISIBLE : View.GONE);
        devicePanel.setVisibility(selectedTab == CompanionNavigation.Tab.DEVICE ? View.VISIBLE : View.GONE);
        deviceTab.setText(credential != null && pendingRequestCount > 0 ? "Device (" + pendingRequestCount + ")" : "Device");
        chatTab.setVisibility(chatReady() ? View.VISIBLE : View.GONE);
        briefTab.setVisibility(briefReady() ? View.VISIBLE : View.GONE);
        styleTab(deviceTab, CompanionNavigation.Tab.DEVICE); styleTab(chatTab, CompanionNavigation.Tab.CHAT); styleTab(briefTab, CompanionNavigation.Tab.BRIEF);
        briefPanel.setVisibility(briefReady() && selectedTab == CompanionNavigation.Tab.BRIEF ? View.VISIBLE : View.GONE);
        loadBriefButton.setEnabled(!busy && briefReady());
        originField.setEnabled(!busy && credential == null && !saved); code.setEnabled(!busy && credential == null && !saved);
        pollButton.setEnabled(!busy && credential != null && !validating);
        disconnectButton.setEnabled(!busy && credential != null && !validating);
        trustButton.setEnabled(!busy && credential != null && !saved && !validating && vault.available());
        unlockButton.setEnabled(!busy && credential == null && saved && vault.available());
        lockButton.setEnabled(!busy && credential != null && saved);
        forgetButton.setEnabled(!busy && saved);
        enablePushButton.setEnabled(!busy && credential != null && !validating && pushAvailable && firebaseConfigured());
        disablePushButton.setEnabled(!busy && credential != null && !validating && pushRegistered);
        chatPanel.setVisibility(chatReady() && selectedTab == CompanionNavigation.Tab.CHAT ? View.VISIBLE : View.GONE);
        chatsButton.setEnabled(!busy && !listening && chatReady()); newChatButton.setEnabled(!busy && !listening && chatReady());
        refreshChatButton.setEnabled(!busy && !listening && chatReady() && chatId(conversationId));
        sendChatButton.setEnabled(!busy && !listening && chatReady() && chatId(conversationId)); prompt.setEnabled(!busy && !listening && chatReady());
        chooseDocumentButton.setEnabled(!busy && !listening && chatReady());
        reviewDocumentButton.setEnabled(!busy && !listening && chatReady() && pendingDocument != null);
        removeDocumentButton.setEnabled(!busy && chatReady() && (pendingDocument != null || !documentText.isEmpty()));
        documentStatus.setText(!documentText.isEmpty() ? "Reviewed text attached: " + documentText.length() + " characters" : pendingDocument != null ? "File selected; review before attaching" : "No document attached");
        dictateButton.setEnabled(!busy && !listening && chatReady() && chatId(conversationId) && offlineSpeechAvailable());
        stopVoiceButton.setEnabled(chatReady());
    }
    @Override protected void onStart() { super.onStart(); visible = true; handler.post(tick); }
    @Override protected void onResume() {
        super.onResume(); visible = true; updateControls(); handler.removeCallbacks(tick); handler.post(tick);
    }
    @Override protected void onPause() { visible = false; stopVoice(); handler.removeCallbacks(tick); super.onPause(); }
    @Override protected void onStop() {
        visible = false; handler.removeCallbacks(tick);
        if (vault.has() && credential != null) lockDevice();
        else if (chatEnabled || briefEnabled) {
            generation++; chatEnabled = false; clearChat();
            briefEnabled = false; briefText.setText(""); updateControls();
        }
        super.onStop();
    }
    @Override protected void onDestroy() {
        destroyed = true; credential = null; origin = null; handler.removeCallbacksAndMessages(null);
        stopVoice(); if (tts != null) { tts.shutdown(); tts = null; }
        network.shutdownNow(); super.onDestroy();
    }
}
