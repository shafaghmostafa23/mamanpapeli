package ir.mamanpapli.student;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * The student app: the website in a full-screen WebView.
 *  - pages of the site stay in the app; other links (Telegram, Bale, …) open in their own app
 *  - picking a photo (profile picture) works through the system file picker
 *  - the back button first closes the open sheet / screen inside the app (window.__mpBack)
 *  - with no internet, a small Persian page with a «retry» button
 */
public class MainActivity extends Activity {
    private static final int PICK = 41;
    private WebView web;
    private ValueCallback<Uri[]> pending;
    private boolean offline;
    // set by build.sh as string resources (so the compiled code never changes with the address)
    private String siteUrl, siteHost;

    private String res(String name, String fallback) {
        int id = getResources().getIdentifier(name, "string", getPackageName());
        return id != 0 ? getString(id) : fallback;
    }

    private String version() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "1";
        }
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        siteUrl = res("site_url", "https://mamanpapeli.ir/");
        siteHost = res("site_host", "mamanpapeli.ir");
        web = new WebView(this);
        web.setBackgroundColor(0xFFFFF9FC);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100); // the layout is made for one text size
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " MamanPapeliApp/" + version());
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                Uri u = Uri.parse(url);
                if (isOurs(u)) return false;
                openOutside(u);
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap icon) {
                offline = false;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showOffline();
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView v, int code, String desc, String url) {
                showOffline();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pending != null) pending.onReceiveValue(null);
                pending = cb;
                Intent i = p.createIntent();
                i.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(Intent.createChooser(i, null), PICK);
                } catch (ActivityNotFoundException e) {
                    pending = null;
                    return false;
                }
                return true;
            }
        });
        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String ua, String cd, String mime, long len) {
                openOutside(Uri.parse(url));
            }
        });

        web.addJavascriptInterface(new Bridge(), "MamanApp");

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(startUrl(getIntent()));
    }

    private boolean isOurs(Uri u) {
        String h = u.getHost();
        return "https".equals(u.getScheme()) && h != null && (h.equals(siteHost) || h.equals("www." + siteHost));
    }

    private String startUrl(Intent i) {
        Uri d = i != null ? i.getData() : null;
        return d != null && isOurs(d) ? d.toString() : siteUrl;
    }

    private void openOutside(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            // no app for this link: nothing to do
        }
    }

    private void showOffline() {
        if (offline) return;
        offline = true;
        String html = "<!doctype html><html dir=rtl lang=fa><head><meta charset=utf-8>"
            + "<meta name=viewport content='width=device-width,initial-scale=1'>"
            + "<style>body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;"
            + "background:#FFF9FC;color:#2A1F2D;font-family:sans-serif;text-align:center;padding:24px;box-sizing:border-box}"
            + "h1{font-size:19px;margin:0 0 8px}p{font-size:14px;color:#6E5F6F;margin:0 0 22px;line-height:1.8}"
            + "a{display:inline-block;background:#C23174;color:#fff;text-decoration:none;padding:13px 34px;border-radius:16px;font-size:15px}</style></head>"
            + "<body><h1>اینترنت وصل نیست</h1><p>اتصالت رو چک کن و دوباره امتحان کن.</p>"
            + "<a href='" + siteUrl + "'>دوباره امتحان کن</a></body></html>";
        web.loadDataWithBaseURL(siteUrl, html, "text/html", "utf-8", siteUrl);
    }

    /**
     * window.MamanApp in the pages: who is signed in (for the background notification check) and
     * turning notifications on. Only pages of our own site are ever loaded in this WebView.
     */
    private class Bridge {
        @JavascriptInterface
        public void setAuth(String base, String path, String token, String kind) {
            Notifier.prefs(MainActivity.this).edit().putString("base", base).putString("path", path).putString("token", token).putString("kind", kind).apply();
            if (Notifier.prefs(MainActivity.this).getBoolean("on", false)) {
                Notifier.schedule(MainActivity.this);
                Notifier.baseline(MainActivity.this);
            }
        }

        @JavascriptInterface
        public void clearAuth() {
            Notifier.prefs(MainActivity.this).edit().remove("token").apply();
        }

        @JavascriptInterface
        public boolean notificationsOn() {
            return Notifier.prefs(MainActivity.this).getBoolean("on", false) && allowed();
        }

        @JavascriptInterface
        public String enableNotifications() {
            Notifier.prefs(MainActivity.this).edit().putBoolean("on", true).apply();
            Notifier.schedule(MainActivity.this);
            Notifier.baseline(MainActivity.this);
            if (allowed()) return "ok";
            // Android 13+: ask for the notification permission
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 7);
                }
            });
            return "ok";
        }
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == PICK) {
            if (pending != null) pending.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            pending = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        Uri d = i.getData();
        if (d != null && isOurs(d)) web.loadUrl(d.toString());
    }

    @Override
    public void onBackPressed() {
        if (offline) {
            finish();
            return;
        }
        // the app decides: close a sheet, go back a screen; «false» = nothing left, leave
        web.evaluateJavascript("(function(){try{return !!(window.__mpBack&&window.__mpBack())}catch(e){return false}})()", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String r) {
                if ("true".equals(r)) return;
                if (web.canGoBack()) web.goBack();
                else moveTaskToBack(true);
            }
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onStop() {
        super.onStop();
        // left the app: look again shortly, so a reply that comes right after shows soon
        Notifier.soon(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
