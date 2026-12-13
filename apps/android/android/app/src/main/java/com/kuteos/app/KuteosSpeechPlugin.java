package com.kuteos.app;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Native Android speech recognition under the "SpeechRecognition" Capacitor plugin contract
 * used by apps/web/src/lib/appSpeech.ts.
 *
 * Ensures stop() always settles its PluginCall, final onResults() words are emitted before
 * listeningState="stopped", and silence/timeout errors also emit "stopped" so Kuteos's
 * continuous voice capture restarts cleanly across pauses and multiple takes.
 */
@CapacitorPlugin(
    name = "SpeechRecognition",
    permissions = {
        @Permission(
            strings = { Manifest.permission.RECORD_AUDIO },
            alias = KuteosSpeechPlugin.SPEECH_RECOGNITION
        )
    }
)
public class KuteosSpeechPlugin extends Plugin {

    static final String SPEECH_RECOGNITION = "speechRecognition";
    private static final String EVENT_PARTIAL = "partialResults";
    private static final String EVENT_STATE = "listeningState";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean active = false;
    private int generation = 0;

    @PluginMethod
    public void available(PluginCall call) {
        boolean ok = SpeechRecognizer.isRecognitionAvailable(getContext());
        call.resolve(new JSObject().put("available", ok));
    }

    @PluginMethod
    public void isListening(PluginCall call) {
        call.resolve(new JSObject().put("listening", active));
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.unavailable("Speech recognition is not available on this device.");
            return;
        }
        if (getPermissionState(SPEECH_RECOGNITION) != PermissionState.GRANTED) {
            call.reject("Missing microphone permission.");
            return;
        }

        final String language = call.getString("language", Locale.US.toLanguageTag());
        final int maxResults = call.getInt("maxResults", 5);
        final boolean partialResults = call.getBoolean("partialResults", true);

        mainHandler.post(() -> {
            try {
                final int gen = ++generation;
                destroyRecognizer();

                recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new SessionListener(gen));

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, partialResults);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, maxResults);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());

                active = true;
                recognizer.startListening(intent);
                call.resolve();
            } catch (Exception ex) {
                active = false;
                destroyRecognizer();
                call.reject(ex.getMessage() != null ? ex.getMessage() : "Could not start speech recognition.");
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        mainHandler.post(() -> {
            final int gen = generation;
            if (active && recognizer != null) {
                try {
                    recognizer.stopListening();
                } catch (Exception ignored) {
                    active = false;
                    destroyRecognizer();
                    call.resolve();
                    mainHandler.post(() -> emitState(gen, "stopped"));
                    return;
                }
                call.resolve();
            } else {
                active = false;
                call.resolve();
                mainHandler.post(() -> emitState(gen, "stopped"));
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        mainHandler.post(() -> {
            generation++;
            active = false;
            destroyRecognizer();
        });
        super.handleOnDestroy();
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            try {
                recognizer.cancel();
            } catch (Exception ignored) {}
            try {
                recognizer.destroy();
            } catch (Exception ignored) {}
            recognizer = null;
        }
    }

    private void emitMatches(int gen, ArrayList<String> matches) {
        if (gen != generation || matches == null || matches.isEmpty()) return;
        JSArray arr = new JSArray();
        for (String match : matches) {
            if (match != null) arr.put(match);
        }
        if (arr.length() == 0) return;
        JSObject payload = new JSObject();
        payload.put("matches", arr);
        notifyListeners(EVENT_PARTIAL, payload);
    }

    private void emitState(int gen, String status) {
        if (gen != generation) return;
        JSObject payload = new JSObject();
        payload.put("status", status);
        notifyListeners(EVENT_STATE, payload);
    }

    private final class SessionListener implements RecognitionListener {

        private final int gen;

        SessionListener(int gen) {
            this.gen = gen;
        }

        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {
            emitState(gen, "started");
        }

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {
            // Wait for onResults() or onError() before emitting "stopped", so the final
            // words reach appSpeech.ts before the stretch closes.
        }

        @Override
        public void onError(int error) {
            if (gen != generation) return;
            active = false;
            destroyRecognizer();
            emitState(gen, "stopped");
        }

        @Override
        public void onResults(Bundle results) {
            if (gen != generation) return;
            active = false;
            if (results != null) {
                emitMatches(gen, results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION));
            }
            destroyRecognizer();
            emitState(gen, "stopped");
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            if (gen != generation || partialResults == null) return;
            emitMatches(gen, partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION));
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}
    }
}
