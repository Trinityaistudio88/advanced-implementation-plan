package studio.trinity.jarvis.companion;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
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
    private LinearLayout root, requests, accepted;
    private EditText originField, code;
    private Button pairButton, pollButton, disconnectButton;
    private TextView status;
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
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        ScrollView scroll = new ScrollView(this);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(24), dp(36), dp(24), dp(24));
        root.setBackgroundColor(Color.rgb(14, 14, 14));
        scroll.addView(root);
        setContentView(scroll);
        TextView title = label("JARVIS", 36);
        title.setTextColor(Color.rgb(255, 106, 0));
        root.addView(title);
        root.addView(label("Secure device companion", 22));
        root.addView(label("Pair with your own trusted HTTPS workspace. Each request requires local approval.", 14));
        originField = new EditText(this);
        originField.setHint("https://your-workspace.example");
        originField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        originField.setSaveEnabled(false);
        root.addView(originField);
        code = new EditText(this);
        code.setHint("One-time pairing code");
        code.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        code.setSaveEnabled(false);
        root.addView(code);
        pairButton = button("Review and pair", () -> confirm("Pair device",
            "Allow this device to receive note and link requests from the workspace you enter?",
            this::pair));
        root.addView(pairButton);
        pollButton = button("Check requests", this::poll);
        root.addView(pollButton);
        disconnectButton = button("Disconnect and revoke", this::disconnect);
        root.addView(disconnectButton);
        status = label("Not paired", 14);
        root.addView(status);
        requests = new LinearLayout(this);
        requests.setOrientation(LinearLayout.VERTICAL);
        root.addView(requests);
        // Polling rebuilds the pending list only. The server erases accepted content, so this
        // is the one remaining copy and must survive until the next acceptance or disconnect.
        accepted = new LinearLayout(this);
        accepted.setOrientation(LinearLayout.VERTICAL);
        root.addView(accepted);
        updateControls();
    }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private TextView label(String text, float size) {
        TextView v = new TextView(this);
        v.setText(text); v.setTextSize(size); v.setTextColor(Color.WHITE);
        v.setPadding(0, dp(8), 0, dp(8)); return v;
    }
    private Button button(String text, Runnable action) {
        Button b = new Button(this); b.setText(text);
        b.setOnClickListener(v -> { if (!busy && visible) action.run(); }); return b;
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
            c.setConnectTimeout(15000); c.setReadTimeout(15000);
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
                    if (out.size() + n > 65536) throw new IllegalArgumentException("response_limit");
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
        network.execute(() -> {
            JSONObject result = null; Exception failure = null;
            try { result = request(base, operation, data); } catch (Exception e) { failure = e; }
            final JSONObject answer = result; final Exception error = failure;
            handler.post(() -> {
                if (destroyed) return;
                try {
                    if (error != null) {
                        requests.removeAllViews();
                        if (error instanceof ApiError && (((ApiError)error).http == 401 || ((ApiError)error).http == 403))
                            clearDevice();
                        status.setText("Request unavailable. Verify pairing, server and permissions.");
                    } else done.result(answer);
                } catch (Exception e) { requests.removeAllViews(); status.setText("Invalid server response."); }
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
            JSONObject data = body(token).put("platform", "android-native").put("consent", true);
            call(base, "pair", data, result -> {
                String next = result.getString("credential");
                if (next.isEmpty() || next.length() > 180) throw new IllegalArgumentException();
                credential = next; origin = base;
                status.setText("Paired. Credentials remain in memory only.");
            }, null);
        } catch (Exception e) { status.setText("Enter the exact trusted HTTPS origin and pairing code."); }
    }
    private void poll() {
        if (credential == null) return;
        call(origin, "poll", body(credential), result -> {
            requests.removeAllViews();
            JSONArray items = result.getJSONArray("requests");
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
            status.setText(items.length() == 0 ? "No pending requests" : "Review requests below");
        }, null);
    }
    private void decide(String id, String kind, String reviewed, boolean accept) {
        if (credential == null) return;
        try {
            JSONObject data = body(credential).put("id", id).put("accept", accept);
            call(origin, "decide", data, result -> {
                requests.removeAllViews();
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
    private void disconnect() {
        if (credential == null) return;
        call(origin, "disconnect", body(credential),
            result -> status.setText("Device credential revoked."), this::clearDevice);
    }
    private void clearDevice() {
        credential = null; origin = null; code.setText(""); requests.removeAllViews(); accepted.removeAllViews();
    }
    private void updateControls() {
        pairButton.setEnabled(!busy && credential == null);
        originField.setEnabled(!busy && credential == null); code.setEnabled(!busy && credential == null);
        pollButton.setEnabled(!busy && credential != null);
        disconnectButton.setEnabled(!busy && credential != null);
    }
    @Override protected void onStart() { super.onStart(); visible = true; handler.post(tick); }
    @Override protected void onResume() {
        super.onResume(); visible = true; handler.removeCallbacks(tick); handler.post(tick);
    }
    @Override protected void onPause() { visible = false; handler.removeCallbacks(tick); super.onPause(); }
    @Override protected void onStop() { visible = false; handler.removeCallbacks(tick); super.onStop(); }
    @Override protected void onDestroy() {
        destroyed = true; credential = null; origin = null; handler.removeCallbacksAndMessages(null);
        network.shutdownNow(); super.onDestroy();
    }
}
