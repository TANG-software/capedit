package app.capedit.editor;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;

/**
 * CapEdit shell.
 *
 * The editor is served to the WebView from a tiny HTTP server bound to
 * 127.0.0.1. That is not a trick for looks: the on-device speech model is
 * loaded with fetch() and WebAssembly, and a WebView cannot fetch from
 * file:// URLs. A loopback origin behaves exactly like a normal web server,
 * so the whole app (including the AI) runs offline, on the device.
 */
public class MainActivity extends Activity {

    private static final String APP_UA_TAG = "VitarEditApp/2.1";
    // Ad networks will not serve ads to a loopback origin, so the app loads the
    // live site and falls back to the bundled copy only when there is no network.
    private static final String LIVE_URL = "https://vitar-edit.onrender.com/";
    private boolean loadedLive = false;
    private boolean fellBack = false;

    private static final int REQ_FILE = 1001;
    private static final int REQ_MIC = 1002;

    private WebView web;
    private ServerSocket server;
    private int port = 0;
    private ValueCallback<Uri[]> pendingCallback;
    private OutputStream outStream;
    private String outName = "video.mp4";
    private String outMime = "video/mp4";
    private Uri outUri;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void fallbackToLocal(final int port) {
        if (fellBack) return;
        fellBack = true;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (web != null) web.loadUrl("http://127.0.0.1:" + port + "/index.html");
            }
        });
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        try {
            startServer();
        } catch (IOException e) {
            Toast.makeText(this, "Could not start local server", Toast.LENGTH_LONG).show();
        }

        web = new WebView(this);
        web.setBackgroundColor(0xFF0B0D10);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        // Tell the page it is already inside the app. Without this the WebView
        // reports itself as an ordinary browser, so the site offers to "install"
        // the app the user is already running.
        s.setUserAgentString(s.getUserAgentString() + " " + APP_UA_TAG);

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (pendingCallback != null) pendingCallback.onReceiveValue(null);
                pendingCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(i, "Select video, photo or audio"), REQ_FILE);
                } catch (Exception e) {
                    pendingCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        request.grant(request.getResources());
                    }
                });
            }
        });

        web.addJavascriptInterface(new Bridge(), "CapEditAndroid");

        final int localPort = port;
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                String host = u.getHost() == null ? "" : u.getHost();
                boolean ours = host.endsWith("onrender.com") || host.equals("127.0.0.1") || host.equals("localhost")
                        || host.endsWith("github.io");
                if (ours) return false;                       // keep the app in the WebView
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));   // ads and offers open outside
                } catch (Exception e) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (url != null && url.startsWith("http://127.0.0.1")) return;
                loadedLive = true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) fallbackToLocal(localPort);
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
                fallbackToLocal(localPort);
            }
        });

        web.loadUrl(LIVE_URL);

        // if the network is too slow to be useful, do not leave the user staring
        // at a blank screen — switch to the bundled copy
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            @Override
            public void run() {
                if (!loadedLive && !fellBack) fallbackToLocal(localPort);
            }
        }, 9000);

        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
        }
    }

    /* ----------------------------------------------------------- local server */

    private void startServer() throws IOException {
        server = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
        port = server.getLocalPort();
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                while (server != null && !server.isClosed()) {
                    try {
                        final Socket sock = server.accept();
                        Thread h = new Thread(new Runnable() {
                            @Override
                            public void run() {
                                serve(sock);
                            }
                        });
                        h.setDaemon(true);
                        h.start();
                    } catch (IOException e) {
                        break;
                    }
                }
            }
        });
        t.setDaemon(true);
        t.start();
    }

    private static String mimeFor(String p) {
        String q = p.toLowerCase();
        if (q.endsWith(".html")) return "text/html; charset=utf-8";
        if (q.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (q.endsWith(".css")) return "text/css; charset=utf-8";
        if (q.endsWith(".json") || q.endsWith(".webmanifest")) return "application/json; charset=utf-8";
        if (q.endsWith(".wasm")) return "application/wasm";
        if (q.endsWith(".onnx")) return "application/octet-stream";
        if (q.endsWith(".png")) return "image/png";
        if (q.endsWith(".wav")) return "audio/wav";
        if (q.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    private void serve(Socket sock) {
        try {
            sock.setSoTimeout(20000);
            BufferedReader in = new BufferedReader(new InputStreamReader(sock.getInputStream(), "UTF-8"));
            String line = in.readLine();
            if (line == null) {
                sock.close();
                return;
            }
            String[] parts = line.split(" ");
            String path = parts.length > 1 ? parts[1] : "/";
            String h;
            while ((h = in.readLine()) != null && !h.isEmpty()) {
                /* drain headers */
            }
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);
            if (path.equals("/") || path.isEmpty()) path = "/index.html";
            path = URLDecoder.decode(path, "UTF-8");

            String assetPath = "www" + path;
            InputStream is;
            try {
                is = getAssets().open(assetPath);
            } catch (IOException e) {
                byte[] body = "not found".getBytes("UTF-8");
                OutputStream o = sock.getOutputStream();
                o.write(("HTTP/1.1 404 Not Found\r\nContent-Length: " + body.length
                        + "\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
                o.write(body);
                o.flush();
                sock.close();
                return;
            }

            long len = -1;
            try {
                AssetFileDescriptor afd = getAssets().openFd(assetPath);
                len = afd.getLength();
                afd.close();
            } catch (Exception ignored) {
                /* compressed asset: length unknown */
            }

            OutputStream out = sock.getOutputStream();
            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 200 OK\r\n");
            head.append("Content-Type: ").append(mimeFor(path)).append("\r\n");
            if (len >= 0) head.append("Content-Length: ").append(len).append("\r\n");
            head.append("Cross-Origin-Opener-Policy: same-origin\r\n");
            head.append("Cross-Origin-Embedder-Policy: require-corp\r\n");
            head.append("Cross-Origin-Resource-Policy: same-origin\r\n");
            head.append("Cache-Control: max-age=3600\r\n");
            head.append("Connection: close\r\n\r\n");
            out.write(head.toString().getBytes("UTF-8"));

            byte[] buf = new byte[128 * 1024];
            int n;
            while ((n = is.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
            is.close();
            sock.close();
        } catch (Exception ignored) {
        }
    }

    /* ---------------------------------------------------------------- intents */

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FILE) {
            if (pendingCallback == null) return;
            Uri[] result = null;
            if (res == Activity.RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            pendingCallback.onReceiveValue(result);
            pendingCallback = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        try {
            if (outStream != null) outStream.close();
        } catch (Exception ignored) {
        }
        try {
            if (server != null) server.close();
        } catch (Exception ignored) {
        }
        if (web != null) web.destroy();
        super.onDestroy();
    }

    /** Writes an exported video straight into the phone's gallery, in chunks. */
    private class Bridge {

        @JavascriptInterface
        public boolean startFile(String name, String mime) {
            try {
                closeQuietly();
                outName = (name == null || name.trim().isEmpty()) ? "capedit.mp4" : name.replaceAll("[^A-Za-z0-9._-]", "_");
                outMime = (mime == null || mime.isEmpty()) ? "video/mp4" : mime;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Video.Media.DISPLAY_NAME, outName);
                    cv.put(MediaStore.Video.Media.MIME_TYPE, outMime);
                    cv.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/CapEdit");
                    outUri = getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, cv);
                    if (outUri == null) return false;
                    outStream = getContentResolver().openOutputStream(outUri);
                } else {
                    File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "CapEdit");
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, outName);
                    outStream = new FileOutputStream(f);
                    outUri = Uri.fromFile(f);
                }
                return outStream != null;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveChunk(String b64) {
            try {
                if (outStream == null) return false;
                outStream.write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String finishFile() {
            try {
                if (outStream != null) {
                    outStream.flush();
                    outStream.close();
                    outStream = null;
                }
                if (Build.VERSION.SDK_INT < 29 && outUri != null) {
                    sendBroadcast(new Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE, outUri));
                }
                return "Movies/CapEdit/" + outName;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void toast(final String msg) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void share(final String unused) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_SEND);
                        i.setType(outMime);
                        i.putExtra(Intent.EXTRA_STREAM, outUri);
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(i, "Share video"));
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public String version() {
            return "1.1";
        }

        private void closeQuietly() {
            try {
                if (outStream != null) outStream.close();
            } catch (Exception ignored) {
            }
            outStream = null;
        }
    }
}
