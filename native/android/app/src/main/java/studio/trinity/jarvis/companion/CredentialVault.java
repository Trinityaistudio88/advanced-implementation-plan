package studio.trinity.jarvis.companion;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Opt-in, device-local pairing vault. No account credential or request content is persisted. */
final class CredentialVault {
    private static final String ALIAS = "jarvis-pairing-biometric-v1";
    private static final byte[] AAD = "jarvis-companion-pairing-v1".getBytes(StandardCharsets.UTF_8);
    private final Activity activity;
    private final SharedPreferences prefs;
    interface Result { void done(boolean ok, JSONObject value); }

    CredentialVault(Activity activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences("pairing-vault", Context.MODE_PRIVATE);
    }

    boolean has() { return prefs.contains("ciphertext") && prefs.contains("iv"); }

    boolean available() {
        if (Build.VERSION.SDK_INT < 30) return false;
        BiometricManager manager = activity.getSystemService(BiometricManager.class);
        return manager != null && manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private KeyStore store() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null); return store;
    }

    void clear() {
        try { store().deleteEntry(ALIAS); } catch (Exception ignored) { }
        prefs.edit().clear().commit();
    }

    @TargetApi(30)
    private SecretKey createKey() throws Exception {
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            .setInvalidatedByBiometricEnrollment(true)
            .build());
        return generator.generateKey();
    }

    void save(String origin, String credential, Result result) {
        if (Build.VERSION.SDK_INT < 30 || !available() || has()) { result.done(false, null); return; }
        try {
            clear();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, createKey());
            byte[] data = new JSONObject().put("origin", origin).put("credential", credential)
                .toString().getBytes(StandardCharsets.UTF_8);
            prompt(cipher, authenticated -> {
                try {
                    authenticated.updateAAD(AAD);
                    byte[] ciphertext = authenticated.doFinal(data);
                    boolean committed = prefs.edit()
                        .putString("ciphertext", Base64.encodeToString(ciphertext, Base64.NO_WRAP))
                        .putString("iv", Base64.encodeToString(authenticated.getIV(), Base64.NO_WRAP)).commit();
                    if (!committed) clear();
                    result.done(committed, null);
                } catch (Exception e) { clear(); result.done(false, null); }
                finally { java.util.Arrays.fill(data, (byte) 0); }
            }, () -> { java.util.Arrays.fill(data, (byte) 0); clear(); result.done(false, null); });
        } catch (Exception e) { clear(); result.done(false, null); }
    }

    void open(Result result) {
        if (Build.VERSION.SDK_INT < 30 || !available() || !has()) { result.done(false, null); return; }
        try {
            byte[] iv = Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP);
            byte[] ciphertext = Base64.decode(prefs.getString("ciphertext", ""), Base64.NO_WRAP);
            if (iv.length != 12 || ciphertext.length < 16 || ciphertext.length > 4096) throw new IllegalArgumentException();
            SecretKey key = (SecretKey) store().getKey(ALIAS, null);
            if (key == null) throw new IllegalArgumentException();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            prompt(cipher, authenticated -> {
                byte[] plain = null;
                try {
                    authenticated.updateAAD(AAD);
                    plain = authenticated.doFinal(ciphertext);
                    result.done(true, new JSONObject(new String(plain, StandardCharsets.UTF_8)));
                } catch (Exception e) { result.done(false, null); }
                finally { if (plain != null) java.util.Arrays.fill(plain, (byte) 0); }
            }, () -> result.done(false, null));
        } catch (Exception e) { result.done(false, null); }
    }

    private interface UseCipher { void run(Cipher cipher); }

    @TargetApi(30)
    private void prompt(Cipher cipher, UseCipher success, Runnable failure) {
        final boolean[] complete = { false };
        Runnable failOnce = () -> {
            if (!complete[0]) { complete[0] = true; failure.run(); }
        };
        BiometricPrompt prompt = new BiometricPrompt.Builder(activity)
            .setTitle("Unlock JARVIS pairing")
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            .setNegativeButton("Cancel", activity.getMainExecutor(), (dialog, which) -> failOnce.run())
            .build();
        prompt.authenticate(new BiometricPrompt.CryptoObject(cipher), new CancellationSignal(),
            activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationError(int code, CharSequence message) { failOnce.run(); }
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    if (complete[0]) return;
                    Cipher unlocked = result.getCryptoObject() == null ? null : result.getCryptoObject().getCipher();
                    if (unlocked == null) { failOnce.run(); return; }
                    complete[0] = true;
                    success.run(unlocked);
                }
            });
    }
}
