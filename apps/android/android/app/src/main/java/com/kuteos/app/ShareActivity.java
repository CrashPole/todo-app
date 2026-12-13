package com.kuteos.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * "Kuteos" in Android's system share sheet: keeps the shared link or text for the app,
 * confirms with an Obsidian & Alabaster card, and closes right back to the source app.
 * Nothing is sent over the network here: Kuteos saves and sorts it on next open.
 */
public class ShareActivity extends Activity {

    private static final long DISMISS_DELAY_MS = 1250L;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable closeRunnable = this::closeQuietly;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String message = saveIncomingShare(getIntent());
        setContentView(buildCardUi(message));
        handler.postDelayed(closeRunnable, DISMISS_DELAY_MS);
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(closeRunnable);
        super.onDestroy();
    }

    private void closeQuietly() {
        if (!isFinishing()) {
            finish();
            overridePendingTransition(0, android.R.anim.fade_out);
        }
    }

    private String saveIncomingShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) {
            return "There was nothing Kuteos could keep.";
        }

        String title = charExtra(intent, Intent.EXTRA_TITLE);
        if (title == null || title.trim().isEmpty()) {
            title = charExtra(intent, Intent.EXTRA_SUBJECT);
        }

        String text = charExtra(intent, Intent.EXTRA_TEXT);
        String url = null;

        if ((text == null || text.trim().isEmpty()) && intent.getClipData() != null) {
            ClipData clip = intent.getClipData();
            if (clip.getItemCount() > 0) {
                ClipData.Item item = clip.getItemAt(0);
                CharSequence clipText = item.getText();
                if (clipText != null) {
                    text = clipText.toString();
                } else if (item.getUri() != null) {
                    Uri uri = item.getUri();
                    String scheme = uri.getScheme();
                    if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                        url = uri.toString();
                    }
                }
            }
        }

        boolean nothing =
            (url == null || url.trim().isEmpty()) &&
            (text == null || text.trim().isEmpty());
        if (nothing) {
            return "There was nothing Kuteos could keep.";
        }

        boolean saved = SharedQueue.add(this, title, text, url);
        return saved
            ? "Saved. Kuteos files it in Read when you next open it."
            : "Kuteos couldn't save this. Open Kuteos and paste it instead.";
    }

    private static String charExtra(Intent intent, String key) {
        CharSequence value = intent.getCharSequenceExtra(key);
        return value != null ? value.toString() : null;
    }

    private FrameLayout buildCardUi(String message) {
        boolean dark =
            (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES;

        int surface = dark ? Color.rgb(0x13, 0x13, 0x16) : Color.rgb(0xFF, 0xFF, 0xFF);
        int ink = dark ? Color.rgb(0xF5, 0xF5, 0xF7) : Color.rgb(0x10, 0x10, 0x12);
        int accent = dark ? Color.rgb(0x8E, 0x8E, 0x96) : Color.rgb(0x66, 0x66, 0x6D);
        int border = dark ? Color.argb(31, 0xFF, 0xFF, 0xFF) : Color.argb(26, 0x10, 0x10, 0x12);

        FrameLayout backdrop = new FrameLayout(this);
        backdrop.setBackgroundColor(Color.argb(82, 0, 0, 0));
        int outerPad = dp(24);
        backdrop.setPadding(outerPad, outerPad, outerPad, outerPad);
        backdrop.setOnClickListener(v -> closeQuietly());

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(24), dp(20), dp(24), dp(22));
        card.setElevation(dp(12));

        GradientDrawable shape = new GradientDrawable();
        shape.setColor(surface);
        shape.setCornerRadius(dp(16));
        shape.setStroke(Math.max(1, dp(1)), border);
        card.setBackground(shape);

        TextView brand = new TextView(this);
        brand.setText("KUTEOS");
        brand.setTextColor(accent);
        brand.setGravity(Gravity.CENTER);
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setLetterSpacing(0.08f);

        TextView label = new TextView(this);
        label.setText(message);
        label.setTextColor(ink);
        label.setGravity(Gravity.CENTER);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        label.setLineSpacing(0f, 1.25f);
        LinearLayout.LayoutParams labelParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        labelParams.topMargin = dp(8);
        label.setLayoutParams(labelParams);

        card.addView(brand);
        card.addView(label);

        FrameLayout.LayoutParams cardParams = new FrameLayout.LayoutParams(
            Math.min(dp(320), getResources().getDisplayMetrics().widthPixels - dp(48)),
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        );
        backdrop.addView(card, cardParams);
        return backdrop;
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }
}
