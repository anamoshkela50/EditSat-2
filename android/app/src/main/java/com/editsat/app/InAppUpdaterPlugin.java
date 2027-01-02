package com.editsat.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@CapacitorPlugin(name = "InAppUpdater")
public class InAppUpdaterPlugin extends Plugin {

    private static final String APK_MIME = "application/vnd.android.package-archive";
    private static final String UPDATE_DIR = "updates";
    private static final String UPDATE_FILE = "EditSat-update.apk";
    private static final String LIVE_BUNDLES_DIR = "live_bundles";
    private static final String OTA_PREFS = "editsat_live_ota_v1";
    private static final long MIN_APK_BYTES = 1024L * 1024L; // 1 MB sanity check
    private static final long MAX_ZIP_BYTES = 30L * 1024L * 1024L; // 30 MB zip cap
    private static final long MAX_UNZIPPED_BYTES = 80L * 1024L * 1024L; // 80 MB unzip cap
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
        if (!trimmed.toLowerCase(Locale.US).startsWith("https://")) return false;
        try {
            URL parsed = new URL(trimmed);
            String host = parsed.getHost();
            return host != null && !host.isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isTrustedUpdateHost(String rawUrl) {
        if (!isAllowedHttpsUrl(rawUrl)) return false;
        try {
            String host = new URL(rawUrl.trim()).getHost().toLowerCase(Locale.US);
            return host.equals("github.com")
                || host.equals("raw.githubusercontent.com")
                || host.equals("cdn.jsdelivr.net")
                || host.endsWith(".githubusercontent.com");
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

    private HttpURLConnection openWithRedirects(String startUrl, boolean trustedOnly) throws Exception {
        String currentUrl = startUrl;
        int redirects = 0;
        while (true) {
            if (trustedOnly ? !isTrustedUpdateHost(currentUrl) : !isAllowedHttpsUrl(currentUrl)) {
                throw new SecurityException("Blocked untrusted redirect");
            }
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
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
                    conn.disconnect();
                    throw new IllegalStateException("Too many redirects");
                }
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.trim().isEmpty()) {
                    throw new IllegalStateException("Missing redirect location");
                }
                currentUrl = new URL(url, loc.trim()).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new IllegalStateException("HTTP " + code);
            }
            return conn;
        }
    }

    private String sha256Hex(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[16 * 1024];
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            int n;
            while ((n = in.read(buf)) != -1) {
                digest.update(buf, 0, n);
            }
        }
        byte[] hash = digest.digest();
        StringBuilder sb = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    private void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
    }

    private void unzipSafely(File zipFile, File targetDir) throws Exception {
        if (!targetDir.exists() && !targetDir.mkdirs()) {
            throw new IllegalStateException("Could not create bundle directory");
        }
        String targetCanonical = targetDir.getCanonicalPath() + File.separator;
        long totalUnzipped = 0;
        byte[] buffer = new byte[16 * 1024];

        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String entryName = entry.getName();
                if (entryName == null || entryName.isEmpty()) {
                    zis.closeEntry();
                    continue;
                }
                File outFile = new File(targetDir, entryName);
                String outCanonical = outFile.getCanonicalPath();
                if (!outCanonical.startsWith(targetCanonical)) {
                    throw new SecurityException("Blocked unsafe zip entry");
                }
                if (entry.isDirectory()) {
                    if (!outFile.exists() && !outFile.mkdirs()) {
                        throw new IllegalStateException("Failed to create dir");
                    }
                    zis.closeEntry();
                    continue;
                }
                File parent = outFile.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IllegalStateException("Failed to create parent dir");
                }
                try (BufferedOutputStream bos = new BufferedOutputStream(new FileOutputStream(outFile))) {
                    int read;
                    while ((read = zis.read(buffer)) != -1) {
                        totalUnzipped += read;
                        if (totalUnzipped > MAX_UNZIPPED_BYTES) {
                            throw new IllegalStateException("Bundle exceeds size limit");
                        }
                        bos.write(buffer, 0, read);
                    }
                    bos.flush();
                }
                zis.closeEntry();
            }
        }
    }

    private void downloadFileWithProgress(String urlStr, File destFile, boolean trustedOnly, long maxBytes, int progressStart, int progressEnd) throws Exception {
        HttpURLConnection conn = openWithRedirects(urlStr, trustedOnly);
        try {
            long total = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                ? conn.getContentLengthLong()
                : conn.getContentLength();
            if (maxBytes > 0 && total > maxBytes) {
                throw new IllegalStateException("Remote file too large");
            }
            if (destFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                destFile.delete();
            }
            long downloaded = 0;
            int lastPercent = -1;
            int range = Math.max(1, progressEnd - progressStart);
            byte[] buffer = new byte[16 * 1024];

            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(destFile)) {
                int read;
                while ((read = in.read(buffer)) != -1) {
                    downloaded += read;
                    if (maxBytes > 0 && downloaded > maxBytes) {
                        throw new IllegalStateException("Download exceeds size limit");
                    }
                    out.write(buffer, 0, read);
                    if (total > 0) {
                        int pct = progressStart + (int) Math.min(range, (downloaded * range) / total);
                        if (pct != lastPercent) {
                            lastPercent = pct;
                            emitProgress("downloading", pct, downloaded, total, "");
                        }
                    } else if (downloaded - Math.max(0, lastPercent) * 64L * 1024L >= 64L * 1024L) {
                        lastPercent = Math.min(range - 1, lastPercent + 1);
                        int pct = progressStart + Math.min(range - 2, lastPercent * 3);
                        emitProgress("downloading", pct, downloaded, -1, "");
                    }
                }
                out.flush();
            }
        } finally {
            conn.disconnect();
        }
    }

    /**
     * Instant in-app OTA update: downloads dist web-bundle.zip, verifies SHA-256,
     * extracts safely into app private storage, persists CAP_SERVER_PATH, and reloads
     * Capacitor's local server straight into the new version — zero APK reinstall needed.
     */
    @PluginMethod
    public void applyLiveUpdate(PluginCall call) {
        String primaryUrl = call.getString("url", "").trim();
        String fallbackUrl = call.getString("fallbackUrl", "").trim();
        String expectedSha = call.getString("sha256", "").trim().toLowerCase(Locale.US);
        String buildIdRaw = call.getString("buildId", "").trim();
        String versionRaw = call.getString("version", "").trim();

        if (!isTrustedUpdateHost(primaryUrl)) {
            call.reject("رابط التحديث غير موثوق.");
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            JSObject busy = new JSObject();
            busy.put("started", true);
            busy.put("alreadyUpdating", true);
            call.resolve(busy);
            return;
        }

        final Context ctx = getContext().getApplicationContext();
        final String safeTag = (buildIdRaw.isEmpty() ? String.valueOf(System.currentTimeMillis()) : buildIdRaw)
            .replaceAll("[^a-zA-Z0-9_-]", "");

        JSObject ack = new JSObject();
        ack.put("started", true);
        call.resolve(ack);

        executor.execute(() -> {
            File cacheDir = new File(ctx.getCacheDir(), UPDATE_DIR);
            if (!cacheDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                cacheDir.mkdirs();
            }
            File tmpZip = new File(cacheDir, "live-bundle.zip.part");
            File bundlesRoot = new File(ctx.getFilesDir(), LIVE_BUNDLES_DIR);
            File targetDir = new File(bundlesRoot, "b_" + safeTag + "_" + System.currentTimeMillis());

            try {
                emitProgress("downloading", 2, 0, 0, "");
                try {
                    downloadFileWithProgress(primaryUrl, tmpZip, true, MAX_ZIP_BYTES, 2, 82);
                } catch (Exception firstErr) {
                    if (!fallbackUrl.isEmpty() && isTrustedUpdateHost(fallbackUrl)) {
                        downloadFileWithProgress(fallbackUrl, tmpZip, true, MAX_ZIP_BYTES, 2, 82);
                    } else {
                        throw firstErr;
                    }
                }

                if (!tmpZip.exists() || tmpZip.length() < 1024L) {
                    throw new IllegalStateException("Bundle file is empty");
                }

                emitProgress("installing", 86, tmpZip.length(), tmpZip.length(), "");

                if (!expectedSha.isEmpty()) {
                    String actualSha = sha256Hex(tmpZip);
                    if (!actualSha.equalsIgnoreCase(expectedSha)) {
                        throw new SecurityException("Bundle checksum mismatch");
                    }
                }

                if (!bundlesRoot.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    bundlesRoot.mkdirs();
                }
                unzipSafely(tmpZip, targetDir);

                File indexHtml = new File(targetDir, "index.html");
                if (!indexHtml.exists() || indexHtml.length() < 100L) {
                    throw new IllegalStateException("Extracted bundle missing index.html");
                }

                emitProgress("installing", 96, tmpZip.length(), tmpZip.length(), "");

                // Persist active path in Capacitor's native WebView prefs so future launches keep the update
                SharedPreferences capPrefs = ctx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
                capPrefs.edit().putString(WebView.CAP_SERVER_PATH, targetDir.getAbsolutePath()).apply();

                SharedPreferences otaPrefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
                otaPrefs.edit()
                    .putString("activePath", targetDir.getAbsolutePath())
                    .putString("activeBuildId", buildIdRaw)
                    .putString("activeVersion", versionRaw)
                    .apply();

                // Clean up older extracted bundle folders while preserving the newly active one
                File[] existingBundles = bundlesRoot.listFiles();
                if (existingBundles != null) {
                    String keepName = targetDir.getName();
                    for (File folder : existingBundles) {
                        if (!folder.getName().equals(keepName)) {
                            deleteRecursive(folder);
                        }
                    }
                }

                //noinspection ResultOfMethodCallIgnored
                tmpZip.delete();

                emitProgress("applied", 100, 1, 1, "");

                final Bridge currentBridge = getBridge();
                if (currentBridge != null && currentBridge.getActivity() != null) {
                    currentBridge.getActivity().runOnUiThread(() -> {
                        try {
                            currentBridge.setServerBasePath(targetDir.getAbsolutePath());
                        } catch (Exception e) {
                            emitProgress("error", 0, 0, 0, "تعذّر تفعيل التحديث.");
                        }
                    });
                }
            } catch (Exception e) {
                deleteRecursive(tmpZip);
                deleteRecursive(targetDir);
                emitProgress("error", 0, 0, 0, "تعذّر تطبيق التحديث التلقائي.");
            } finally {
                downloading.set(false);
            }
        });
    }

    @PluginMethod
    public void getLiveUpdateInfo(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        SharedPreferences otaPrefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
        String activePath = otaPrefs.getString("activePath", "");
        boolean active = activePath != null && !activePath.isEmpty() && new File(activePath, "index.html").exists();
        JSObject res = new JSObject();
        res.put("active", active);
        res.put("version", otaPrefs.getString("activeVersion", ""));
        res.put("buildId", otaPrefs.getString("activeBuildId", ""));
        call.resolve(res);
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
            File tmpFile = new File(getTargetApkFile(ctx).getParentFile(), UPDATE_FILE + ".part");
            File finalFile = getTargetApkFile(ctx);
            try {
                emitProgress("downloading", 0, 0, 0, "");
                downloadFileWithProgress(startUrl, tmpFile, false, 150L * 1024L * 1024L, 0, 99);

                long downloaded = tmpFile.length();
                if (downloaded < MIN_APK_BYTES) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                    emitProgress("error", 0, downloaded, downloaded, "ملف التحديث غير مكتمل.");
                    return;
                }

                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (!tmpFile.renameTo(finalFile)) {
                    throw new IllegalStateException("Failed to finalize APK file");
                }

                emitProgress("downloading", 100, downloaded, downloaded, "");
                launchInstaller(ctx, finalFile);
            } catch (Exception e) {
                if (tmpFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                }
                emitProgress("error", 0, 0, 0, "تعذّر تحميل التحديث داخل التطبيق.");
            } finally {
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
