package com.kuteos.app;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Links and text shared into Kuteos from other apps, waiting for the main app to pick them up.
 *
 * ShareActivity appends to this queue and KuteosSharePlugin empties it when Kuteos opens or
 * returns to the foreground (mirroring apps/ios/ios/App/Shared/SharedQueue.swift).
 */
public final class SharedQueue {

    static final String PREFS_NAME = "kuteos.shared_prefs";
    static final String KEY = "kuteos.shared";
    /** Older shares are dropped past this, so a forgotten queue cannot grow without end. */
    static final int LIMIT = 20;

    private SharedQueue() {}

    static String isoNow() {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date());
    }

    /** Returns trimmed string, or null if null/blank. */
    static String clean(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /** If the text is solely a single http(s) URL with no spaces, returns it; otherwise null. */
    static String standaloneUrl(String text) {
        String cleaned = clean(text);
        if (cleaned == null) return null;
        if ((cleaned.startsWith("http://") || cleaned.startsWith("https://")) && !cleaned.matches(".*\\s+.*")) {
            return cleaned;
        }
        return null;
    }

    /**
     * Pure helper (tested in JUnit): builds the updated JSON queue array with one new share,
     * or returns null when there is nothing worth keeping.
     */
    static JSONArray appendJson(String existingJson, String rawTitle, String rawText, String rawUrl, String timestamp) {
        String title = clean(rawTitle);
        String text = clean(rawText);
        String url = clean(rawUrl);

        if (url == null) {
            String singleUrl = standaloneUrl(text);
            if (singleUrl != null) {
                url = singleUrl;
                text = null;
            }
        } else if (url.equals(text)) {
            text = null;
        }

        if (title != null && (title.equals(text) || title.equals(url))) {
            title = null;
        }

        if (url == null && text == null) {
            return null;
        }

        JSONArray existing = parseJsonArray(existingJson);
        JSONObject item = new JSONObject();
        try {
            item.put("at", timestamp != null ? timestamp : isoNow());
            if (title != null) item.put("title", title);
            if (text != null) item.put("text", text);
            if (url != null) item.put("url", url);
        } catch (JSONException e) {
            return null;
        }

        JSONArray next = new JSONArray();
        int start = Math.max(0, existing.length() + 1 - LIMIT);
        for (int i = start; i < existing.length(); i++) {
            JSONObject prev = existing.optJSONObject(i);
            if (prev != null) {
                next.put(prev);
            }
        }
        next.put(item);
        return next;
    }

    static JSONArray parseJsonArray(String rawJson) {
        if (rawJson == null || rawJson.isEmpty()) {
            return new JSONArray();
        }
        try {
            return new JSONArray(rawJson);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Adds one share synchronously so ShareActivity can close right away. */
    public static synchronized boolean add(Context context, String title, String text, String url) {
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONArray updated = appendJson(prefs.getString(KEY, null), title, text, url, isoNow());
        if (updated == null) {
            return false;
        }
        return prefs.edit().putString(KEY, updated.toString()).commit();
    }

    /** Returns everything waiting, oldest first, and empties the queue. */
    public static synchronized JSArray takeAll(Context context) {
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY, null);
        if (raw != null) {
            prefs.edit().remove(KEY).commit();
        }
        JSONArray array = parseJsonArray(raw);
        JSArray out = new JSArray();
        for (int i = 0; i < array.length(); i++) {
            JSONObject obj = array.optJSONObject(i);
            if (obj == null) continue;
            JSObject item = new JSObject();
            if (obj.has("at")) item.put("at", obj.optString("at"));
            if (obj.has("title")) item.put("title", obj.optString("title"));
            if (obj.has("text")) item.put("text", obj.optString("text"));
            if (obj.has("url")) item.put("url", obj.optString("url"));
            out.put(item);
        }
        return out;
    }
}
