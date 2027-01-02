package com.editsat.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "InAppUpdater")
public class InAppUpdaterPlugin extends Plugin {

    private static final String APK_MIME = "application/vnd.android.package-archive";
    private static final String UPDATE_DIR = "updates";
    private static final String UPDATE_FILE = "EditSat-update.apk";
    private static final long MIN_APK_BYTES = 1024L * 1024L; // 1 MB sanity check
    private static final int MAX_REDIRECTS = 6;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private volatile boolean pendingInstall = false;

    private File getTargetApkFile(Context ctx) {
        File baseDir = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
            ? ctx.getCacheDir()
            : (ctx.getExternalCacheDir() != null ? ctx.getExternalCacheDir() : ctx.getCacheDir());
        File dir = new File(baseDir, UPDATE_DIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, UPDATE_FILE);
    }

    private boolean isAllowedHttpsUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String trimmed = rawUrl.trim();
        if (!trimmed.toLowerCase().startsWith("https://")) return false;
        try {
            URL parsed = new URL(trimmed);
            String host = parsed.getHost();
            return host != null && !host.isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private void emitProgress(String status, int percent, long downloaded, long total, String message) {
        JSObject payload = new JSObject();
        payload.put("status", status);
        payload.put("percent", percent);
        payload.put("downloadedBytes", downloaded);
        payload.put("totalBytes", total);
        if (message != null && !message.isEmpty()) {
            payload.put("message", message);
        }
        notifyListeners("progress", payload);
    }

    private boolean launchInstaller(Context ctx, File apkFile) {
        try {
            if (!apkFile.exists() || apkFile.length() < MIN_APK_BYTES) {
                return false;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (!ctx.getPackageManager().canRequestPackageInstalls()) {
                    pendingInstall = true;
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(permIntent);
                    emitProgress("permission_required", 100, apkFile.length(), apkFile.length(), "اسمح بالتثبيت ثم عُد للتطبيق");
                    return true;
                }
            }

            pendingInstall = false;
            Intent intent = new Intent(Intent.ACTION_VIEW);
            Uri apkUri;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                apkUri = FileProvider.getUriForFile(
                    ctx,
                    ctx.getPackageName() + ".fileprovider",
                    apkFile
                );
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                apkUri = Uri.fromFile(apkFile);
            }
            intent.setDataAndType(apkUri, APK_MIME);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            emitProgress("installing", 100, apkFile.length(), apkFile.length(), "");
            return true;
        } catch (Exception e) {
            emitProgress("error", 0, 0, 0, "تعذّر فتح المثبّت.");
            return false;
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (!isAllowedHttpsUrl(rawUrl)) {
            call.reject("رابط التحديث غير صالح.");
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            JSObject busy = new JSObject();
            busy.put("started", true);
            busy.put("alreadyDownloading", true);
            call.resolve(busy);
            return;
        }

        final Context ctx = getContext().getApplicationContext();
        final String startUrl = rawUrl.trim();
        JSObject ack = new JSObject();
        ack.put("started", true);
        call.resolve(ack);

        executor.execute(() -> {
            HttpURLConnection conn = null;
            File tmpFile = new File(getTargetApkFile(ctx).getParentFile(), UPDATE_FILE + ".part");
            File finalFile = getTargetApkFile(ctx);
            try {
                emitProgress("downloading", 0, 0, 0, "");
                String currentUrl = startUrl;
                int redirects = 0;

                while (true) {
                    if (!isAllowedHttpsUrl(currentUrl)) {
                        throw new SecurityException("Blocked non-HTTPS redirect");
                    }
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("Accept", "application/octet-stream,*/*");
                    conn.setRequestProperty("User-Agent", "EditSat-Android-Updater");
                    conn.connect();

                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        if (++redirects > MAX_REDIRECTS) {
                            throw new IllegalStateException("Too many redirects");
                        }
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.trim().isEmpty()) {
                            throw new IllegalStateException("Missing redirect location");
                        }
                        currentUrl = new URL(url, loc.trim()).toString();
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new IllegalStateException("HTTP " + code);
                    }
                    break;
                }

                long total = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();
                if (tmpFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                }

                long downloaded = 0;
                int lastPercent = -1;
                byte[] buffer = new byte[16 * 1024];

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        downloaded += read;
                        if (total > 0) {
                            int pct = (int) Math.min(99, (downloaded * 100L) / total);
                            if (pct != lastPercent) {
                                lastPercent = pct;
                                emitProgress("downloading", pct, downloaded, total, "");
                            }
                        } else if (downloaded - (lastPercent * 256L * 1024L) >= 256L * 1024L) {
                            lastPercent += 1;
                            emitProgress("downloading", Math.min(95, lastPercent * 2), downloaded, -1, "");
                        }
                    }
                    out.flush();
                }

                if (downloaded < MIN_APK_BYTES) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                    emitProgress("error", 0, downloaded, total, "ملف التحديث غير مكتمل.");
                    return;
                }

                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (!tmpFile.renameTo(finalFile)) {
                    throw new IllegalStateException("Failed to finalize APK file");
                }

                emitProgress("downloading", 100, downloaded, total > 0 ? total : downloaded, "");
                launchInstaller(ctx, finalFile);
            } catch (Exception e) {
                if (tmpFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                }
                emitProgress("error", 0, 0, 0, "تعذّر تحميل التحديث داخل التطبيق.");
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
                downloading.set(false);
            }
        });
    }

    @PluginMethod
    public void installPendingUpdate(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        File apkFile = getTargetApkFile(ctx);
        boolean ready = apkFile.exists() && apkFile.length() >= MIN_APK_BYTES;
        boolean launched = false;
        if (ready && (pendingInstall || call.getBoolean("force", false))) {
            launched = launchInstaller(ctx, apkFile);
        }
        JSObject res = new JSObject();
        res.put("ready", ready);
        res.put("launched", launched);
        res.put("pendingPermission", pendingInstall);
        call.resolve(res);
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        executor.shutdownNow();
    }
}
