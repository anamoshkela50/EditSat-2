package com.editsat.app;

import android.os.Build;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.Executor;

@CapacitorPlugin(name = "NativeBiometric")
public class NativeBiometricPlugin extends Plugin {

    private int allowedAuthenticators() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return BiometricManager.Authenticators.BIOMETRIC_STRONG
                | BiometricManager.Authenticators.BIOMETRIC_WEAK
                | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        }
        return BiometricManager.Authenticators.BIOMETRIC_WEAK
            | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject result = new JSObject();
        try {
            BiometricManager manager = BiometricManager.from(getContext());
            int status = manager.canAuthenticate(allowedAuthenticators());
            boolean available = (status == BiometricManager.BIOMETRIC_SUCCESS);
            result.put("available", available);
            result.put("code", status);
            call.resolve(result);
        } catch (Exception e) {
            result.put("available", false);
            result.put("code", -1);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String title = call.getString("title", "بصمة المالك");
        final String subtitle = call.getString("subtitle", "");

        if (getActivity() == null || !(getActivity() instanceof FragmentActivity)) {
            JSObject res = new JSObject();
            res.put("verified", false);
            res.put("message", "تعذّر تشغيل مستشعر البصمة.");
            call.resolve(res);
            return;
        }

        final FragmentActivity activity = (FragmentActivity) getActivity();
        activity.runOnUiThread(() -> {
            try {
                BiometricManager manager = BiometricManager.from(getContext());
                int status = manager.canAuthenticate(allowedAuthenticators());
                if (status != BiometricManager.BIOMETRIC_SUCCESS) {
                    JSObject res = new JSObject();
                    res.put("verified", false);
                    res.put("code", status);
                    if (status == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
                        res.put("message", "أضف بصمة أو قفل شاشة في إعدادات الهاتف أولاً.");
                    } else {
                        res.put("message", "البصمة غير متاحة على هذا الجهاز.");
                    }
                    call.resolve(res);
                    return;
                }

                Executor executor = ContextCompat.getMainExecutor(activity);
                BiometricPrompt prompt = new BiometricPrompt(
                    activity,
                    executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult authResult) {
                            super.onAuthenticationSucceeded(authResult);
                            JSObject res = new JSObject();
                            res.put("verified", true);
                            call.resolve(res);
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            super.onAuthenticationError(errorCode, errString);
                            JSObject res = new JSObject();
                            res.put("verified", false);
                            res.put("code", errorCode);
                            res.put("message", errString.toString());
                            call.resolve(res);
                        }
                    }
                );

                BiometricPrompt.PromptInfo.Builder builder = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title);

                if (subtitle != null && !subtitle.isEmpty()) {
                    builder.setSubtitle(subtitle);
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    builder.setAllowedAuthenticators(allowedAuthenticators());
                } else {
                    builder.setDeviceCredentialAllowed(true);
                }

                prompt.authenticate(builder.build());
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("verified", false);
                res.put("message", "تعذّر تشغيل البصمة.");
                call.resolve(res);
            }
        });
    }
}
